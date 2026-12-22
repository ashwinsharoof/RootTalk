import {
  collection,
  doc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  BusinessCategory,
  BusinessMediaItem,
  BusinessReview,
  LocalBusiness,
  UserProfile,
} from '../types/chat';
import {
  calculateDistanceMeters,
  REVIEW_CHECKIN_MAX_DISTANCE_METERS,
} from '../utils/geo';
import { base64ToBlobUrl, type PreparedMedia } from '../utils/media';
import {
  BUSINESS_ADDRESS_MAX_LEN,
  BUSINESS_CUSTOM_CATEGORY_MAX_LEN,
  BUSINESS_DESC_MAX_LEN,
  BUSINESS_HOURS_MAX_LEN,
  BUSINESS_MAX_MEDIA_ITEMS,
  BUSINESS_NAME_MAX_LEN,
  BUSINESS_PHONE_MAX_LEN,
  COMMUNITY_DESC_MAX_LEN,
  COMMUNITY_LOCATION_MAX_LEN,
  COMMUNITY_NAME_MAX_LEN,
  mapBusinessToCommunityCategory,
  normalizeAndValidateEmail,
  normalizeAndValidateWebsite,
  parseKeywordsInput,
  REVIEW_COMMENT_MAX_LEN,
} from '../utils/social';
import { DISPLAY_NAME_MAX_LEN, isValidUniqueId } from '../utils/userId';

export interface BusinessPendingMedia {
  mediaType: 'photo' | 'video';
  prepared: PreparedMedia;
}

export interface CreateLocalBusinessInput {
  name: string;
  category: BusinessCategory;
  customCategory?: string;
  description: string;
  address: string;
  hours?: string;
  contactPhone: string;
  website?: string;
  contactEmail?: string;
  mediaFiles?: BusinessPendingMedia[];
  rawKeywords: string;
  lat: number;
  lng: number;
}

const businessMediaUrlCache = new Map<string, string>();
const businessMediaInflight = new Map<string, Promise<string>>();

export function getCachedBusinessMediaUrl(
  businessId: string,
  mediaId: string,
): string | undefined {
  return businessMediaUrlCache.get(`${businessId}/${mediaId}`);
}

export async function fetchBusinessMediaBlobUrl(
  businessId: string,
  mediaId: string,
  fallbackMime: string,
): Promise<string> {
  const key = `${businessId}/${mediaId}`;
  const cached = businessMediaUrlCache.get(key);
  if (cached) return cached;

  const inflight = businessMediaInflight.get(key);
  if (inflight) return inflight;

  const task = (async () => {
    const chunksPath = `localBusinesses/${businessId}/media/${mediaId}/chunks`;
    try {
      const snap = await getDocs(
        collection(db, 'localBusinesses', businessId, 'media', mediaId, 'chunks'),
      );
      if (snap.empty) {
        throw new Error('Media unavailable.');
      }
      const ordered = snap.docs
        .map((d) => d.data() as { index: number; data: string })
        .sort((a, b) => a.index - b.index);
      const fullBase64 = ordered.map((c) => c.data).join('');
      const url = base64ToBlobUrl(fullBase64, fallbackMime);
      businessMediaUrlCache.set(key, url);
      return url;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, chunksPath);
    } finally {
      businessMediaInflight.delete(key);
    }
  })();

  businessMediaInflight.set(key, task);
  return task;
}

