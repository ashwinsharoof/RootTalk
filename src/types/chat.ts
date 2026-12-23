import type { Timestamp } from 'firebase/firestore';

export type AppSection = 'chats' | 'groups' | 'connect' | 'communities' | 'events';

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

export interface PhoneDirectoryEntry {
  uid: string;
  phoneNumber: string;
  uniqueId?: string;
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

export type MessageType =
  | 'text'
  | 'photo'
  | 'video'
  | 'document'
  | 'voice'
  | 'sticker'
  | 'location'
  | 'event_request';

export type EventJoinRequestStatus = 'pending' | 'accepted' | 'declined';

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
  locationLat?: number;
  locationLng?: number;
  locationAccuracyM?: number;
  locationLabel?: string;
  eventId?: string;
  eventTitle?: string;
  eventRequestUid?: string;
  eventRequestStatus?: EventJoinRequestStatus;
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
  channelType?: 'community' | 'business';
  businessId?: string;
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
  postType?: 'update' | 'offer';
  offerTitle?: string;
  offerCode?: string;
  offerExpiry?: string;
  photoMediaId?: string;
  photoMimeType?: string;
  photoFileName?: string;
  photoWidth?: number;
  photoHeight?: number;
  createdAt?: Timestamp;
}

export type EventCategory =
  | 'trip'
  | 'wedding'
  | 'celebration'
  | 'meetup'
  | 'workshop'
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
  city?: string;
  lat?: number;
  lng?: number;
  mapUrl?: string;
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

