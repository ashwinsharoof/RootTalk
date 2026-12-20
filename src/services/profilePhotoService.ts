import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { UserPhotoSet } from '../types/chat';

export const MAX_PROFILE_PHOTOS = 3;
export const MAX_PROFILE_PHOTO_DATA_URL_LEN = 180000;
const TARGET_MAX_PHOTO_CHARS = 140000;

function isValidImageDataUrl(url: unknown): url is string {
  return (
    typeof url === 'string' &&
    url.length >= 32 &&
    url.length <= MAX_PROFILE_PHOTO_DATA_URL_LEN &&
    (url.startsWith('data:image/jpeg;base64,') ||
      url.startsWith('data:image/webp;base64,'))
  );
}

export function getPrimaryPhotoUrl(
  photoSet: UserPhotoSet | undefined | null,
): string | null {
  if (!photoSet || !Array.isArray(photoSet.photos) || photoSet.photos.length === 0) {
    return null;
  }
  const idx =
    photoSet.primaryIndex >= 0 && photoSet.primaryIndex < photoSet.photos.length
      ? photoSet.primaryIndex
      : 0;
  const candidate = photoSet.photos[idx];
  return isValidImageDataUrl(candidate) ? candidate : null;
}

export function getSafePhotoList(
  photoSet: UserPhotoSet | undefined | null,
): string[] {
  if (!photoSet || !Array.isArray(photoSet.photos)) return [];
  return photoSet.photos.filter(isValidImageDataUrl).slice(0, MAX_PROFILE_PHOTOS);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read the selected image.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Invalid or unsupported image file.'));
    img.src = src;
  });
}

export async function compressProfilePhoto(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please select an image file (JPG, PNG, or WebP).');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('Please choose an image smaller than 15 MB.');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(rawDataUrl);

  const sizes = [480, 400, 320, 256];
  const qualities = [0.8, 0.72, 0.62, 0.5];

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Image processing is unavailable in this browser.');
  }

  for (const maxSide of sizes) {
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || maxSide) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || maxSide) * scale));

    canvas.width = width;
    canvas.height = height;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    for (const q of qualities) {
      const encoded = canvas.toDataURL('image/jpeg', q);
      if (encoded.length <= TARGET_MAX_PHOTO_CHARS && isValidImageDataUrl(encoded)) {
        return encoded;
      }
    }
  }

  const fallback = canvas.toDataURL('image/jpeg', 0.42);
  if (isValidImageDataUrl(fallback)) {
    return fallback;
  }

  throw new Error('Could not compress this image small enough. Try another photo.');
}

export function observeAllUserPhotos(
  onUpdate: (byUid: Map<string, UserPhotoSet>) => void,
): Unsubscribe {
  const q = query(collection(db, 'userPhotos'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const map = new Map<string, UserPhotoSet>();
      for (const d of snap.docs) {
        const data = d.data() as UserPhotoSet;
        map.set(d.id, { ...data, uid: d.id });
      }
      onUpdate(map);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'userPhotos');
    },
  );
}

export async function saveUserPhotos(
  uid: string,
  photos: string[],
  primaryIndex: number,
): Promise<void> {
  const cleanPhotos = photos
    .filter(isValidImageDataUrl)
    .slice(0, MAX_PROFILE_PHOTOS);
  const path = `userPhotos/${uid}`;

  try {
    if (cleanPhotos.length === 0) {
      await deleteDoc(doc(db, 'userPhotos', uid));
      return;
    }

    const safeIndex =
      primaryIndex >= 0 && primaryIndex < cleanPhotos.length ? primaryIndex : 0;

    await setDoc(doc(db, 'userPhotos', uid), {
      uid,
      photos: cleanPhotos,
      primaryIndex: safeIndex,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
