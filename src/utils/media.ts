export const MAX_PHOTO_INPUT_BYTES = 12 * 1024 * 1024; // 12 MB raw before compression
export const MAX_VIDEO_BYTES = 4 * 1024 * 1024; // 4 MB max encoded clip for cross-device Firestore chunk sync
export const MEDIA_CHUNK_CHAR_LIMIT = 360000; // Base64 chars per Firestore doc (~270 KB raw)
export const MAX_MEDIA_CHUNKS = 16;

export const ALLOWED_PHOTO_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024; // 4 MB max document for cross-device Firestore chunk sync

export const ALLOWED_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

export const DOCUMENT_EXT_TO_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  txt: 'text/plain',
  csv: 'text/csv',
  md: 'text/markdown',
  json: 'application/json',
  rtf: 'application/rtf',
  zip: 'application/zip',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

export const ALLOWED_DOCUMENT_MIMES = new Set(Object.values(DOCUMENT_EXT_TO_MIME));

export const DOCUMENT_ACCEPT_ATTR =
  '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.md,.json,.rtf,.zip';

export interface PreparedMedia {
  blob: Blob;
  mimeType: string;
  fileName: string;
  width?: number;
  height?: number;
  durationSec?: number;
  posterDataUrl?: string;
  chunks: string[];
  totalBytes: number;
}

function sanitizeFileName(name: string, fallback: string): string {
  const clean = name.replace(/[^\w.\-\s]/g, '').trim();
  return (clean || fallback).slice(0, 120);
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== 'string') {
        reject(new Error('Failed to encode file.'));
        return;
      }
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(blob);
  });
}

function sliceIntoChunks(base64: string): string[] {
  const chunks: string[] = [];
  for (let i = 0; i < base64.length; i += MEDIA_CHUNK_CHAR_LIMIT) {
    chunks.push(base64.slice(i, i + MEDIA_CHUNK_CHAR_LIMIT));
  }
  return chunks;
}

function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode that image.'));
    };
    img.src = url;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Failed to compress image.'));
          return;
        }
        resolve(blob);
      },
      mimeType,
      quality,
    );
  });
}

export async function preparePhotoFile(file: File): Promise<PreparedMedia> {
  if (!ALLOWED_PHOTO_MIMES.has(file.type)) {
    throw new Error('Select a JPEG, PNG, WebP, or GIF image.');
  }
  if (file.size > MAX_PHOTO_INPUT_BYTES) {
    throw new Error('Image is too large (max 12 MB).');
  }

  let outputBlob: Blob = file;
  let mimeType = file.type;
  let width: number | undefined;
  let height: number | undefined;

  // Preserve animated GIFs when they already fit well under the cap
  if (file.type === 'image/gif' && file.size <= 3 * 1024 * 1024) {
    const img = await loadImage(file);
    width = img.naturalWidth || 1;
    height = img.naturalHeight || 1;
  } else {
    const img = await loadImage(file);
    const maxEdge = 1280;
    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight));
    const targetW = Math.max(1, Math.round(img.naturalWidth * scale));
    const targetH = Math.max(1, Math.round(img.naturalHeight * scale));
    width = targetW;
    height = targetH;

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Image compression unavailable.');
    ctx.drawImage(img, 0, 0, targetW, targetH);

    let quality = 0.82;
    mimeType = 'image/webp';
    outputBlob = await canvasToBlob(canvas, mimeType, quality);
    if (outputBlob.type !== 'image/webp') {
      mimeType = 'image/jpeg';
      outputBlob = await canvasToBlob(canvas, mimeType, quality);
    }

    // Step down quality if still large
    while (outputBlob.size > 850 * 1024 && quality > 0.45) {
      quality -= 0.12;
      outputBlob = await canvasToBlob(canvas, mimeType, quality);
    }
  }

  if (outputBlob.size > MAX_VIDEO_BYTES) {
    throw new Error('Compressed photo is still too large. Pick a smaller image.');
  }

  const base64 = await blobToBase64(outputBlob);
  const chunks = sliceIntoChunks(base64);
  if (chunks.length > MAX_MEDIA_CHUNKS) {
    throw new Error('Image exceeds maximum upload size.');
  }

  return {
    blob: outputBlob,
    mimeType,
    fileName: sanitizeFileName(file.name, 'photo.webp'),
    width,
    height,
    chunks,
    totalBytes: outputBlob.size,
  };
}