async function uploadSingleBusinessMedia(
  businessId: string,
  ownerUid: string,
  item: BusinessPendingMedia,
): Promise<BusinessMediaItem> {
  const mediaRef = doc(collection(db, 'localBusinesses', businessId, 'media'));
  const mediaId = mediaRef.id;
  const { prepared, mediaType } = item;
  const metaPath = `localBusinesses/${businessId}/media/${mediaId}`;

  try {
    const batch = writeBatch(db);
    batch.set(mediaRef, {
      ownerUid,
      mimeType: prepared.mimeType,
      chunkCount: prepared.chunks.length,
      totalBytes: prepared.totalBytes,
      createdAt: serverTimestamp(),
    });
    batch.set(
      doc(db, 'localBusinesses', businessId, 'media', mediaId, 'chunks', '0'),
      {
        index: 0,
        data: prepared.chunks[0],
      },
    );
    await batch.commit();

    for (let i = 1; i < prepared.chunks.length; i += 1) {
      await setDoc(
        doc(
          db,
          'localBusinesses',
          businessId,
          'media',
          mediaId,
          'chunks',
          String(i),
        ),
        {
          index: i,
          data: prepared.chunks[i],
        },
      );
    }

    const url = URL.createObjectURL(prepared.blob);
    businessMediaUrlCache.set(`${businessId}/${mediaId}`, url);

    const meta: BusinessMediaItem = {
      id: mediaId,
      mediaType,
      mimeType: prepared.mimeType,
      fileName: prepared.fileName,
      sizeBytes: prepared.totalBytes,
      chunkCount: prepared.chunks.length,
    };
    if (prepared.width) meta.width = prepared.width;
    if (prepared.height) meta.height = prepared.height;
    if (prepared.durationSec) meta.durationSec = prepared.durationSec;
    return meta;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, metaPath);
  }
}

export interface SubmitVerifiedReviewInput {
  rating: number;
  comment: string;
  reviewerLat: number;
  reviewerLng: number;
}

export function observeLocalBusinesses(
  onList: (businesses: LocalBusiness[]) => void,
): Unsubscribe {
  const q = query(collection(db, 'localBusinesses'), limit(150));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<LocalBusiness, 'id'>),
        }))
        .sort((a, b) => {
          const tb = b.createdAt?.toMillis() ?? 0;
          const ta = a.createdAt?.toMillis() ?? 0;
          return tb - ta;
        });
      onList(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'localBusinesses');
    },
  );
}

export function observeBusinessReviews(
  businessId: string,
  onList: (reviews: BusinessReview[]) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'localBusinesses', businessId, 'reviews'),
    orderBy('createdAt', 'desc'),
    limit(80),
  );
  return onSnapshot(
    q,
    (snap) => {
      onList(
        snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<BusinessReview, 'id'>),
        })),
      );
    },
    (error) => {
      handleFirestoreError(
        error,
        OperationType.LIST,
        `localBusinesses/${businessId}/reviews`,
      );
    },
  );
}

