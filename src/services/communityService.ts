import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  increment,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { Community, CommunityCategory, UserProfile } from '../types/chat';
import { base64ToBlobUrl, type PreparedMedia } from '../utils/media';
import {
  COMMUNITY_DESC_MAX_LEN,
  COMMUNITY_LOCATION_MAX_LEN,
  COMMUNITY_NAME_MAX_LEN,
  EVENT_DATE_REGEX,
  OFFER_CODE_MAX_LEN,
  OFFER_TITLE_MAX_LEN,
  parseKeywordsInput,
} from '../utils/social';
import {
  DISPLAY_NAME_MAX_LEN,
  isValidUniqueId,
  MESSAGE_MAX_LEN,
} from '../utils/userId';

const communityMediaUrlCache = new Map<string, string>();
const communityMediaInflight = new Map<string, Promise<string>>();

export function getCachedCommunityMediaUrl(
  communityId: string,
  mediaId: string,
): string | undefined {
  return communityMediaUrlCache.get(`${communityId}/${mediaId}`);
}

export async function fetchCommunityMediaBlobUrl(
  communityId: string,
  mediaId: string,
  fallbackMime: string,
): Promise<string> {
  const key = `${communityId}/${mediaId}`;
  const cached = communityMediaUrlCache.get(key);
  if (cached) return cached;

  const inflight = communityMediaInflight.get(key);
  if (inflight) return inflight;

  const task = (async () => {
    const chunksPath = `communities/${communityId}/media/${mediaId}/chunks`;
    try {
      const snap = await getDocs(
        collection(db, 'communities', communityId, 'media', mediaId, 'chunks'),
      );
      if (snap.empty) {
        throw new Error('Photo unavailable.');
      }
      const ordered = snap.docs
        .map((d) => d.data() as { index: number; data: string })
        .sort((a, b) => a.index - b.index);
      const fullBase64 = ordered.map((c) => c.data).join('');
      const url = base64ToBlobUrl(fullBase64, fallbackMime);
      communityMediaUrlCache.set(key, url);
      return url;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, chunksPath);
    } finally {
      communityMediaInflight.delete(key);
    }
  })();

  communityMediaInflight.set(key, task);
  return task;
}

async function uploadCommunityPhoto(
  communityId: string,
  ownerUid: string,
  prepared: PreparedMedia,
): Promise<string> {
  const mediaRef = doc(collection(db, 'communities', communityId, 'media'));
  const mediaId = mediaRef.id;
  const metaPath = `communities/${communityId}/media/${mediaId}`;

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
      doc(db, 'communities', communityId, 'media', mediaId, 'chunks', '0'),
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
          'communities',
          communityId,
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
    communityMediaUrlCache.set(`${communityId}/${mediaId}`, url);
    return mediaId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, metaPath);
  }
}

export interface CreateCommunityInput {
  name: string;
  description: string;
  location: string;
  category: CommunityCategory;
  rawKeywords: string;
}

