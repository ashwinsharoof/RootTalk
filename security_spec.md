# Security Specification & Payload-First TDD

## 1. Data Invariants

1. **Verified Phone Identity**: Only users authenticated with a verified phone number (`request.auth != null && request.auth.token.phone_number != null`) can create profiles, lookup entries, contacts, chats, or messages.
2. **Owner-Only Profile & Contacts**: `/users/{userId}` and `/users/{userId}/contacts/{contactUid}` are strictly private to `request.auth.uid == userId`. No blanket `list` is ever allowed on `/users` or `/phoneDirectory`.
3. **Directory Integrity**: A user can only create/update `/phoneDirectory/{phoneKey}` when `phoneKey == 'p_' + phoneNumberDigits` and `phoneNumber == request.auth.token.phone_number` and `uid == request.auth.uid`.
4. **Canonical 1-on-1 Rooms**: `/chats/{chatId}` must have exactly 2 distinct sorted UIDs in `participantIds`, where `chatId == participantIds[0] + '_' + participantIds[1]`, `request.auth.uid in participantIds`, and both participant profile documents exist.
5. **Master Gate on Messages**: `/chats/{chatId}/messages/{messageId}` can only be read or created by a user whose `request.auth.uid` is in the parent `chats/{chatId}` document's `participantIds` (using `getAfter` on create so atomic first-message batches succeed while non-participants are blocked). Messages are append-only (`update`/`delete` denied).
6. **Temporal & Schema Strictness**: Every write enforces `keys().hasAll(...)` + `keys().hasOnly(...)`, string length bounds, ID regex (`^[a-zA-Z0-9_\\-]+$`), and server timestamps (`request.time`).

## 2. The "Dirty Dozen" Attack Payloads

1. **Identity Spoofing on User Create**: User A tries to create `/users/{userB}` with `uid: userB`.
2. **Phone Claim Spoofing in Directory**: User A (`+14155550101`) tries to register `/phoneDirectory/p_14155550102` pointing to User A's UID.
3. **Directory Scraping**: Signed-in User A attempts `list` on `/phoneDirectory` or `/users`.
4. **Shadow Field Injection**: User A creates `/users/{userA}` with an extra `{ isAdmin: true }` field.
5. **Orphaned Contact Creation**: User A tries to add `/users/{userA}/contacts/nonexistentUid` where `/users/nonexistentUid` does not exist.
6. **Self-Chat / Duplicate Room Forgery**: User A creates `/chats/fake_room_id` where `chatId != sortedUid1_sortedUid2` or `participantIds` has 1 or 3 entries.
7. **Unauthorized Chat Eavesdrop**: User C tries to `get` or `list` `/chats/{uidA_uidB}` or `/chats/{uidA_uidB}/messages`.
8. **Message Sender Impersonation**: User A (participant in `uidA_uidB`) tries to write a message with `senderId: userB`.
9. **Client Timestamp Forgery**: User A creates a message with a backdated `createdAt` not equal to `request.time`.
10. **Immutable Field Tampering on Chat Update**: User A tries to change `participantIds` or `createdAt` during a chat update.
11. **Denial-of-Wallet Oversized Payload**: User A sends a 10,000-character message or 1KB `chatId`.
12. **Message History Tampering**: User A tries to `update` or `delete` a previously sent message in `/chats/{chatId}/messages/{msgId}`.
