import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Clock,
  Film,
  ImagePlus,
  Loader2,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { uploadStatus } from '../services/statusService';
import type { StatusMediaType, UserProfile } from '../types/chat';
import {
  formatBytesCompact,
  formatDurationCompact,
  preparePhotoFile,
  prepareStatusVideoFile,
  STATUS_CAPTION_MAX_LEN,
  STATUS_LIFETIME_HOURS,
  STATUS_MAX_DAILY_COUNT,
  STATUS_MAX_VIDEO_DURATION_SEC,
  type PreparedMedia,
} from '../utils/media';

interface StatusComposerModalProps {
  isOpen: boolean;
  myProfile: UserProfile;
  todayCount: number;
  initialPickType?: StatusMediaType | null;
  onClose: () => void;
  onUploaded: (statusId: string) => void;
}

export const StatusComposerModal: React.FC<StatusComposerModalProps> = ({
  isOpen,
  myProfile,
  todayCount,
  initialPickType,
  onClose,
  onUploaded,
}) => {
  const [mediaType, setMediaType] = useState<StatusMediaType | null>(null);
  const [prepared, setPrepared] = useState<PreparedMedia | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [caption, setCaption] = useState<string>('');
  const [preparing, setPreparing] = useState<boolean>(false);
  const [uploading, setUploading] = useState<boolean>(false);
  const [progressPct, setProgressPct] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const previewUrlRef = useRef<string>('');

  const remaining = Math.max(0, STATUS_MAX_DAILY_COUNT - todayCount);
  const limitReached = remaining <= 0;

  useEffect(() => {
    previewUrlRef.current = previewUrl;
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    setProgressPct(0);
    if (!limitReached && initialPickType === 'photo') {
      const t = window.setTimeout(() => photoInputRef.current?.click(), 120);
      return () => window.clearTimeout(t);
    }
    if (!limitReached && initialPickType === 'video') {
      const t = window.setTimeout(() => videoInputRef.current?.click(), 120);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [isOpen, initialPickType, limitReached]);

  const clearSelection = () => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    setPreviewUrl('');
    setPrepared(null);
    setMediaType(null);
    setErrorMsg('');
    setProgressPct(0);
  };

  const handleClose = () => {
    if (uploading) return;
    clearSelection();
    setCaption('');
    onClose();
  };

  const handlePickFile = async (
    type: StatusMediaType,
    fileList: FileList | null,
  ) => {
    const file = fileList?.[0];
    if (!file) return;
    if (limitReached) {
      setErrorMsg(
        `Daily limit reached (${STATUS_MAX_DAILY_COUNT}/${STATUS_MAX_DAILY_COUNT}). You can post again tomorrow.`,
      );
      return;
    }

    setErrorMsg('');
    setPreparing(true);
    try {
      const result =
        type === 'photo'
          ? await preparePhotoFile(file)
          : await prepareStatusVideoFile(file);
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
      setPreviewUrl(URL.createObjectURL(result.blob));
      setPrepared(result);
      setMediaType(type);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not load that file.',
      );
    } finally {
      setPreparing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (uploading || preparing) return;
    if (limitReached) {
      setErrorMsg(
        `Daily limit reached (${STATUS_MAX_DAILY_COUNT}/${STATUS_MAX_DAILY_COUNT}). You can post again tomorrow.`,
      );
      return;
    }
    if (!prepared || !mediaType) {
      setErrorMsg('Choose a photo or a video up to 30 seconds.');
      return;
    }

    setErrorMsg('');
    setUploading(true);
    setProgressPct(5);
    try {
      const statusId = await uploadStatus(myProfile, {
        mediaType,
        prepared,
        caption,
        onProgress: (pct) => setProgressPct(pct),
      });
      clearSelection();
      setCaption('');
      onUploaded(statusId);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not post status.',
      );
    } finally {
      setUploading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="status-composer-title"
    >
      <div className="w-full sm:max-w-md max-h-[92dvh] rounded-t-3xl sm:rounded-3xl bg-white border border-[#E4E8EB] shadow-2xl flex flex-col overflow-hidden">
        <div className="w-10 h-1 rounded-full bg-[#E4E8EB] mx-auto mt-3 sm:hidden shrink-0" />

        <div className="px-5 py-4 border-b border-[#E4E8EB] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-2xl bg-[#0B1A1F] flex items-center justify-center text-[#EC6A4A] shrink-0">
              <Camera className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2
                id="status-composer-title"
                className="font-display text-base font-bold text-[#0E1C21]"
              >
                Add Status
              </h2>
              <p className="text-[11px] text-[#64747C] inline-flex items-center gap-1">
                <Clock className="w-3 h-3 text-[#C94626]" />
                Visible for {STATUS_LIFETIME_HOURS} hrs · {todayCount}/{STATUS_MAX_DAILY_COUNT} today
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={uploading}
            onClick={handleClose}
            aria-label="Close status composer"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-[#64747C] hover:text-[#0E1C21] hover:bg-[#F4F6F7] cursor-pointer transition-colors disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex-1 overflow-y-auto p-5 space-y-4"
        >
          <input
            ref={photoInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            className="hidden"
            onChange={(e) => {
              void handlePickFile('photo', e.target.files);
              e.target.value = '';
            }}
          />
          <input
            ref={videoInputRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime"
            className="hidden"
            onChange={(e) => {
              void handlePickFile('video', e.target.files);
              e.target.value = '';
            }}
          />

          {limitReached && (
            <div className="rounded-2xl bg-[#FDF1EE] border border-[#F3CBC1] px-4 py-3 text-xs text-[#B23B1E] font-medium">
              You have used all {STATUS_MAX_DAILY_COUNT} status uploads for today.
              You can upload again tomorrow.
            </div>
          )}

          {!prepared ? (
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={limitReached || preparing}
                onClick={() => photoInputRef.current?.click()}
                className="min-h-[128px] rounded-2xl bg-[#F4F6F7] border border-dashed border-[#CBD5E1] hover:border-[#C94626] hover:bg-[#FDF1EE]/50 flex flex-col items-center justify-center gap-2 p-4 cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {preparing ? (
                  <Loader2 className="w-6 h-6 animate-spin text-[#C94626]" />
                ) : (
                  <span className="w-11 h-11 rounded-full bg-white shadow-sm flex items-center justify-center text-[#C94626]">
                    <ImagePlus className="w-5 h-5" />
                  </span>
                )}
                <span className="text-xs font-bold text-[#0E1C21]">Photo</span>
                <span className="text-[10px] text-[#64747C]">
                  JPEG, PNG, WebP, GIF
                </span>
              </button>

              <button
                type="button"
                disabled={limitReached || preparing}
                onClick={() => videoInputRef.current?.click()}
                className="min-h-[128px] rounded-2xl bg-[#F4F6F7] border border-dashed border-[#CBD5E1] hover:border-[#C94626] hover:bg-[#FDF1EE]/50 flex flex-col items-center justify-center gap-2 p-4 cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {preparing ? (
                  <Loader2 className="w-6 h-6 animate-spin text-[#C94626]" />
                ) : (
                  <span className="w-11 h-11 rounded-full bg-white shadow-sm flex items-center justify-center text-[#C94626]">
                    <Video className="w-5 h-5" />
                  </span>
                )}
                <span className="text-xs font-bold text-[#0E1C21]">
                  Video (max {STATUS_MAX_VIDEO_DURATION_SEC}s)
                </span>
                <span className="text-[10px] text-[#64747C]">
                  MP4, WebM, MOV · ≤4 MB
                </span>
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="relative rounded-2xl overflow-hidden bg-[#0B1A1F] border border-[#E4E8EB] flex items-center justify-center max-h-[300px]">
                {!previewUrl ? null : mediaType === 'photo' ? (
                  <img
                    src={previewUrl}
                    alt="Status preview"
                    className="max-h-[300px] w-full object-contain"
                  />
                ) : (
                  <video
                    src={previewUrl}
                    controls
                    playsInline
                    className="max-h-[300px] w-full object-contain bg-black"
                  />
                )}

                <button
                  type="button"
                  disabled={uploading}
                  onClick={clearSelection}
                  aria-label="Remove selected media"
                  className="absolute top-2.5 right-2.5 w-9 h-9 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center cursor-pointer transition-colors disabled:opacity-40"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center justify-between text-[11px] text-[#64747C] font-mono tabular-nums px-1">
                <span className="inline-flex items-center gap-1">
                  {mediaType === 'video' ? (
                    <Film className="w-3.5 h-3.5 text-[#C94626]" />
                  ) : (
                    <ImagePlus className="w-3.5 h-3.5 text-[#C94626]" />
                  )}
                  {mediaType === 'video' && prepared.durationSec
                    ? `${formatDurationCompact(prepared.durationSec)} / 0:${STATUS_MAX_VIDEO_DURATION_SEC}`
                    : 'Photo ready'}
                </span>
                <span>{formatBytesCompact(prepared.totalBytes)}</span>
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="status-caption"
                className="text-xs font-semibold text-[#526068]"
              >
                Caption (optional)
              </label>
              <span className="text-[10px] font-mono tabular-nums text-[#64747C]">
                {caption.length}/{STATUS_CAPTION_MAX_LEN}
              </span>
            </div>
            <input
              id="status-caption"
              type="text"
              maxLength={STATUS_CAPTION_MAX_LEN}
              value={caption}
              disabled={uploading}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Write a quick note..."
              className="w-full min-h-[44px] px-4 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] placeholder:text-[#64747C] transition-colors disabled:opacity-50"
            />
          </div>

          {uploading && (
            <div className="space-y-1.5">
              <div className="h-2 rounded-full bg-[#F4F6F7] overflow-hidden">
                <div
                  className="h-full bg-[#C94626] transition-all duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <p className="text-[11px] font-mono tabular-nums text-[#64747C] text-right">
                Uploading {progressPct}%
              </p>
            </div>
          )}

          {errorMsg && (
            <p
              role="alert"
              className="text-xs text-[#B23B1E] bg-[#FDF1EE] border border-[#F3CBC1] rounded-2xl px-3.5 py-2.5"
            >
              {errorMsg}
            </p>
          )}

          <div className="flex items-center justify-between gap-2.5 pt-1">
            <span className="text-[11px] text-[#64747C]">
              {remaining} upload{remaining === 1 ? '' : 's'} left today
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={uploading}
                onClick={handleClose}
                className="min-h-[42px] px-4 rounded-full border border-[#E4E8EB] text-xs font-semibold text-[#526068] hover:text-[#0E1C21] hover:bg-[#F4F6F7] cursor-pointer transition-colors disabled:opacity-40"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={uploading || preparing || !prepared || limitReached}
                className="min-h-[42px] px-5 rounded-full bg-[#C94626] hover:bg-[#B23B1E] disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                {uploading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Posting...
                  </>
                ) : (
                  'Post Status'
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
