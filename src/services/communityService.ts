import {
  collection,
  deleteDoc,
  doc,
  increment,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { Community, CommunityCategory, UserProfile } from '../types/chat';
import {
  COMMUNITY_DESC_MAX_LEN,
  COMMUNITY_LOCATION_MAX_LEN,
  COMMUNITY_NAME_MAX_LEN,
  parseKeywordsInput,
} from '../utils/social';
import {
  DISPLAY_NAME_MAX_LEN,
  isValidUniqueId,
  MESSAGE_MAX_LEN,
} from '../utils/userId';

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

export async function publishCommunityPost(
  communityId: string,
  author: UserProfile,
  rawText: string,
): Promise<void> {
  const text = rawText.trim().slice(0, MESSAGE_MAX_LEN);
  if (!text) return;

  const commRef = doc(db, 'communities', communityId);
  const postRef = doc(collection(db, 'communities', communityId, 'posts'));
  const path = `communities/${communityId}/posts/${postRef.id}`;

  try {
    const batch = writeBatch(db);
    batch.update(commRef, {
      lastPostText: text.slice(0, 1000),
      lastPostAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(postRef, {
      authorUid: author.uid,
      authorName: author.displayName.slice(0, DISPLAY_NAME_MAX_LEN),
      text,
      createdAt: serverTimestamp(),
    });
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
