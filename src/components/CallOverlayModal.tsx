import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import {
  answerIncomingCall,
  createOutgoingCall,
  fetchCallSession,
  finishCallSession,
  observeCallSession,
  observeRemoteCandidates,
  pushIceCandidate,
  RTC_CONFIG,
} from '../services/callService';
import type {
  ActiveCallContext,
  IncomingCallInvite,
  UserProfile,
} from '../types/chat';
import { getInitials } from '../utils/userId';

const RING_TIMEOUT_MS = 45000;

function formatCallDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

interface IncomingCallBannerProps {
  invite: IncomingCallInvite;
  onAccept: (invite: IncomingCallInvite) => void;
  onDecline: (invite: IncomingCallInvite) => void;
}

export const IncomingCallBanner: React.FC<IncomingCallBannerProps> = ({
  invite,
  onAccept,
  onDecline,
}) => {
  const isVideo = invite.callType === 'video';
  return (
    <div
      role="alertdialog"
      aria-label={`Incoming ${invite.callType} call from ${invite.callerName}`}
      className="fixed top-4 left-1/2 -translate-x-1/2 z-[90] w-[min(420px,calc(100vw-1.5rem))] rt-topo-surface text-white rounded-3xl border border-white/15 shadow-[0_20px_50px_rgba(11,26,31,0.45)] px-4 py-3.5 flex items-center justify-between gap-3"
    >
      <div className="flex items-center gap-3 min-w-0">
        <div className="relative w-11 h-11 rounded-full bg-white/15 border border-white/25 flex items-center justify-center text-xs font-bold text-white shrink-0">
          {getInitials(invite.callerName)}
          <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[#C94626] flex items-center justify-center ring-2 ring-[#0B1A1F]">
            {isVideo ? (
              <Video className="w-2.5 h-2.5 text-white" />
            ) : (
              <Phone className="w-2.5 h-2.5 text-white" />
            )}
          </span>
        </div>
        <div className="min-w-0">
          <div className="text-sm font-bold text-white truncate">
            {invite.callerName}
          </div>
          <div className="text-xs text-white/75 truncate">
            Incoming {isVideo ? 'video' : 'audio'} call
            {invite.callerUniqueId ? ` · ${invite.callerUniqueId}` : ''}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => onDecline(invite)}
          aria-label="Decline call"
          className="w-10 h-10 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white flex items-center justify-center cursor-pointer transition-colors shadow-xs"
        >
          <PhoneOff className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => onAccept(invite)}
          aria-label="Accept call"
          className="w-10 h-10 rounded-full bg-white hover:bg-[#F4F6F7] text-[#0B1A1F] flex items-center justify-center cursor-pointer transition-colors shadow-xs"
        >
          {isVideo ? (
            <Video className="w-4 h-4" />
          ) : (
            <Phone className="w-4 h-4" />
          )}
        </button>
      </div>
    </div>
  );
};

interface CallOverlayModalProps {
  myProfile: UserProfile;
  callContext: ActiveCallContext;
  onClose: () => void;
}

type UiCallPhase =
  | 'initializing'
  | 'ringing'
  | 'connecting'
  | 'connected'
  | 'declined'
  | 'missed'
  | 'ended'
  | 'error';

