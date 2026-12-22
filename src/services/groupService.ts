import {
  arrayRemove,
  arrayUnion,
  collection,
  doc,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  GroupMessage,
  GroupThread,
  UserProfile,
} from '../types/chat';
import {
  deleteMediaWithChunks,
  formatMessagePreviewText,
} from './mediaService';
import {
  GROUP_DESC_MAX_LEN,
  GROUP_MAX_MEMBERS,
  GROUP_NAME_MAX_LEN,
} from '../utils/social';
import {
  DISPLAY_NAME_MAX_LEN,
  isValidUniqueId,
  MESSAGE_MAX_LEN,
} from '../utils/userId';

export interface GroupMemberInput {
  uid: string;
  displayName: string;
  uniqueId?: string;
}

export async function createGroupThread(
  creator: UserProfile,
  name: string,
  description: string,
  initialMembers: GroupMemberInput[],
): Promise<string> {
  const cleanName = name.trim().slice(0, GROUP_NAME_MAX_LEN);
  const cleanDesc = description.trim().slice(0, GROUP_DESC_MAX_LEN);
  if (!cleanName) {
    throw new Error('Group name cannot be empty.');
  }

  const deduped = new Map<string, GroupMemberInput>();
  for (const m of initialMembers) {
    if (m.uid && m.uid !== creator.uid && !deduped.has(m.uid)) {
      deduped.set(m.uid, m);
    }
  }
  const extraMembers = Array.from(deduped.values()).slice(
    0,
    GROUP_MAX_MEMBERS - 1,
  );
  const memberIds = [creator.uid, ...extraMembers.map((m) => m.uid)];

  const groupRef = doc(collection(db, 'groups'));
  const path = `groups/${groupRef.id}`;

  try {
    const batch = writeBatch(db);
    batch.set(groupRef, {
      name: cleanName,
      description: cleanDesc,
      creatorUid: creator.uid,
      adminIds: [creator.uid],
      memberIds,
      lastMessageText: '',
      lastMessageSenderId: '',
      lastMessageSenderName: '',
      lastMessageAt: serverTimestamp(),
      createdAt: serverTimestamp(),
    });

    const creatorMemberPayload: Record<string, unknown> = {
      uid: creator.uid,
      displayName: creator.displayName.slice(0, DISPLAY_NAME_MAX_LEN),
      role: 'admin',
      joinedAt: serverTimestamp(),
    };
    if (creator.uniqueId && isValidUniqueId(creator.uniqueId)) {
      creatorMemberPayload.uniqueId = creator.uniqueId;
    }
    batch.set(doc(db, 'groups', groupRef.id, 'members', creator.uid), creatorMemberPayload);

    for (const member of extraMembers) {
      const payload: Record<string, unknown> = {
        uid: member.uid,
        displayName: (member.displayName || 'Member').slice(0, DISPLAY_NAME_MAX_LEN),
        role: 'member',
        joinedAt: serverTimestamp(),
      };
      if (member.uniqueId && isValidUniqueId(member.uniqueId)) {
        payload.uniqueId = member.uniqueId;
      }
      batch.set(doc(db, 'groups', groupRef.id, 'members', member.uid), payload);
    }

    await batch.commit();
    return groupRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function addMemberToGroup(
  group: GroupThread,
  member: GroupMemberInput,
): Promise<void> {
  if (group.memberIds.includes(member.uid)) {
    throw new Error('This user is already in the group.');
  }
  if (group.memberIds.length >= GROUP_MAX_MEMBERS) {
    throw new Error(`Groups can have up to ${GROUP_MAX_MEMBERS} members.`);
  }

  const path = `groups/${group.id}/members/${member.uid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'groups', group.id), {
      memberIds: arrayUnion(member.uid),
    });
    const payload: Record<string, unknown> = {
      uid: member.uid,
      displayName: (member.displayName || 'Member').slice(0, DISPLAY_NAME_MAX_LEN),
      role: 'member',
      joinedAt: serverTimestamp(),
    };
    if (member.uniqueId && isValidUniqueId(member.uniqueId)) {
      payload.uniqueId = member.uniqueId;
    }
    batch.set(doc(db, 'groups', group.id, 'members', member.uid), payload);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeOrLeaveGroup(
  group: GroupThread,
  targetUid: string,
): Promise<void> {
  if (targetUid === group.creatorUid) {
    throw new Error('The group creator cannot leave the group.');
  }
  const path = `groups/${group.id}/members/${targetUid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'groups', group.id), {
      memberIds: arrayRemove(targetUid),
    });
    batch.delete(doc(db, 'groups', group.id, 'members', targetUid));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateGroupDetails(
  groupId: string,
  name: string,
  description: string,
): Promise<void> {
  const cleanName = name.trim().slice(0, GROUP_NAME_MAX_LEN);
  const cleanDesc = description.trim().slice(0, GROUP_DESC_MAX_LEN);
  if (!cleanName) {
    throw new Error('Group name cannot be empty.');
  }
  const path = `groups/${groupId}`;
  try {
    await updateDoc(doc(db, 'groups', groupId), {
      name: cleanName,
      description: cleanDesc,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function sendGroupMessage(
  groupId: string,
  sender: UserProfile,
  rawText: string,
): Promise<void> {
  const text = rawText.trim().slice(0, MESSAGE_MAX_LEN);
  if (!text) return;

  const senderName = sender.displayName.slice(0, DISPLAY_NAME_MAX_LEN);
  const groupRef = doc(db, 'groups', groupId);
  const msgRef = doc(collection(db, 'groups', groupId, 'messages'));
  const path = `groups/${groupId}/messages/${msgRef.id}`;

  try {
    const batch = writeBatch(db);
    batch.update(groupRef, {
      lastMessageText: text.slice(0, 1000),
      lastMessageSenderId: sender.uid,
      lastMessageSenderName: senderName,
      lastMessageAt: serverTimestamp(),
    });
    batch.set(msgRef, {
      senderId: sender.uid,
      senderName,
      text,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteGroupMessage(
  groupId: string,
  message: GroupMessage,
  isLatest: boolean,
  previousMessage?: GroupMessage | null,
): Promise<void> {
  const path = `groups/${groupId}/messages/${message.id}`;
  try {
    if (message.mediaId) {
      await deleteMediaWithChunks(
        'groups',
        groupId,
        message.mediaId,
        message.mediaChunkCount,
      );
    }

    const batch = writeBatch(db);
    batch.delete(doc(db, 'groups', groupId, 'messages', message.id));

    if (isLatest) {
      const updates: Record<string, unknown> = previousMessage
        ? {
            lastMessageText: formatMessagePreviewText(previousMessage),
            lastMessageSenderId: previousMessage.senderId,
            lastMessageSenderName: previousMessage.senderName.slice(
              0,
              DISPLAY_NAME_MAX_LEN,
            ),
          }
        : {
            lastMessageText: '',
            lastMessageSenderId: '',
            lastMessageSenderName: '',
          };
      if (previousMessage?.createdAt) {
        updates.lastMessageAt = previousMessage.createdAt;
      }
      batch.update(doc(db, 'groups', groupId), updates);
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

