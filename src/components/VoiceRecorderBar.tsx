import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Pause, Play, Send, Square, Trash2, X } from 'lucide-react';
import {
  formatDurationCompact,
  MAX_VOICE_DURATION_SEC,
  normalizeAudioMimeType,
  pickSupportedAudioMimeType,
} from '../utils/media';

interface VoiceRecorderBarProps {
  disabled?: boolean;
  onCancel: () => void;
  onSendVoice: (
    blob: Blob,
    durationSec: number,
    mimeType: string,
  ) => Promise<void>;
}

type RecorderPhase = 'requesting' | 'recording' | 'preview' | 'error';

const LIVE_BAR_COUNT = 22;
const INITIAL_BARS = Array.from({ length: LIVE_BAR_COUNT }, () => 0.18);

export const VoiceRecorderBar: React.FC<VoiceRecorderBarProps> = ({
  disabled = false,
  onCancel,
  onSendVoice,
}) => {
  const [phase, setPhase] = useState<RecorderPhase>('requesting');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [bars, setBars] = useState<number[]>(INITIAL_BARS);
  const [isPlayingPreview, setIsPlayingPreview] = useState<boolean>(false);
  const [previewCurrentSec, setPreviewCurrentSec] = useState<number>(0);
  const [sendingVoice, setSendingVoice] = useState<boolean>(false);

  const mountedRef = useRef<boolean>(true);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const mimeRef = useRef<string>('audio/webm');
  const startedAtRef = useRef<number>(0);
  const finalDurationRef = useRef<number>(0);
  const recordedBlobRef = useRef<Blob | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const sendOnStopRef = useRef<boolean>(false);
  const canceledRef = useRef<boolean>(false);
  const onSendVoiceRef = useRef(onSendVoice);
  const onCancelRef = useRef(onCancel);

  useEffect(() => {
    onSendVoiceRef.current = onSendVoice;
    onCancelRef.current = onCancel;
  }, [onSendVoice, onCancel]);

  const stopMeterAndTimer = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const releaseCaptureResources = useCallback(() => {
    stopMeterAndTimer();
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  }, [stopMeterAndTimer]);

  const releasePreviewAudio = useCallback(() => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.onended = null;
      previewAudioRef.current.ontimeupdate = null;
      previewAudioRef.current = null;
    }
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
  }, []);

  const sendPreparedBlob = useCallback(
    async (blob: Blob, durationSec: number, mimeType: string) => {
      if (!mountedRef.current) return;
      setSendingVoice(true);
      try {
        await onSendVoiceRef.current(blob, durationSec, mimeType);
        if (mountedRef.current) {
          releasePreviewAudio();
          onCancelRef.current();
        }
      } catch (err) {
        if (mountedRef.current) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : 'Could not send voice message.',
          );
          setPhase('preview');
        }
      } finally {
        if (mountedRef.current) {
          setSendingVoice(false);
        }
      }
    },
    [releasePreviewAudio],
  );

  useEffect(() => {
    mountedRef.current = true;
    canceledRef.current = false;
    sendOnStopRef.current = false;

    const startRecording = async () => {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === 'undefined'
      ) {
        if (mountedRef.current) {
          setErrorMsg(
            'Voice recording is not supported in this browser. Try Chrome, Safari, Edge, or Firefox.',
          );
          setPhase('error');
        }
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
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

        const preferredMime = pickSupportedAudioMimeType();
        const options: MediaRecorderOptions = preferredMime
          ? { mimeType: preferredMime, audioBitsPerSecond: 32000 }
          : { audioBitsPerSecond: 32000 };

        let recorder: MediaRecorder;
        try {
          recorder = new MediaRecorder(stream, options);
        } catch {
          recorder = new MediaRecorder(stream);
        }

        recorderRef.current = recorder;
        mimeRef.current = normalizeAudioMimeType(
          recorder.mimeType || preferredMime,
        );
        chunksRef.current = [];
        startedAtRef.current = Date.now();

        recorder.ondataavailable = (ev: BlobEvent) => {
          if (ev.data && ev.data.size > 0) {
            chunksRef.current.push(ev.data);
          }
        };

        recorder.onstop = () => {
          releaseCaptureResources();
          if (!mountedRef.current || canceledRef.current) return;

          const rawDuration = Math.max(
            0.5,
            (Date.now() - startedAtRef.current) / 1000,
          );
          const cappedDuration = Math.min(MAX_VOICE_DURATION_SEC, rawDuration);
          finalDurationRef.current = Math.round(cappedDuration * 10) / 10;

          const mime = normalizeAudioMimeType(
            recorder.mimeType || mimeRef.current,
          );
          mimeRef.current = mime;
          const blob = new Blob(chunksRef.current, { type: mime });
          chunksRef.current = [];
          recordedBlobRef.current = blob;

          if (blob.size < 1) {
            setErrorMsg('No audio was captured. Check your microphone and try again.');
            setPhase('error');
            return;
          }

          if (sendOnStopRef.current) {
            sendOnStopRef.current = false;
            void sendPreparedBlob(blob, finalDurationRef.current, mime);
            return;
          }

          releasePreviewAudio();
          const url = URL.createObjectURL(blob);
          previewUrlRef.current = url;
          setElapsedSec(finalDurationRef.current);
          setPreviewCurrentSec(0);
          setIsPlayingPreview(false);
          setPhase('preview');
        };

        recorder.onerror = () => {
          releaseCaptureResources();
          if (!mountedRef.current || canceledRef.current) return;
          setErrorMsg('Microphone recording stopped unexpectedly.');
          setPhase('error');
        };

        recorder.start(250);
        setPhase('recording');
        setElapsedSec(0);

        timerRef.current = window.setInterval(() => {
          const secs = (Date.now() - startedAtRef.current) / 1000;
          if (!mountedRef.current) return;
          setElapsedSec(Math.min(MAX_VOICE_DURATION_SEC, secs));
          if (secs >= MAX_VOICE_DURATION_SEC && recorder.state === 'recording') {
            recorder.stop();
          }
        }, 120);

        // Live level meter via Web Audio API (graceful fallback if blocked)
        try {
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext })
              .webkitAudioContext;
          if (AudioCtx) {
            const ctx = new AudioCtx();
            audioCtxRef.current = ctx;
            const source = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 64;
            source.connect(analyser);
            const data = new Uint8Array(analyser.frequencyBinCount);
            let lastFrame = 0;

            const tick = (now: number) => {
              if (!mountedRef.current || recorder.state !== 'recording') return;
              if (now - lastFrame >= 75) {
                lastFrame = now;
                analyser.getByteFrequencyData(data);
                const avg =
                  data.reduce((sum, v) => sum + v, 0) /
                  Math.max(1, data.length);
                const level = Math.max(0.14, Math.min(1, avg / 145));
                setBars((prev) => [...prev.slice(1), level]);
              }
              rafRef.current = requestAnimationFrame(tick);
            };
            rafRef.current = requestAnimationFrame(tick);
          }
        } catch {
          // Live waveform is decorative; recording still succeeds without it
        }
      } catch (err) {
        if (!mountedRef.current || canceledRef.current) return;
        const msg =
          err instanceof DOMException && err.name === 'NotAllowedError'
            ? 'Microphone permission was denied. Allow mic access in your browser settings to record voice messages.'
            : err instanceof DOMException && err.name === 'NotFoundError'
              ? 'No microphone was found on this device.'
              : 'Could not access your microphone. Please check permissions and try again.';
        setErrorMsg(msg);
        setPhase('error');
      }
    };

    void startRecording();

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
      releaseCaptureResources();
      releasePreviewAudio();
    };
  }, [releaseCaptureResources, releasePreviewAudio, sendPreparedBlob]);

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
    releaseCaptureResources();
    releasePreviewAudio();
    onCancel();
  };

  const handleStopToPreview = () => {
    const rec = recorderRef.current;
    if (!rec || rec.state !== 'recording') return;
    sendOnStopRef.current = false;
    rec.stop();
  };

  const handleSendAction = () => {
    if (disabled || sendingVoice) return;
    setErrorMsg('');
    if (phase === 'recording') {
      const rec = recorderRef.current;
      if (!rec || rec.state !== 'recording') return;
      sendOnStopRef.current = true;
      setSendingVoice(true);
      rec.stop();
      return;
    }
    if (phase === 'preview' && recordedBlobRef.current) {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        setIsPlayingPreview(false);
      }
      void sendPreparedBlob(
        recordedBlobRef.current,
        finalDurationRef.current,
        mimeRef.current,
      );
    }
  };

  const handleTogglePreview = () => {
    if (!previewUrlRef.current) return;
    if (!previewAudioRef.current) {
      const audio = new Audio(previewUrlRef.current);
      audio.ontimeupdate = () => {
        if (mountedRef.current) {
          setPreviewCurrentSec(audio.currentTime || 0);
        }
      };
      audio.onended = () => {
        if (mountedRef.current) {
          setIsPlayingPreview(false);
          setPreviewCurrentSec(0);
        }
      };
      previewAudioRef.current = audio;
    }
    const audio = previewAudioRef.current;
    if (isPlayingPreview) {
      audio.pause();
      setIsPlayingPreview(false);
    } else {
      void audio
        .play()
        .then(() => {
          if (mountedRef.current) setIsPlayingPreview(true);
        })
        .catch(() => {
          if (mountedRef.current) {
            setErrorMsg('Could not play preview audio.');
          }
        });
    }
  };

  if (phase === 'error') {
    return (
      <div className="flex items-center gap-2 rounded-2xl bg-[#FDF1EE] border border-[#F3CBC1] px-3.5 py-2.5 text-xs text-[#B23B1E]">
        <span className="flex-1 min-w-0 leading-snug">{errorMsg}</span>
        <button
          type="button"
          onClick={handleDiscard}
          aria-label="Close voice recorder"
          className="min-h-[34px] min-w-[34px] rounded-full hover:bg-[#F3CBC1]/50 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    );
  }

  const displayTime =
    phase === 'preview' && (isPlayingPreview || previewCurrentSec > 0)
      ? formatDurationCompact(previewCurrentSec) || '0:00'
      : formatDurationCompact(elapsedSec) || '0:00';
  const maxLabel = formatDurationCompact(MAX_VOICE_DURATION_SEC);
  const previewProgress =
    finalDurationRef.current > 0
      ? Math.min(100, (previewCurrentSec / finalDurationRef.current) * 100)
      : 0;

  return (
    <div className="space-y-1.5">
      {errorMsg && phase === 'preview' && (
        <p role="alert" className="text-[11px] text-[#B23B1E] px-1">
          {errorMsg}
        </p>
      )}
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={sendingVoice}
          onClick={handleDiscard}
          aria-label="Discard voice recording"
          title="Discard"
          className="h-11 w-11 rounded-full bg-[#F4F6F7] hover:bg-[#FDF1EE] text-[#526068] hover:text-[#B23B1E] disabled:opacity-40 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
        >
          <Trash2 className="w-4 h-4" />
        </button>

        <div className="flex-1 min-w-0 h-12 rounded-[28px] bg-[#F4F6F7] border border-[#CFD6DA] px-3 flex items-center gap-2.5">
          {phase === 'requesting' ? (
            <div className="flex items-center gap-2 text-xs text-[#526068]">
              <Loader2 className="w-4 h-4 animate-spin text-[#4B565D]" />
              <span>Starting microphone...</span>
            </div>
          ) : phase === 'recording' ? (
            <>
              <span
                className="w-2.5 h-2.5 rounded-full bg-[#DC2626] animate-pulse shrink-0"
                aria-hidden="true"
              />
              <span className="font-mono tabular-nums text-xs font-semibold text-[#0E1C21] shrink-0">
                {displayTime}
              </span>
              <div
                className="flex-1 min-w-0 h-6 flex items-center justify-end gap-[2px] overflow-hidden"
                aria-hidden="true"
              >
                {bars.map((height, idx) => (
                  <span
                    key={idx}
                    className="w-[3px] rounded-full bg-[#4B565D] transition-[height] duration-75"
                    style={{ height: `${Math.round(height * 22)}px` }}
                  />
                ))}
              </div>
              <span className="hidden sm:inline font-mono tabular-nums text-[11px] text-[#64747C] shrink-0">
                / {maxLabel}
              </span>
              <button
                type="button"
                disabled={sendingVoice}
                onClick={handleStopToPreview}
                aria-label="Stop recording to preview"
                title="Stop & preview"
                className="h-8 w-8 rounded-full bg-white hover:bg-[#E4E8EB] border border-[#CFD6DA] text-[#0B1A1F] disabled:opacity-40 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={sendingVoice}
                onClick={handleTogglePreview}
                aria-label={isPlayingPreview ? 'Pause preview' : 'Play preview'}
                className="h-8 w-8 rounded-full bg-[#4B565D] hover:bg-[#3B454B] text-white disabled:opacity-40 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
              >
                {isPlayingPreview ? (
                  <Pause className="w-3.5 h-3.5 fill-current" />
                ) : (
                  <Play className="w-3.5 h-3.5 ml-0.5 fill-current" />
                )}
              </button>
              <div className="flex-1 min-w-0 h-2 rounded-full bg-[#DCE1E5] overflow-hidden">
                <div
                  className="h-full bg-[#4B565D] transition-[width] duration-100"
                  style={{ width: `${previewProgress}%` }}
                />
              </div>
              <span className="font-mono tabular-nums text-xs font-medium text-[#0E1C21] shrink-0">
                {displayTime}
              </span>
            </>
          )}
        </div>

        <button
          type="button"
          disabled={phase === 'requesting' || sendingVoice || disabled}
          onClick={handleSendAction}
          aria-label="Send voice message"
          title="Send voice message"
          className="h-12 w-12 rounded-full bg-[#0B1A1F] hover:bg-[#173038] disabled:opacity-35 text-white inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors shadow-sm"
        >
          {sendingVoice ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Send className="w-4 h-4" />
          )}
        </button>
      </div>
    </div>
  );
};
