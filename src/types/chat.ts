import type { Timestamp } from 'firebase/firestore';

export type AppSection = 'chats' | 'groups' | 'communities' | 'events';

export interface UserProfile {
  uid: string;
  uniqueId: string;
  displayName: string;
  phoneNumber?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface UserIdDirectoryEntry {
  uid: string;
  uniqueId: string;
  displayName: string;
  updatedAt?: Timestamp;
}

export interface Contact {
  contactUid: string;
  uniqueId?: string;
  phoneNumber?: string;
  nickname: string;
  addedAt?: Timestamp;
}

export interface JoinedRef {
  targetId: string;
  joinedAt?: Timestamp;
}

export interface ChatThread {
  id: string;
  participantIds: [string, string];
  participantNames: [string, string];
  participantUniqueIds?: [string, string];
  participantPhones?: [string, string];
  lastMessageText: string;
  lastMessageSenderId: string;
  lastMessageAt?: Timestamp;
  unreadCount0?: number;
  unreadCount1?: number;
  createdAt?: Timestamp;
}

export type MessageType = 'text' | 'photo' | 'video' | 'document' | 'sticker';

export interface MessageMediaFields {
  messageType?: MessageType;
  stickerId?: string;
  mediaId?: string;
  mediaMimeType?: string;
  mediaFileName?: string;
  mediaSizeBytes?: number;
  mediaWidth?: number;
  mediaHeight?: number;
  mediaDurationSec?: number;
  mediaChunkCount?: number;
  posterDataUrl?: string;
}

export interface ChatMessage extends MessageMediaFields {
  id: string;
  senderId: string;
  text: string;
  createdAt?: Timestamp;
}

export interface GroupThread {
  id: string;
  name: string;
  description: string;
  creatorUid: string;
  adminIds: string[];
  memberIds: string[];
  lastMessageText: string;
  lastMessageSenderId: string;
  lastMessageSenderName: string;
  lastMessageAt?: Timestamp;
  createdAt?: Timestamp;
}

export interface GroupMember {
  uid: string;
  displayName: string;
  uniqueId?: string;
  role: 'admin' | 'member';
  joinedAt?: Timestamp;
}

export interface GroupMessage extends MessageMediaFields {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  createdAt?: Timestamp;
}

export type CommunityCategory =
  | 'neighborhood'
  | 'sports'
  | 'tech'
  | 'food'
  | 'hobbies'
  | 'study'
  | 'fitness'
  | 'music'
  | 'other';

export interface Community {
  id: string;
  name: string;
  description: string;
  location: string;
  category: CommunityCategory;
  keywords: string[];
  isPublic: boolean;
  creatorUid: string;
  creatorName: string;
  memberCount: number;
  lastPostText: string;
  lastPostAt?: Timestamp;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CommunityMember {
  uid: string;
  displayName: string;
  uniqueId?: string;
  role: 'admin' | 'member';
  joinedAt?: Timestamp;
}

export interface CommunityPost {
  id: string;
  authorUid: string;
  authorName: string;
  text: string;
  createdAt?: Timestamp;
}

export type EventCategory =
  | 'badminton'
  | 'cricket'
  | 'football'
  | 'tennis'
  | 'running'
  | 'cycling'
  | 'table-tennis'
  | 'chess'
  | 'board-games'
  | 'fitness'
  | 'other';

export interface LocalEvent {
  id: string;
  title: string;
  category: EventCategory;
  note: string;
  location: string;
  eventDate: string; // YYYY-MM-DD
  eventTime: string; // HH:mm
  maxPlayers: number;
  participantCount: number;
  hostUid: string;
  hostName: string;
  hostUniqueId?: string;
  status: 'open' | 'cancelled';
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface EventAttendee {
  uid: string;
  displayName: string;
  uniqueId?: string;
  role: 'host' | 'player';
  joinedAt?: Timestamp;
}

export interface DirectChatPeer {
  uid: string;
  displayName: string;
  uniqueId?: string;
  phoneNumber?: string;
}
