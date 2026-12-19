import type { Timestamp } from 'firebase/firestore';

export const UNIQUE_ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const UNIQUE_ID_REGEX = /^RT-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;
export const DISPLAY_NAME_MAX_LEN = 50;
export const MESSAGE_MAX_LEN = 2000;

export function generateUniqueUserId(): string {
  const randomBytes = new Uint32Array(8);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(randomBytes);
  } else {
    for (let i = 0; i < 8; i += 1) {
      randomBytes[i] = Math.floor(Math.random() * 0xffffffff);
    }
  }
  const chars = Array.from(
    randomBytes,
    (val) => UNIQUE_ID_ALPHABET[val % UNIQUE_ID_ALPHABET.length],
  ).join('');
  return `RT-${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}

export function normalizeUniqueId(input: string): string {
  const cleaned = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  let body = cleaned;
  if (body.startsWith('RT') && body.length === 10) {
    body = body.slice(2);
  }
  if (body.length === 8) {
    return `RT-${body.slice(0, 4)}-${body.slice(4, 8)}`;
  }
  return input.trim().toUpperCase();
}

export function isValidUniqueId(id: string): boolean {
  return UNIQUE_ID_REGEX.test(id);
}

export function makeCanonicalChatId(uidA: string, uidB: string): string {
  return uidA < uidB ? `${uidA}_${uidB}` : `${uidB}_${uidA}`;
}

export function formatTimeShort(ts?: Timestamp | null): string {
  if (!ts) return 'Sending...';
  const date = ts.toDate();
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatRelativeDate(ts?: Timestamp | null): string {
  if (!ts) return '';
  const date = ts.toDate();
  const now = new Date();
  const isSameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (isSameDay) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}
