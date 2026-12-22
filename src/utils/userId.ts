import type { Timestamp } from 'firebase/firestore';

export const FOUR_DIGIT_ID_REGEX = /^[0-9]{4}$/;
export const LEGACY_UNIQUE_ID_REGEX = /^RT-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;
export const DISPLAY_NAME_MAX_LEN = 50;
export const MESSAGE_MAX_LEN = 2000;

export function generateUniqueUserId(): string {
  const maxUnbiased = Math.floor(0x100000000 / 9000) * 9000;
  let value = 0;

  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    do {
      crypto.getRandomValues(buf);
      value = buf[0];
    } while (value >= maxUnbiased);
  } else {
    value = Math.floor(Math.random() * 9000);
  }

  return String(1000 + (value % 9000));
}

export function isFourDigitUniqueId(id: string): boolean {
  return FOUR_DIGIT_ID_REGEX.test(id);
}

export function isLegacyUniqueId(id: string): boolean {
  return LEGACY_UNIQUE_ID_REGEX.test(id);
}

export function normalizeUniqueId(input: string): string {
  const trimmed = input.trim();
  const hasLetters = /[A-Za-z]/.test(trimmed);
  if (!hasLetters) {
    const digitsOnly = trimmed.replace(/\D/g, '');
    if (digitsOnly.length === 4) {
      return digitsOnly;
    }
  }

  const cleaned = trimmed.toUpperCase().replace(/[^A-Z0-9]/g, '');
  let body = cleaned;
  if (body.startsWith('RT') && body.length === 10) {
    body = body.slice(2);
  }
  if (body.length === 8) {
    return `RT-${body.slice(0, 4)}-${body.slice(4, 8)}`;
  }
  return trimmed.toUpperCase();
}

export function isValidUniqueId(id: string): boolean {
  return isFourDigitUniqueId(id) || isLegacyUniqueId(id);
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
