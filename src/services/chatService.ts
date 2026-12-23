import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  ChatMessage,
  ChatThread,
  Contact,
  UserIdDirectoryEntry,
  UserProfile,
} from '../types/chat';
import {
  deleteMediaWithChunks,
  formatMessagePreviewText,
} from './mediaService';
import {
  DISPLAY_NAME_MAX_LEN,
  generateUniqueUserId,
  isLegacyUniqueId,
  isValidUniqueId,
  makeCanonicalChatId,
  MESSAGE_MAX_LEN,
  normalizeUniqueId,
} from '../utils/userId';

export async function findAvailableUniqueId(maxAttempts = 12): Promise<string> {
  for (let i = 0; i < maxAttempts; i += 1) {
    const candidate = generateUniqueUserId();
    try {
      const snap = await getDoc(doc(db, 'userIdDirectory', candidate));
      if (!snap.exists()) {
        return candidate;
      }
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.GET,
        `userIdDirectory/${candidate}`,
      );
    }
  }
  throw new Error('Could not generate a unique ID right now. Please try again.');
}

export async function fetchUserProfile(uid: string): Promise<UserProfile | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const data = snap.data() as Omit<UserProfile, 'uniqueId'> & {
      uniqueId?: string;
    };

    // Seamlessly assign a unique ID to legacy accounts that registered before IDs existed
    if (!data.uniqueId || !isValidUniqueId(data.uniqueId)) {
      const uniqueId = await findAvailableUniqueId();
      const batch = writeBatch(db);
      const userRef = doc(db, 'users', uid);
      const dirRef = doc(db, 'userIdDirectory', uniqueId);
      batch.update(userRef, {
        uniqueId,
        updatedAt: serverTimestamp(),
      });
      batch.set(dirRef, {
        uid,
        uniqueId,
        displayName: (data.displayName || 'User').slice(0, DISPLAY_NAME_MAX_LEN),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      return {
        ...data,
        uniqueId,
      };
    }

    return data as UserProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function createUserProfileWithUniqueId(
  uid: string,
  displayName: string,
  preferredUniqueId?: string,
): Promise<UserProfile> {
  const cleanName = displayName.trim().slice(0, DISPLAY_NAME_MAX_LEN);
  if (!cleanName) {
    throw new Error('Display name cannot be empty.');
  }

  let candidate = preferredUniqueId
    ? normalizeUniqueId(preferredUniqueId)
    : await findAvailableUniqueId();

  if (!isValidUniqueId(candidate)) {
    candidate = await findAvailableUniqueId();
  }

  const userRef = doc(db, 'users', uid);

  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const dirRef = doc(db, 'userIdDirectory', candidate);
      const dirSnap = await getDoc(dirRef);
      if (dirSnap.exists()) {
        const existingOwner = (dirSnap.data() as UserIdDirectoryEntry).uid;
        if (existingOwner !== uid) {
          candidate = await findAvailableUniqueId();
          continue;
        }
      }

      const batch = writeBatch(db);
      batch.set(userRef, {
        uid,
        uniqueId: candidate,
        displayName: cleanName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (dirSnap.exists()) {
        batch.update(dirRef, {
          displayName: cleanName,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(dirRef, {
          uid,
          uniqueId: candidate,
          displayName: cleanName,
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      return {
        uid,
        uniqueId: candidate,
        displayName: cleanName,
      };
    } catch (error) {
      if (attempt === 4) {
        handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
      }
      candidate = await findAvailableUniqueId();
    }
  }

  throw new Error('Unable to create your profile. Please try again.');
}

export async function updateDisplayName(
  profile: UserProfile,
  newName: string,
): Promise<UserProfile> {
  const cleanName = newName.trim().slice(0, DISPLAY_NAME_MAX_LEN);
  if (!cleanName) {
    throw new Error('Display name cannot be empty.');
  }
  const path = `users/${profile.uid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', profile.uid), {
      displayName: cleanName,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'userIdDirectory', profile.uniqueId), {
      displayName: cleanName,
      updatedAt: serverTimestamp(),
    });
    if (profile.phoneNumber) {
      const phoneKey = `p_${profile.phoneNumber.replace(/\D/g, '')}`;
      const phoneDirRef = doc(db, 'phoneDirectory', phoneKey);
      const phoneSnap = await getDoc(phoneDirRef);
      if (phoneSnap.exists() && phoneSnap.data()?.uid === profile.uid) {
        const phoneUpdates: Record<string, unknown> = {
          displayName: cleanName,
          updatedAt: serverTimestamp(),
        };
        if (isValidUniqueId(profile.uniqueId)) {
          phoneUpdates.uniqueId = profile.uniqueId;
        }
        batch.update(phoneDirRef, phoneUpdates);
      }
    }
    await batch.commit();
    return {
      ...profile,
      displayName: cleanName,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function upgradeToFourDigitId(
  profile: UserProfile,
): Promise<UserProfile> {
  if (!isLegacyUniqueId(profile.uniqueId)) {
    return profile;
  }

  const userRef = doc(db, 'users', profile.uid);
  const cleanName = (profile.displayName || 'User').slice(0, DISPLAY_NAME_MAX_LEN);

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const newId = await findAvailableUniqueId(12);
    try {
      const batch = writeBatch(db);
      batch.update(userRef, {
        uniqueId: newId,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'userIdDirectory', newId), {
        uid: profile.uid,
        uniqueId: newId,
        displayName: cleanName,
        updatedAt: serverTimestamp(),
      });
      if (profile.phoneNumber) {
        const phoneKey = `p_${profile.phoneNumber.replace(/\D/g, '')}`;
        const phoneDirRef = doc(db, 'phoneDirectory', phoneKey);
        const phoneSnap = await getDoc(phoneDirRef);
        if (phoneSnap.exists() && phoneSnap.data()?.uid === profile.uid) {
          batch.update(phoneDirRef, {
            uniqueId: newId,
            displayName: cleanName,
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
      return {
        ...profile,
        uniqueId: newId,
      };
    } catch (error) {
      if (attempt === 4) {
        handleFirestoreError(error, OperationType.UPDATE, `users/${profile.uid}`);
      }
    }
  }

  throw new Error('Could not assign a 4-digit ID right now. Please try again.');
}

export async function lookupUserByUniqueId(
  rawUniqueId: string,
): Promise<UserIdDirectoryEntry | null> {
  const normalized = normalizeUniqueId(rawUniqueId);
  if (!isValidUniqueId(normalized)) {
    throw new Error('Enter a valid 4-digit RootTalk ID (e.g. 4821).');
  }
  const path = `userIdDirectory/${normalized}`;
  try {
    const snap = await getDoc(doc(db, 'userIdDirectory', normalized));
    if (!snap.exists()) return null;
    return snap.data() as UserIdDirectoryEntry;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function addSavedContact(
  ownerUid: string,
  entry: {
    uid: string;
    uniqueId?: string;
    phoneNumber?: string;
    displayName: string;
  },
  customNickname?: string,
): Promise<Contact> {
  const nickname = (customNickname?.trim() || entry.displayName).slice(
    0,
    DISPLAY_NAME_MAX_LEN,
  );
  if (!nickname) {
    throw new Error('Contact name cannot be empty.');
  }
  if (entry.uid === ownerUid) {
    throw new Error('You cannot add your own RootTalk ID as a contact.');
  }
  if (!entry.uniqueId && !entry.phoneNumber) {
    throw new Error('Contact must have a valid RootTalk ID or phone number.');
  }

  const path = `users/${ownerUid}/contacts/${entry.uid}`;
  const contactRef = doc(db, 'users', ownerUid, 'contacts', entry.uid);

  try {
    const existing = await getDoc(contactRef);
    if (existing.exists()) {
      const existingData = existing.data() as Contact;
      const updates: Record<string, string> = { nickname };
      if (!existingData.uniqueId && entry.uniqueId) {
        updates.uniqueId = entry.uniqueId;
      }
      if (!existingData.phoneNumber && entry.phoneNumber) {
        updates.phoneNumber = entry.phoneNumber;
      }
      await updateDoc(contactRef, updates);
      return {
        ...existingData,
        ...updates,
      };
    }

    const payload: Record<string, unknown> = {
      contactUid: entry.uid,
      nickname,
      addedAt: serverTimestamp(),
    };
    if (entry.uniqueId) {
      payload.uniqueId = entry.uniqueId;
    }
    if (entry.phoneNumber) {
      payload.phoneNumber = entry.phoneNumber;
    }

    await setDoc(contactRef, payload);
    return {
      contactUid: entry.uid,
      uniqueId: entry.uniqueId,
      phoneNumber: entry.phoneNumber,
      nickname,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeSavedContact(
  ownerUid: string,
  contactUid: string,
): Promise<void> {
  const path = `users/${ownerUid}/contacts/${contactUid}`;
  try {
    await deleteDoc(doc(db, 'users', ownerUid, 'contacts', contactUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function buildSortedParticipants(
  myProfile: UserProfile,
  peer: { uid: string; displayName: string; uniqueId?: string; phoneNumber?: string },
): {
  chatId: string;
  participantIds: [string, string];
  participantNames: [string, string];
  participantUniqueIds?: [string, string];
} {
  const chatId = makeCanonicalChatId(myProfile.uid, peer.uid);
  const myFirst = myProfile.uid < peer.uid;
  const hasBothUniqueIds =
    Boolean(myProfile.uniqueId) &&
    isValidUniqueId(myProfile.uniqueId) &&
    Boolean(peer.uniqueId) &&
    isValidUniqueId(peer.uniqueId!);

  return {
    chatId,
    participantIds: myFirst
      ? [myProfile.uid, peer.uid]
      : [peer.uid, myProfile.uid],
    participantNames: myFirst
      ? [
          myProfile.displayName.slice(0, DISPLAY_NAME_MAX_LEN),
          peer.displayName.slice(0, DISPLAY_NAME_MAX_LEN),
        ]
      : [
          peer.displayName.slice(0, DISPLAY_NAME_MAX_LEN),
          myProfile.displayName.slice(0, DISPLAY_NAME_MAX_LEN),
        ],
    ...(hasBothUniqueIds
      ? {
          participantUniqueIds: myFirst
            ? ([myProfile.uniqueId, peer.uniqueId!] as [string, string])
            : ([peer.uniqueId!, myProfile.uniqueId] as [string, string]),
        }
      : {}),
  };
}

export async function ensureChatThread(
  myProfile: UserProfile,
  peer: { uid: string; displayName: string; uniqueId?: string; phoneNumber?: string },
): Promise<string> {
  const meta = buildSortedParticipants(myProfile, peer);
  const path = `chats/${meta.chatId}`;
  const chatRef = doc(db, 'chats', meta.chatId);

  try {
    const snap = await getDoc(chatRef);
    if (!snap.exists()) {
      const payload: Record<string, unknown> = {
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
        payload.participantUniqueIds = meta.participantUniqueIds;
      }
      await setDoc(chatRef, payload);
    }
    return meta.chatId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function markChatAsRead(
  thread: ChatThread,
  myUid: string,
): Promise<void> {
  const isZero = thread.participantIds[0] === myUid;
  const myUnread = isZero ? (thread.unreadCount0 ?? 0) : (thread.unreadCount1 ?? 0);
  if (myUnread <= 0) return;

  const otherUnread = isZero
    ? (thread.unreadCount1 ?? 0)
    : (thread.unreadCount0 ?? 0);
  const path = `chats/${thread.id}`;
  try {
    await updateDoc(doc(db, 'chats', thread.id), {
      unreadCount0: isZero ? 0 : otherUnread,
      unreadCount1: isZero ? otherUnread : 0,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function sendChatMessage(
  myProfile: UserProfile,
  peer: { uid: string; displayName: string; uniqueId?: string; phoneNumber?: string },
  rawText: string,
): Promise<void> {
  const text = rawText.trim().slice(0, MESSAGE_MAX_LEN);
  if (!text) return;

  const meta = buildSortedParticipants(myProfile, peer);
  const senderIsZero = meta.participantIds[0] === myProfile.uid;
  const chatRef = doc(db, 'chats', meta.chatId);
  const msgRef = doc(collection(db, 'chats', meta.chatId, 'messages'));
  const path = `chats/${meta.chatId}/messages/${msgRef.id}`;

  try {
    const chatSnap = await getDoc(chatRef);
    const batch = writeBatch(db);
    const preview = text.slice(0, 1000);

    if (chatSnap.exists()) {
      batch.update(chatRef, {
        lastMessageText: preview,
        lastMessageSenderId: myProfile.uid,
        lastMessageAt: serverTimestamp(),
        unreadCount0: senderIsZero ? 0 : increment(1),
        unreadCount1: senderIsZero ? increment(1) : 0,
      });
    } else {
      const payload: Record<string, unknown> = {
        participantIds: meta.participantIds,
        participantNames: meta.participantNames,
        lastMessageText: preview,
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
      text,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteChatMessage(
  chatId: string,
  message: ChatMessage,
  isLatest: boolean,
  previousMessage?: ChatMessage | null,
): Promise<void> {
  const path = `chats/${chatId}/messages/${message.id}`;
  try {
    if (message.mediaId) {
      await deleteMediaWithChunks(
        'chats',
        chatId,
        message.mediaId,
        message.mediaChunkCount,
      );
    }

    const batch = writeBatch(db);
    batch.delete(doc(db, 'chats', chatId, 'messages', message.id));

    if (isLatest) {
      const updates: Record<string, unknown> = previousMessage
        ? {
            lastMessageText: formatMessagePreviewText(previousMessage),
            lastMessageSenderId: previousMessage.senderId,
          }
        : {
            lastMessageText: '',
            lastMessageSenderId: '',
          };
      if (previousMessage?.createdAt) {
        updates.lastMessageAt = previousMessage.createdAt;
      }
      batch.update(doc(db, 'chats', chatId), updates);
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

