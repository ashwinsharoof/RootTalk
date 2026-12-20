import {
  collection,
  doc,
  getDoc,
  increment,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { DirectChatPeer, UserProfile } from '../types/chat';
import { DISPLAY_NAME_MAX_LEN } from '../utils/userId';
import { buildSortedParticipants } from './chatService';

export interface LocationPayload {
  lat: number;
  lng: number;
  accuracyM?: number;
  label?: string;
}

export const LOCATION_LABEL_MAX_LEN = 160;

function sanitizeLocationPayload(raw: LocationPayload): LocationPayload {
  const lat = Number(raw.lat);
  const lng = Number(raw.lng);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    throw new Error('Invalid latitude coordinate.');
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw new Error('Invalid longitude coordinate.');
  }
  const roundedLat = Number(lat.toFixed(6));
  const roundedLng = Number(lng.toFixed(6));

  const out: LocationPayload = {
    lat: roundedLat,
    lng: roundedLng,
  };

  if (
    typeof raw.accuracyM === 'number' &&
    Number.isFinite(raw.accuracyM) &&
    raw.accuracyM >= 0 &&
    raw.accuracyM <= 100000
  ) {
    out.accuracyM = Math.round(raw.accuracyM);
  }

  const trimmedLabel = raw.label?.trim().slice(0, LOCATION_LABEL_MAX_LEN);
  if (trimmedLabel) {
    out.label = trimmedLabel;
  }

  return out;
}

function buildLocationMessageFields(
  loc: LocationPayload,
): Record<string, unknown> {
  const fields: Record<string, unknown> = {
    messageType: 'location',
    locationLat: loc.lat,
    locationLng: loc.lng,
  };
  if (typeof loc.accuracyM === 'number') {
    fields.locationAccuracyM = loc.accuracyM;
  }
  if (loc.label) {
    fields.locationLabel = loc.label;
  }
  return fields;
}

export function formatCoords(lat: number, lng: number): string {
  const latDir = lat >= 0 ? 'N' : 'S';
  const lngDir = lng >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(5)}° ${latDir}, ${Math.abs(lng).toFixed(5)}° ${lngDir}`;
}

export function buildGoogleMapsExternalUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `${lat},${lng}`,
  )}`;
}

export async function sendDirectLocationMessage(
  myProfile: UserProfile,
  peer: DirectChatPeer,
  payload: LocationPayload,
): Promise<void> {
  const loc = sanitizeLocationPayload(payload);
  const meta = buildSortedParticipants(myProfile, peer);
  const senderIsZero = meta.participantIds[0] === myProfile.uid;
  const chatRef = doc(db, 'chats', meta.chatId);
  const msgRef = doc(collection(db, 'chats', meta.chatId, 'messages'));
  const bodyText = loc.label
    ? `Location: ${loc.label}`
    : `Shared location (${formatCoords(loc.lat, loc.lng)})`;
  const preview = bodyText.slice(0, 1000);

  try {
    const chatSnap = await getDoc(chatRef);
    const batch = writeBatch(db);
    if (chatSnap.exists()) {
      batch.update(chatRef, {
        lastMessageText: preview,
        lastMessageSenderId: myProfile.uid,
        lastMessageAt: serverTimestamp(),
        unreadCount0: senderIsZero ? 0 : increment(1),
        unreadCount1: senderIsZero ? increment(1) : 0,
      });
    } else {
      const chatPayload: Record<string, unknown> = {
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
        chatPayload.participantUniqueIds = meta.participantUniqueIds;
      }
      batch.set(chatRef, chatPayload);
    }

    batch.set(msgRef, {
      senderId: myProfile.uid,
      text: bodyText,
      ...buildLocationMessageFields(loc),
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

export async function sendGroupLocationMessage(
  groupId: string,
  sender: UserProfile,
  payload: LocationPayload,
): Promise<void> {
  const loc = sanitizeLocationPayload(payload);
  const senderName = sender.displayName.slice(0, DISPLAY_NAME_MAX_LEN);
  const bodyText = loc.label
    ? `Location: ${loc.label}`
    : `Shared location (${formatCoords(loc.lat, loc.lng)})`;
  const preview = bodyText.slice(0, 1000);

  const groupRef = doc(db, 'groups', groupId);
  const msgRef = doc(collection(db, 'groups', groupId, 'messages'));

  try {
    const batch = writeBatch(db);
    batch.update(groupRef, {
      lastMessageText: preview,
      lastMessageSenderId: sender.uid,
      lastMessageSenderName: senderName,
      lastMessageAt: serverTimestamp(),
    });
    batch.set(msgRef, {
      senderId: sender.uid,
      senderName,
      text: bodyText,
      ...buildLocationMessageFields(loc),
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
