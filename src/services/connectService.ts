import {
  collection,
  doc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  ConnectBooking,
  ConnectBookingStatus,
  ConnectCategory,
  ConnectCourse,
  ConnectCurrency,
  ConnectExpert,
  CourseLesson,
  ExpertProofItem,
  UserProfile,
} from '../types/chat';
import {
  BOOKING_DATE_REGEX,
  BOOKING_TIME_REGEX,
  BOOKING_TOPIC_MAX_LEN,
  CONNECT_BIO_MAX_LEN,
  CONNECT_CITY_MAX_LEN,
  CONNECT_CUSTOM_CATEGORY_MAX_LEN,
  CONNECT_HEADLINE_MAX_LEN,
  CONNECT_MAX_HOURLY_RATE,
  CONNECT_MAX_PROOFS,
  CONNECT_PAYMENT_NOTE_MAX_LEN,
  CONNECT_PROOF_TITLE_MAX_LEN,
  CONNECT_PROOF_URL_MAX_LEN,
  COURSE_DESC_MAX_LEN,
  COURSE_LESSON_TITLE_MAX_LEN,
  COURSE_MAX_LESSONS,
  COURSE_MAX_PRICE,
  COURSE_TITLE_MAX_LEN,
  parseConnectSkills,
} from '../utils/connect';
import { base64ToBlobUrl, type PreparedMedia } from '../utils/media';
import { isSafeHttpUrl } from '../utils/social';
import { DISPLAY_NAME_MAX_LEN, isValidUniqueId } from '../utils/userId';

export interface PendingExpertFileProof {
  title: string;
  type: 'pdf' | 'image';
  prepared: PreparedMedia;
}

export interface ExpertProfileInput {
  headline: string;
  bio: string;
  category: ConnectCategory;
  customCategory?: string;
  rawSkills: string;
  city: string;
  experienceYears: number;
  hourlyRate: number;
  currency: ConnectCurrency;
  paymentNote?: string;
  keptProofs: ExpertProofItem[];
  pendingFileProofs: PendingExpertFileProof[];
  onProgress?: (text: string) => void;
}

const expertProofUrlCache = new Map<string, string>();
const expertProofInflight = new Map<string, Promise<string>>();

export function getCachedExpertProofUrl(
  expertUid: string,
  mediaId: string,
): string | undefined {
  return expertProofUrlCache.get(`${expertUid}/${mediaId}`);
}

export async function fetchExpertProofBlobUrl(
  expertUid: string,
  mediaId: string,
  fallbackMime: string,
): Promise<string> {
  const key = `${expertUid}/${mediaId}`;
  const cached = expertProofUrlCache.get(key);
  if (cached) return cached;

  const inflight = expertProofInflight.get(key);
  if (inflight) return inflight;

  const task = (async () => {
    const chunksPath = `connectExperts/${expertUid}/proofs/${mediaId}/chunks`;
    try {
      const snap = await getDocs(
        collection(db, 'connectExperts', expertUid, 'proofs', mediaId, 'chunks'),
      );
      if (snap.empty) {
        throw new Error('Proof file unavailable.');
      }
      const ordered = snap.docs
        .map((d) => d.data() as { index: number; data: string })
        .sort((a, b) => a.index - b.index);
      const fullBase64 = ordered.map((c) => c.data).join('');
      const url = base64ToBlobUrl(fullBase64, fallbackMime);
      expertProofUrlCache.set(key, url);
      return url;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, chunksPath);
    } finally {
      expertProofInflight.delete(key);
    }
  })();

  expertProofInflight.set(key, task);
  return task;
}

async function uploadExpertProofMedia(
  expertUid: string,
  pending: PendingExpertFileProof,
): Promise<ExpertProofItem> {
  const proofRef = doc(collection(db, 'connectExperts', expertUid, 'proofs'));
  const mediaId = proofRef.id;
  const { prepared, type } = pending;
  const cleanTitle =
    pending.title.trim().slice(0, CONNECT_PROOF_TITLE_MAX_LEN) ||
    prepared.fileName.replace(/\.[^/.]+$/, '').slice(0, CONNECT_PROOF_TITLE_MAX_LEN);

  const batch = writeBatch(db);
  batch.set(proofRef, {
    ownerUid: expertUid,
    mimeType: prepared.mimeType,
    chunkCount: prepared.chunks.length,
    totalBytes: prepared.totalBytes,
    createdAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'connectExperts', expertUid, 'proofs', mediaId, 'chunks', '0'),
    {
      index: 0,
      data: prepared.chunks[0],
    },
  );
  await batch.commit();

  for (let i = 1; i < prepared.chunks.length; i += 1) {
    await setDoc(
      doc(db, 'connectExperts', expertUid, 'proofs', mediaId, 'chunks', String(i)),
      {
        index: i,
        data: prepared.chunks[i],
      },
    );
  }

  return {
    id: mediaId,
    type,
    title: cleanTitle.length >= 2 ? cleanTitle : 'Skill proof',
    mediaId,
    mimeType: prepared.mimeType,
    fileName: prepared.fileName.slice(0, 140),
    sizeBytes: prepared.totalBytes,
    chunkCount: prepared.chunks.length,
  };
}

