import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  AvailabilitySticker,
  UserAvailabilityStatus,
} from '../types/chat';

export const AVAILABILITY_TEXT_MAX_LEN = 50;

export interface AvailabilityPreset {
  sticker: AvailabilitySticker;
  label: string;
  lightBg: string;
  lightText: string;
  darkBg: string;
  darkText: string;
}

export const AVAILABILITY_PRESETS: AvailabilityPreset[] = [
  {
    sticker: 'office',
    label: 'In office',
    lightBg: 'bg-sky-50 border-sky-200/80',
    lightText: 'text-sky-700',
    darkBg: 'bg-sky-500/20 border-sky-400/30',
    darkText: 'text-sky-200',
  },
  {
    sticker: 'busy',
    label: 'Busy',
    lightBg: 'bg-[#FDF1EE] border-[#F3CBC1]',
    lightText: 'text-[#B23B1E]',
    darkBg: 'bg-[#C94626]/25 border-[#EC6A4A]/40',
    darkText: 'text-[#FFD2C7]',
  },
  {
    sticker: 'lunch',
    label: 'Lunch',
    lightBg: 'bg-amber-50 border-amber-200/80',
    lightText: 'text-amber-800',
    darkBg: 'bg-amber-500/20 border-amber-400/30',
    darkText: 'text-amber-200',
  },
  {
    sticker: 'meeting',
    label: 'In a meeting',
    lightBg: 'bg-indigo-50 border-indigo-200/80',
    lightText: 'text-indigo-700',
    darkBg: 'bg-indigo-500/20 border-indigo-400/30',
    darkText: 'text-indigo-200',
  },
  {
    sticker: 'remote',
    label: 'Working remotely',
    lightBg: 'bg-teal-50 border-teal-200/80',
    lightText: 'text-teal-700',
    darkBg: 'bg-teal-500/20 border-teal-400/30',
    darkText: 'text-teal-200',
  },
  {
    sticker: 'focus',
    label: 'Focusing',
    lightBg: 'bg-violet-50 border-violet-200/80',
    lightText: 'text-violet-700',
    darkBg: 'bg-violet-500/20 border-violet-400/30',
    darkText: 'text-violet-200',
  },
  {
    sticker: 'break',
    label: 'Coffee break',
    lightBg: 'bg-orange-50 border-orange-200/80',
    lightText: 'text-orange-700',
    darkBg: 'bg-orange-500/20 border-orange-400/30',
    darkText: 'text-orange-200',
  },
  {
    sticker: 'commute',
    label: 'Commuting',
    lightBg: 'bg-slate-100 border-slate-200',
    lightText: 'text-slate-700',
    darkBg: 'bg-white/15 border-white/25',
    darkText: 'text-white',
  },
  {
    sticker: 'vacation',
    label: 'On vacation',
    lightBg: 'bg-emerald-50 border-emerald-200/80',
    lightText: 'text-emerald-700',
    darkBg: 'bg-emerald-500/20 border-emerald-400/30',
    darkText: 'text-emerald-200',
  },
  {
    sticker: 'custom',
    label: 'Custom',
    lightBg: 'bg-[#F4F6F7] border-[#E4E8EB]',
    lightText: 'text-[#526068]',
    darkBg: 'bg-white/15 border-white/20',
    darkText: 'text-white/90',
  },
];

export function getAvailabilityPreset(
  sticker: AvailabilitySticker,
): AvailabilityPreset {
  return (
    AVAILABILITY_PRESETS.find((p) => p.sticker === sticker) ??
    AVAILABILITY_PRESETS[AVAILABILITY_PRESETS.length - 1]
  );
}

export function isAvailabilityActive(
  status: UserAvailabilityStatus | undefined | null,
  nowMs: number = Date.now(),
): status is UserAvailabilityStatus {
  if (!status || !status.text?.trim()) return false;
  if (!status.expiresAt) return true;
  const expMs = status.expiresAt.toMillis();
  return typeof expMs === 'number' && expMs > nowMs;
}

export function formatAvailabilityExpiry(
  expiresAt?: Timestamp,
  nowMs: number = Date.now(),
): string {
  if (!expiresAt) return '';
  const expMs = expiresAt.toMillis();
  if (typeof expMs !== 'number' || expMs <= nowMs) return '';
  const diffMin = Math.ceil((expMs - nowMs) / 60000);
  if (diffMin < 60) return `${diffMin}m`;
  const expDate = new Date(expMs);
  const nowDate = new Date(nowMs);
  const sameDay =
    expDate.getFullYear() === nowDate.getFullYear() &&
    expDate.getMonth() === nowDate.getMonth() &&
    expDate.getDate() === nowDate.getDate();
  if (sameDay) {
    return expDate.toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
    });
  }
  return expDate.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
  });
}

export function observeAllUserAvailabilities(
  onUpdate: (byUid: Map<string, UserAvailabilityStatus>) => void,
): Unsubscribe {
  const q = query(collection(db, 'userStatuses'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const map = new Map<string, UserAvailabilityStatus>();
      for (const d of snap.docs) {
        const data = d.data() as UserAvailabilityStatus;
        map.set(d.id, { ...data, uid: d.id });
      }
      onUpdate(map);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'userStatuses');
    },
  );
}

export async function setUserAvailability(
  uid: string,
  input: {
    sticker: AvailabilitySticker;
    text: string;
    expiresAtMs: number | null;
  },
): Promise<void> {
  const cleanText = input.text.trim().slice(0, AVAILABILITY_TEXT_MAX_LEN);
  if (!cleanText) {
    throw new Error('Enter a status message.');
  }

  const payload: Record<string, unknown> = {
    uid,
    sticker: input.sticker,
    text: cleanText,
    updatedAt: serverTimestamp(),
  };

  if (input.expiresAtMs !== null) {
    if (!Number.isFinite(input.expiresAtMs) || input.expiresAtMs <= Date.now()) {
      throw new Error('Choose a future time for your status to clear.');
    }
    const maxMs = Date.now() + 365 * 24 * 60 * 60 * 1000;
    if (input.expiresAtMs > maxMs) {
      throw new Error('Expiry time must be within 1 year.');
    }
    payload.expiresAt = Timestamp.fromMillis(input.expiresAtMs);
  }

  const path = `userStatuses/${uid}`;
  try {
    await setDoc(doc(db, 'userStatuses', uid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function clearUserAvailability(uid: string): Promise<void> {
  const path = `userStatuses/${uid}`;
  try {
    await deleteDoc(doc(db, 'userStatuses', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
