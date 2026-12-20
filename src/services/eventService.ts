import {
  collection,
  doc,
  increment,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { EventCategory, LocalEvent, UserProfile } from '../types/chat';
import {
  EVENT_CITY_MAX_LEN,
  EVENT_DATE_REGEX,
  EVENT_LOCATION_MAX_LEN,
  EVENT_MAX_PLAYERS,
  EVENT_MIN_PLAYERS,
  EVENT_NOTE_MAX_LEN,
  EVENT_TIME_REGEX,
  EVENT_TITLE_MAX_LEN,
  normalizeAndValidateMapUrl,
} from '../utils/social';
import { DISPLAY_NAME_MAX_LEN, isValidUniqueId } from '../utils/userId';
import { buildGoogleMapsExternalUrl } from './locationService';

export interface CreateEventInput {
  title: string;
  category: EventCategory;
  note: string;
  location: string;
  city: string;
  mapUrl?: string;
  lat?: number;
  lng?: number;
  eventDate: string;
  eventTime: string;
  maxPlayers: number;
}

export async function createLocalEvent(
  host: UserProfile,
  input: CreateEventInput,
): Promise<string> {
  const cleanTitle = input.title.trim().slice(0, EVENT_TITLE_MAX_LEN);
  const cleanNote = input.note.trim().slice(0, EVENT_NOTE_MAX_LEN);
  const cleanLoc = input.location.trim().slice(0, EVENT_LOCATION_MAX_LEN);
  const cleanCity = input.city
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, EVENT_CITY_MAX_LEN);
  const maxPlayers = Math.min(
    EVENT_MAX_PLAYERS,
    Math.max(EVENT_MIN_PLAYERS, Math.round(input.maxPlayers)),
  );

  if (!cleanTitle) {
    throw new Error('Event title is required.');
  }
  if (!cleanCity) {
    throw new Error('City / area is required (e.g. Chennai).');
  }
  if (!cleanLoc) {
    throw new Error('Event venue or address is required.');
  }
  if (!EVENT_DATE_REGEX.test(input.eventDate)) {
    throw new Error('Choose a valid date.');
  }
  if (!EVENT_TIME_REGEX.test(input.eventTime)) {
    throw new Error('Choose a valid start time.');
  }

  let lat: number | undefined;
  let lng: number | undefined;
  const hasLat = typeof input.lat === 'number';
  const hasLng = typeof input.lng === 'number';
  if (hasLat !== hasLng) {
    throw new Error('Both latitude and longitude are required when pinning a location.');
  }
  if (hasLat && hasLng) {
    if (
      !Number.isFinite(input.lat) ||
      !Number.isFinite(input.lng) ||
      input.lat! < -90 ||
      input.lat! > 90 ||
      input.lng! < -180 ||
      input.lng! > 180
    ) {
      throw new Error('Invalid map coordinates.');
    }
    lat = Number(input.lat!.toFixed(6));
    lng = Number(input.lng!.toFixed(6));
  }

  const normalizedUrl = normalizeAndValidateMapUrl(input.mapUrl);
  const resolvedMapUrl =
    normalizedUrl ??
    (lat !== undefined && lng !== undefined
      ? buildGoogleMapsExternalUrl(lat, lng)
      : undefined);

  if (!resolvedMapUrl) {
    throw new Error('Pin the event on the map or enter a valid Google Maps URL.');
  }

  const eventRef = doc(collection(db, 'events'));
  const path = `events/${eventRef.id}`;

  try {
    const batch = writeBatch(db);
    const eventPayload: Record<string, unknown> = {
      title: cleanTitle,
      category: input.category,
      note: cleanNote,
      location: cleanLoc,
      city: cleanCity,
      mapUrl: resolvedMapUrl,
      eventDate: input.eventDate,
      eventTime: input.eventTime,
      maxPlayers,
      participantCount: 1,
      hostUid: host.uid,
      hostName: host.displayName.slice(0, DISPLAY_NAME_MAX_LEN),
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (lat !== undefined && lng !== undefined) {
      eventPayload.lat = lat;
      eventPayload.lng = lng;
    }
    if (host.uniqueId && isValidUniqueId(host.uniqueId)) {
      eventPayload.hostUniqueId = host.uniqueId;
    }
    batch.set(eventRef, eventPayload);

    const attendeePayload: Record<string, unknown> = {
      uid: host.uid,
      displayName: host.displayName.slice(0, DISPLAY_NAME_MAX_LEN),
      role: 'host',
      joinedAt: serverTimestamp(),
    };
    if (host.uniqueId && isValidUniqueId(host.uniqueId)) {
      attendeePayload.uniqueId = host.uniqueId;
    }
    batch.set(doc(db, 'events', eventRef.id, 'attendees', host.uid), attendeePayload);
    batch.set(doc(db, 'users', host.uid, 'joinedEvents', eventRef.id), {
      targetId: eventRef.id,
      joinedAt: serverTimestamp(),
    });

    await batch.commit();
    return eventRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function joinLocalEvent(
  event: LocalEvent,
  user: UserProfile,
): Promise<void> {
  if (event.status !== 'open') {
    throw new Error('This event is no longer open.');
  }
  if (event.participantCount >= event.maxPlayers) {
    throw new Error('This game is already full.');
  }

  const path = `events/${event.id}/attendees/${user.uid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'events', event.id), {
      participantCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    const attendeePayload: Record<string, unknown> = {
      uid: user.uid,
      displayName: user.displayName.slice(0, DISPLAY_NAME_MAX_LEN),
      role: 'player',
      joinedAt: serverTimestamp(),
    };
    if (user.uniqueId && isValidUniqueId(user.uniqueId)) {
      attendeePayload.uniqueId = user.uniqueId;
    }
    batch.set(doc(db, 'events', event.id, 'attendees', user.uid), attendeePayload);
    batch.set(doc(db, 'users', user.uid, 'joinedEvents', event.id), {
      targetId: event.id,
      joinedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function leaveLocalEvent(
  event: LocalEvent,
  userUid: string,
): Promise<void> {
  if (event.hostUid === userUid) {
    throw new Error('Hosts cannot leave their own event. Cancel it instead.');
  }
  if (event.status !== 'open') {
    throw new Error('This event is already closed.');
  }

  const path = `events/${event.id}/attendees/${userUid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'events', event.id), {
      participantCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
    batch.delete(doc(db, 'events', event.id, 'attendees', userUid));
    batch.delete(doc(db, 'users', userUid, 'joinedEvents', event.id));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function cancelLocalEvent(eventId: string): Promise<void> {
  const path = `events/${eventId}`;
  try {
    await updateDoc(doc(db, 'events', eventId), {
      status: 'cancelled',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
