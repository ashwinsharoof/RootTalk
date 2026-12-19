import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { buildSortedParticipants } from './chatService';
import type { DirectChatPeer, UserProfile } from '../types/chat';
import {
  base64ToBlobUrl,
  type PreparedMedia,
} from '../utils/media';
import { getStickerById } from '../utils/stickers';
import { DISPLAY_NAME_MAX_LEN, MESSAGE_MAX_LEN } from '../utils/userId';

export type MediaScope = 'chats' | 'groups';

const blobUrlCache = new Map<string, string>();
const inflightFetches = new Map<string, Promise<string>>();

export function getCachedMediaUrl(cacheKey: string): string | undefined {
  return blobUrlCache.get(cacheKey);
}

export function primeMediaUrlCache(
  scope: MediaScope,
  parentId: string,
  mediaId: string,
  blob: Blob,
): string {
  const key = `${scope}/${parentId}/${mediaId}`;
  const existing = blobUrlCache.get(key);
  if (existing) return existing;
  const url = URL.createObjectURL(blob);
  blobUrlCache.set(key, url);
  return url;
}

export async function fetchMediaBlobUrl(
  scope: MediaScope,
  parentId: string,
  mediaId: string,
  fallbackMime: string,
): Promise<string> {
  const key = `${scope}/${parentId}/${mediaId}`;
  const cached = blobUrlCache.get(key);
  if (cached) return cached;

  const existingPromise = inflightFetches.get(key);
  if (existingPromise) return existingPromise;

  const task = (async () => {
    const chunksPath = `${scope}/${parentId}/media/${mediaId}/chunks`;
    try {
      const snap = await getDocs(collection(db, scope, parentId, 'media', mediaId, 'chunks'));
      if (snap.empty) {
        throw new Error('Media unavailable.');
      }
      const ordered = snap.docs
        .map((d) => d.data() as { index: number; data: string })
        .sort((a, b) => a.index - b.index);
      const fullBase64 = ordered.map((c) => c.data).join('');
      const url = base64ToBlobUrl(fullBase64, fallbackMime);
      blobUrlCache.set(key, url);
      return url;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, chunksPath);
    } finally {
      inflightFetches.delete(key);
    }
  })();

  inflightFetches.set(key, task);
  return task;
}

async function uploadMediaChunks(
  scope: MediaScope,
  parentId: string,
  ownerUid: string,
  prepared: PreparedMedia,
  onProgress?: (percent: number) => void,
): Promise<string> {
  const mediaRef = doc(collection(db, scope, parentId, 'media'));
  const mediaId = mediaRef.id;
  const metaPath = `${scope}/${parentId}/media/${mediaId}`;

  try {
    const firstChunkBatch = writeBatch(db);
    firstChunkBatch.set(mediaRef, {
      ownerUid,
      mimeType: prepared.mimeType,
      chunkCount: prepared.chunks.length,
      totalBytes: prepared.totalBytes,
      createdAt: serverTimestamp(),
    });
    firstChunkBatch.set(doc(db, scope, parentId, 'media', mediaId, 'chunks', '0'), {
      index: 0,
      data: prepared.chunks[0],
    });
    await firstChunkBatch.commit();
    onProgress?.(Math.round((1 / prepared.chunks.length) * 100));

    for (let i = 1; i < prepared.chunks.length; i += 1) {
      await setDoc(
        doc(db, scope, parentId, 'media', mediaId, 'chunks', String(i)),
        {
          index: i,
          data: prepared.chunks[i],
        },
      );
      onProgress?.(Math.round(((i + 1) / prepared.chunks.length) * 100));
    }

    primeMediaUrlCache(scope, parentId, mediaId, prepared.blob);
    return mediaId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, metaPath);
  }
}

