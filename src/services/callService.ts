import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  CallSession,
  CallType,
  DirectChatPeer,
  IncomingCallInvite,
  RtcIceCandidatePayload,
  SessionDescriptionPayload,
  UserProfile,
} from '../types/chat';
import { DISPLAY_NAME_MAX_LEN, isValidUniqueId } from '../utils/userId';
import { ensureChatThread } from './chatService';

export const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    {
      urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'],
    },
  ],
  iceCandidatePoolSize: 4,
};

function sanitizeSdp(
  desc: RTCSessionDescriptionInit,
  expectedType: 'offer' | 'answer',
): SessionDescriptionPayload {
  const sdp = desc.sdp ?? '';
  if (!sdp || sdp.length > 32000) {
    throw new Error('Call negotiation payload is invalid.');
  }
  return {
    type: expectedType,
    sdp,
  };
}

export async function createOutgoingCall(
  myProfile: UserProfile,
  peer: DirectChatPeer,
  callType: CallType,
  offer: RTCSessionDescriptionInit,
): Promise<{ chatId: string; callId: string }> {
  const chatId = await ensureChatThread(myProfile, peer);
  const callRef = doc(collection(db, 'chats', chatId, 'calls'));
  const callId = callRef.id;
  const inviteRef = doc(db, 'users', peer.uid, 'incomingCalls', callId);

  const callerName = myProfile.displayName.slice(0, DISPLAY_NAME_MAX_LEN);
  const calleeName = peer.displayName.slice(0, DISPLAY_NAME_MAX_LEN);

  const callPayload: Record<string, unknown> = {
    chatId,
    callerId: myProfile.uid,
    callerName,
    calleeId: peer.uid,
    calleeName,
    callType,
    status: 'ringing',
    offer: sanitizeSdp(offer, 'offer'),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const invitePayload: Record<string, unknown> = {
    callId,
    chatId,
    callerId: myProfile.uid,
    callerName,
    calleeId: peer.uid,
    callType,
    createdAt: serverTimestamp(),
  };

  if (isValidUniqueId(myProfile.uniqueId)) {
    callPayload.callerUniqueId = myProfile.uniqueId;
    invitePayload.callerUniqueId = myProfile.uniqueId;
  }

  try {
    const batch = writeBatch(db);
    batch.set(callRef, callPayload);
    batch.set(inviteRef, invitePayload);
    await batch.commit();
    return { chatId, callId };
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `chats/${chatId}/calls/${callId}`,
    );
  }
}

export async function fetchCallSession(
  chatId: string,
  callId: string,
): Promise<CallSession | null> {
  const callPath = `chats/${chatId}/calls/${callId}`;
  try {
    const snap = await getDoc(doc(db, 'chats', chatId, 'calls', callId));
    if (!snap.exists()) return null;
    return {
      id: snap.id,
      ...(snap.data() as Omit<CallSession, 'id'>),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, callPath);
  }
}

export async function answerIncomingCall(
  chatId: string,
  callId: string,
  calleeUid: string,
  answer: RTCSessionDescriptionInit,
): Promise<void> {
  const callRef = doc(db, 'chats', chatId, 'calls', callId);
  const inviteRef = doc(db, 'users', calleeUid, 'incomingCalls', callId);
  try {
    const batch = writeBatch(db);
    batch.update(callRef, {
      status: 'active',
      answer: sanitizeSdp(answer, 'answer'),
      updatedAt: serverTimestamp(),
    });
    batch.delete(inviteRef);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `chats/${chatId}/calls/${callId}`,
    );
  }
}

export async function cleanupIncomingCallInvite(
  calleeUid: string,
  callId: string,
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', calleeUid, 'incomingCalls', callId));
  } catch {
    // Best-effort cleanup; invite may already be deleted
  }
}

export async function declineIncomingCall(
  chatId: string,
  callId: string,
  calleeUid: string,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'chats', chatId, 'calls', callId), {
      status: 'declined',
      endedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Call may already have ended or been cancelled
  } finally {
    await cleanupIncomingCallInvite(calleeUid, callId);
  }
}

export async function finishCallSession(
  chatId: string,
  callId: string,
  calleeUid: string,
  terminalStatus: 'ended' | 'missed' = 'ended',
): Promise<void> {
  try {
    await updateDoc(doc(db, 'chats', chatId, 'calls', callId), {
      status: terminalStatus,
      endedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ignore if already terminal
  } finally {
    await cleanupIncomingCallInvite(calleeUid, callId);
  }
}

export async function pushIceCandidate(
  chatId: string,
  callId: string,
  role: 'caller' | 'callee',
  candidate: RTCIceCandidate,
): Promise<void> {
  if (!candidate.candidate || candidate.candidate.length > 2000) return;
  const subcol = role === 'caller' ? 'callerCandidates' : 'calleeCandidates';
  const payload: Record<string, unknown> = {
    candidate: candidate.candidate,
    createdAt: serverTimestamp(),
  };
  if (typeof candidate.sdpMid === 'string' && candidate.sdpMid.length <= 64) {
    payload.sdpMid = candidate.sdpMid;
  }
  if (
    typeof candidate.sdpMLineIndex === 'number' &&
    Number.isInteger(candidate.sdpMLineIndex) &&
    candidate.sdpMLineIndex >= 0 &&
    candidate.sdpMLineIndex <= 32
  ) {
    payload.sdpMLineIndex = candidate.sdpMLineIndex;
  }
  try {
    await addDoc(collection(db, 'chats', chatId, 'calls', callId, subcol), payload);
  } catch {
    // Ignore transient candidate writes after hangup
  }
}

export function observeCallSession(
  chatId: string,
  callId: string,
  onChange: (session: CallSession | null) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, 'chats', chatId, 'calls', callId),
    (snap) => {
      if (!snap.exists()) {
        onChange(null);
        return;
      }
      onChange({
        id: snap.id,
        ...(snap.data() as Omit<CallSession, 'id'>),
      });
    },
    (error) => {
      handleFirestoreError(
        error,
        OperationType.GET,
        `chats/${chatId}/calls/${callId}`,
      );
    },
  );
}

export function observeRemoteCandidates(
  chatId: string,
  callId: string,
  remoteRole: 'caller' | 'callee',
  onCandidate: (candidate: RTCIceCandidateInit) => void,
): Unsubscribe {
  const subcol =
    remoteRole === 'caller' ? 'callerCandidates' : 'calleeCandidates';
  const q = query(
    collection(db, 'chats', chatId, 'calls', callId, subcol),
    limit(120),
  );
  return onSnapshot(
    q,
    (snap) => {
      snap.docChanges().forEach((change) => {
        if (change.type !== 'added') return;
        const data = change.doc.data() as RtcIceCandidatePayload;
        if (!data.candidate) return;
        onCandidate({
          candidate: data.candidate,
          sdpMid: data.sdpMid ?? null,
          sdpMLineIndex:
            typeof data.sdpMLineIndex === 'number' ? data.sdpMLineIndex : null,
        });
      });
    },
    () => {
      // Ignore candidate stream errors when call closes
    },
  );
}

export function observeIncomingCalls(
  myUid: string,
  onInvites: (invites: IncomingCallInvite[]) => void,
): Unsubscribe {
  const q = query(collection(db, 'users', myUid, 'incomingCalls'), limit(5));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as IncomingCallInvite)
        .sort(
          (a, b) =>
            (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0),
        );
      onInvites(list);
    },
    (error) => {
      handleFirestoreError(
        error,
        OperationType.LIST,
        `users/${myUid}/incomingCalls`,
      );
    },
  );
}
