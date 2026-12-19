/**
 * Security Rule Test Matrix (Payload-First TDD Reference for @firebase/rules-unit-testing)
 * Verifies all "Dirty Dozen" adversarial payloads are rejected with PERMISSION_DENIED.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  actorUid: string | null;
  actorPhone?: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const dirtyDozenCases: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Identity Spoofing on User Create',
    operation: 'create',
    path: '/users/userB',
    actorUid: 'userA',
    actorPhone: '+14155550101',
    payload: { uid: 'userB', phoneNumber: '+14155550101', displayName: 'Fake' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Phone Claim Spoofing in Directory',
    operation: 'create',
    path: '/phoneDirectory/p_14155550102',
    actorUid: 'userA',
    actorPhone: '+14155550101',
    payload: { uid: 'userA', phoneNumber: '+14155550102', displayName: 'Spoof' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Directory Scraping via List',
    operation: 'list',
    path: '/phoneDirectory',
    actorUid: 'userA',
    actorPhone: '+14155550101',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow Field Injection on Profile',
    operation: 'create',
    path: '/users/userA',
    actorUid: 'userA',
    actorPhone: '+14155550101',
    payload: { uid: 'userA', phoneNumber: '+14155550101', displayName: 'A', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Orphaned Contact Creation',
    operation: 'create',
    path: '/users/userA/contacts/ghostUid',
    actorUid: 'userA',
    actorPhone: '+14155550101',
    payload: { contactUid: 'ghostUid', phoneNumber: '+14155559999', nickname: 'Ghost' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Non-Canonical Chat Room Forgery',
    operation: 'create',
    path: '/chats/custom_room_1',
    actorUid: 'userA',
    actorPhone: '+14155550101',
    payload: { participantIds: ['userA', 'userB'] },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Unauthorized Chat Eavesdrop',
    operation: 'get',
    path: '/chats/userA_userB/messages/msg1',
    actorUid: 'userC',
    actorPhone: '+14155550103',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Message Sender Impersonation',
    operation: 'create',
    path: '/chats/userA_userB/messages/msg2',
    actorUid: 'userA',
    actorPhone: '+14155550101',
    payload: { senderId: 'userB', text: 'Impersonated text' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Client Timestamp Forgery',
    operation: 'create',
    path: '/chats/userA_userB/messages/msg3',
    actorUid: 'userA',
    actorPhone: '+14155550101',
    payload: { senderId: 'userA', text: 'Hello', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Immutable Participant List Tampering',
    operation: 'update',
    path: '/chats/userA_userB',
    actorUid: 'userA',
    actorPhone: '+14155550101',
    payload: { participantIds: ['userA', 'userC'] },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Denial-of-Wallet Oversized Message',
    operation: 'create',
    path: '/chats/userA_userB/messages/msg4',
    actorUid: 'userA',
    actorPhone: '+14155550101',
    payload: { senderId: 'userA', text: 'x'.repeat(2500) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Message History Tampering',
    operation: 'delete',
    path: '/chats/userA_userB/messages/msg1',
    actorUid: 'userA',
    actorPhone: '+14155550101',
    expected: 'PERMISSION_DENIED',
  },
];