function extractVideoMetadata(
  file: File,
): Promise<{ width: number; height: number; durationSec: number; posterDataUrl?: string }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';

    let settled = false;
    const finish = (meta: {
      width: number;
      height: number;
      durationSec: number;
      posterDataUrl?: string;
    }) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      resolve(meta);
    };

    const timer = window.setTimeout(() => {
      finish({ width: 0, height: 0, durationSec: 0 });
    }, 4000);

    video.onloadeddata = () => {
      window.clearTimeout(timer);
      const width = video.videoWidth || 0;
      const height = video.videoHeight || 0;
      const durationSec = Number.isFinite(video.duration)
        ? Math.min(300, Math.round(video.duration * 10) / 10)
        : 0;

      let posterDataUrl: string | undefined;
      if (width > 0 && height > 0) {
        try {
          const maxPoster = 480;
          const scale = Math.min(1, maxPoster / Math.max(width, height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(width * scale));
          canvas.height = Math.max(1, Math.round(height * scale));
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const urlData = canvas.toDataURL('image/jpeg', 0.65);
            if (urlData.length <= 85000) {
              posterDataUrl = urlData;
            }
          }
        } catch {
          // Poster extraction optional
        }
      }
      finish({ width, height, durationSec, posterDataUrl });
    };

    video.onerror = () => {
      window.clearTimeout(timer);
      finish({ width: 0, height: 0, durationSec: 0 });
    };

    video.src = url;
  });
}

export async function prepareVideoFile(file: File): Promise<PreparedMedia> {
  if (!ALLOWED_VIDEO_MIMES.has(file.type)) {
    throw new Error('Select an MP4, WebM, or MOV video clip.');
  }
  if (file.size > MAX_VIDEO_BYTES) {
    throw new Error('Video clip must be 4 MB or smaller for instant chat sync.');
  }

  const meta = await extractVideoMetadata(file);
  const base64 = await blobToBase64(file);
  const chunks = sliceIntoChunks(base64);
  if (chunks.length > MAX_MEDIA_CHUNKS) {
    throw new Error('Video clip is too large to send. Try a shorter clip.');
  }

  return {
    blob: file,
    mimeType: file.type,
    fileName: sanitizeFileName(file.name, 'video.mp4'),
    width: meta.width > 0 ? meta.width : undefined,
    height: meta.height > 0 ? meta.height : undefined,
    durationSec: meta.durationSec > 0 ? meta.durationSec : undefined,
    posterDataUrl: meta.posterDataUrl,
    chunks,
    totalBytes: file.size,
  };
}

export const STATUS_MAX_VIDEO_DURATION_SEC = 30;
export const STATUS_MAX_DAILY_COUNT = 5;
export const STATUS_LIFETIME_HOURS = 12;
export const STATUS_CAPTION_MAX_LEN = 200;

export async function prepareStatusVideoFile(file: File): Promise<PreparedMedia> {
  if (!ALLOWED_VIDEO_MIMES.has(file.type)) {
    throw new Error('Select an MP4, WebM, or MOV video clip.');
  }
  if (file.size > MAX_VIDEO_BYTES) {
    throw new Error('Status video must be 4 MB or smaller.');
  }

  const meta = await extractVideoMetadata(file);
  if (!meta.durationSec || meta.durationSec <= 0) {
    throw new Error(
      'Could not verify video duration. Please pick a standard MP4 or WebM clip under 30 seconds.',
    );
  }
  if (meta.durationSec > STATUS_MAX_VIDEO_DURATION_SEC + 0.5) {
    throw new Error(
      `Status videos must be 30 seconds or shorter (selected video is ${Math.ceil(meta.durationSec)}s).`,
    );
  }

  const base64 = await blobToBase64(file);
  const chunks = sliceIntoChunks(base64);
  if (chunks.length < 1 || chunks.length > MAX_MEDIA_CHUNKS) {
    throw new Error('Video clip is too large. Try a shorter clip under 30 seconds.');
  }

  return {
    blob: file,
    mimeType: file.type,
    fileName: sanitizeFileName(file.name, 'status.mp4'),
    width: meta.width > 0 ? meta.width : undefined,
    height: meta.height > 0 ? meta.height : undefined,
    durationSec: Math.min(STATUS_MAX_VIDEO_DURATION_SEC, meta.durationSec),
    posterDataUrl: meta.posterDataUrl,
    chunks,
    totalBytes: file.size,
  };
}

export function base64ToBlobUrl(base64: string, mimeType: string): string {
  const byteChars = atob(base64);
  const chunkSize = 8192;
  const byteArrays: BlobPart[] = [];
  for (let offset = 0; offset < byteChars.length; offset += chunkSize) {
    const slice = byteChars.slice(offset, offset + chunkSize);
    const byteNumbers = new Uint8Array(slice.length);
    for (let i = 0; i < slice.length; i += 1) {
      byteNumbers[i] = slice.charCodeAt(i);
    }
    byteArrays.push(byteNumbers);
  }
  return URL.createObjectURL(new Blob(byteArrays, { type: mimeType }));
}