export async function createLocalBusiness(
  owner: UserProfile,
  input: CreateLocalBusinessInput,
  onMediaProgress?: (completed: number, total: number) => void,
): Promise<string> {
  const name = input.name.trim().slice(0, BUSINESS_NAME_MAX_LEN);
  const address = input.address.trim().slice(0, BUSINESS_ADDRESS_MAX_LEN);
  const description = input.description.trim().slice(0, BUSINESS_DESC_MAX_LEN);
  const hours = input.hours?.trim().slice(0, BUSINESS_HOURS_MAX_LEN);
  const contactPhone = input.contactPhone.trim().slice(0, BUSINESS_PHONE_MAX_LEN);
  const customCategory =
    input.category === 'other'
      ? input.customCategory?.trim().slice(0, BUSINESS_CUSTOM_CATEGORY_MAX_LEN)
      : undefined;

  if (!name) throw new Error('Business name is required.');
  if (!address) throw new Error('Business address is required.');
  if (contactPhone.length < 5) {
    throw new Error('A valid business phone number is required.');
  }
  if (input.category === 'other' && !customCategory) {
    throw new Error('Please enter your custom business category.');
  }

  const website = normalizeAndValidateWebsite(input.website);
  const contactEmail = normalizeAndValidateEmail(input.contactEmail);
  const mediaFiles = (input.mediaFiles ?? []).slice(0, BUSINESS_MAX_MEDIA_ITEMS);

  const lat = Number(input.lat);
  const lng = Number(input.lng);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    throw new Error('Please pin a valid latitude on the map.');
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw new Error('Please pin a valid longitude on the map.');
  }

  const keywords = parseKeywordsInput(input.rawKeywords, [
    name,
    address,
    customCategory || input.category,
  ]);

  const bizRef = doc(collection(db, 'localBusinesses'));
  const channelRef = doc(db, 'communities', bizRef.id);
  const ownerDisplayName = owner.displayName.slice(0, DISPLAY_NAME_MAX_LEN);
  const payload: Record<string, unknown> = {
    name,
    category: input.category,
    description,
    address,
    contactPhone,
    keywords,
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
    ownerUid: owner.uid,
    ownerName: ownerDisplayName,
    channelId: bizRef.id,
    ratingSum: 0,
    reviewCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (customCategory) payload.customCategory = customCategory;
  if (hours) payload.hours = hours;
  if (website) payload.website = website;
  if (contactEmail) payload.contactEmail = contactEmail;
  if (isValidUniqueId(owner.uniqueId)) payload.ownerUniqueId = owner.uniqueId;

  const channelPayload: Record<string, unknown> = {
    name: name.slice(0, COMMUNITY_NAME_MAX_LEN),
    description: (
      description || `Official updates, photos, and offers from ${name}.`
    ).slice(0, COMMUNITY_DESC_MAX_LEN),
    location: address.slice(0, COMMUNITY_LOCATION_MAX_LEN),
    category: mapBusinessToCommunityCategory(input.category),
    channelType: 'business',
    businessId: bizRef.id,
    keywords,
    isPublic: true,
    creatorUid: owner.uid,
    creatorName: ownerDisplayName,
    memberCount: 1,
    lastPostText: '',
    lastPostAt: serverTimestamp(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const memberPayload: Record<string, unknown> = {
    uid: owner.uid,
    displayName: ownerDisplayName,
    role: 'admin',
    joinedAt: serverTimestamp(),
  };
  if (owner.uniqueId && isValidUniqueId(owner.uniqueId)) {
    memberPayload.uniqueId = owner.uniqueId;
  }

  try {
    const batch = writeBatch(db);
    batch.set(bizRef, payload);
    batch.set(channelRef, channelPayload);
    batch.set(
      doc(db, 'communities', bizRef.id, 'members', owner.uid),
      memberPayload,
    );
    batch.set(doc(db, 'users', owner.uid, 'joinedCommunities', bizRef.id), {
      targetId: bizRef.id,
      joinedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `localBusinesses/${bizRef.id}`,
    );
  }

  if (mediaFiles.length > 0) {
    const uploaded: BusinessMediaItem[] = [];
    for (let i = 0; i < mediaFiles.length; i += 1) {
      onMediaProgress?.(i, mediaFiles.length);
      const itemMeta = await uploadSingleBusinessMedia(
        bizRef.id,
        owner.uid,
        mediaFiles[i],
      );
      uploaded.push(itemMeta);
      onMediaProgress?.(i + 1, mediaFiles.length);
    }
    try {
      await updateDoc(bizRef, {
        mediaItems: uploaded,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `localBusinesses/${bizRef.id}`,
      );
    }
  }

  return bizRef.id;
}

export async function ensureBusinessChannel(
  business: LocalBusiness,
  owner: UserProfile,
): Promise<string> {
  if (business.channelId) return business.channelId;
  if (business.ownerUid !== owner.uid) {
    throw new Error('Only the business owner can activate this channel.');
  }

  const channelId = business.id;
  const ownerDisplayName = owner.displayName.slice(0, DISPLAY_NAME_MAX_LEN);
  const memberPayload: Record<string, unknown> = {
    uid: owner.uid,
    displayName: ownerDisplayName,
    role: 'admin',
    joinedAt: serverTimestamp(),
  };
  if (owner.uniqueId && isValidUniqueId(owner.uniqueId)) {
    memberPayload.uniqueId = owner.uniqueId;
  }

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'communities', channelId), {
      name: business.name.slice(0, COMMUNITY_NAME_MAX_LEN),
      description: (
        business.description ||
        `Official updates, photos, and offers from ${business.name}.`
      ).slice(0, COMMUNITY_DESC_MAX_LEN),
      location: business.address.slice(0, COMMUNITY_LOCATION_MAX_LEN),
      category: mapBusinessToCommunityCategory(business.category),
      channelType: 'business',
      businessId: business.id,
      keywords: business.keywords.slice(0, 8),
      isPublic: true,
      creatorUid: owner.uid,
      creatorName: ownerDisplayName,
      memberCount: 1,
      lastPostText: '',
      lastPostAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(
      doc(db, 'communities', channelId, 'members', owner.uid),
      memberPayload,
    );
    batch.set(doc(db, 'users', owner.uid, 'joinedCommunities', channelId), {
      targetId: channelId,
      joinedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'localBusinesses', business.id), {
      channelId,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return channelId;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `communities/${channelId}`,
    );
  }
}

export async function submitVerifiedBusinessReview(
  business: LocalBusiness,
  reviewer: UserProfile,
  input: SubmitVerifiedReviewInput,
): Promise<void> {
  if (business.ownerUid === reviewer.uid) {
    throw new Error('You cannot review your own business listing.');
  }
  const rating = Math.round(input.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new Error('Choose a rating between 1 and 5 stars.');
  }
  const comment = input.comment.trim().slice(0, REVIEW_COMMENT_MAX_LEN);
  if (!comment) {
    throw new Error('Please write a short review before submitting.');
  }

  const reviewerLat = Number(input.reviewerLat);
  const reviewerLng = Number(input.reviewerLng);
  if (
    !Number.isFinite(reviewerLat) ||
    !Number.isFinite(reviewerLng) ||
    reviewerLat < -90 ||
    reviewerLat > 90 ||
    reviewerLng < -180 ||
    reviewerLng > 180
  ) {
    throw new Error('Invalid GPS coordinates.');
  }

  const distanceMeters = Math.round(
    calculateDistanceMeters(
      { lat: reviewerLat, lng: reviewerLng },
      { lat: business.lat, lng: business.lng },
    ),
  );

  if (distanceMeters > REVIEW_CHECKIN_MAX_DISTANCE_METERS) {
    throw new Error(
      `You must be within ${REVIEW_CHECKIN_MAX_DISTANCE_METERS} m of ${business.name} to post a review (currently ${distanceMeters} m away).`,
    );
  }

  const bizRef = doc(db, 'localBusinesses', business.id);
  const reviewRef = doc(
    db,
    'localBusinesses',
    business.id,
    'reviews',
    reviewer.uid,
  );

  const reviewPayload: Record<string, unknown> = {
    reviewerUid: reviewer.uid,
    reviewerName: reviewer.displayName.slice(0, DISPLAY_NAME_MAX_LEN),
    rating,
    comment,
    reviewerLat: Number(reviewerLat.toFixed(6)),
    reviewerLng: Number(reviewerLng.toFixed(6)),
    distanceMeters,
    verifiedOnSite: true,
    createdAt: serverTimestamp(),
  };

  if (isValidUniqueId(reviewer.uniqueId)) {
    reviewPayload.reviewerUniqueId = reviewer.uniqueId;
  }

  try {
    const batch = writeBatch(db);
    batch.set(reviewRef, reviewPayload);
    batch.update(bizRef, {
      ratingSum: increment(rating),
      reviewCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `localBusinesses/${business.id}/reviews/${reviewer.uid}`,
    );
  }
}

export async function deleteOwnBusinessReview(
  business: LocalBusiness,
  review: BusinessReview,
): Promise<void> {
  const bizRef = doc(db, 'localBusinesses', business.id);
  const reviewRef = doc(
    db,
    'localBusinesses',
    business.id,
    'reviews',
    review.reviewerUid,
  );
  try {
    const batch = writeBatch(db);
    batch.delete(reviewRef);
    batch.update(bizRef, {
      ratingSum: increment(-review.rating),
      reviewCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `localBusinesses/${business.id}/reviews/${review.reviewerUid}`,
    );
  }
}
