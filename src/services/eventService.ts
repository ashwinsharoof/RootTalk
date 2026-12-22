import {
  collection,
  doc,
  getDoc,
  increment,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  EventCategory,
  EventJoinRequest,
  EventJoinRequestStatus,
  LocalEvent,
  UserProfile,
} from '../types/chat';
import {
  EVENT_CITY_MAX_LEN,
  EVENT_DATE_REGEX,
  EVENT_LOCATION_MAX_LEN,
  EVENT_MAX_PLAYERS,
  EVENT_MIN_PLAYERS,
  EVENT_NOTE_MAX_LEN,
  EVENT_REQUEST_NOTE_MAX_LEN,
  EVENT_TIME_REGEX,
  EVENT_TITLE_MAX_LEN,
  formatEventSchedule,
  normalizeAndValidateMapUrl,
} from '../utils/social';
import {
  DISPLAY_NAME_MAX_LEN,
  isValidUniqueId,
  makeCanonicalChatId,
  MESSAGE_MAX_LEN,
} from '../utils/userId';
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

export async function addContactToEvent(
  eventId: string,
  contact: {
    uid: string;
    displayName: string;
    uniqueId?: string;
  },
): Promise<void> {
  const path = `events/${eventId}/attendees/${contact.uid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'events', eventId), {
      participantCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    const attendeePayload: Record<string, unknown> = {
      uid: contact.uid,
      displayName: (contact.displayName || 'Player').slice(0, DISPLAY_NAME_MAX_LEN),
      role: 'player',
      joinedAt: serverTimestamp(),
    };
    if (contact.uniqueId && isValidUniqueId(contact.uniqueId)) {
      attendeePayload.uniqueId = contact.uniqueId;
    }
    batch.set(doc(db, 'events', eventId, 'attendees', contact.uid), attendeePayload);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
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

export async function requestToJoinEvent(
  event: LocalEvent,
  requester: UserProfile,
  optionalNote?: string,
): Promise<string> {
  if (event.hostUid === requester.uid) {
    throw new Error('You are already hosting this event.');
  }
  if (event.status !== 'open') {
    throw new Error('This event is no longer open.');
  }
  if (event.participantCount >= event.maxPlayers) {
    throw new Error('This event is already full.');
  }

  const cleanNote = (optionalNote ?? '').trim().slice(0, EVENT_REQUEST_NOTE_MAX_LEN);
  const hostName = (event.hostName || 'Host').slice(0, DISPLAY_NAME_MAX_LEN);
  const requesterName = (requester.displayName || 'User').slice(0, DISPLAY_NAME_MAX_LEN);
  const firstIsRequester = requester.uid < event.hostUid;
  const participantIds: [string, string] = firstIsRequester
    ? [requester.uid, event.hostUid]
    : [event.hostUid, requester.uid];
  const participantNames: [string, string] = firstIsRequester
    ? [requesterName, hostName]
    : [hostName, requesterName];
  const hasBothUniqueIds =
    Boolean(requester.uniqueId && isValidUniqueId(requester.uniqueId)) &&
    Boolean(event.hostUniqueId && isValidUniqueId(event.hostUniqueId));
  const participantUniqueIds: [string, string] | undefined = hasBothUniqueIds
    ? firstIsRequester
      ? [requester.uniqueId!, event.hostUniqueId!]
      : [event.hostUniqueId!, requester.uniqueId!]
    : undefined;

  const chatId = makeCanonicalChatId(requester.uid, event.hostUid);
  const chatRef = doc(db, 'chats', chatId);
  const msgRef = doc(collection(db, 'chats', chatId, 'messages'));
  const reqRef = doc(db, 'events', event.id, 'joinRequests', requester.uid);
  const userIdxRef = doc(db, 'users', requester.uid, 'requestedEvents', event.id);
  const senderIsZero = participantIds[0] === requester.uid;
  const schedule = formatEventSchedule(event.eventDate, event.eventTime);
  const locPart = event.city
    ? `${event.location}, ${event.city}`
    : event.location;
  const baseText = `Hi! I'd like to join "${event.title}" (${schedule} · ${locPart}).`;
  const messageText = (cleanNote ? `${baseText}\n\nNote: ${cleanNote}` : baseText).slice(
    0,
    MESSAGE_MAX_LEN,
  );
  const previewText = `Event request: ${event.title}`.slice(0, 1000);

  const path = `events/${event.id}/joinRequests/${requester.uid}`;
  try {
    const chatSnap = await getDoc(chatRef);
    const batch = writeBatch(db);

    const requestPayload: Record<string, unknown> = {
      uid: requester.uid,
      displayName: requesterName,
      status: 'pending',
      chatId,
      messageId: msgRef.id,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (requester.uniqueId && isValidUniqueId(requester.uniqueId)) {
      requestPayload.uniqueId = requester.uniqueId;
    }
    if (cleanNote) {
      requestPayload.note = cleanNote;
    }
    batch.set(reqRef, requestPayload);

    batch.set(userIdxRef, {
      targetId: event.id,
      joinedAt: serverTimestamp(),
    });

    if (chatSnap.exists()) {
      batch.update(chatRef, {
        lastMessageText: previewText,
        lastMessageSenderId: requester.uid,
        lastMessageAt: serverTimestamp(),
        unreadCount0: senderIsZero ? 0 : increment(1),
        unreadCount1: senderIsZero ? increment(1) : 0,
      });
    } else {
      const chatPayload: Record<string, unknown> = {
        participantIds,
        participantNames,
        lastMessageText: previewText,
        lastMessageSenderId: requester.uid,
        lastMessageAt: serverTimestamp(),
        unreadCount0: senderIsZero ? 0 : 1,
        unreadCount1: senderIsZero ? 1 : 0,
        createdAt: serverTimestamp(),
      };
      if (participantUniqueIds) {
        chatPayload.participantUniqueIds = participantUniqueIds;
      }
      batch.set(chatRef, chatPayload);
    }

    batch.set(msgRef, {
      senderId: requester.uid,
      text: messageText,
      messageType: 'event_request',
      eventId: event.id,
      eventTitle: event.title.slice(0, EVENT_TITLE_MAX_LEN),
      eventRequestUid: requester.uid,
      eventRequestStatus: 'pending',
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return chatId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function cancelEventJoinRequest(
  eventId: string,
  requesterUid: string,
): Promise<void> {
  const path = `events/${eventId}/joinRequests/${requesterUid}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'events', eventId, 'joinRequests', requesterUid));
    batch.delete(doc(db, 'users', requesterUid, 'requestedEvents', eventId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface RespondEventRequestParams {
  eventId: string;
  eventTitle?: string;
  requesterUid: string;
  requesterName?: string;
  requesterUniqueId?: string;
  chatId: string;
  messageId?: string;
  decision: Extract<EventJoinRequestStatus, 'accepted' | 'declined'>;
}

export async function respondToEventJoinRequest(
  host: UserProfile,
  params: RespondEventRequestParams,
): Promise<void> {
  const {
    eventId,
    requesterUid,
    chatId,
    decision,
  } = params;
  const path = `events/${eventId}/joinRequests/${requesterUid}`;
  try {
    const eventRef = doc(db, 'events', eventId);
    const reqRef = doc(db, 'events', eventId, 'joinRequests', requesterUid);
    const chatRef = doc(db, 'chats', chatId);

    const [eventSnap, reqSnap, chatSnap] = await Promise.all([
      getDoc(eventRef),
      getDoc(reqRef),
      getDoc(chatRef),
    ]);

    if (!eventSnap.exists()) {
      throw new Error('This event is no longer available.');
    }
    const eventData = eventSnap.data() as Omit<LocalEvent, 'id'>;
    if (eventData.hostUid !== host.uid) {
      throw new Error('Only the event host can accept or decline requests.');
    }
    if (eventData.status !== 'open') {
      throw new Error('This event has been cancelled.');
    }
    if (!reqSnap.exists()) {
      throw new Error('This join request was cancelled by the user.');
    }
    const reqData = reqSnap.data() as EventJoinRequest;
    if (reqData.status !== 'pending') {
      throw new Error(`This request was already ${reqData.status}.`);
    }
    if (decision === 'accepted' && eventData.participantCount >= eventData.maxPlayers) {
      throw new Error('Event is already full. Increase max spots to accept more guests.');
    }
    if (!chatSnap.exists()) {
      throw new Error('Direct chat thread not found.');
    }
    const chatData = chatSnap.data() as { participantIds?: string[] };
    const hostIsZero = chatData.participantIds?.[0] === host.uid;

    const resolvedTitle = (params.eventTitle || eventData.title || 'the event').slice(
      0,
      EVENT_TITLE_MAX_LEN,
    );
    const resolvedRequesterName = (
      params.requesterName || reqData.displayName || 'Guest'
    ).slice(0, DISPLAY_NAME_MAX_LEN);
    const resolvedUniqueId = params.requesterUniqueId || reqData.uniqueId;
    const resolvedMessageId = params.messageId || reqData.messageId;

    const replyText =
      decision === 'accepted'
        ? `Accepted! Your request to join "${resolvedTitle}" has been accepted by ${host.displayName}. See you there!`
        : `Declined: Sorry, your request to join "${resolvedTitle}" was declined by the host.`;

    const replyMsgRef = doc(collection(db, 'chats', chatId, 'messages'));
    const batch = writeBatch(db);

    batch.update(reqRef, {
      status: decision,
      updatedAt: serverTimestamp(),
    });

    if (decision === 'accepted') {
      batch.update(eventRef, {
        participantCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      const attendeePayload: Record<string, unknown> = {
        uid: requesterUid,
        displayName: resolvedRequesterName,
        role: 'player',
        joinedAt: serverTimestamp(),
      };
      if (resolvedUniqueId && isValidUniqueId(resolvedUniqueId)) {
        attendeePayload.uniqueId = resolvedUniqueId;
      }
      batch.set(doc(db, 'events', eventId, 'attendees', requesterUid), attendeePayload);
    }

    if (resolvedMessageId) {
      batch.update(doc(db, 'chats', chatId, 'messages', resolvedMessageId), {
        eventRequestStatus: decision,
      });
    }

    batch.set(replyMsgRef, {
      senderId: host.uid,
      text: replyText.slice(0, MESSAGE_MAX_LEN),
      createdAt: serverTimestamp(),
    });

    batch.update(chatRef, {
      lastMessageText: replyText.slice(0, 1000),
      lastMessageSenderId: host.uid,
      lastMessageAt: serverTimestamp(),
      unreadCount0: hostIsZero ? 0 : increment(1),
      unreadCount1: hostIsZero ? increment(1) : 0,
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
