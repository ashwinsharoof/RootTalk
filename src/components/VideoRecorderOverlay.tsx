import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Loader2,
  Send,
  Square,
  SwitchCamera,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatDurationCompact,
  MAX_VIDEO_NOTE_DURATION_SEC,
  normalizeVideoMimeType,
  pickSupportedVideoMimeType,
} from '../utils/media';

interface VideoRecorderOverlayProps {
  disabled?: boolean;
  /** Incremented when the user releases a hold gesture to auto-send. */
  releaseSignal: number;
  /** True while the user is actively holding down the video button. */
  isHolding: boolean;
  onCancel: () => void;
  onSendVideo: (
    blob: Blob,
    durationSec: number,
    meta: {
      width?: number;
      height?: number;
      posterDataUrl?: string;
      preferredMime?: string;
    },
  ) => Promise<void>;
}

type VideoPhase = 'requesting' | 'recording' | 'preview' | 'sending' | 'error';

const RING_RADIUS = 104;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export const VideoRecorderOverlay: React.FC<VideoRecorderOverlayProps> = ({
  disabled = false,
  releaseSignal,
  isHolding,
  onCancel,
  onSendVideo,
}) => {
  const [phase, setPhase] = useState<VideoPhase>('requesting');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [sendingVideo, setSendingVideo] = useState<boolean>(false);

  const mountedRef = useRef<boolean>(true);
  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const timerRef = useRef<number | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const mimeRef = useRef<string>('video/webm');
  const startedAtRef = useRef<number>(0);
  const finalDurationRef = useRef<number>(0);
  const posterRef = useRef<string | undefined>(undefined);
  const dimsRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
  const recordedBlobRef = useRef<Blob | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const sendOnStopRef = useRef<boolean>(false);
  const canceledRef = useRef<boolean>(false);
  const lastReleaseRef = useRef<number>(releaseSignal);
  const onSendVideoRef = useRef(onSendVideo);
  const onCancelRef = useRef(onCancel);

  useEffect(() => {
    onSendVideoRef.current = onSendVideo;
    onCancelRef.current = onCancel;
  }, [onSendVideo, onCancel]);

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const releaseStream = useCallback(() => {
    stopTimer();
    if (liveVideoRef.current) {
      liveVideoRef.current.srcObject = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  }, [stopTimer]);

  const releasePreview = useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreviewUrl(null);
  }, []);

  const capturePosterSnapshot = useCallback((mirror: boolean) => {
    const video = liveVideoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    try {
      const size = 320;
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      const side = Math.min(vw, vh);
      const sx = (vw - side) / 2;
      const sy = (vh - side) / 2;

      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      if (mirror) {
        ctx.translate(size, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(video, sx, sy, side, side, 0, 0, size, size);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.62);
      if (dataUrl.length <= 85000) {
        posterRef.current = dataUrl;
      }
      dimsRef.current = { width: size, height: size };
    } catch {
      // Poster snapshot is optional
    }
  }, []);

  const sendRecordedBlob = useCallback(
    async (blob: Blob, durationSec: number, mimeType: string) => {
      if (!mountedRef.current) return;
      setSendingVideo(true);
      setPhase('sending');
      try {
        await onSendVideoRef.current(blob, durationSec, {
          width: dimsRef.current.width || undefined,
          height: dimsRef.current.height || undefined,
          posterDataUrl: posterRef.current,
          preferredMime: mimeType,
        });
        if (mountedRef.current) {
          releasePreview();
          onCancelRef.current();
        }
      } catch (err) {
        if (mountedRef.current) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : 'Could not send video message.',
          );
          if (!previewUrlRef.current) {
            const url = URL.createObjectURL(blob);
            previewUrlRef.current = url;
            setPreviewUrl(url);
          }
          setPhase('preview');
        }
      } finally {
        if (mountedRef.current) {
          setSendingVideo(false);
        }
      }
    },
    [releasePreview],
  );

  useEffect(() => {
    mountedRef.current = true;
    canceledRef.current = false;
    sendOnStopRef.current = false;

    const startCapture = async () => {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === 'undefined'
      ) {
        if (mountedRef.current) {
          setErrorMsg(
            'Video recording is not supported in this browser. Try Chrome, Safari, Edge, or Firefox.',
          );
          setPhase('error');
        }
        return;
      }

      setPhase('requesting');
      setErrorMsg('');
      releaseStream();

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode,
            width: { ideal: 480 },
            height: { ideal: 480 },
            frameRate: { ideal: 24, max: 30 },
          },
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        if (!mountedRef.current || canceledRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        if (liveVideoRef.current) {
          liveVideoRef.current.srcObject = stream;
          void liveVideoRef.current.play().catch(() => {});
        }

        const preferredMime = pickSupportedVideoMimeType();
        const options: MediaRecorderOptions = preferredMime
          ? {
              mimeType: preferredMime,
              videoBitsPerSecond: 600000,
              audioBitsPerSecond: 48000,
            }
          : {
              videoBitsPerSecond: 600000,
              audioBitsPerSecond: 48000,
            };

        let recorder: MediaRecorder;
        try {
          recorder = new MediaRecorder(stream, options);
        } catch {
          recorder = new MediaRecorder(stream);
        }

        recorderRef.current = recorder;
        mimeRef.current = normalizeVideoMimeType(
          recorder.mimeType || preferredMime,
        );
        chunksRef.current = [];
        posterRef.current = undefined;
        startedAtRef.current = Date.now();

        recorder.ondataavailable = (ev: BlobEvent) => {
          if (ev.data && ev.data.size > 0) {
            chunksRef.current.push(ev.data);
          }
        };

        recorder.onstop = () => {
          releaseStream();
          if (!mountedRef.current || canceledRef.current) return;

          const rawDuration = Math.max(
            0.5,
            (Date.now() - startedAtRef.current) / 1000,
          );
          const cappedDuration = Math.min(
            MAX_VIDEO_NOTE_DURATION_SEC,
            rawDuration,
          );
          finalDurationRef.current = Math.round(cappedDuration * 10) / 10;

          const mime = normalizeVideoMimeType(
            recorder.mimeType || mimeRef.current,
          );
          mimeRef.current = mime;
          const blob = new Blob(chunksRef.current, { type: mime });
          chunksRef.current = [];
          recordedBlobRef.current = blob;

          if (blob.size < 1) {
            setErrorMsg('No video was captured. Check camera access and try again.');
            setPhase('error');
            return;
          }

          if (sendOnStopRef.current) {
            sendOnStopRef.current = false;
            void sendRecordedBlob(blob, finalDurationRef.current, mime);
            return;
          }

          releasePreview();
          const url = URL.createObjectURL(blob);
          previewUrlRef.current = url;
          setPreviewUrl(url);
          setElapsedSec(finalDurationRef.current);
          setPhase('preview');
        };

        recorder.onerror = () => {
          releaseStream();
          if (!mountedRef.current || canceledRef.current) return;
          setErrorMsg('Video recording stopped unexpectedly.');
          setPhase('error');
        };

        recorder.start(250);
        setPhase('recording');
        setElapsedSec(0);

        timerRef.current = window.setInterval(() => {
          const secs = (Date.now() - startedAtRef.current) / 1000;
          if (!mountedRef.current) return;
          setElapsedSec(Math.min(MAX_VIDEO_NOTE_DURATION_SEC, secs));
          if (!posterRef.current && secs >= 0.4) {
            capturePosterSnapshot(facingMode === 'user');
          }
          if (secs >= MAX_VIDEO_NOTE_DURATION_SEC && recorder.state === 'recording') {
            capturePosterSnapshot(facingMode === 'user');
            recorder.stop();
          }
        }, 100);
      } catch (err) {
        if (!mountedRef.current || canceledRef.current) return;
        const msg =
          err instanceof DOMException && err.name === 'NotAllowedError'
            ? 'Camera or microphone permission was denied. Allow access in your browser settings to record video messages.'
            : err instanceof DOMException && err.name === 'NotFoundError'
              ? 'No camera or microphone was found on this device.'
              : 'Could not start camera recording. Please check permissions and try again.';
        setErrorMsg(msg);
        setPhase('error');
      }
    };

    void startCapture();

    return () => {
      mountedRef.current = false;
      canceledRef.current = true;
      const rec = recorderRef.current;
      if (rec && rec.state !== 'inactive') {
        try {
          rec.stop();
        } catch {
          // Ignore teardown errors
        }
      }
      recorderRef.current = null;
      releaseStream();
      releasePreview();
    };
  }, [facingMode, capturePosterSnapshot, releasePreview, releaseStream, sendRecordedBlob]);

  // Auto-stop and send when the user releases a hold gesture
  useEffect(() => {
    if (releaseSignal === lastReleaseRef.current) return;
    lastReleaseRef.current = releaseSignal;
    if (phase !== 'recording') return;
    const rec = recorderRef.current;
    if (!rec || rec.state !== 'recording') return;

    const elapsed = (Date.now() - startedAtRef.current) / 1000;
    capturePosterSnapshot(facingMode === 'user');
    if (elapsed >= 0.5) {
      sendOnStopRef.current = true;
      setSendingVideo(true);
      setPhase('sending');
      rec.stop();
    } else {
      // Very brief clip — open preview instead of accidentally sending a blank frame
      sendOnStopRef.current = false;
      rec.stop();
    }
  }, [releaseSignal, phase, capturePosterSnapshot, facingMode]);

  const handleDiscard = () => {
    canceledRef.current = true;
    sendOnStopRef.current = false;
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        // Ignore stop errors
      }
    }
    recorderRef.current = null;
    releaseStream();
    releasePreview();
    onCancel();
  };

  const handleStopToPreview = () => {
    const rec = recorderRef.current;
    if (!rec || rec.state !== 'recording') return;
    capturePosterSnapshot(facingMode === 'user');
    sendOnStopRef.current = false;
    rec.stop();
  };

  const handleSendClick = () => {
    if (disabled || sendingVideo) return;
    setErrorMsg('');
    if (phase === 'recording') {
      const rec = recorderRef.current;
      if (!rec || rec.state !== 'recording') return;
      capturePosterSnapshot(facingMode === 'user');
      sendOnStopRef.current = true;
      setSendingVideo(true);
      setPhase('sending');
      rec.stop();
      return;
    }
    if (phase === 'preview' && recordedBlobRef.current) {
      void sendRecordedBlob(
        recordedBlobRef.current,
        finalDurationRef.current,
        mimeRef.current,
      );
    }
  };

  const handleFlipCamera = () => {
    if (phase !== 'recording') return;
    canceledRef.current = true;
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        // Ignore stop errors
      }
    }
    recorderRef.current = null;
    releaseStream();
    canceledRef.current = false;
    setFacingMode((prev) => (prev === 'user' ? 'environment' : 'user'));
  };

  const progress = Math.min(1, elapsedSec / MAX_VIDEO_NOTE_DURATION_SEC);
  const strokeDashoffset = RING_CIRCUMFERENCE * (1 - progress);
  const timeText = formatDurationCompact(elapsedSec) || '0:00';
  const maxText = formatDurationCompact(MAX_VIDEO_NOTE_DURATION_SEC);

  if (phase === 'error') {
    return (
      <div className="flex items-center gap-2 rounded-2xl bg-[#FDF1EE] border border-[#F3CBC1] px-3.5 py-2.5 text-xs text-[#B23B1E]">
        <span className="flex-1 min-w-0 leading-snug">{errorMsg}</span>
        <button
          type="button"
          onClick={handleDiscard}
          aria-label="Close video recorder"
          className="min-h-[34px] min-w-[34px] rounded-full hover:bg-[#F3CBC1]/50 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-3 py-2">
      {errorMsg && phase === 'preview' && (
        <p role="alert" className="text-xs text-[#B23B1E] text-center">
          {errorMsg}
        </p>
      )}

      <div className="relative w-[224px] h-[224px] flex items-center justify-center">
        <svg
          className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
          viewBox="0 0 224 224"
          aria-hidden="true"
        >
          <circle
            cx="112"
            cy="112"
            r={RING_RADIUS}
            fill="none"
            stroke="#E4E8EB"
            strokeWidth="5"
          />
          {phase === 'recording' && (
            <circle
              cx="112"
              cy="112"
              r={RING_RADIUS}
              fill="none"
              stroke="#4B565D"
              strokeWidth="5"
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={strokeDashoffset}
            />
          )}
        </svg>

        <div className="relative w-[198px] h-[198px] rounded-full overflow-hidden bg-[#0B1A1F] shadow-xl">
          {phase === 'preview' && previewUrl ? (
            <video
              src={previewUrl}
              controls
              playsInline
              loop
              autoPlay
              className="w-full h-full object-cover"
            />
          ) : (
            <video
              ref={liveVideoRef}
              muted
              playsInline
              autoPlay
              className={`w-full h-full object-cover ${
                facingMode === 'user' ? 'scale-x-[-1]' : ''
              }`}
            />
          )}

          {(phase === 'requesting' || phase === 'sending') && (
            <div className="absolute inset-0 bg-[#0B1A1F]/70 flex flex-col items-center justify-center gap-2 text-white">
              <Loader2 className="w-6 h-6 animate-spin" />
              <span className="text-[11px] font-medium">
                {phase === 'sending' ? 'Sending...' : 'Starting camera...'}
              </span>
            </div>
          )}

          {phase === 'recording' && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-full bg-black/65 backdrop-blur-sm text-white inline-flex items-center gap-1.5 text-[11px] font-mono tabular-nums">
              <span className="w-2 h-2 rounded-full bg-[#DC2626] animate-pulse" />
              {timeText}
            </div>
          )}
        </div>
      </div>

      <p className="text-[11px] text-[#64747C] text-center">
        {phase === 'recording'
          ? isHolding
            ? `Release to send · max ${maxText}`
            : `Recording · tap stop to preview or send`
          : phase === 'preview'
            ? `Preview (${timeText}) · tap send or discard`
            : phase === 'sending'
              ? 'Uploading video message...'
              : 'Requesting camera access...'}
      </p>

      <div className="flex items-center justify-center gap-3">
        <button
          type="button"
          disabled={sendingVideo}
          onClick={handleDiscard}
          aria-label="Discard video message"
          title="Discard"
          className="h-11 w-11 rounded-full bg-[#F4F6F7] hover:bg-[#FDF1EE] text-[#526068] hover:text-[#B23B1E] disabled:opacity-40 flex items-center justify-center cursor-pointer transition-colors"
        >
          <Trash2 className="w-4 h-4" />
        </button>

        {phase === 'recording' && (
          <>
            <button
              type="button"
              disabled={sendingVideo}
              onClick={handleFlipCamera}
              aria-label="Switch camera"
              title="Switch camera"
              className="h-11 w-11 rounded-full bg-[#F4F6F7] hover:bg-[#E4E8EB] text-[#0B1A1F] disabled:opacity-40 flex items-center justify-center cursor-pointer transition-colors"
            >
              <SwitchCamera className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={sendingVideo}
              onClick={handleStopToPreview}
              aria-label="Stop recording to preview"
              title="Stop & preview"
              className="h-11 w-11 rounded-full bg-[#F4F6F7] hover:bg-[#E4E8EB] border border-[#CFD6DA] text-[#0B1A1F] disabled:opacity-40 flex items-center justify-center cursor-pointer transition-colors"
            >
              <Square className="w-4 h-4 fill-current" />
            </button>
          </>
        )}

        <button
          type="button"
          disabled={phase === 'requesting' || phase === 'sending' || disabled}
          onClick={handleSendClick}
          aria-label="Send video message"
          title="Send video message"
          className="h-12 w-12 rounded-full bg-[#0B1A1F] hover:bg-[#173038] disabled:opacity-35 text-white inline-flex items-center justify-center cursor-pointer transition-colors shadow-sm"
        >
          {sendingVideo ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Send className="w-4 h-4" />
          )}
        </button>
      </div>
    </div>
  );
};