export function formatBytesCompact(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDurationCompact(sec?: number): string {
  if (!sec || sec <= 0) return '';
  const total = Math.round(sec);
  const m = Math.floor(total / 60);
  const s = String(total % 60).padStart(2, '0');
  return `${m}:${s}`;
}

export function resolveDocumentMime(file: File): string | null {
  if (file.type && ALLOWED_DOCUMENT_MIMES.has(file.type)) {
    return file.type;
  }
  const dot = file.name.lastIndexOf('.');
  if (dot >= 0 && dot < file.name.length - 1) {
    const ext = file.name.slice(dot + 1).toLowerCase();
    const mapped = DOCUMENT_EXT_TO_MIME[ext];
    if (mapped) return mapped;
  }
  return null;
}

export async function prepareDocumentFile(file: File): Promise<PreparedMedia> {
  const mimeType = resolveDocumentMime(file);
  if (!mimeType) {
    throw new Error(
      'Supported documents: PDF, DOC, DOCX, XLS, XLSX, PPT, PPTX, TXT, CSV, MD, JSON, RTF, or ZIP.',
    );
  }
  if (file.size < 1) {
    throw new Error('Selected document is empty.');
  }
  if (file.size > MAX_DOCUMENT_BYTES) {
    throw new Error('Document must be 4 MB or smaller for chat sync.');
  }

  const base64 = await blobToBase64(file);
  const chunks = sliceIntoChunks(base64);
  if (chunks.length < 1 || chunks.length > MAX_MEDIA_CHUNKS) {
    throw new Error('Document is too large to send.');
  }

  return {
    blob: file.slice(0, file.size, mimeType),
    mimeType,
    fileName: sanitizeFileName(file.name, 'document'),
    chunks,
    totalBytes: file.size,
  };
}

export function getDocumentTypeBadge(
  fileName?: string,
  mimeType?: string,
): { label: string; colorClass: string } {
  const lowerName = (fileName || '').toLowerCase();
  const dot = lowerName.lastIndexOf('.');
  const ext = dot >= 0 ? lowerName.slice(dot + 1) : '';

  if (mimeType === 'application/pdf' || ext === 'pdf') {
    return { label: 'PDF', colorClass: 'bg-rose-500/20 text-rose-300 border-rose-500/30' };
  }
  if (
    mimeType === 'application/msword' ||
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    ext === 'doc' ||
    ext === 'docx'
  ) {
    return { label: ext === 'doc' ? 'DOC' : 'DOCX', colorClass: 'bg-sky-500/20 text-sky-300 border-sky-500/30' };
  }
  if (
    mimeType === 'application/vnd.ms-excel' ||
    mimeType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    ext === 'xls' ||
    ext === 'xlsx'
  ) {
    return { label: ext === 'xls' ? 'XLS' : 'XLSX', colorClass: 'bg-teal-500/20 text-teal-300 border-teal-500/30' };
  }
  if (
    mimeType === 'application/vnd.ms-powerpoint' ||
    mimeType === 'application/vnd.openxmlformats-officedocument.presentationml.presentation' ||
    ext === 'ppt' ||
    ext === 'pptx'
  ) {
    return { label: ext === 'ppt' ? 'PPT' : 'PPTX', colorClass: 'bg-amber-500/20 text-amber-300 border-amber-500/30' };
  }
  if (mimeType === 'application/zip' || ext === 'zip') {
    return { label: 'ZIP', colorClass: 'bg-violet-500/20 text-violet-300 border-violet-500/30' };
  }
  if (mimeType === 'text/csv' || ext === 'csv') {
    return { label: 'CSV', colorClass: 'bg-teal-500/20 text-teal-300 border-teal-500/30' };
  }
  if (mimeType === 'application/json' || ext === 'json') {
    return { label: 'JSON', colorClass: 'bg-amber-500/20 text-amber-300 border-amber-500/30' };
  }
  if (mimeType === 'text/markdown' || ext === 'md') {
    return { label: 'MD', colorClass: 'bg-sky-500/20 text-sky-300 border-sky-500/30' };
  }
  if (mimeType === 'application/rtf' || ext === 'rtf') {
    return { label: 'RTF', colorClass: 'bg-slate-500/20 text-slate-300 border-slate-500/30' };
  }
  return { label: ext === 'txt' || mimeType === 'text/plain' ? 'TXT' : 'FILE', colorClass: 'bg-white/10 text-[#E5E7EB] border-white/15' };
}

export const MAX_VOICE_BYTES = 4 * 1024 * 1024; // 4 MB max voice note for Firestore chunk sync
export const MAX_VOICE_DURATION_SEC = 180; // 3 minutes max per voice message

export const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
  'audio/aac',
  'audio/wav',
]);

const AUDIO_MIME_TO_EXT: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/aac': 'aac',
  'audio/wav': 'wav',
};

export function pickSupportedAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