export async function upsertExpertProfile(
  profile: UserProfile,
  existing: ConnectExpert | null,
  input: ExpertProfileInput,
): Promise<void> {
  const headline = input.headline.trim().slice(0, CONNECT_HEADLINE_MAX_LEN);
  const bio = input.bio.trim().slice(0, CONNECT_BIO_MAX_LEN);
  const city = input.city.trim().replace(/\s+/g, ' ').slice(0, CONNECT_CITY_MAX_LEN);
  const skills = parseConnectSkills(input.rawSkills);
  const customCategory = input.customCategory
    ?.trim()
    .slice(0, CONNECT_CUSTOM_CATEGORY_MAX_LEN);
  const paymentNote = input.paymentNote?.trim().slice(0, CONNECT_PAYMENT_NOTE_MAX_LEN);
  const experienceYears = Math.max(0, Math.min(70, Math.round(input.experienceYears || 0)));
  const hourlyRate = Math.max(0, Math.min(CONNECT_MAX_HOURLY_RATE, Number(input.hourlyRate) || 0));

  const validKeptProofs: ExpertProofItem[] = [];
  for (const item of input.keptProofs) {
    const cleanTitle = item.title.trim().slice(0, CONNECT_PROOF_TITLE_MAX_LEN);
    if (cleanTitle.length < 2) continue;
    if (item.type === 'link') {
      const cleanUrl = item.url?.trim().slice(0, CONNECT_PROOF_URL_MAX_LEN) ?? '';
      if (!isSafeHttpUrl(cleanUrl)) continue;
      validKeptProofs.push({
        id: item.id,
        type: 'link',
        title: cleanTitle,
        url: cleanUrl,
      });
    } else if (item.mediaId && item.mimeType && item.fileName && item.sizeBytes && item.chunkCount) {
      validKeptProofs.push({
        id: item.id,
        type: item.type,
        title: cleanTitle,
        mediaId: item.mediaId,
        mimeType: item.mimeType,
        fileName: item.fileName,
        sizeBytes: item.sizeBytes,
        chunkCount: item.chunkCount,
      });
    }
  }

  const totalProofs = validKeptProofs.length + input.pendingFileProofs.length;

  if (headline.length < 2) {
    throw new Error('Enter a short headline (e.g. Hotel & Restaurant Consultant).');
  }
  if (input.category === 'other' && !customCategory) {
    throw new Error('Enter your custom category.');
  }
  if (skills.length === 0) {
    throw new Error('Add at least one skill (comma-separated).');
  }
  if (city.length < 2) {
    throw new Error('Enter your city or location (e.g. Salem).');
  }
  if (totalProofs < 1) {
    throw new Error('Add at least 1 proof of your skills (certificate PDF, photo, or link).');
  }
  if (totalProofs > CONNECT_MAX_PROOFS) {
    throw new Error(`You can add up to ${CONNECT_MAX_PROOFS} proofs.`);
  }

  const ref = doc(db, 'connectExperts', profile.uid);
  const path = `connectExperts/${profile.uid}`;

  try {
    const uploadedProofs: ExpertProofItem[] = [];
    for (let i = 0; i < input.pendingFileProofs.length; i += 1) {
      input.onProgress?.(
        `Uploading proof ${i + 1} of ${input.pendingFileProofs.length}...`,
      );
      const uploaded = await uploadExpertProofMedia(
        profile.uid,
        input.pendingFileProofs[i],
      );
      uploadedProofs.push(uploaded);
    }

    const finalProofs = [...validKeptProofs, ...uploadedProofs].slice(
      0,
      CONNECT_MAX_PROOFS,
    );

    const payload: Record<string, unknown> = {
      uid: profile.uid,
      displayName: profile.displayName.slice(0, DISPLAY_NAME_MAX_LEN),
      headline,
      bio,
      category: input.category,
      skills,
      proofs: finalProofs,
      city,
      experienceYears,
      hourlyRate,
      currency: input.currency,
      updatedAt: serverTimestamp(),
    };

    if (profile.uniqueId && isValidUniqueId(profile.uniqueId)) {
      payload.uniqueId = profile.uniqueId;
    }
    if (input.category === 'other' && customCategory) {
      payload.customCategory = customCategory;
    }
    if (paymentNote) {
      payload.paymentNote = paymentNote;
    }

    input.onProgress?.('Saving expert profile...');
    if (existing) {
      await setDoc(ref, {
        ...payload,
        sessionCount: existing.sessionCount,
        createdAt: existing.createdAt,
      });
    } else {
      await setDoc(ref, {
        ...payload,
        sessionCount: 0,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function observeExperts(
  onUpdate: (experts: ConnectExpert[]) => void,
): Unsubscribe {
  const q = query(collection(db, 'connectExperts'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({
          ...(d.data() as ConnectExpert),
          uid: d.id,
        }))
        .sort((a, b) => {
          const ta = a.updatedAt?.toMillis() ?? 0;
          const tb = b.updatedAt?.toMillis() ?? 0;
          return tb - ta;
        });
      onUpdate(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'connectExperts');
    },
  );
}

export interface PendingCourseLesson {
  title: string;
  mediaType: 'pdf' | 'video';
  prepared: PreparedMedia;
}

export interface CreateCourseInput {
  title: string;
  description: string;
  category: ConnectCategory;
  customCategory?: string;
  city?: string;
  price: number;
  currency: ConnectCurrency;
  pendingLessons: PendingCourseLesson[];
  onProgress?: (text: string) => void;
}

const courseMediaUrlCache = new Map<string, string>();
const courseMediaInflight = new Map<string, Promise<string>>();

export function getCachedCourseMediaUrl(
  courseId: string,
  mediaId: string,
): string | undefined {
  return courseMediaUrlCache.get(`${courseId}/${mediaId}`);
}

export async function fetchCourseLessonBlobUrl(
  courseId: string,
  mediaId: string,
  fallbackMime: string,
): Promise<string> {
  const key = `${courseId}/${mediaId}`;
  const cached = courseMediaUrlCache.get(key);
  if (cached) return cached;

  const inflight = courseMediaInflight.get(key);
  if (inflight) return inflight;

  const task = (async () => {
    const chunksPath = `connectCourses/${courseId}/media/${mediaId}/chunks`;
    try {
      const snap = await getDocs(
        collection(db, 'connectCourses', courseId, 'media', mediaId, 'chunks'),
      );
      if (snap.empty) {
        throw new Error('Lesson file unavailable.');
      }
      const ordered = snap.docs
        .map((d) => d.data() as { index: number; data: string })
        .sort((a, b) => a.index - b.index);
      const fullBase64 = ordered.map((c) => c.data).join('');
      const url = base64ToBlobUrl(fullBase64, fallbackMime);
      courseMediaUrlCache.set(key, url);
      return url;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, chunksPath);
    } finally {
      courseMediaInflight.delete(key);
    }
  })();

  courseMediaInflight.set(key, task);
  return task;
}

async function uploadCourseLessonMedia(
  courseId: string,
  ownerUid: string,
  lesson: PendingCourseLesson,
): Promise<CourseLesson> {
  const mediaRef = doc(collection(db, 'connectCourses', courseId, 'media'));
  const mediaId = mediaRef.id;
  const { prepared, mediaType } = lesson;
  const cleanTitle = lesson.title.trim().slice(0, COURSE_LESSON_TITLE_MAX_LEN) || prepared.fileName;

  const batch = writeBatch(db);
  batch.set(mediaRef, {
    ownerUid,
    mimeType: prepared.mimeType,
    chunkCount: prepared.chunks.length,
    totalBytes: prepared.totalBytes,
    createdAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'connectCourses', courseId, 'media', mediaId, 'chunks', '0'),
    {
      index: 0,
      data: prepared.chunks[0],
    },
  );
  await batch.commit();

  for (let i = 1; i < prepared.chunks.length; i += 1) {
    await setDoc(
      doc(db, 'connectCourses', courseId, 'media', mediaId, 'chunks', String(i)),
      {
        index: i,
        data: prepared.chunks[i],
      },
    );
  }

  const meta: CourseLesson = {
    id: mediaId,
    title: cleanTitle,
    mediaType,
    mimeType: prepared.mimeType,
    fileName: prepared.fileName,
    sizeBytes: prepared.totalBytes,
    chunkCount: prepared.chunks.length,
  };
  if (
    mediaType === 'video' &&
    typeof prepared.durationSec === 'number' &&
    prepared.durationSec > 0
  ) {
    meta.durationSec = Math.round(prepared.durationSec * 10) / 10;
  }
  return meta;
}

export async function createCourse(
  creator: UserProfile,
  input: CreateCourseInput,
): Promise<string> {
  const title = input.title.trim().slice(0, COURSE_TITLE_MAX_LEN);
  const description = input.description.trim().slice(0, COURSE_DESC_MAX_LEN);
  const customCategory = input.customCategory
    ?.trim()
    .slice(0, CONNECT_CUSTOM_CATEGORY_MAX_LEN);
  const city = input.city?.trim().replace(/\s+/g, ' ').slice(0, CONNECT_CITY_MAX_LEN);
  const price = Math.max(0, Math.min(COURSE_MAX_PRICE, Number(input.price) || 0));

  if (title.length < 2) {
    throw new Error('Course title is required.');
  }
  if (input.category === 'other' && !customCategory) {
    throw new Error('Enter your custom category.');
  }
  if (input.pendingLessons.length > COURSE_MAX_LESSONS) {
    throw new Error(`Maximum ${COURSE_MAX_LESSONS} lessons per course.`);
  }

  const courseRef = doc(collection(db, 'connectCourses'));
  const path = `connectCourses/${courseRef.id}`;

  const payload: Record<string, unknown> = {
    creatorUid: creator.uid,
    creatorName: creator.displayName.slice(0, DISPLAY_NAME_MAX_LEN),
    title,
    description,
    category: input.category,
    price,
    currency: input.currency,
    lessons: [],
    enrolledCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (creator.uniqueId && isValidUniqueId(creator.uniqueId)) {
    payload.creatorUniqueId = creator.uniqueId;
  }
  if (input.category === 'other' && customCategory) {
    payload.customCategory = customCategory;
  }
  if (city) {
    payload.city = city;
  }

  try {
    input.onProgress?.('Creating course...');
    await setDoc(courseRef, payload);

    const uploadedLessons: CourseLesson[] = [];
    for (let i = 0; i < input.pendingLessons.length; i += 1) {
      const pending = input.pendingLessons[i];
      input.onProgress?.(
        `Uploading lesson ${i + 1} of ${input.pendingLessons.length}...`,
      );
      const uploaded = await uploadCourseLessonMedia(
        courseRef.id,
        creator.uid,
        pending,
      );
      uploadedLessons.push(uploaded);
    }

    if (uploadedLessons.length > 0) {
      await updateDoc(courseRef, {
        lessons: uploadedLessons,
        updatedAt: serverTimestamp(),
      });
    }

    return courseRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function addLessonToCourse(
  course: ConnectCourse,
  ownerUid: string,
  lesson: PendingCourseLesson,
): Promise<CourseLesson> {
  if (course.creatorUid !== ownerUid) {
    throw new Error('Only the course creator can add lessons.');
  }
  if (course.lessons.length >= COURSE_MAX_LESSONS) {
    throw new Error(`Maximum ${COURSE_MAX_LESSONS} lessons allowed per course.`);
  }
  const path = `connectCourses/${course.id}`;
  try {
    const uploaded = await uploadCourseLessonMedia(course.id, ownerUid, lesson);
    await updateDoc(doc(db, 'connectCourses', course.id), {
      lessons: [...course.lessons, uploaded],
      updatedAt: serverTimestamp(),
    });
    return uploaded;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function observeCourses(
  onUpdate: (courses: ConnectCourse[]) => void,
): Unsubscribe {
  const q = query(collection(db, 'connectCourses'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ConnectCourse, 'id'>),
        }))
        .sort((a, b) => {
          const ta = a.updatedAt?.toMillis() ?? 0;
          const tb = b.updatedAt?.toMillis() ?? 0;
          return tb - ta;
        });
      onUpdate(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'connectCourses');
    },
  );
}

export function observeMyEnrolledCourseIds(
  uid: string,
  onUpdate: (ids: Set<string>) => void,
): Unsubscribe {
  const q = query(collection(db, 'users', uid, 'enrolledCourses'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(new Set(snap.docs.map((d) => d.id)));
    },
    (error) => {
      handleFirestoreError(
        error,
        OperationType.LIST,
        `users/${uid}/enrolledCourses`,
      );
    },
  );
}

export async function enrollInCourse(
  course: ConnectCourse,
  buyer: UserProfile,
): Promise<void> {
  if (course.creatorUid === buyer.uid) {
    return;
  }
  const path = `connectCourses/${course.id}/enrollments/${buyer.uid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'connectCourses', course.id), {
      enrolledCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    batch.set(
      doc(db, 'connectCourses', course.id, 'enrollments', buyer.uid),
      {
        uid: buyer.uid,
        displayName: buyer.displayName.slice(0, DISPLAY_NAME_MAX_LEN),
        courseId: course.id,
        pricePaid: course.price,
        currency: course.currency,
        paymentStatus: course.price === 0 ? 'free' : 'recorded',
        enrolledAt: serverTimestamp(),
      },
    );
    batch.set(doc(db, 'users', buyer.uid, 'enrolledCourses', course.id), {
      targetId: course.id,
      joinedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export interface CreateBookingInput {
  expert: ConnectExpert;
  topic: string;
  bookingDate: string;
  startTime: string;
}

export async function createConnectBooking(
  client: UserProfile,
  input: CreateBookingInput,
): Promise<string> {
  const { expert } = input;
  if (expert.uid === client.uid) {
    throw new Error('You cannot book a session with yourself.');
  }
  const topic = input.topic.trim().slice(0, BOOKING_TOPIC_MAX_LEN);
  if (topic.length < 3) {
    throw new Error('Describe what you want help with (at least 3 characters).');
  }
  if (!BOOKING_DATE_REGEX.test(input.bookingDate)) {
    throw new Error('Choose a valid session date.');
  }
  if (!BOOKING_TIME_REGEX.test(input.startTime)) {
    throw new Error('Choose a valid start time.');
  }

  const bookingRef = doc(collection(db, 'connectBookings'));
  const path = `connectBookings/${bookingRef.id}`;

  const payload: Record<string, unknown> = {
    expertUid: expert.uid,
    expertName: expert.displayName.slice(0, DISPLAY_NAME_MAX_LEN),
    clientUid: client.uid,
    clientName: client.displayName.slice(0, DISPLAY_NAME_MAX_LEN),
    category: expert.category,
    city: expert.city,
    topic,
    bookingDate: input.bookingDate,
    startTime: input.startTime,
    durationMinutes: 60,
    hourlyRate: expert.hourlyRate,
    currency: expert.currency,
    paymentStatus: expert.hourlyRate === 0 ? 'free' : 'pending_payment',
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (expert.uniqueId && isValidUniqueId(expert.uniqueId)) {
    payload.expertUniqueId = expert.uniqueId;
  }
  if (client.uniqueId && isValidUniqueId(client.uniqueId)) {
    payload.clientUniqueId = client.uniqueId;
  }

  try {
    await setDoc(bookingRef, payload);
    return bookingRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateBookingStatus(
  bookingId: string,
  status: ConnectBookingStatus,
): Promise<void> {
  const path = `connectBookings/${bookingId}`;
  try {
    await updateDoc(doc(db, 'connectBookings', bookingId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function observeBookingsAsClient(
  uid: string,
  onUpdate: (items: ConnectBooking[]) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'connectBookings'),
    where('clientUid', '==', uid),
    limit(100),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ConnectBooking, 'id'>),
        }))
        .sort((a, b) => {
          const ta = a.createdAt?.toMillis() ?? 0;
          const tb = b.createdAt?.toMillis() ?? 0;
          return tb - ta;
        });
      onUpdate(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'connectBookings');
    },
  );
}

export function observeBookingsAsExpert(
  uid: string,
  onUpdate: (items: ConnectBooking[]) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'connectBookings'),
    where('expertUid', '==', uid),
    limit(100),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ConnectBooking, 'id'>),
        }))
        .sort((a, b) => {
          const ta = a.createdAt?.toMillis() ?? 0;
          const tb = b.createdAt?.toMillis() ?? 0;
          return tb - ta;
        });
      onUpdate(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'connectBookings');
    },
  );
}