export const CallOverlayModal: React.FC<CallOverlayModalProps> = ({
  myProfile,
  callContext,
  onClose,
}) => {
  const isVideo = callContext.callType === 'video';
  const [phase, setPhase] = useState<UiCallPhase>('initializing');
  const [errorText, setErrorText] = useState<string>('');
  const [micMuted, setMicMuted] = useState<boolean>(false);
  const [camOff, setCamOff] = useState<boolean>(false);
  const [elapsedSec, setElapsedSec] = useState<number>(0);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeCallIdRef = useRef<string | null>(callContext.callId ?? null);
  const activeChatIdRef = useRef<string>(callContext.chatId);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const remoteDescSetRef = useRef<boolean>(false);
  const closingRef = useRef<boolean>(false);
  const ringTimerRef = useRef<number | null>(null);
  const unsubsRef = useRef<Array<() => void>>([]);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const stopResources = useCallback(() => {
    if (ringTimerRef.current !== null) {
      window.clearTimeout(ringTimerRef.current);
      ringTimerRef.current = null;
    }
    unsubsRef.current.forEach((u) => {
      try {
        u();
      } catch {
        // Ignore cleanup errors
      }
    });
    unsubsRef.current = [];

    if (pcRef.current) {
      try {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.close();
      } catch {
        // Ignore close errors
      }
      pcRef.current = null;
    }

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (remoteStreamRef.current) {
      remoteStreamRef.current.getTracks().forEach((t) => t.stop());
      remoteStreamRef.current = null;
    }
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
  }, []);

  const calleeUid =
    callContext.role === 'caller' ? callContext.peer.uid : myProfile.uid;

  const handleHangUp = useCallback(
    async (terminalStatus: 'ended' | 'missed' = 'ended') => {
      if (closingRef.current) return;
      closingRef.current = true;
      const callId = activeCallIdRef.current;
      const chatId = activeChatIdRef.current;
      stopResources();
      if (callId) {
        await finishCallSession(chatId, callId, calleeUid, terminalStatus);
      }
      onCloseRef.current();
    },
    [calleeUid, stopResources],
  );

  useEffect(() => {
    if (phase !== 'connected') return;
    const timer = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase]);

  useEffect(() => {
    let cancelled = false;
    closingRef.current = false;
    remoteDescSetRef.current = false;
    pendingCandidatesRef.current = [];

    const flushPendingCandidates = async (pc: RTCPeerConnection) => {
      const queued = pendingCandidatesRef.current.splice(0);
      for (const cand of queued) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(cand));
        } catch {
          // Ignore stale ICE candidates
        }
      }
    };

    const startCall = async () => {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        setErrorText(
          'Audio/video calling is not supported in this browser environment.',
        );
        setPhase('error');
        return;
      }

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: isVideo ? { facingMode: 'user' } : false,
        });
      } catch (err) {
        if (cancelled) return;
        const msg =
          err instanceof Error &&
          (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')
            ? `Please allow ${isVideo ? 'camera and microphone' : 'microphone'} access in your browser to place a call.`
            : `Unable to access ${isVideo ? 'camera or microphone' : 'microphone'}.`;
        setErrorText(msg);
        setPhase('error');
        return;
      }

      if (cancelled) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      localStreamRef.current = stream;
      if (localVideoRef.current && isVideo) {
        localVideoRef.current.srcObject = stream;
      }

      const pc = new RTCPeerConnection(RTC_CONFIG);
      pcRef.current = pc;

      const remoteStream = new MediaStream();
      remoteStreamRef.current = remoteStream;

      stream.getTracks().forEach((track) => {
        pc.addTrack(track, stream);
      });

      pc.ontrack = (event) => {
        event.streams[0]?.getTracks().forEach((track) => {
          remoteStream.addTrack(track);
        });
        if (!event.streams[0] && event.track) {
          remoteStream.addTrack(event.track);
        }
        if (remoteVideoRef.current && isVideo) {
          remoteVideoRef.current.srcObject = remoteStream;
        }
        if (remoteAudioRef.current) {
          remoteAudioRef.current.srcObject = remoteStream;
        }
      };

      pc.onconnectionstatechange = () => {
        if (cancelled || closingRef.current) return;
        if (pc.connectionState === 'connected') {
          setPhase('connected');
        } else if (pc.connectionState === 'failed') {
          setErrorText('Peer connection failed. Please try again.');
          setPhase('error');
        }
      };

      const candidateQueueBeforeCallId: RTCIceCandidate[] = [];
      pc.onicecandidate = (event) => {
        if (!event.candidate || cancelled) return;
        const cid = activeCallIdRef.current;
        if (!cid) {
          candidateQueueBeforeCallId.push(event.candidate);
          return;
        }
        void pushIceCandidate(
          activeChatIdRef.current,
          cid,
          callContext.role,
          event.candidate,
        );
      };

      const scheduleAutoClose = (nextPhase: UiCallPhase) => {
        if (cancelled || closingRef.current) return;
        closingRef.current = true;
        setPhase(nextPhase);
        stopResources();
        window.setTimeout(() => {
          onCloseRef.current();
        }, 1600);
      };

      if (callContext.role === 'caller') {
        try {
          const offer = await pc.createOffer({
            offerToReceiveAudio: true,
            offerToReceiveVideo: isVideo,
          });
          await pc.setLocalDescription(offer);
          if (cancelled) return;

          const created = await createOutgoingCall(
            myProfile,
            callContext.peer,
            callContext.callType,
            offer,
          );
          if (cancelled) {
            await finishCallSession(
              created.chatId,
              created.callId,
              callContext.peer.uid,
              'ended',
            );
            return;
          }

          activeChatIdRef.current = created.chatId;
          activeCallIdRef.current = created.callId;
          setPhase('ringing');

          for (const queued of candidateQueueBeforeCallId.splice(0)) {
            void pushIceCandidate(
              created.chatId,
              created.callId,
              'caller',
              queued,
            );
          }

          ringTimerRef.current = window.setTimeout(() => {
            if (!cancelled && !closingRef.current && !remoteDescSetRef.current) {
              closingRef.current = true;
              setPhase('missed');
              stopResources();
              void finishCallSession(
                created.chatId,
                created.callId,
                callContext.peer.uid,
                'missed',
              ).finally(() => {
                window.setTimeout(() => onCloseRef.current(), 1600);
              });
            }
          }, RING_TIMEOUT_MS);

          const unsubSession = observeCallSession(
            created.chatId,
            created.callId,
            (session) => {
              if (!session || cancelled || closingRef.current) return;
              if (session.status === 'declined') {
                scheduleAutoClose('declined');
                return;
              }
              if (session.status === 'ended') {
                scheduleAutoClose('ended');
                return;
              }
              if (session.status === 'missed') {
                scheduleAutoClose('missed');
                return;
              }
              if (session.answer && !remoteDescSetRef.current) {
                if (ringTimerRef.current !== null) {
                  window.clearTimeout(ringTimerRef.current);
                  ringTimerRef.current = null;
                }
                remoteDescSetRef.current = true;
                setPhase('connecting');
                void pc
                  .setRemoteDescription(
                    new RTCSessionDescription(session.answer),
                  )
                  .then(() => flushPendingCandidates(pc))
                  .catch(() => {
                    if (!cancelled) {
                      setErrorText('Could not establish call connection.');
                      setPhase('error');
                    }
                  });
              }
            },
          );
          unsubsRef.current.push(unsubSession);

          const unsubCandidates = observeRemoteCandidates(
            created.chatId,
            created.callId,
            'callee',
            (cand) => {
              if (cancelled || closingRef.current) return;
              if (remoteDescSetRef.current) {
                void pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {
                  // Ignore late candidates
                });
              } else {
                pendingCandidatesRef.current.push(cand);
              }
            },
          );
          unsubsRef.current.push(unsubCandidates);
        } catch (err) {
          if (cancelled) return;
          setErrorText(
            err instanceof Error ? err.message : 'Could not start call.',
          );
          setPhase('error');
        }
      } else {
        // Callee answering
        const callId = callContext.callId;
        if (!callId) {
          setErrorText('Incoming call ID missing.');
          setPhase('error');
          return;
        }
        setPhase('connecting');
        try {
          const session = await fetchCallSession(callContext.chatId, callId);
          if (!session || !session.offer || session.status !== 'ringing') {
            scheduleAutoClose('ended');
            return;
          }
          await pc.setRemoteDescription(
            new RTCSessionDescription(session.offer),
          );
          remoteDescSetRef.current = true;
          await flushPendingCandidates(pc);

          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          if (cancelled) return;

          await answerIncomingCall(
            callContext.chatId,
            callId,
            myProfile.uid,
            answer,
          );

          for (const queued of candidateQueueBeforeCallId.splice(0)) {
            void pushIceCandidate(callContext.chatId, callId, 'callee', queued);
          }

          const unsubSession = observeCallSession(
            callContext.chatId,
            callId,
            (updated) => {
              if (!updated || cancelled || closingRef.current) return;
              if (updated.status === 'ended') {
                scheduleAutoClose('ended');
              } else if (updated.status === 'missed') {
                scheduleAutoClose('missed');
              }
            },
          );
          unsubsRef.current.push(unsubSession);

          const unsubCandidates = observeRemoteCandidates(
            callContext.chatId,
            callId,
            'caller',
            (cand) => {
              if (cancelled || closingRef.current) return;
              if (remoteDescSetRef.current) {
                void pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {
                  // Ignore late candidates
                });
              } else {
                pendingCandidatesRef.current.push(cand);
              }
            },
          );
          unsubsRef.current.push(unsubCandidates);
        } catch (err) {
          if (cancelled) return;
          setErrorText(
            err instanceof Error ? err.message : 'Could not answer call.',
          );
          setPhase('error');
        }
      }
    };

    void startCall();

    return () => {
      cancelled = true;
      const callId = activeCallIdRef.current;
      const chatId = activeChatIdRef.current;
      if (!closingRef.current && callId) {
        void finishCallSession(chatId, callId, calleeUid, 'ended');
      }
      stopResources();
    };
  }, [callContext, calleeUid, isVideo, myProfile, stopResources]);

  const toggleMic = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !micMuted;
    stream.getAudioTracks().forEach((track) => {
      track.enabled = !next;
    });
    setMicMuted(next);
  };

  const toggleCam = () => {
    const stream = localStreamRef.current;
    if (!stream || !isVideo) return;
    const next = !camOff;
    stream.getVideoTracks().forEach((track) => {
      track.enabled = !next;
    });
    setCamOff(next);
  };

  const statusText =
    phase === 'initializing'
      ? 'Requesting device access...'
      : phase === 'ringing'
        ? 'Ringing...'
        : phase === 'connecting'
          ? 'Connecting...'
          : phase === 'connected'
            ? formatCallDuration(elapsedSec)
            : phase === 'declined'
              ? 'Call declined'
              : phase === 'missed'
                ? 'No answer'
                : phase === 'ended'
                  ? 'Call ended'
                  : 'Call unavailable';

  const isTerminal =
    phase === 'declined' ||
    phase === 'missed' ||
    phase === 'ended' ||
    phase === 'error';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${isVideo ? 'Video' : 'Audio'} call with ${callContext.peer.displayName}`}
      className="fixed inset-0 z-[95] flex items-center justify-center bg-[#0B1A1F]/90 backdrop-blur-sm p-3 sm:p-6"
    >
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      <div className="relative w-full max-w-2xl h-[min(640px,90dvh)] rounded-[32px] rt-topo-surface border border-white/15 shadow-[0_28px_80px_rgba(0,0,0,0.55)] overflow-hidden flex flex-col justify-between text-white">
        {isVideo && (
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${
              phase === 'connected' ? 'opacity-100' : 'opacity-20'
            }`}
          />
        )}

        <div className="relative z-10 flex items-start justify-between gap-3 p-5 sm:p-6">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-white/75 mb-1">
              {isVideo ? (
                <Video className="w-3.5 h-3.5 text-[#EC6A4A]" />
              ) : (
                <Phone className="w-3.5 h-3.5 text-[#EC6A4A]" />
              )}
              <span>{isVideo ? 'Video call' : 'Audio call'}</span>
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-white truncate">
              {callContext.peer.displayName}
            </h2>
            <p className="font-mono tabular-nums text-xs sm:text-sm text-white/80 mt-0.5">
              {statusText}
            </p>
          </div>

          {isVideo && !isTerminal && (
            <div className="relative w-24 h-32 sm:w-32 sm:h-44 rounded-2xl overflow-hidden bg-[#141B1E] border border-white/25 shadow-lg shrink-0">
              <video
                ref={localVideoRef}
                autoPlay
                playsInline
                muted
                className={`w-full h-full object-cover -scale-x-100 ${
                  camOff ? 'opacity-0' : 'opacity-100'
                }`}
              />
              {camOff && (
                <div className="absolute inset-0 flex items-center justify-center text-white/60">
                  <VideoOff className="w-5 h-5" />
                </div>
              )}
            </div>
          )}

          {phase === 'error' && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close call window"
              className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {(!isVideo || phase !== 'connected') && (
          <div className="relative z-10 flex flex-col items-center justify-center gap-4 px-6 text-center my-auto">
            <div
              className={`w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-white/15 border border-white/25 flex items-center justify-center text-2xl sm:text-3xl font-bold text-white shadow-xl ${
                phase === 'ringing' || phase === 'connecting'
                  ? 'ring-4 ring-[#EC6A4A]/40'
                  : ''
              }`}
            >
              {getInitials(callContext.peer.displayName)}
            </div>
            {callContext.peer.uniqueId && (
              <div className="font-mono tabular-nums text-xs text-white/70">
                {callContext.peer.uniqueId}
              </div>
            )}
            {errorText && (
              <p
                role="alert"
                className="max-w-sm text-xs sm:text-sm text-amber-100 bg-amber-950/60 border border-amber-400/40 rounded-2xl px-4 py-2.5"
              >
                {errorText}
              </p>
            )}
          </div>
        )}

        <div className="relative z-10 p-5 sm:p-6 flex items-center justify-center gap-3 sm:gap-4">
          {!isTerminal ? (
            <>
              <button
                type="button"
                onClick={toggleMic}
                aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
                className={`w-13 h-13 rounded-full flex items-center justify-center transition-colors cursor-pointer shadow-md ${
                  micMuted
                    ? 'bg-white text-[#0B1A1F]'
                    : 'bg-[#4B565D] hover:bg-[#3B454B] text-white'
                }`}
              >
                {micMuted ? (
                  <MicOff className="w-5 h-5" />
                ) : (
                  <Mic className="w-5 h-5" />
                )}
              </button>

              {isVideo && (
                <button
                  type="button"
                  onClick={toggleCam}
                  aria-label={camOff ? 'Turn camera on' : 'Turn camera off'}
                  className={`w-13 h-13 rounded-full flex items-center justify-center transition-colors cursor-pointer shadow-md ${
                    camOff
                      ? 'bg-white text-[#0B1A1F]'
                      : 'bg-[#4B565D] hover:bg-[#3B454B] text-white'
                  }`}
                >
                  {camOff ? (
                    <VideoOff className="w-5 h-5" />
                  ) : (
                    <Video className="w-5 h-5" />
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleHangUp('ended')}
                aria-label="End call"
                className="w-14 h-14 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white flex items-center justify-center transition-colors cursor-pointer shadow-lg"
              >
                <PhoneOff className="w-5 h-5" />
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-6 rounded-full bg-white text-[#0B1A1F] hover:bg-[#F4F6F7] text-sm font-semibold cursor-pointer transition-colors shadow-md"
            >
              Close
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