export function normalizeAudioMimeType(rawMime?: string): string {
  const base = (rawMime || '').split(';')[0].trim().toLowerCase();
  if (ALLOWED_AUDIO_MIMES.has(base)) {
    return base;
  }
  if (base === 'video/webm') return 'audio/webm';
  if (base === 'video/mp4' || base === 'audio/x-m4a' || base === 'audio/m4a') {
    return 'audio/mp4';
  }
  if (base === 'audio/x-wav') return 'audio/wav';
  if (base === 'audio/mp3') return 'audio/mpeg';
  return 'audio/webm';
}

export async function prepareVoiceBlob(
  blob: Blob,
  durationSec: number,
  preferredMime?: string,
): Promise<PreparedMedia> {
  if (!blob || blob.size < 1) {
    throw new Error('Recording is empty. Please try speaking again.');
  }
  if (blob.size > MAX_VOICE_BYTES) {
    throw new Error('Voice message is too large (max 4 MB). Try a shorter recording.');
  }

  const mimeType = normalizeAudioMimeType(blob.type || preferredMime);
  const ext = AUDIO_MIME_TO_EXT[mimeType] || 'webm';
  const safeDuration = Number.isFinite(durationSec) && durationSec > 0
    ? Math.min(MAX_VOICE_DURATION_SEC, Math.round(durationSec * 10) / 10)
    : undefined;

  const normalizedBlob = blob.slice(0, blob.size, mimeType);
  const base64 = await blobToBase64(normalizedBlob);
  const chunks = sliceIntoChunks(base64);
  if (chunks.length < 1 || chunks.length > MAX_MEDIA_CHUNKS) {
    throw new Error('Voice message exceeds maximum upload size.');
  }

  return {
    blob: normalizedBlob,
    mimeType,
    fileName: `voice-message.${ext}`,
    durationSec: safeDuration,
    chunks,
    totalBytes: normalizedBlob.size,
  };
}

export function buildWaveformBars(seed: string, count = 28): number[] {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < count; i += 1) {
    hash ^= i * 31 + 17;
    hash = Math.imul(hash, 16777619);
    const normalized = ((hash >>> 0) % 100) / 100;
    const pos = i / Math.max(1, count - 1);
    const envelope = 0.45 + 0.55 * Math.sin(Math.PI * pos);
    const height = Math.max(0.22, Math.min(1, (0.28 + normalized * 0.72) * envelope));
    bars.push(height);
  }
  return bars;
}

export const MAX_VIDEO_NOTE_DURATION_SEC = 30; // 30s max for instant hold-to-record video messages

const VIDEO_MIME_TO_EXT: Record<string, string> = {
  'video/webm': 'webm',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
};

export function pickSupportedVideoMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9,opus',
    'video/webm',
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

export function normalizeVideoMimeType(rawMime?: string): string {
  const base = (rawMime || '').split(';')[0].trim().toLowerCase();
  if (ALLOWED_VIDEO_MIMES.has(base)) {
    return base;
  }
  if (base === 'audio/webm') return 'video/webm';
  if (base === 'audio/mp4') return 'video/mp4';
  return 'video/webm';
}

export async function prepareRecordedVideoBlob(
  blob: Blob,
  durationSec: number,
  meta: {
    width?: number;
    height?: number;
    posterDataUrl?: string;
    preferredMime?: string;
  } = {},
): Promise<PreparedMedia> {
  if (!blob || blob.size < 1) {
    throw new Error('Video recording is empty. Please try again.');
  }
  if (blob.size > MAX_VIDEO_BYTES) {
    throw new Error('Video message is too large (max 4 MB). Try a shorter clip.');
  }

  const mimeType = normalizeVideoMimeType(blob.type || meta.preferredMime);
  const ext = VIDEO_MIME_TO_EXT[mimeType] || 'webm';
  const safeDuration = Number.isFinite(durationSec) && durationSec > 0
    ? Math.min(MAX_VIDEO_NOTE_DURATION_SEC, Math.round(durationSec * 10) / 10)
    : undefined;

  const normalizedBlob = blob.slice(0, blob.size, mimeType);
  const base64 = await blobToBase64(normalizedBlob);
  const chunks = sliceIntoChunks(base64);
  if (chunks.length < 1 || chunks.length > MAX_MEDIA_CHUNKS) {
    throw new Error('Video message exceeds maximum upload size.');
  }

  return {
    blob: normalizedBlob,
    mimeType,
    fileName: `video-message.${ext}`,
    width: meta.width && meta.width > 0 ? meta.width : undefined,
    height: meta.height && meta.height > 0 ? meta.height : undefined,
    durationSec: safeDuration,
    posterDataUrl:
      meta.posterDataUrl && meta.posterDataUrl.length <= 85000
        ? meta.posterDataUrl
        : undefined,
    chunks,
    totalBytes: normalizedBlob.size,
  };
}


