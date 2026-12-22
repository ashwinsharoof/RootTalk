import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Download,
  Film,
  Image as ImageIcon,
  Loader2,
  Mic,
  Pause,
  Play,
  X,
} from 'lucide-react';
import {
  fetchMediaBlobUrl,
  getCachedMediaUrl,
  type MediaScope,
} from '../services/mediaService';
import type { ChatMessage, GroupMessage } from '../types/chat';
import {
  buildWaveformBars,
  formatBytesCompact,
  formatDurationCompact,
  getDocumentTypeBadge,
} from '../utils/media';
import { getStickerById, StickerArt } from '../utils/stickers';

type RenderableMessage = ChatMessage | GroupMessage;

interface ChatMediaBubbleProps {
  scope: MediaScope;
  parentId: string;
  message: RenderableMessage;
  isMine: boolean;
  onPreviewPhoto: (url: string, fileName?: string) => void;
}

const PLAYBACK_RATES = [1, 1.5, 2] as const;

const VoiceMessageBubble: React.FC<{
  scope: MediaScope;
  parentId: string;
  message: RenderableMessage;
  isMine: boolean;
}> = ({ scope, parentId, message, isMine }) => {
  const cacheKey = message.mediaId
    ? `${scope}/${parentId}/${message.mediaId}`
    : '';
  const [audioUrl, setAudioUrl] = useState<string | null>(() =>
    cacheKey ? (getCachedMediaUrl(cacheKey) ?? null) : null,
  );
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentSec, setCurrentSec] = useState<number>(0);
  const [durationSec, setDurationSec] = useState<number>(
    message.mediaDurationSec ?? 0,
  );
  const [rateIndex, setRateIndex] = useState<number>(0);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const mountedRef = useRef<boolean>(true);
  const waveformBars = useMemo(
    () => buildWaveformBars(message.mediaId || message.id, 28),
    [message.mediaId, message.id],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const cached = cacheKey ? getCachedMediaUrl(cacheKey) : undefined;
    setAudioUrl(cached ?? null);
    setError('');
    setLoading(false);
    setIsPlaying(false);
    setCurrentSec(0);
    setDurationSec(message.mediaDurationSec ?? 0);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
  }, [cacheKey, message.mediaDurationSec]);

  const ensureAudioElement = (url: string): HTMLAudioElement => {
    if (audioRef.current && audioRef.current.src === url) {
      return audioRef.current;
    }
    if (audioRef.current) {
      audioRef.current.pause();
    }
    const audio = new Audio(url);
    audio.playbackRate = PLAYBACK_RATES[rateIndex];
    audio.onloadedmetadata = () => {
      if (mountedRef.current && Number.isFinite(audio.duration) && audio.duration > 0) {
        setDurationSec(audio.duration);
      }
    };
    audio.ontimeupdate = () => {
      if (mountedRef.current) {
        setCurrentSec(audio.currentTime || 0);
      }
    };
    audio.onended = () => {
      if (mountedRef.current) {
        setIsPlaying(false);
        setCurrentSec(0);
      }
    };
    audio.onerror = () => {
      if (mountedRef.current) {
        setIsPlaying(false);
        setError('Could not play audio.');
      }
    };
    audioRef.current = audio;
    return audio;
  };

  const loadAndPlay = async (seekRatio?: number) => {
    if (!message.mediaId || loading) return;
    setError('');

    let url = audioUrl;
    if (!url) {
      setLoading(true);
      try {
        url = await fetchMediaBlobUrl(
          scope,
          parentId,
          message.mediaId,
          message.mediaMimeType || 'audio/webm',
        );
        if (!mountedRef.current) return;
        setAudioUrl(url);
      } catch {
        if (mountedRef.current) {
          setError('Could not load voice message.');
        }
        return;
      } finally {
        if (mountedRef.current) {
          setLoading(false);
        }
      }
    }

    const audio = ensureAudioElement(url);
    if (typeof seekRatio === 'number') {
      const targetDur =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration
          : durationSec;
      if (targetDur > 0) {
        audio.currentTime = Math.max(0, Math.min(targetDur, seekRatio * targetDur));
        setCurrentSec(audio.currentTime);
      }
    }

    try {
      await audio.play();
      if (mountedRef.current) setIsPlaying(true);
    } catch {
      if (mountedRef.current) {
        setError('Tap play again to listen.');
        setIsPlaying(false);
      }
    }
  };

  const handleTogglePlay = () => {
    if (isPlaying && audioRef.current) {
      audioRef.current.pause();
      setIsPlaying(false);
      return;
    }
    void loadAndPlay();
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    if (audioRef.current && audioUrl) {
      const targetDur =
        Number.isFinite(audioRef.current.duration) && audioRef.current.duration > 0
          ? audioRef.current.duration
          : durationSec;
      if (targetDur > 0) {
        audioRef.current.currentTime = ratio * targetDur;
        setCurrentSec(audioRef.current.currentTime);
        return;
      }
    }
    void loadAndPlay(ratio);
  };

  const handleCycleRate = () => {
    const nextIdx = (rateIndex + 1) % PLAYBACK_RATES.length;
    setRateIndex(nextIdx);
    if (audioRef.current) {
      audioRef.current.playbackRate = PLAYBACK_RATES[nextIdx];
    }
  };

  const progress =
    durationSec > 0 ? Math.max(0, Math.min(1, currentSec / durationSec)) : 0;
  const displayTime =
    isPlaying || currentSec > 0
      ? formatDurationCompact(currentSec) || '0:00'
      : formatDurationCompact(durationSec) || '0:00';
  const rateLabel = `${PLAYBACK_RATES[rateIndex]}x`;
  const hasCaption = Boolean(message.text) && message.text !== 'Voice message';

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2.5 px-2 py-1.5 min-w-[228px] sm:min-w-[264px] max-w-[310px]">
        <button
          type="button"
          disabled={loading}
          onClick={handleTogglePlay}
          aria-label={isPlaying ? 'Pause voice message' : 'Play voice message'}
          className={`h-10 w-10 rounded-full flex items-center justify-center shrink-0 transition-transform active:scale-95 cursor-pointer disabled:opacity-60 ${
            isMine
              ? 'bg-white text-[#0B1A1F] hover:bg-[#F4F6F7]'
              : 'bg-[#4B565D] text-white hover:bg-[#3B454B]'
          }`}
        >
          {loading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : isPlaying ? (
            <Pause className="w-4 h-4 fill-current" />
          ) : (
            <Play className="w-4 h-4 ml-0.5 fill-current" />
          )}
        </button>

        <div className="flex-1 min-w-0 space-y-1">
          <div
            role="slider"
            tabIndex={0}
            aria-label="Voice message progress"
            aria-valuemin={0}
            aria-valuemax={Math.round(durationSec)}
            aria-valuenow={Math.round(currentSec)}
            onClick={handleSeek}
            onKeyDown={(e) => {
              if (!audioRef.current || durationSec <= 0) return;
              if (e.key === 'ArrowRight') {
                const next = Math.min(durationSec, currentSec + 3);
                audioRef.current.currentTime = next;
                setCurrentSec(next);
              } else if (e.key === 'ArrowLeft') {
                const next = Math.max(0, currentSec - 3);
                audioRef.current.currentTime = next;
                setCurrentSec(next);
              }
            }}
            className="h-7 flex items-center gap-[2.5px] cursor-pointer select-none"
          >
            {waveformBars.map((height, idx) => {
              const barPos = (idx + 0.5) / waveformBars.length;
              const filled = barPos <= progress;
              return (
                <span
                  key={idx}
                  className={`flex-1 rounded-full transition-colors ${
                    filled
                      ? isMine
                        ? 'bg-white'
                        : 'bg-[#0B1A1F]'
                      : isMine
                        ? 'bg-white/35'
                        : 'bg-[#4B565D]/30'
                  }`}
                  style={{ height: `${Math.round(height * 24)}px` }}
                />
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2">
            <span
              className={`inline-flex items-center gap-1 text-[11px] font-mono tabular-nums ${
                isMine ? 'text-white/85' : 'text-[#526068]'
              }`}
            >
              <Mic className="w-3 h-3 shrink-0" />
              {displayTime}
            </span>
            <button
              type="button"
              onClick={handleCycleRate}
              aria-label={`Playback speed ${rateLabel}`}
              className={`px-1.5 py-0.5 rounded-md font-mono tabular-nums text-[10px] font-semibold cursor-pointer transition-colors ${
                isMine
                  ? 'bg-white/15 hover:bg-white/25 text-white'
                  : 'bg-[#E4E8EB] hover:bg-[#CFD6DA] text-[#0E1C21]'
              }`}
            >
              {rateLabel}
            </button>
          </div>
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className={`text-[11px] px-2 ${
            isMine ? 'text-white/90' : 'text-[#B23B1E]'
          }`}
        >
          {error}
        </p>
      )}

      {hasCaption && (
        <p className="text-[15px] leading-relaxed whitespace-pre-wrap break-words px-2">
          {message.text}
        </p>
      )}
    </div>
  );
};