function buildMediaMessageFields(
  mediaType: 'photo' | 'video' | 'document',
  mediaId: string,
  prepared: PreparedMedia,
): Record<string, unknown> {
  const fields: Record<string, unknown> = {
    messageType: mediaType,
    mediaId,
    mediaMimeType: prepared.mimeType,
    mediaFileName: prepared.fileName,
    mediaSizeBytes: prepared.totalBytes,
    mediaChunkCount: prepared.chunks.length,
  };
  if (prepared.width) fields.mediaWidth = prepared.width;
  if (prepared.height) fields.mediaHeight = prepared.height;
  if (prepared.durationSec) fields.mediaDurationSec = prepared.durationSec;
  if (prepared.posterDataUrl) fields.posterDataUrl = prepared.posterDataUrl;
  return fields;
}

export async function sendDirectMediaMessage(
  myProfile: UserProfile,
  peer: DirectChatPeer,
  mediaType: 'photo' | 'video' | 'document',
  prepared: PreparedMedia,
  caption: string,
  onProgress?: (percent: number) => void,
): Promise<void> {
  const meta = buildSortedParticipants(myProfile, peer);
  const chatRef = doc(db, 'chats', meta.chatId);
  const senderIsZero = meta.participantIds[0] === myProfile.uid;

  // Ensure chat doc exists before media security rule checks parent participantIds
  const existingChat = await getDoc(chatRef);
  if (!existingChat.exists()) {
    const createPayload: Record<string, unknown> = {
      participantIds: meta.participantIds,
      participantNames: meta.participantNames,
      lastMessageText: '',
      lastMessageSenderId: '',
      lastMessageAt: serverTimestamp(),
      unreadCount0: 0,
      unreadCount1: 0,
      createdAt: serverTimestamp(),
    };
    if (meta.participantUniqueIds) {
      createPayload.participantUniqueIds = meta.participantUniqueIds;
    }
    await setDoc(chatRef, createPayload);
  }

  const mediaId = await uploadMediaChunks(
    'chats',
    meta.chatId,
    myProfile.uid,
    prepared,
    onProgress,
  );

  const label =
    mediaType === 'photo'
      ? 'Photo'
      : mediaType === 'video'
        ? 'Video'
        : 'Document';
  const cleanCaption = caption.trim().slice(0, MESSAGE_MAX_LEN);
  const bodyText =
    cleanCaption || (mediaType === 'document' ? prepared.fileName : label);
  const preview =
    mediaType === 'document'
      ? `${label}: ${prepared.fileName}`
      : cleanCaption
        ? `${label}: ${cleanCaption}`
        : label;

  const msgRef = doc(collection(db, 'chats', meta.chatId, 'messages'));
  try {
    const batch = writeBatch(db);
    batch.update(chatRef, {
      lastMessageText: preview.slice(0, 1000),
      lastMessageSenderId: myProfile.uid,
      lastMessageAt: serverTimestamp(),
      unreadCount0: senderIsZero ? 0 : increment(1),
      unreadCount1: senderIsZero ? increment(1) : 0,
    });
    batch.set(msgRef, {
      senderId: myProfile.uid,
      text: bodyText,
      ...buildMediaMessageFields(mediaType, mediaId, prepared),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `chats/${meta.chatId}/messages/${msgRef.id}`,
    );
  }
}

export async function sendDirectStickerMessage(
  myProfile: UserProfile,
  peer: DirectChatPeer,
  stickerId: string,
): Promise<void> {
  const sticker = getStickerById(stickerId);
  if (!sticker) {
    throw new Error('Sticker not found.');
  }

  const meta = buildSortedParticipants(myProfile, peer);
  const senderIsZero = meta.participantIds[0] === myProfile.uid;
  const chatRef = doc(db, 'chats', meta.chatId);
  const msgRef = doc(collection(db, 'chats', meta.chatId, 'messages'));
  const bodyText = `Sticker: ${sticker.label}`;

  try {
    const chatSnap = await getDoc(chatRef);
    const batch = writeBatch(db);
    if (chatSnap.exists()) {
      batch.update(chatRef, {
        lastMessageText: bodyText,
        lastMessageSenderId: myProfile.uid,
        lastMessageAt: serverTimestamp(),
        unreadCount0: senderIsZero ? 0 : increment(1),
        unreadCount1: senderIsZero ? increment(1) : 0,
      });
    } else {
      const payload: Record<string, unknown> = {
        participantIds: meta.participantIds,
        participantNames: meta.participantNames,
        lastMessageText: bodyText,
        lastMessageSenderId: myProfile.uid,
        lastMessageAt: serverTimestamp(),
        unreadCount0: senderIsZero ? 0 : 1,
        unreadCount1: senderIsZero ? 1 : 0,
        createdAt: serverTimestamp(),
      };
      if (meta.participantUniqueIds) {
        payload.participantUniqueIds = meta.participantUniqueIds;
      }
      batch.set(chatRef, payload);
    }

    batch.set(msgRef, {
      senderId: myProfile.uid,
      text: bodyText,
      messageType: 'sticker',
      stickerId: sticker.id,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `chats/${meta.chatId}/messages/${msgRef.id}`,
    );
  }
}

export async function sendGroupMediaMessage(
  groupId: string,
  sender: UserProfile,
  mediaType: 'photo' | 'video' | 'document',
  prepared: PreparedMedia,
  caption: string,
  onProgress?: (percent: number) => void,
): Promise<void> {
  const mediaId = await uploadMediaChunks(
    'groups',
    groupId,
    sender.uid,
    prepared,
    onProgress,
  );

  const label =
    mediaType === 'photo'
      ? 'Photo'
      : mediaType === 'video'
        ? 'Video'
        : 'Document';
  const cleanCaption = caption.trim().slice(0, MESSAGE_MAX_LEN);
  const bodyText =
    cleanCaption || (mediaType === 'document' ? prepared.fileName : label);
  const preview =
    mediaType === 'document'
      ? `${label}: ${prepared.fileName}`
      : cleanCaption
        ? `${label}: ${cleanCaption}`
        : label;
  const senderName = sender.displayName.slice(0, DISPLAY_NAME_MAX_LEN);

  const groupRef = doc(db, 'groups', groupId);
  const msgRef = doc(collection(db, 'groups', groupId, 'messages'));
  try {
    const batch = writeBatch(db);
    batch.update(groupRef, {
      lastMessageText: preview.slice(0, 1000),
      lastMessageSenderId: sender.uid,
      lastMessageSenderName: senderName,
      lastMessageAt: serverTimestamp(),
    });
    batch.set(msgRef, {
      senderId: sender.uid,
      senderName,
      text: bodyText,
      ...buildMediaMessageFields(mediaType, mediaId, prepared),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `groups/${groupId}/messages/${msgRef.id}`,
    );
  }
}

export async function sendGroupStickerMessage(
  groupId: string,
  sender: UserProfile,
  stickerId: string,
): Promise<void> {
  const sticker = getStickerById(stickerId);
  if (!sticker) {
    throw new Error('Sticker not found.');
  }
  const senderName = sender.displayName.slice(0, DISPLAY_NAME_MAX_LEN);
  const bodyText = `Sticker: ${sticker.label}`;
  const groupRef = doc(db, 'groups', groupId);
  const msgRef = doc(collection(db, 'groups', groupId, 'messages'));

  try {
    const batch = writeBatch(db);
    batch.update(groupRef, {
      lastMessageText: bodyText,
      lastMessageSenderId: sender.uid,
      lastMessageSenderName: senderName,
      lastMessageAt: serverTimestamp(),
    });
    batch.set(msgRef, {
      senderId: sender.uid,
      senderName,
      text: bodyText,
      messageType: 'sticker',
      stickerId: sticker.id,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `groups/${groupId}/messages/${msgRef.id}`,
    );
  }
}