export interface EventJoinRequest {
  uid: string;
  displayName: string;
  uniqueId?: string;
  note?: string;
  status: EventJoinRequestStatus;
  chatId: string;
  messageId?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface DirectChatPeer {
  uid: string;
  displayName: string;
  uniqueId?: string;
  phoneNumber?: string;
}

export type CallType = 'audio' | 'video';

export type CallStatus = 'ringing' | 'active' | 'declined' | 'ended' | 'missed';

export interface SessionDescriptionPayload {
  type: 'offer' | 'answer';
  sdp: string;
}

export interface RtcIceCandidatePayload {
  candidate: string;
  sdpMid?: string;
  sdpMLineIndex?: number;
  createdAt?: Timestamp;
}

export interface CallSession {
  id: string;
  chatId: string;
  callerId: string;
  callerName: string;
  callerUniqueId?: string;
  calleeId: string;
  calleeName: string;
  callType: CallType;
  status: CallStatus;
  offer?: SessionDescriptionPayload;
  answer?: SessionDescriptionPayload;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  endedAt?: Timestamp;
}

export interface IncomingCallInvite {
  callId: string;
  chatId: string;
  callerId: string;
  callerName: string;
  callerUniqueId?: string;
  calleeId: string;
  callType: CallType;
  createdAt?: Timestamp;
}

export interface ActiveCallContext {
  role: 'caller' | 'callee';
  chatId: string;
  callId?: string;
  callType: CallType;
  peer: DirectChatPeer;
}

export type BusinessCategory =
  | 'salon'
  | 'cafe'
  | 'restaurant'
  | 'gym'
  | 'clinic'
  | 'grocery'
  | 'bakery'
  | 'auto'
  | 'electronics'
  | 'pharmacy'
  | 'other';

export interface BusinessMediaItem {
  id: string;
  mediaType: 'photo' | 'video';
  mimeType: string;
  fileName: string;
  sizeBytes: number;
  chunkCount: number;
  width?: number;
  height?: number;
  durationSec?: number;
}

export interface LocalBusiness {
  id: string;
  name: string;
  category: BusinessCategory;
  customCategory?: string;
  description: string;
  address: string;
  hours?: string;
  contactPhone?: string;
  website?: string;
  contactEmail?: string;
  mediaItems?: BusinessMediaItem[];
  keywords: string[];
  lat: number;
  lng: number;
  ownerUid: string;
  ownerName: string;
  ownerUniqueId?: string;
  channelId?: string;
  ratingSum: number;
  reviewCount: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface BusinessReview {
  id: string;
  reviewerUid: string;
  reviewerName: string;
  reviewerUniqueId?: string;
  rating: number;
  comment: string;
  reviewerLat: number;
  reviewerLng: number;
  distanceMeters: number;
  verifiedOnSite: boolean;
  createdAt?: Timestamp;
}

export type StatusMediaType = 'photo' | 'video';

export interface StatusItem {
  id: string;
  ownerUid: string;
  ownerName: string;
  ownerUniqueId?: string;
  mediaType: StatusMediaType;
  mimeType: string;
  fileName: string;
  sizeBytes: number;
  chunkCount: number;
  width?: number;
  height?: number;
  durationSec?: number;
  posterDataUrl?: string;
  caption?: string;
  quotaDate: string; // UTC YYYY-MM-DD
  createdAt?: Timestamp;
  expiresAt?: Timestamp;
}

export interface StatusQuota {
  dateKey: string; // UTC YYYY-MM-DD
  count: number;
  updatedAt?: Timestamp;
}

export type AvailabilitySticker =
  | 'office'
  | 'busy'
  | 'lunch'
  | 'meeting'
  | 'remote'
  | 'focus'
  | 'break'
  | 'commute'
  | 'vacation'
  | 'custom';

export interface UserAvailabilityStatus {
  uid: string;
  sticker: AvailabilitySticker;
  text: string;
  expiresAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type ConnectCategory =
  | 'food-hospitality'
  | 'business'
  | 'tech'
  | 'marketing'
  | 'finance-legal'
  | 'design'
  | 'career'
  | 'health-fitness'
  | 'education'
  | 'real-estate'
  | 'other';

export type ConnectCurrency = 'INR' | 'USD';

export type ExpertProofType = 'link' | 'pdf' | 'image';

export interface ExpertProofItem {
  id: string;
  type: ExpertProofType;
  title: string;
  url?: string;
  mediaId?: string;
  mimeType?: string;
  fileName?: string;
  sizeBytes?: number;
  chunkCount?: number;
}

export interface ConnectExpert {
  uid: string;
  displayName: string;
  uniqueId?: string;
  headline: string;
  bio: string;
  category: ConnectCategory;
  customCategory?: string;
  skills: string[];
  proofs?: ExpertProofItem[];
  city: string;
  experienceYears: number;
  hourlyRate: number;
  currency: ConnectCurrency;
  paymentNote?: string;
  sessionCount: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CourseLesson {
  id: string;
  title: string;
  mediaType: 'pdf' | 'video';
  mimeType: string;
  fileName: string;
  sizeBytes: number;
  chunkCount: number;
  durationSec?: number;
}

export interface ConnectCourse {
  id: string;
  creatorUid: string;
  creatorName: string;
  creatorUniqueId?: string;
  title: string;
  description: string;
  category: ConnectCategory;
  customCategory?: string;
  city?: string;
  price: number;
  currency: ConnectCurrency;
  lessons: CourseLesson[];
  enrolledCount: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CourseEnrollment {
  uid: string;
  displayName: string;
  courseId: string;
  pricePaid: number;
  currency: ConnectCurrency;
  paymentStatus: 'free' | 'recorded';
  enrolledAt?: Timestamp;
}

export type ConnectBookingStatus =
  | 'pending'
  | 'confirmed'
  | 'completed'
  | 'cancelled';

export interface ConnectBooking {
  id: string;
  expertUid: string;
  expertName: string;
  expertUniqueId?: string;
  clientUid: string;
  clientName: string;
  clientUniqueId?: string;
  category: ConnectCategory;
  city: string;
  topic: string;
  bookingDate: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  durationMinutes: number;
  hourlyRate: number;
  currency: ConnectCurrency;
  paymentStatus: 'pending_payment' | 'free';
  status: ConnectBookingStatus;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface UserPhotoSet {
  uid: string;
  photos: string[]; // up to 3 compressed JPEG/WebP data URLs
  primaryIndex: number; // 0..2
  updatedAt?: Timestamp;
}