export const ChatMediaBubble: React.FC<ChatMediaBubbleProps> = ({
  scope,
  parentId,
  message,
  isMine,
  onPreviewPhoto,
}) => {
  const type = message.messageType ?? 'text';
  const cacheKey = message.mediaId
    ? `${scope}/${parentId}/${message.mediaId}`
    : '';

  const [mediaUrl, setMediaUrl] = useState<string | null>(() =>
    cacheKey ? (getCachedMediaUrl(cacheKey) ?? null) : null,
  );
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>('');

  // Auto-fetch photos when rendered; videos fetch on tap to keep Firestore reads low.
  useEffect(() => {
    if (type !== 'photo' || !message.mediaId) return;
    const cached = getCachedMediaUrl(`${scope}/${parentId}/${message.mediaId}`);
    if (cached) {
      setMediaUrl(cached);
      setError('');
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError('');
    void fetchMediaBlobUrl(
      scope,
      parentId,
      message.mediaId,
      message.mediaMimeType || 'image/webp',
    )
      .then((url) => {
        if (!cancelled) {
          setMediaUrl(url);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError('Could not load photo.');
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [type, scope, parentId, message.mediaId, message.mediaMimeType]);

  // Keep cached URL in sync when switching between threads or sending a new video/document
  useEffect(() => {
    if ((type !== 'video' && type !== 'document') || !message.mediaId) return;
    const cached = getCachedMediaUrl(`${scope}/${parentId}/${message.mediaId}`);
    setMediaUrl(cached ?? null);
    setError('');
    setLoading(false);
  }, [type, scope, parentId, message.mediaId]);

  const triggerDownload = (url: string, fileName: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleDownloadDocument = () => {
    if (!message.mediaId || loading) return;
    const fileName = message.mediaFileName || 'document';
    if (mediaUrl) {
      triggerDownload(mediaUrl, fileName);
      return;
    }
    setLoading(true);
    setError('');
    void fetchMediaBlobUrl(
      scope,
      parentId,
      message.mediaId,
      message.mediaMimeType || 'application/octet-stream',
    )
      .then((url) => {
        setMediaUrl(url);
        setLoading(false);
        triggerDownload(url, fileName);
      })
      .catch(() => {
        setError('Could not download document.');
        setLoading(false);
      });
  };

  const handleLoadVideo = () => {
    if (!message.mediaId || loading) return;
    setLoading(true);
    setError('');
    void fetchMediaBlobUrl(
      scope,
      parentId,
      message.mediaId,
      message.mediaMimeType || 'video/mp4',
    )
      .then((url) => {
        setMediaUrl(url);
        setLoading(false);
      })
      .catch(() => {
        setError('Could not load video.');
        setLoading(false);
      });
  };

  if (type === 'sticker') {
    const sticker = getStickerById(message.stickerId);
    if (!sticker) {
      return (
        <p className="text-[15px] leading-relaxed whitespace-pre-wrap break-words">
          {message.text}
        </p>
      );
    }
    return (
      <div className="py-0.5 flex flex-col items-center">
        <StickerArt sticker={sticker} size={116} />
      </div>
    );
  }

  if (type === 'voice') {
    return (
      <VoiceMessageBubble
        scope={scope}
        parentId={parentId}
        message={message}
        isMine={isMine}
      />
    );
  }

  if (type === 'photo') {
    const hasCaption = message.text && message.text !== 'Photo';
    const sizeText = formatBytesCompact(message.mediaSizeBytes);

    return (
      <div className="space-y-1.5">
        <div
          className={`relative overflow-hidden rounded-2xl min-w-[200px] sm:min-w-[240px] max-w-[300px] ${
            isMine ? 'bg-black/15' : 'bg-[#E6EAED]'
          }`}
        >
          {mediaUrl ? (
            <button
              type="button"
              onClick={() => onPreviewPhoto(mediaUrl, message.mediaFileName)}
              aria-label={`View full photo${message.mediaFileName ? `: ${message.mediaFileName}` : ''}`}
              className="block w-full cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4B565D] rounded-2xl"
            >
              <img
                src={mediaUrl}
                alt={hasCaption ? message.text : message.mediaFileName || 'Shared photo'}
                className="w-full max-h-72 object-cover block hover:opacity-95 transition-opacity"
              />
            </button>
          ) : error ? (
            <div className="h-36 flex flex-col items-center justify-center gap-1.5 px-4 text-center">
              <AlertCircle
                className={`w-5 h-5 ${isMine ? 'text-white/90' : 'text-[#4B565D]'}`}
              />
              <span
                className={`text-xs ${isMine ? 'text-white/90' : 'text-[#526068]'}`}
              >
                {error}
              </span>
            </div>
          ) : (
            <div className="h-44 flex flex-col items-center justify-center gap-2">
              {loading ? (
                <Loader2
                  className={`w-5 h-5 animate-spin ${isMine ? 'text-white' : 'text-[#4B565D]'}`}
                />
              ) : (
                <ImageIcon
                  className={`w-5 h-5 ${isMine ? 'text-white/80' : 'text-[#64747C]'}`}
                />
              )}
              <span
                className={`text-[11px] font-mono tabular-nums ${
                  isMine ? 'text-white/85' : 'text-[#526068]'
                }`}
              >
                {sizeText || 'Loading photo...'}
              </span>
            </div>
          )}
        </div>

        {hasCaption && (
          <p className="text-[15px] leading-relaxed whitespace-pre-wrap break-words px-1.5">
            {message.text}
          </p>
        )}
      </div>
    );
  }

  if (type === 'video') {
    const isVideoNote = Boolean(
      message.mediaFileName?.startsWith('video-message.'),
    );
    const hasCaption =
      Boolean(message.text) &&
      message.text !== 'Video' &&
      message.text !== 'Video message';
    const metaParts = [
      formatDurationCompact(message.mediaDurationSec),
      isVideoNote ? '' : formatBytesCompact(message.mediaSizeBytes),
    ].filter(Boolean);
    const metaLabel = metaParts.join(' · ');

    return (
      <div className="space-y-1.5">
        <div
          className={`relative overflow-hidden ${
            isVideoNote
              ? 'w-[216px] sm:w-[236px] aspect-square rounded-2xl'
              : 'rounded-2xl min-w-[220px] sm:min-w-[260px] max-w-[320px]'
          } ${isMine ? 'bg-black/20' : 'bg-[#0B1A1F]'}`}
        >
          {mediaUrl ? (
            <video
              src={mediaUrl}
              poster={message.posterDataUrl}
              controls
              playsInline
              preload="metadata"
              className={
                isVideoNote
                  ? 'w-full h-full object-cover rounded-2xl block bg-black'
                  : 'w-full max-h-72 rounded-2xl block bg-black'
              }
            />
          ) : (
            <button
              type="button"
              disabled={loading}
              onClick={handleLoadVideo}
              aria-label={`Play ${isVideoNote ? 'video message' : 'video'}${metaLabel ? ` (${metaLabel})` : ''}`}
              className={`relative w-full ${
                isVideoNote ? 'h-full' : 'h-44'
              } flex items-center justify-center cursor-pointer group overflow-hidden bg-[#0B1A1F]`}
            >
              {message.posterDataUrl ? (
                <img
                  src={message.posterDataUrl}
                  alt={isVideoNote ? 'Video message preview' : 'Video preview'}
                  className="absolute inset-0 w-full h-full object-cover opacity-85 group-hover:opacity-100 transition-opacity"
                />
              ) : (
                <div className="absolute inset-0 flex items-center justify-center opacity-25">
                  <Film className="w-12 h-12 text-white" />
                </div>
              )}
              <div className="absolute inset-0 bg-black/25 group-hover:bg-black/15 transition-colors" />
              <div className="relative z-10 w-12 h-12 rounded-full bg-white text-[#0B1A1F] shadow-lg flex items-center justify-center group-hover:scale-105 transition-transform">
                {loading ? (
                  <Loader2 className="w-5 h-5 animate-spin text-[#4B565D]" />
                ) : (
                  <Play className="w-5 h-5 ml-0.5 fill-current" />
                )}
              </div>
              {metaLabel && (
                <span className="absolute bottom-2 left-2.5 z-10 px-2 py-0.5 rounded-md bg-black/75 font-mono tabular-nums text-[11px] font-medium text-white">
                  {metaLabel}
                </span>
              )}
            </button>
          )}
          {error && (
            <div className="px-3 py-1.5 text-[11px] text-white bg-[#B23B1E]">
              {error}
            </div>
          )}
        </div>

        {hasCaption && (
          <p className="text-[15px] leading-relaxed whitespace-pre-wrap break-words px-1.5">
            {message.text}
          </p>
        )}
      </div>
    );
  }

  if (type === 'document') {
    const fileName = message.mediaFileName || 'Document';
    const badge = getDocumentTypeBadge(fileName, message.mediaMimeType);
    const metaLabel = [badge.label, formatBytesCompact(message.mediaSizeBytes)]
      .filter(Boolean)
      .join(' · ');
    const hasCaption =
      Boolean(message.text) &&
      message.text !== 'Document' &&
      message.text !== fileName;

    return (
      <div className="space-y-1.5">
        <div
          className={`flex items-center gap-3 rounded-2xl px-3 py-2.5 min-w-[220px] sm:min-w-[252px] max-w-[310px] ${
            isMine
              ? 'bg-black/15 border border-white/15'
              : 'bg-white border border-[#E4E8EB]'
          }`}
        >
          <div
            className={`w-10 h-11 rounded-xl border flex items-center justify-center shrink-0 font-mono text-[10px] font-bold tracking-tight ${
              isMine
                ? 'bg-white text-[#0B1A1F] border-white'
                : 'bg-[#4B565D] text-white border-[#4B565D]'
            }`}
          >
            {badge.label}
          </div>

          <div className="flex-1 min-w-0">
            <div
              className={`text-sm font-medium truncate ${
                isMine ? 'text-white' : 'text-[#0E1C21]'
              }`}
              title={fileName}
            >
              {fileName}
            </div>
            <div
              className={`text-[11px] font-mono tabular-nums mt-0.5 ${
                isMine ? 'text-white/80' : 'text-[#64747C]'
              }`}
            >
              {metaLabel}
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={handleDownloadDocument}
            aria-label={`Download ${fileName}`}
            title="Download"
            className={`min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-50 ${
              isMine
                ? 'bg-white/20 hover:bg-white/30 text-white'
                : 'bg-[#F4F6F7] hover:bg-[#4B565D] text-[#0E1C21] hover:text-white'
            }`}
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
          </button>
        </div>

        {error && (
          <p
            role="alert"
            className={`text-[11px] px-1.5 ${
              isMine ? 'text-white/90' : 'text-[#B23B1E]'
            }`}
          >
            {error}
          </p>
        )}

        {hasCaption && (
          <p className="text-[15px] leading-relaxed whitespace-pre-wrap break-words px-1.5">
            {message.text}
          </p>
        )}
      </div>
    );
  }

  return (
    <p className="text-[15px] leading-relaxed whitespace-pre-wrap break-words">
      {message.text}
    </p>
  );
};

interface PhotoLightboxModalProps {
  url: string | null;
  fileName?: string;
  onClose: () => void;
}

export const PhotoLightboxModal: React.FC<PhotoLightboxModalProps> = ({
  url,
  fileName,
  onClose,
}) => {
  useEffect(() => {
    if (!url) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [url, onClose]);

  if (!url) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Photo viewer"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/92 backdrop-blur-sm flex flex-col"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="h-14 shrink-0 px-4 sm:px-6 flex items-center justify-between gap-3 border-b border-white/10 bg-[#0B1A1F]/95"
      >
        <span className="text-sm font-semibold text-white truncate">
          {fileName || 'Shared Photo'}
        </span>
        <div className="flex items-center gap-2 shrink-0">
          <a
            href={url}
            download={fileName || 'roottalk-photo.webp'}
            className="min-h-[40px] px-4 rounded-full bg-[#4B565D] hover:bg-[#3B454B] text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <Download className="w-4 h-4" />
            Save
          </a>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close photo viewer"
            className="min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center text-white/80 hover:text-white hover:bg-white/10 cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center p-4 sm:p-8 min-h-0">
        <img
          src={url}
          alt={fileName || 'Shared photo'}
          onClick={(e) => e.stopPropagation()}
          className="max-w-full max-h-full object-contain rounded-xl shadow-2xl"
        />
      </div>
    </div>
  );
};
