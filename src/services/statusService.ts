import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  StatusItem,
  StatusMediaType,
  StatusQuota,
  UserProfile,
} from '../types/chat';
import {
  base64ToBlobUrl,
  STATUS_CAPTION_MAX_LEN,
  STATUS_LIFETIME_HOURS,
  STATUS_MAX_DAILY_COUNT,
  STATUS_MAX_VIDEO_DURATION_SEC,
  type PreparedMedia,
} from '../utils/media';
import { DISPLAY_NAME_MAX_LEN, isValidUniqueId } from '../utils/userId';

export const STATUS_LIFETIME_MS = STATUS_LIFETIME_HOURS * 60 * 60 * 1000;

export function getUtcDateKey(date: Date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isStatusActive(status: StatusItem, nowMs: number = Date.now()): boolean {
  const expMs = status.expiresAt?.toMillis();
  if (typeof expMs !== 'number') return false;
  return expMs > nowMs;
}

export function formatStatusTimeRemaining(
  expiresAt?: Timestamp,
  nowMs: number = Date.now(),
): string {
  const expMs = expiresAt?.toMillis();
  if (typeof expMs !== 'number') return '';
  const diffMs = expMs - nowMs;
  if (diffMs <= 0) return 'Expired';
  const totalMin = Math.ceil(diffMs / 60000);
  if (totalMin < 60) return `${totalMin}m left`;
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return mins === 0 ? `${hours}h left` : `${hours}h ${mins}m left`;
}

export function formatStatusTimeAgo(
  createdAt?: Timestamp,
  nowMs: number = Date.now(),
): string {
  const ms = createdAt?.toMillis();
  if (typeof ms !== 'number') return 'Just now';
  const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr}h ago`;
}

const viewedStorageKey = (uid: string) => `rt_viewed_statuses_${uid}`;

export function loadViewedStatusIds(uid: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(viewedStorageKey(uid));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((x): x is string => typeof x === 'string'));
  } catch {
    return new Set();
  }
}

export function saveViewedStatusIds(uid: string, ids: Set<string>): void {
  try {
    const trimmed = Array.from(ids).slice(-250);
    window.localStorage.setItem(viewedStorageKey(uid), JSON.stringify(trimmed));
  } catch {
    // Storage quota ignore
  }
}

const statusMediaUrlCache = new Map<string, string>();
const statusMediaInflight = new Map<string, Promise<string>>();

export function getCachedStatusMediaUrl(statusId: string): string | undefined {
  return statusMediaUrlCache.get(statusId);
}

export async function fetchStatusMediaBlobUrl(
  statusId: string,
  fallbackMime: string,
): Promise<string> {
  const cached = statusMediaUrlCache.get(statusId);
  if (cached) return cached;

  const inflight = statusMediaInflight.get(statusId);
  if (inflight) return inflight;

  const task = (async () => {
    const chunksPath = `statuses/${statusId}/chunks`;
    try {
      const snap = await getDocs(collection(db, 'statuses', statusId, 'chunks'));
      if (snap.empty) {
        throw new Error('Status media unavailable or expired.');
      }
      const ordered = snap.docs
        .map((d) => d.data() as { index: number; data: string })
        .sort((a, b) => a.index - b.index);
      const fullBase64 = ordered.map((c) => c.data).join('');
      const url = base64ToBlobUrl(fullBase64, fallbackMime);
      statusMediaUrlCache.set(statusId, url);
      return url;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, chunksPath);
    } finally {
      statusMediaInflight.delete(statusId);
    }
  })();

  statusMediaInflight.set(statusId, task);
  return task;
}

export function observeActiveStatuses(
  onUpdate: (items: StatusItem[]) => void,
): Unsubscribe {
  // Query statuses expiring after a small buffer (1 min ago) so minor clock skew never drops fresh items;
  // UI strictly filters to expiresAt > Date.now().
  const cutoff = Timestamp.fromMillis(Date.now() - 60000);
  const q = query(
    collection(db, 'statuses'),
    where('expiresAt', '>', cutoff),
    limit(150),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<StatusItem, 'id'>),
        }))
        .sort((a, b) => {
          const ta = a.createdAt?.toMillis() ?? 0;
          const tb = b.createdAt?.toMillis() ?? 0;
          return ta - tb;
        });
      onUpdate(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'statuses');
    },
  );
}

export function observeTodayStatusQuota(
  uid: string,
  dateKey: string,
  onUpdate: (count: number) => void,
): Unsubscribe {
  const ref = doc(db, 'users', uid, 'statusQuota', dateKey);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(0);
        return;
      }
      const data = snap.data() as StatusQuota;
      onUpdate(typeof data.count === 'number' ? data.count : 0);
    },
    (error) => {
      handleFirestoreError(
        error,
        OperationType.GET,
        `users/${uid}/statusQuota/${dateKey}`,
      );
    },
  );
}

export interface UploadStatusInput {
  mediaType: StatusMediaType;
  prepared: PreparedMedia;
  caption?: string;
  onProgress?: (percent: number) => void;
}

export async function uploadStatus(
  owner: UserProfile,
  input: UploadStatusInput,
): Promise<string> {
  const { mediaType, prepared, onProgress } = input;
  const dateKey = getUtcDateKey();

  if (mediaType === 'video') {
    if (
      !prepared.durationSec ||
      prepared.durationSec <= 0 ||
      prepared.durationSec > STATUS_MAX_VIDEO_DURATION_SEC + 0.5
    ) {
      throw new Error('Status videos must be 30 seconds or shorter.');
    }
  }

  const quotaRef = doc(db, 'users', owner.uid, 'statusQuota', dateKey);
  const quotaSnap = await getDoc(quotaRef);
  const existingCount = quotaSnap.exists()
    ? ((quotaSnap.data() as StatusQuota).count ?? 0)
    : 0;

  if (existingCount >= STATUS_MAX_DAILY_COUNT) {
    throw new Error(
      `Daily limit reached (${STATUS_MAX_DAILY_COUNT}/${STATUS_MAX_DAILY_COUNT}). You can post again tomorrow.`,
    );
  }

  const statusRef = doc(collection(db, 'statuses'));
  const statusId = statusRef.id;
  const path = `statuses/${statusId}`;
  const cleanCaption = input.caption?.trim().slice(0, STATUS_CAPTION_MAX_LEN);
  const expiresAt = Timestamp.fromMillis(Date.now() + STATUS_LIFETIME_MS);

  const payload: Record<string, unknown> = {
    ownerUid: owner.uid,
    ownerName: owner.displayName.slice(0, DISPLAY_NAME_MAX_LEN),
    mediaType,
    mimeType: prepared.mimeType,
    fileName: prepared.fileName,
    sizeBytes: prepared.totalBytes,
    chunkCount: prepared.chunks.length,
    quotaDate: dateKey,
    createdAt: serverTimestamp(),
    expiresAt,
  };
  if (owner.uniqueId && isValidUniqueId(owner.uniqueId)) {
    payload.ownerUniqueId = owner.uniqueId;
  }
  if (typeof prepared.width === 'number' && prepared.width > 0) {
    payload.width = Math.round(prepared.width);
  }
  if (typeof prepared.height === 'number' && prepared.height > 0) {
    payload.height = Math.round(prepared.height);
  }
  if (
    mediaType === 'video' &&
    typeof prepared.durationSec === 'number' &&
    prepared.durationSec > 0
  ) {
    payload.durationSec = Math.min(
      STATUS_MAX_VIDEO_DURATION_SEC,
      Math.round(prepared.durationSec * 10) / 10,
    );
  }
  if (prepared.posterDataUrl && prepared.posterDataUrl.length <= 90000) {
    payload.posterDataUrl = prepared.posterDataUrl;
  }
  if (cleanCaption) {
    payload.caption = cleanCaption;
  }

  try {
    const batch = writeBatch(db);
    batch.set(statusRef, payload);
    batch.set(doc(db, 'statuses', statusId, 'chunks', '0'), {
      index: 0,
      data: prepared.chunks[0],
    });
    if (quotaSnap.exists()) {
      batch.update(quotaRef, {
        count: increment(1),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(quotaRef, {
        dateKey,
        count: 1,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();

    const totalChunks = prepared.chunks.length;
    onProgress?.(Math.round((1 / totalChunks) * 100));

    for (let i = 1; i < totalChunks; i += 1) {
      await setDoc(doc(db, 'statuses', statusId, 'chunks', String(i)), {
        index: i,
        data: prepared.chunks[i],
      });
      onProgress?.(Math.round(((i + 1) / totalChunks) * 100));
    }

    return statusId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteStatus(status: StatusItem): Promise<void> {
  const path = `statuses/${status.id}`;
  try {
    // Delete chunks best-effort while parent status still exists so security rule can verify owner
    const count = Math.max(0, status.chunkCount || 0);
    for (let i = 0; i < count; i += 1) {
      try {
        await deleteDoc(doc(db, 'statuses', status.id, 'chunks', String(i)));
      } catch {
        // Ignore missing chunk
      }
    }
    await deleteDoc(doc(db, 'statuses', status.id));
    const cached = statusMediaUrlCache.get(status.id);
    if (cached) {
      URL.revokeObjectURL(cached);
      statusMediaUrlCache.delete(status.id);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
