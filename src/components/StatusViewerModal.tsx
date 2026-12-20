import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  MessageSquare,
  Pause,
  Play,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteStatus,
  fetchStatusMediaBlobUrl,
  formatStatusTimeAgo,
  formatStatusTimeRemaining,
  getCachedStatusMediaUrl,
} from '../services/statusService';
import type { DirectChatPeer, StatusItem } from '../types/chat';
import { getInitials } from '../utils/userId';

export interface StatusUserGroup {
  ownerUid: string;
  ownerName: string;
  ownerUniqueId?: string;
  items: StatusItem[];
  hasUnseen: boolean;
  isMe: boolean;
}

interface StatusViewerModalProps {
  groups: StatusUserGroup[];
  initialGroupUid: string | null;
  myUid: string;
  nowMs: number;
  onClose: () => void;
  onMarkViewed: (statusId: string) => void;
  onReply?: (peer: DirectChatPeer) => void;
}

const PHOTO_AUTO_DURATION_MS = 5500;

export const StatusViewerModal: React.FC<StatusViewerModalProps> = ({
  groups,
  initialGroupUid,
  myUid,
  nowMs,
  onClose,
  onMarkViewed,
  onReply,
}) => {
  const [groupIndex, setGroupIndex] = useState<number>(() => {
    const idx = groups.findIndex((g) => g.ownerUid === initialGroupUid);
    return idx >= 0 ? idx : 0;
  });
  const [itemIndex, setItemIndex] = useState<number>(0);
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [mediaLoading, setMediaLoading] = useState<boolean>(false);
  const [mediaError, setMediaError] = useState<string>('');
  const [progress, setProgress] = useState<number>(0);
  const [paused, setPaused] = useState<boolean>(false);
  const [confirmDelete, setConfirmDelete] = useState<boolean>(false);
  const [deleting, setDeleting] = useState<boolean>(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const activeGroup = groups[groupIndex] ?? null;
  const activeItem = activeGroup?.items[itemIndex] ?? null;

  useEffect(() => {
    if (!initialGroupUid) return;
    const idx = groups.findIndex((g) => g.ownerUid === initialGroupUid);
    if (idx >= 0) {
      setGroupIndex(idx);
      setItemIndex(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialGroupUid]);

  useEffect(() => {
    if (!activeGroup) {
      onClose();
      return;
    }
    if (itemIndex >= activeGroup.items.length) {
      setItemIndex(Math.max(0, activeGroup.items.length - 1));
    }
  }, [activeGroup, itemIndex, onClose]);

  const handleNext = useCallback(() => {
    setConfirmDelete(false);
    setProgress(0);
    if (!activeGroup) {
      onClose();
      return;
    }
    if (itemIndex + 1 < activeGroup.items.length) {
      setItemIndex((i) => i + 1);
      return;
    }
    if (groupIndex + 1 < groups.length) {
      setGroupIndex((g) => g + 1);
      setItemIndex(0);
      return;
    }
    onClose();
  }, [activeGroup, itemIndex, groupIndex, groups.length, onClose]);

  const handlePrev = useCallback(() => {
    setConfirmDelete(false);
    setProgress(0);
    if (itemIndex > 0) {
      setItemIndex((i) => i - 1);
      return;
    }
    if (groupIndex > 0) {
      const prevGroup = groups[groupIndex - 1];
      setGroupIndex((g) => g - 1);
      setItemIndex(Math.max(0, prevGroup.items.length - 1));
    }
  }, [itemIndex, groupIndex, groups]);

  useEffect(() => {
    if (!activeItem) return;
    onMarkViewed(activeItem.id);
    setConfirmDelete(false);
    setProgress(0);
    setMediaError('');

    const cached = getCachedStatusMediaUrl(activeItem.id);
    if (cached) {
      setMediaUrl(cached);
      setMediaLoading(false);
      return;
    }

    let cancelled = false;
    setMediaUrl(null);
    setMediaLoading(true);
    void fetchStatusMediaBlobUrl(activeItem.id, activeItem.mimeType)
      .then((url) => {
        if (!cancelled) {
          setMediaUrl(url);
          setMediaLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setMediaError(
            err instanceof Error ? err.message : 'Unable to load status media.',
          );
          setMediaLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeItem, onMarkViewed]);

  // Auto-advance timer for photo statuses
  useEffect(() => {
    if (
      !activeItem ||
      activeItem.mediaType !== 'photo' ||
      mediaLoading ||
      !mediaUrl ||
      paused ||
      confirmDelete
    ) {
      return;
    }

    const startTime = Date.now() - (progress / 100) * PHOTO_AUTO_DURATION_MS;
    const timer = window.setInterval(() => {
      const elapsed = Date.now() - startTime;
      const pct = Math.min(100, (elapsed / PHOTO_AUTO_DURATION_MS) * 100);
      setProgress(pct);
      if (pct >= 100) {
        window.clearInterval(timer);
        handleNext();
      }
    }, 60);

    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeItem?.id, mediaLoading, mediaUrl, paused, confirmDelete, handleNext]);

  // Play/pause video element when paused state toggles
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !activeItem || activeItem.mediaType !== 'video') return;
    if (paused || confirmDelete) {
      vid.pause();
    } else {
      void vid.play().catch(() => {
        // Autoplay policy fallback — user can tap play
      });
    }
  }, [paused, confirmDelete, activeItem, mediaUrl]);

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') handleNext();
      else if (e.key === 'ArrowLeft') handlePrev();
      else if (e.key === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, handleNext, handlePrev]);

  const handleDeleteCurrent = async () => {
    if (!activeItem || deleting) return;
    setDeleting(true);
    try {
      await deleteStatus(activeItem);
      setConfirmDelete(false);
    } catch (err) {
      setMediaError(
        err instanceof Error ? err.message : 'Could not delete status.',
      );
    } finally {
      setDeleting(false);
    }
  };

  if (!activeGroup || !activeItem) return null;

  const isMine = activeItem.ownerUid === myUid;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0B1A1F] text-white flex flex-col select-none"
      role="dialog"
      aria-modal="true"
      aria-label={`${activeGroup.ownerName} status viewer`}
    >
      {/* Top Progress Bars */}
      <div className="px-3 sm:px-6 pt-3 pb-2 space-y-3 bg-gradient-to-b from-black/70 to-transparent z-20">
        <div className="max-w-2xl mx-auto flex items-center gap-1.5">
          {activeGroup.items.map((item, idx) => {
            const widthPct =
              idx < itemIndex ? 100 : idx === itemIndex ? progress : 0;
            return (
              <div
                key={item.id}
                className="h-1 flex-1 rounded-full bg-white/25 overflow-hidden"
              >
                <div
                  className="h-full bg-[#EC6A4A] transition-[width] duration-75"
                  style={{ width: `${widthPct}%` }}
                />
              </div>
            );
          })}
        </div>

        <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-[#C94626] text-white flex items-center justify-center text-xs font-bold shrink-0 ring-2 ring-white/20">
              {getInitials(activeGroup.ownerName)}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-white truncate">
                {isMine ? 'My Status' : activeGroup.ownerName}
              </div>
              <div className="text-[11px] text-white/75 font-mono tabular-nums inline-flex items-center gap-1.5">
                <span>{formatStatusTimeAgo(activeItem.createdAt, nowMs)}</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-[#EC6A4A]">
                  <Clock className="w-3 h-3" />
                  {formatStatusTimeRemaining(activeItem.expiresAt, nowMs)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              aria-label={paused ? 'Resume status' : 'Pause status'}
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
            >
              {paused ? (
                <Play className="w-4 h-4" />
              ) : (
                <Pause className="w-4 h-4" />
              )}
            </button>

            {isMine && !confirmDelete && (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                aria-label="Delete status"
                className="w-9 h-9 rounded-full bg-white/10 hover:bg-[#C94626]/80 text-white flex items-center justify-center cursor-pointer transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close status viewer"
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>

      {/* Inline Delete Confirmation */}
      {isMine && confirmDelete && (
        <div className="z-30 max-w-2xl w-full mx-auto px-4">
          <div className="rounded-2xl bg-[#1C2A30] border border-[#EC6A4A]/50 px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
            <span className="text-white/90">
              Delete this status? (Daily upload count still applies.)
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white font-semibold cursor-pointer"
              >
                Keep
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleDeleteCurrent()}
                className="px-3 py-1.5 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white font-semibold cursor-pointer disabled:opacity-50"
              >
                {deleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Media Stage */}
      <div className="flex-1 relative flex items-center justify-center min-h-0 px-2 sm:px-14">
        <button
          type="button"
          onClick={handlePrev}
          aria-label="Previous status"
          disabled={groupIndex === 0 && itemIndex === 0}
          className="hidden sm:flex absolute left-4 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 text-white items-center justify-center cursor-pointer disabled:opacity-20 transition-colors"
        >
          <ChevronLeft className="w-6 h-6" />
        </button>

        {/* Tap zones for mobile navigation */}
        <button
          type="button"
          aria-label="Previous status tap area"
          onClick={handlePrev}
          className="sm:hidden absolute inset-y-0 left-0 w-1/3 z-10"
        />
        <button
          type="button"
          aria-label="Next status tap area"
          onClick={handleNext}
          className="sm:hidden absolute inset-y-0 right-0 w-1/3 z-10"
        />

        {mediaError ? (
          <p className="text-sm text-[#EC6A4A] bg-white/10 rounded-2xl px-4 py-3 text-center max-w-sm">
            {mediaError}
          </p>
        ) : mediaLoading || !mediaUrl ? (
          <div className="flex flex-col items-center gap-2 text-white/75 text-xs">
            <Loader2 className="w-7 h-7 animate-spin text-[#EC6A4A]" />
            <span>Loading status...</span>
          </div>
        ) : activeItem.mediaType === 'photo' ? (
          <img
            src={mediaUrl}
            alt={activeItem.caption || `${activeGroup.ownerName} status`}
            className="max-h-full max-w-full rounded-2xl object-contain"
          />
        ) : (
          <video
            ref={videoRef}
            src={mediaUrl}
            poster={activeItem.posterDataUrl || undefined}
            autoPlay
            playsInline
            controls={false}
            onClick={() => setPaused((p) => !p)}
            onTimeUpdate={(e) => {
              const v = e.currentTarget;
              if (Number.isFinite(v.duration) && v.duration > 0) {
                setProgress(Math.min(100, (v.currentTime / v.duration) * 100));
              }
            }}
            onEnded={handleNext}
            className="max-h-full max-w-full rounded-2xl object-contain bg-black cursor-pointer"
          />
        )}

        <button
          type="button"
          onClick={handleNext}
          aria-label="Next status"
          className="hidden sm:flex absolute right-4 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 text-white items-center justify-center cursor-pointer transition-colors"
        >
          <ChevronRight className="w-6 h-6" />
        </button>
      </div>

      {/* Caption & Reply Footer */}
      <div className="px-4 sm:px-6 pb-6 pt-3 bg-gradient-to-t from-black/80 to-transparent z-20 space-y-3">
        <div className="max-w-2xl mx-auto flex flex-col items-center gap-3">
          {activeItem.caption && (
            <p className="text-sm sm:text-base text-white text-center leading-relaxed bg-black/45 px-4 py-2 rounded-2xl max-w-xl">
              {activeItem.caption}
            </p>
          )}

          {!isMine && onReply && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onReply({
                  uid: activeGroup.ownerUid,
                  displayName: activeGroup.ownerName,
                  uniqueId: activeGroup.ownerUniqueId,
                });
              }}
              className="min-h-[42px] px-5 rounded-full bg-white/15 hover:bg-white/25 border border-white/20 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors"
            >
              <MessageSquare className="w-4 h-4 text-[#EC6A4A]" />
              Reply to {activeGroup.ownerName}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