export async function createCommunity(
  creator: UserProfile,
  input: CreateCommunityInput,
): Promise<string> {
  const cleanName = input.name.trim().slice(0, COMMUNITY_NAME_MAX_LEN);
  const cleanDesc = input.description.trim().slice(0, COMMUNITY_DESC_MAX_LEN);
  const cleanLoc = input.location.trim().slice(0, COMMUNITY_LOCATION_MAX_LEN);
  if (!cleanName) {
    throw new Error('Community name is required.');
  }

  const keywords = parseKeywordsInput(input.rawKeywords, [
    cleanName,
    cleanLoc,
    input.category,
  ]);

  const commRef = doc(collection(db, 'communities'));
  const path = `communities/${commRef.id}`;

  try {
    const batch = writeBatch(db);
    batch.set(commRef, {
      name: cleanName,
      description: cleanDesc,
      location: cleanLoc,
      category: input.category,
      keywords,
      isPublic: true,
      creatorUid: creator.uid,
      creatorName: creator.displayName.slice(0, DISPLAY_NAME_MAX_LEN),
      memberCount: 1,
      lastPostText: '',
      lastPostAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const memberPayload: Record<string, unknown> = {
      uid: creator.uid,
      displayName: creator.displayName.slice(0, DISPLAY_NAME_MAX_LEN),
      role: 'admin',
      joinedAt: serverTimestamp(),
    };
    if (creator.uniqueId && isValidUniqueId(creator.uniqueId)) {
      memberPayload.uniqueId = creator.uniqueId;
    }
    batch.set(doc(db, 'communities', commRef.id, 'members', creator.uid), memberPayload);
    batch.set(doc(db, 'users', creator.uid, 'joinedCommunities', commRef.id), {
      targetId: commRef.id,
      joinedAt: serverTimestamp(),
    });

    await batch.commit();
    return commRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function joinCommunity(
  community: Community,
  user: UserProfile,
): Promise<void> {
  const path = `communities/${community.id}/members/${user.uid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'communities', community.id), {
      memberCount: increment(1),
    });
    const memberPayload: Record<string, unknown> = {
      uid: user.uid,
      displayName: user.displayName.slice(0, DISPLAY_NAME_MAX_LEN),
      role: 'member',
      joinedAt: serverTimestamp(),
    };
    if (user.uniqueId && isValidUniqueId(user.uniqueId)) {
      memberPayload.uniqueId = user.uniqueId;
    }
    batch.set(doc(db, 'communities', community.id, 'members', user.uid), memberPayload);
    batch.set(doc(db, 'users', user.uid, 'joinedCommunities', community.id), {
      targetId: community.id,
      joinedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function leaveCommunity(
  community: Community,
  userUid: string,
): Promise<void> {
  if (community.creatorUid === userUid) {
    throw new Error('Channel creators cannot leave their own community.');
  }
  const path = `communities/${community.id}/members/${userUid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'communities', community.id), {
      memberCount: increment(-1),
    });
    batch.delete(doc(db, 'communities', community.id, 'members', userUid));
    batch.delete(doc(db, 'users', userUid, 'joinedCommunities', community.id));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function subscribeToChannelById(
  channelId: string,
  user: UserProfile,
): Promise<void> {
  const path = `communities/${channelId}/members/${user.uid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'communities', channelId), {
      memberCount: increment(1),
    });
    const memberPayload: Record<string, unknown> = {
      uid: user.uid,
      displayName: user.displayName.slice(0, DISPLAY_NAME_MAX_LEN),
      role: 'member',
      joinedAt: serverTimestamp(),
    };
    if (user.uniqueId && isValidUniqueId(user.uniqueId)) {
      memberPayload.uniqueId = user.uniqueId;
    }
    batch.set(
      doc(db, 'communities', channelId, 'members', user.uid),
      memberPayload,
    );
    batch.set(doc(db, 'users', user.uid, 'joinedCommunities', channelId), {
      targetId: channelId,
      joinedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function unsubscribeFromChannelById(
  channelId: string,
  creatorUid: string,
  userUid: string,
): Promise<void> {
  if (creatorUid === userUid) {
    throw new Error('Channel creators cannot unsubscribe from their own channel.');
  }
  const path = `communities/${channelId}/members/${userUid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'communities', channelId), {
      memberCount: increment(-1),
    });
    batch.delete(doc(db, 'communities', channelId, 'members', userUid));
    batch.delete(doc(db, 'users', userUid, 'joinedCommunities', channelId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface PublishCommunityPostOptions {
  postType?: 'update' | 'offer';
  offerTitle?: string;
  offerCode?: string;
  offerExpiry?: string;
  photo?: PreparedMedia;
}

export async function publishCommunityPost(
  communityId: string,
  author: UserProfile,
  rawText: string,
  options?: PublishCommunityPostOptions,
): Promise<void> {
  const postType = options?.postType ?? 'update';
  const offerTitle =
    postType === 'offer'
      ? options?.offerTitle?.trim().slice(0, OFFER_TITLE_MAX_LEN)
      : undefined;
  const offerCode =
    postType === 'offer'
      ? options?.offerCode?.trim().toUpperCase().slice(0, OFFER_CODE_MAX_LEN)
      : undefined;
  const rawExpiry = postType === 'offer' ? (options?.offerExpiry?.trim() ?? '') : '';
  const offerExpiry =
    rawExpiry && EVENT_DATE_REGEX.test(rawExpiry) ? rawExpiry : undefined;

  if (postType === 'offer' && !offerTitle) {
    throw new Error('Enter a title for your offer.');
  }

  let text = rawText.trim().slice(0, MESSAGE_MAX_LEN);
  if (!text) {
    if (offerTitle) {
      text = offerTitle;
    } else if (options?.photo) {
      text = 'Shared a photo update';
    } else {
      return;
    }
  }

  let photoMediaId: string | undefined;
  if (options?.photo) {
    photoMediaId = await uploadCommunityPhoto(
      communityId,
      author.uid,
      options.photo,
    );
  }

  const previewText =
    postType === 'offer' && offerTitle
      ? `Offer: ${offerTitle}`
      : options?.photo && !rawText.trim()
        ? 'Photo update'
        : text;

  const postPayload: Record<string, unknown> = {
    authorUid: author.uid,
    authorName: author.displayName.slice(0, DISPLAY_NAME_MAX_LEN),
    text,
    postType,
    createdAt: serverTimestamp(),
  };

  if (offerTitle) postPayload.offerTitle = offerTitle;
  if (offerCode) postPayload.offerCode = offerCode;
  if (offerExpiry) postPayload.offerExpiry = offerExpiry;
  if (photoMediaId && options?.photo) {
    postPayload.photoMediaId = photoMediaId;
    postPayload.photoMimeType = options.photo.mimeType;
    postPayload.photoFileName = options.photo.fileName;
    if (options.photo.width) postPayload.photoWidth = options.photo.width;
    if (options.photo.height) postPayload.photoHeight = options.photo.height;
  }

  const commRef = doc(db, 'communities', communityId);
  const postRef = doc(collection(db, 'communities', communityId, 'posts'));
  const path = `communities/${communityId}/posts/${postRef.id}`;

  try {
    const batch = writeBatch(db);
    batch.update(commRef, {
      lastPostText: previewText.slice(0, 1000),
      lastPostAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(postRef, postPayload);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCommunityPost(
  communityId: string,
  postId: string,
): Promise<void> {
  const path = `communities/${communityId}/posts/${postId}`;
  try {
    await deleteDoc(doc(db, 'communities', communityId, 'posts', postId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
