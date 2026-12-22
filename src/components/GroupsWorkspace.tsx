import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  limit,
  limitToLast,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Info,
  LogOut,
  Mic,
  Plus,
  Search,
  Send,
  Trash2,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { lookupUserByUniqueId } from '../services/chatService';
import {
  addMemberToGroup,
  deleteGroupMessage,
  removeOrLeaveGroup,
  sendGroupMessage,
} from '../services/groupService';
import {
  sendGroupLocationMessage,
  type LocationPayload,
} from '../services/locationService';
import {
  sendGroupMediaMessage,
  sendGroupStickerMessage,
} from '../services/mediaService';
import type {
  Contact,
  GroupMember,
  GroupMessage,
  GroupThread,
  UserProfile,
} from '../types/chat';
import {
  prepareDocumentFile,
  preparePhotoFile,
  prepareRecordedVideoBlob,
  prepareVideoFile,
  prepareVoiceBlob,
} from '../utils/media';
import { GROUP_MAX_MEMBERS } from '../utils/social';
import {
  formatRelativeDate,
  formatTimeShort,
  getInitials,
  isValidUniqueId,
  MESSAGE_MAX_LEN,
  normalizeUniqueId,
} from '../utils/userId';
import { ChatAttachmentBar } from './ChatAttachmentBar';
import { ChatMediaBubble, PhotoLightboxModal } from './ChatMediaBubble';
import { CreateGroupModal } from './CreateGroupModal';
import { LocationMapBubble } from './LocationMapBubble';
import { LocationPickerModal } from './LocationPickerModal';
import { VideoRecorderOverlay } from './VideoRecorderOverlay';
import { VoiceRecorderBar } from './VoiceRecorderBar';

interface GroupsWorkspaceProps {
  myProfile: UserProfile;
  contacts: Contact[];
  onMobileThreadOpenChange?: (isOpen: boolean) => void;
  createSignal?: number;
}

export const GroupsWorkspace: React.FC<GroupsWorkspaceProps> = ({
  myProfile,
  contacts,
  onMobileThreadOpenChange,
  createSignal,
}) => {
  const [groups, setGroups] = useState<GroupThread[]>([]);
  const [groupsLoaded, setGroupsLoaded] = useState<boolean>(false);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [messages, setMessages] = useState<GroupMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState<boolean>(false);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [showInfo, setShowInfo] = useState<boolean>(false);
  const [draft, setDraft] = useState<string>('');
  const [sending, setSending] = useState<boolean>(false);
  const [sendError, setSendError] = useState<string>('');
  const [uploadState, setUploadState] = useState<{
    label: string;
    percent: number;
  } | null>(null);
  const [previewPhoto, setPreviewPhoto] = useState<{
    url: string;
    fileName?: string;
  } | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState<boolean>(false);
  const [isRecordingVoice, setIsRecordingVoice] = useState<boolean>(false);
  const [isRecordingVideo, setIsRecordingVideo] = useState<boolean>(false);
  const [videoIsHolding, setVideoIsHolding] = useState<boolean>(false);
  const [videoReleaseSignal, setVideoReleaseSignal] = useState<number>(0);
  const videoHoldStartRef = useRef<number>(0);
  const [selectedMsgId, setSelectedMsgId] = useState<string | null>(null);
  const [confirmDeleteMsgId, setConfirmDeleteMsgId] = useState<string | null>(
    null,
  );
  const [deletingMsgId, setDeletingMsgId] = useState<string | null>(null);
  const [isLocationPickerOpen, setIsLocationPickerOpen] =
    useState<boolean>(false);

  const [addMemberId, setAddMemberId] = useState<string>('');
  const [memberActionMsg, setMemberActionMsg] = useState<string>('');
  const [memberActionError, setMemberActionError] = useState<string>('');
  const [memberBusy, setMemberBusy] = useState<boolean>(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const uid = myProfile.uid;

  useEffect(() => {
    if (createSignal && createSignal > 0) {
      setIsCreateOpen(true);
    }
  }, [createSignal]);

  useEffect(() => {
    const q = query(
      collection(db, 'groups'),
      where('memberIds', 'array-contains', uid),
      limit(50),
    );
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<GroupThread, 'id'>),
          }))
          .sort((a, b) => {
            const ta = a.lastMessageAt?.toMillis() ?? 0;
            const tb = b.lastMessageAt?.toMillis() ?? 0;
            return tb - ta;
          });
        setGroups(list);
        setGroupsLoaded(true);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'groups');
      },
    );
    return unsubscribe;
  }, [uid]);

  const activeGroup = useMemo(
    () => groups.find((g) => g.id === activeGroupId) ?? null,
    [groups, activeGroupId],
  );

  useEffect(() => {
    onMobileThreadOpenChange?.(Boolean(activeGroup));
    return () => onMobileThreadOpenChange?.(false);
  }, [activeGroup, onMobileThreadOpenChange]);

  useEffect(() => {
    if (!activeGroupId) {
      setMessages([]);
      setMembers([]);
      return;
    }

    setMessagesLoading(true);
    const msgQuery = query(
      collection(db, 'groups', activeGroupId, 'messages'),
      orderBy('createdAt', 'asc'),
      limitToLast(80),
    );
    const unsubMessages = onSnapshot(
      msgQuery,
      (snap) => {
        setMessages(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<GroupMessage, 'id'>),
          })),
        );
        setMessagesLoading(false);
      },
      (error) => {
        setMessagesLoading(false);
        handleFirestoreError(
          error,
          OperationType.LIST,
          `groups/${activeGroupId}/messages`,
        );
      },
    );

    const memQuery = query(
      collection(db, 'groups', activeGroupId, 'members'),
      limit(GROUP_MAX_MEMBERS),
    );
    const unsubMembers = onSnapshot(
      memQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as GroupMember)
          .sort((a, b) => {
            if (a.role !== b.role) return a.role === 'admin' ? -1 : 1;
            return a.displayName.localeCompare(b.displayName);
          });
        setMembers(list);
      },
      (error) => {
        handleFirestoreError(
          error,
          OperationType.LIST,
          `groups/${activeGroupId}/members`,
        );
      },
    );

    return () => {
      unsubMessages();
      unsubMembers();
    };
  }, [activeGroupId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeGroupId]);

  const filteredGroups = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (!term) return groups;
    return groups.filter(
      (g) =>
        g.name.toLowerCase().includes(term) ||
        g.description.toLowerCase().includes(term) ||
        g.lastMessageText.toLowerCase().includes(term),
    );
  }, [groups, searchTerm]);

  const isAdmin = activeGroup ? activeGroup.adminIds.includes(uid) : false;

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!activeGroup || sending) return;
    const text = draft.trim();
    if (!text) return;

    setSending(true);
    setSendError('');
    setDraft('');
    try {
      await sendGroupMessage(activeGroup.id, myProfile, text);
    } catch (err) {
      setDraft(text);
      setSendError(
        err instanceof Error ? err.message : 'Message failed to send.',
      );
    } finally {
      setSending(false);
    }
  };

  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 56), 176)}px`;
  }, [draft, activeGroupId, isRecordingVideo, isRecordingVoice]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const handleSendMedia = async (
    kind: 'photo' | 'video' | 'document',
    file: File,
  ) => {
    if (!activeGroup || sending || uploadState) return;
    setSendError('');
    setSending(true);
    setUploadState({
      label: `Preparing ${kind}...`,
      percent: 8,
    });
    const caption = draft.trim();
    try {
      const prepared =
        kind === 'photo'
          ? await preparePhotoFile(file)
          : kind === 'video'
            ? await prepareVideoFile(file)
            : await prepareDocumentFile(file);
      setUploadState({
        label: `Sending ${kind}...`,
        percent: 15,
      });
      await sendGroupMediaMessage(
        activeGroup.id,
        myProfile,
        kind,
        prepared,
        caption,
        (percent) => {
          setUploadState({
            label: `Sending ${kind}...`,
            percent: Math.max(15, percent),
          });
        },
      );
      if (caption) setDraft('');
    } catch (err) {
      setSendError(
        err instanceof Error ? err.message : `Failed to send ${kind}.`,
      );
    } finally {
      setUploadState(null);
      setSending(false);
    }
  };

  useEffect(() => {
    setIsRecordingVoice(false);
    setIsRecordingVideo(false);
    setVideoIsHolding(false);
    setSelectedMsgId(null);
    setConfirmDeleteMsgId(null);
  }, [activeGroupId]);

  const handleDeleteGroupMessage = async (msg: GroupMessage, idx: number) => {
    if (!activeGroup || deletingMsgId) return;
    setSendError('');
    setDeletingMsgId(msg.id);
    const isLatest = idx === messages.length - 1;
    const prevMsg = isLatest && idx > 0 ? messages[idx - 1] : null;
    try {
      await deleteGroupMessage(activeGroup.id, msg, isLatest, prevMsg);
      setSelectedMsgId(null);
      setConfirmDeleteMsgId(null);
    } catch (err) {
      setSendError(
        err instanceof Error ? err.message : 'Could not delete message.',
      );
    } finally {
      setDeletingMsgId(null);
    }
  };

  const handleVideoPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (sending || uploadState || e.button > 0) return;
    e.preventDefault();
    setSendError('');
    setIsRecordingVoice(false);
    videoHoldStartRef.current = Date.now();
    setVideoIsHolding(true);
    setVideoReleaseSignal(0);
    setIsRecordingVideo(true);

    const handleGlobalUp = () => {
      window.removeEventListener('pointerup', handleGlobalUp);
      window.removeEventListener('pointercancel', handleGlobalUp);
      const heldMs = Date.now() - videoHoldStartRef.current;
      setVideoIsHolding(false);
      if (heldMs >= 350) {
        setVideoReleaseSignal((n) => n + 1);
      }
    };
    window.addEventListener('pointerup', handleGlobalUp);
    window.addEventListener('pointercancel', handleGlobalUp);
  };

  const handleSendVideoNote = async (
    blob: Blob,
    durationSec: number,
    meta: {
      width?: number;
      height?: number;
      posterDataUrl?: string;
      preferredMime?: string;
    },
  ) => {
    if (!activeGroup || sending || uploadState) {
      throw new Error('Wait for the current upload to finish.');
    }
    setSendError('');
    setSending(true);
    setUploadState({
      label: 'Preparing video message...',
      percent: 10,
    });
    try {
      const prepared = await prepareRecordedVideoBlob(blob, durationSec, meta);
      setUploadState({
        label: 'Sending video message...',
        percent: 20,
      });
      await sendGroupMediaMessage(
        activeGroup.id,
        myProfile,
        'video',
        prepared,
        '',
        (percent) => {
          setUploadState({
            label: 'Sending video message...',
            percent: Math.max(20, percent),
          });
        },
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to send video message.';
      setSendError(msg);
      throw new Error(msg);
    } finally {
      setUploadState(null);
      setSending(false);
    }
  };

  const handleSendVoice = async (
    blob: Blob,
    durationSec: number,
    mimeType: string,
  ) => {
    if (!activeGroup || sending || uploadState) {
      throw new Error('Wait for the current upload to finish.');
    }
    setSendError('');
    setSending(true);
    setUploadState({
      label: 'Preparing voice message...',
      percent: 10,
    });
    try {
      const prepared = await prepareVoiceBlob(blob, durationSec, mimeType);
      setUploadState({
        label: 'Sending voice message...',
        percent: 20,
      });
      await sendGroupMediaMessage(
        activeGroup.id,
        myProfile,
        'voice',
        prepared,
        '',
        (percent) => {
          setUploadState({
            label: 'Sending voice message...',
            percent: Math.max(20, percent),
          });
        },
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to send voice message.';
      setSendError(msg);
      throw new Error(msg);
    } finally {
      setUploadState(null);
      setSending(false);
    }
  };

  const handleSendSticker = async (stickerId: string) => {
    if (!activeGroup || sending || uploadState) return;
    setSendError('');
    setSending(true);
    try {
      await sendGroupStickerMessage(activeGroup.id, myProfile, stickerId);
    } catch (err) {
      setSendError(
        err instanceof Error ? err.message : 'Failed to send sticker.',
      );
    } finally {
      setSending(false);
    }
  };

  const handleSendLocation = async (payload: LocationPayload) => {
    if (!activeGroup) return;
    setSendError('');
    await sendGroupLocationMessage(activeGroup.id, myProfile, payload);
  };

  const handleAddMemberById = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroup) return;
    setMemberActionError('');
    setMemberActionMsg('');
    const normalized = normalizeUniqueId(addMemberId);
    if (!isValidUniqueId(normalized)) {
      setMemberActionError('Enter a valid 4-digit RootTalk ID (e.g. 4821).');
      return;
    }

    setMemberBusy(true);
    try {
      const entry = await lookupUserByUniqueId(normalized);
      if (!entry) {
        setMemberActionError('No account found for that RootTalk ID.');
        return;
      }
      await addMemberToGroup(activeGroup, {
        uid: entry.uid,
        displayName: entry.displayName,
        uniqueId: entry.uniqueId,
      });
      setAddMemberId('');
      setMemberActionMsg(`${entry.displayName} joined the group.`);
    } catch (err) {
      setMemberActionError(
        err instanceof Error ? err.message : 'Could not add member.',
      );
    } finally {
      setMemberBusy(false);
    }
  };

  const handleAddFromContact = async (contact: Contact) => {
    if (!activeGroup) return;
    setMemberActionError('');
    setMemberActionMsg('');
    setMemberBusy(true);
    try {
      await addMemberToGroup(activeGroup, {
        uid: contact.contactUid,
        displayName: contact.nickname,
        uniqueId: contact.uniqueId,
      });
      setMemberActionMsg(`${contact.nickname} added.`);
    } catch (err) {
      setMemberActionError(
        err instanceof Error ? err.message : 'Could not add contact.',
      );
    } finally {
      setMemberBusy(false);
    }
  };

  const handleLeaveOrRemove = async (targetUid: string) => {
    if (!activeGroup) return;
    setMemberActionError('');
    setMemberActionMsg('');
    setMemberBusy(true);
    try {
      await removeOrLeaveGroup(activeGroup, targetUid);
      if (targetUid === uid) {
        setActiveGroupId(null);
        setShowInfo(false);
      }
    } catch (err) {
      setMemberActionError(
        err instanceof Error ? err.message : 'Action failed.',
      );
    } finally {
      setMemberBusy(false);
    }
  };

  const availableContacts = activeGroup
    ? contacts.filter((c) => !activeGroup.memberIds.includes(c.contactUid))
    : [];

  return (
    <div className="flex-1 flex min-h-0 min-w-0 bg-white">
      <aside
        className={`${
          activeGroup ? 'hidden lg:flex' : 'flex'
        } w-full lg:w-[356px] shrink-0 bg-white border-r border-[#E4E8EB] flex-col min-h-0`}
      >
        <div className="px-4 sm:px-5 pt-5 pb-3.5 space-y-3.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-[#0E1C21]">
                Groups
              </h1>
              <p className="text-xs text-[#64747C] mt-0.5 tabular-nums">
                {groups.length} active · up to {GROUP_MAX_MEMBERS} members
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsCreateOpen(true)}
              className="min-h-[40px] px-4 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors shadow-sm"
            >
              <Plus className="w-4 h-4" />
              New Group
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-[#64747C] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search your groups"
              className="w-full min-h-[42px] pl-10 pr-4 rounded-full bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] placeholder:text-[#64747C] transition-colors"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-2 sm:px-3 pb-24 lg:pb-3 space-y-0.5">
          {!groupsLoaded ? (
            <div className="p-6 text-xs text-[#64747C]">Loading groups...</div>
          ) : filteredGroups.length === 0 ? (
            <div className="p-6 text-center space-y-3">
              <p className="text-sm text-[#526068] leading-relaxed">
                {searchTerm
                  ? 'No groups match your search.'
                  : 'No group chats yet. Create one to message friends together.'}
              </p>
              {!searchTerm && (
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(true)}
                  className="min-h-[42px] px-5 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white text-xs font-semibold cursor-pointer transition-colors"
                >
                  Create First Group
                </button>
              )}
            </div>
          ) : (
            filteredGroups.map((group) => {
              const isActive = activeGroupId === group.id;
              return (
                <button
                  key={group.id}
                  type="button"
                  onClick={() => {
                    setActiveGroupId(group.id);
                    setShowInfo(false);
                    setSendError('');
                  }}
                  className={`w-full min-h-[72px] px-3 py-3 rounded-2xl flex items-center gap-3 text-left transition-colors cursor-pointer ${
                    isActive ? 'bg-[#F4F6F7]' : 'hover:bg-[#F4F6F7]/70'
                  }`}
                >
                  <div
                    className={`w-11 h-11 rounded-2xl flex items-center justify-center text-xs font-bold shrink-0 ${
                      isActive
                        ? 'bg-[#C94626] text-white'
                        : 'bg-[#0B1A1F] text-white'
                    }`}
                  >
                    {getInitials(group.name)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-semibold text-[#0E1C21] truncate">
                        {group.name}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-[#64747C] shrink-0">
                        {formatRelativeDate(group.lastMessageAt)}
                      </span>
                    </div>
                    <p className="text-xs text-[#64747C] truncate mt-0.5">
                      {group.lastMessageText
                        ? `${
                            group.lastMessageSenderId === uid
                              ? 'You'
                              : group.lastMessageSenderName || 'Member'
                          }: ${group.lastMessageText}`
                        : `${group.memberIds.length} member${
                            group.memberIds.length === 1 ? '' : 's'
                          }`}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      <section
        className={`${
          activeGroup ? 'flex' : 'hidden lg:flex'
        } flex-1 flex-col min-w-0 min-h-0 bg-[#F4F6F7]`}
      >
        {activeGroup ? (
          <>
            <div className="rt-topo-surface text-white shrink-0 px-4 sm:px-6 pt-3 pb-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    setActiveGroupId(null);
                    setShowInfo(false);
                  }}
                  aria-label="Back to groups"
                  className="lg:hidden w-10 h-10 rounded-full bg-white text-[#0B1A1F] flex items-center justify-center shadow-sm cursor-pointer shrink-0 hover:bg-[#F4F6F7] transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <div className="w-10 h-10 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center text-xs font-bold text-white shrink-0">
                  {getInitials(activeGroup.name)}
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-base font-bold text-white truncate">
                    {activeGroup.name}
                  </h2>
                  <div className="text-[11px] text-white/75 truncate">
                    {activeGroup.description || 'Group chat'}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowInfo((v) => !v)}
                className={`min-h-[38px] px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  showInfo
                    ? 'bg-[#C94626] text-white'
                    : 'bg-white text-[#0B1A1F] hover:bg-[#F4F6F7] shadow-sm'
                }`}
              >
                <Info className="w-4 h-4" />
                <span className="hidden sm:inline">Members</span>
              </button>
            </div>

            <div className="bg-[#4B565D] text-white shrink-0 px-4 sm:px-6 pt-1.5 pb-5 flex items-center justify-between gap-2 text-xs font-medium">
              <span className="font-mono tabular-nums">
                {activeGroup.memberIds.length} member
                {activeGroup.memberIds.length === 1 ? '' : 's'}
              </span>
              <span className="text-white/85 truncate">
                {isAdmin ? 'Admin' : 'Member'}
              </span>
            </div>

            <div className="flex-1 flex min-h-0 bg-white rounded-t-[24px] -mt-3 relative z-10 overflow-hidden shadow-[0_-4px_20px_rgba(11,26,31,0.06)]">
              <div className="flex-1 flex flex-col min-w-0 min-h-0">
                <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-2.5">
                  {messagesLoading ? (
                    <div className="h-full flex items-center justify-center text-xs text-[#64747C]">
                      Loading group messages...
                    </div>
                  ) : messages.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-center px-6">
                      <p className="text-sm text-[#64747C] max-w-xs leading-relaxed">
                        Send the first message to {activeGroup.name}. Everyone in
                        this group sees updates in real time.
                      </p>
                    </div>
                  ) : (
                    messages.map((msg, idx) => {
                      const isMine = msg.senderId === uid;
                      const canDelete = isMine || isAdmin;
                      const msgType = msg.messageType ?? 'text';
                      const isSticker = msgType === 'sticker';
                      const isLocation =
                        msgType === 'location' &&
                        typeof msg.locationLat === 'number' &&
                        typeof msg.locationLng === 'number';
                      const isMedia =
                        msgType === 'photo' ||
                        msgType === 'video' ||
                        msgType === 'document' ||
                        msgType === 'voice';
                      const isFramedBubble = isMedia || isLocation;
                      const isSelected = selectedMsgId === msg.id;
                      const isConfirmingDelete = confirmDeleteMsgId === msg.id;
                      const isDeletingThis = deletingMsgId === msg.id;

                      const deleteControls = canDelete ? (
                        <div
                          className={`flex items-center gap-1 shrink-0 transition-opacity ${
                            isSelected || isConfirmingDelete || isDeletingThis
                              ? 'opacity-100'
                              : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100 pointer-events-none group-hover:pointer-events-auto focus-within:pointer-events-auto'
                          }`}
                        >
                          {isConfirmingDelete ? (
                            <div className="flex items-center gap-1 bg-white border border-[#E4E8EB] rounded-full px-1.5 py-0.5 shadow-sm">
                              <button
                                type="button"
                                disabled={isDeletingThis}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleDeleteGroupMessage(msg, idx);
                                }}
                                className="px-2 py-0.5 rounded-full bg-[#B23B1E] hover:bg-[#972E16] text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50 transition-colors"
                              >
                                {isDeletingThis ? '...' : 'Delete'}
                              </button>
                              <button
                                type="button"
                                disabled={isDeletingThis}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setConfirmDeleteMsgId(null);
                                }}
                                className="px-1.5 py-0.5 rounded-full text-[11px] font-medium text-[#526068] hover:text-[#0E1C21] hover:bg-[#F4F6F7] cursor-pointer transition-colors"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setConfirmDeleteMsgId(msg.id);
                                setSelectedMsgId(msg.id);
                              }}
                              aria-label="Delete message"
                              title="Delete message"
                              className="h-7 w-7 rounded-full text-[#64747C] hover:text-[#B23B1E] hover:bg-[#FDF1EE] flex items-center justify-center cursor-pointer transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ) : null;

                      return (
                        <div
                          key={msg.id}
                          onClick={(e) => {
                            if (!canDelete) return;
                            const target = e.target as HTMLElement;
                            if (
                              target.closest(
                                'button, a, video, audio, input, [role="slider"]',
                              )
                            ) {
                              return;
                            }
                            setConfirmDeleteMsgId(null);
                            setSelectedMsgId((prev) =>
                              prev === msg.id ? null : msg.id,
                            );
                          }}
                          className={`group flex items-center gap-1.5 ${
                            isMine ? 'justify-end' : 'justify-start'
                          }`}
                        >
                          {isMine && deleteControls}
                          {isSticker ? (
                            <div className="flex flex-col">
                              {!isMine && (
                                <div className="text-[11px] font-semibold text-[#4B565D] mb-0.5 px-1">
                                  {msg.senderName}
                                </div>
                              )}
                              <ChatMediaBubble
                                scope="groups"
                                parentId={activeGroup.id}
                                message={msg}
                                isMine={isMine}
                                onPreviewPhoto={(url, fileName) =>
                                  setPreviewPhoto({ url, fileName })
                                }
                              />
                              <div
                                className={`mt-0.5 px-1 text-[11px] font-mono tabular-nums text-[#64747C] ${
                                  isMine ? 'text-right' : 'text-left'
                                }`}
                              >
                                {formatTimeShort(msg.createdAt)}
                              </div>
                            </div>
                          ) : (
                            <div
                              className={`max-w-[82%] sm:max-w-[68%] ${
                                isFramedBubble ? 'p-1.5' : 'px-4 py-2.5'
                              } rounded-3xl ${
                                isMine
                                  ? 'bg-[#4B565D] text-white rounded-br-md shadow-xs'
                                  : 'bg-[#F4F6F7] text-[#0E1C21] rounded-bl-md'
                              }`}
                            >
                              {!isMine && (
                                <div
                                  className={`text-[11px] font-semibold text-[#4B565D] mb-0.5 ${
                                    isFramedBubble ? 'px-1.5 pt-0.5' : ''
                                  }`}
                                >
                                  {msg.senderName}
                                </div>
                              )}
                              {isLocation ? (
                                <LocationMapBubble
                                  lat={msg.locationLat!}
                                  lng={msg.locationLng!}
                                  label={msg.locationLabel}
                                  accuracyM={msg.locationAccuracyM}
                                  isMine={isMine}
                                />
                              ) : isMedia ? (
                                <ChatMediaBubble
                                  scope="groups"
                                  parentId={activeGroup.id}
                                  message={msg}
                                  isMine={isMine}
                                  onPreviewPhoto={(url, fileName) =>
                                    setPreviewPhoto({ url, fileName })
                                  }
                                />
                              ) : (
                                <p className="text-[15px] leading-relaxed whitespace-pre-wrap break-words">
                                  {msg.text}
                                </p>
                              )}
                              <div
                                className={`mt-1 ${
                                  isFramedBubble ? 'px-1.5 pb-0.5' : ''
                                } text-[11px] font-mono tabular-nums text-right ${
                                  isMine ? 'text-white/80' : 'text-[#64747C]'
                                }`}
                              >
                                {formatTimeShort(msg.createdAt)}
                              </div>
                            </div>
                          )}
                          {!isMine && deleteControls}
                        </div>
                      );
                    })
                  )}
                  <div ref={messagesEndRef} />
                </div>

                <form
                  onSubmit={(e) => void handleSend(e)}
                  className="shrink-0 border-t border-[#E4E8EB] bg-white p-3 sm:p-4 space-y-2"
                >
                  {uploadState && (
                    <div className="space-y-1.5 px-1">
                      <div className="flex items-center justify-between gap-2 text-xs text-[#526068]">
                        <span>{uploadState.label}</span>
                        <span className="font-mono tabular-nums font-semibold text-[#4B565D]">
                          {uploadState.percent}%
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[#E4E8EB] overflow-hidden">
                        <div
                          className="h-full bg-[#4B565D] transition-[width] duration-150"
                          style={{ width: `${uploadState.percent}%` }}
                        />
                      </div>
                    </div>
                  )}
                  {sendError && (
                    <p
                      role="alert"
                      className="text-xs text-[#B23B1E] bg-[#FDF1EE] border border-[#F3CBC1] rounded-xl px-3 py-2"
                    >
                      {sendError}
                    </p>
                  )}
                  {isRecordingVideo ? (
                    <VideoRecorderOverlay
                      disabled={sending || Boolean(uploadState)}
                      isHolding={videoIsHolding}
                      releaseSignal={videoReleaseSignal}
                      onCancel={() => {
                        setIsRecordingVideo(false);
                        setVideoIsHolding(false);
                      }}
                      onSendVideo={handleSendVideoNote}
                    />
                  ) : isRecordingVoice ? (
                    <VoiceRecorderBar
                      disabled={sending || Boolean(uploadState)}
                      onCancel={() => setIsRecordingVoice(false)}
                      onSendVoice={handleSendVoice}
                    />
                  ) : (
                    <div className="rounded-3xl bg-[#F4F6F7] border border-[#E4E8EB] focus-within:bg-white focus-within:border-[#4B565D] focus-within:shadow-[0_2px_12px_rgba(11,26,31,0.06)] transition-all">
                      <textarea
                        ref={composerRef}
                        rows={2}
                        maxLength={MESSAGE_MAX_LEN}
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={handleKeyDown}
                        placeholder={`Message ${activeGroup.name}...`}
                        className="block w-full min-h-[56px] max-h-44 overflow-y-auto px-4 pt-3.5 pb-1.5 bg-transparent focus:outline-none text-[15px] leading-relaxed text-[#0E1C21] placeholder:text-[#64747C] resize-none"
                      />
                      <div className="flex items-center justify-between gap-2 px-2 pb-2 pt-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <ChatAttachmentBar
                            disabled={sending || Boolean(uploadState)}
                            onPickPhoto={(file) => void handleSendMedia('photo', file)}
                            onPickVideo={(file) => void handleSendMedia('video', file)}
                            onPickDocument={(file) =>
                              void handleSendMedia('document', file)
                            }
                            onPickSticker={(id) => void handleSendSticker(id)}
                            onPickEmoji={(emoji) =>
                              setDraft((prev) => `${prev}${emoji}`.slice(0, MESSAGE_MAX_LEN))
                            }
                            onPickLocation={() => setIsLocationPickerOpen(true)}
                          />
                          <span className="hidden sm:inline text-[11px] text-[#64747C] select-none truncate">
                            Enter to send · Shift+Enter for new line
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {draft.length > MESSAGE_MAX_LEN - 250 && (
                            <span className="text-[11px] font-mono tabular-nums text-[#64747C] pr-1">
                              {MESSAGE_MAX_LEN - draft.length}
                            </span>
                          )}
                          {draft.trim() ? (
                            <button
                              type="submit"
                              disabled={sending || Boolean(uploadState)}
                              aria-label="Send group message"
                              className="h-10 px-4 rounded-full bg-[#0B1A1F] hover:bg-[#173038] disabled:opacity-35 text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors shadow-sm"
                            >
                              <Send className="w-4 h-4" />
                              <span>Send</span>
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={sending || Boolean(uploadState)}
                                onPointerDown={handleVideoPointerDown}
                                onContextMenu={(e) => e.preventDefault()}
                                aria-label="Hold to record video message"
                                title="Hold to record video & release to send (or tap)"
                                className="h-10 w-10 rounded-full bg-[#0B1A1F] hover:bg-[#173038] disabled:opacity-35 text-white inline-flex items-center justify-center cursor-pointer transition-colors shadow-sm touch-none select-none"
                              >
                                <Video className="w-[18px] h-[18px]" />
                              </button>
                              <button
                                type="button"
                                disabled={sending || Boolean(uploadState)}
                                onClick={() => {
                                  setSendError('');
                                  setIsRecordingVoice(true);
                                }}
                                aria-label="Record voice message"
                                title="Record voice message"
                                className="h-10 w-10 rounded-full bg-[#4B565D] hover:bg-[#3B454B] disabled:opacity-35 text-white inline-flex items-center justify-center cursor-pointer transition-colors shadow-sm"
                              >
                                <Mic className="w-[18px] h-[18px]" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </form>
              </div>

              {showInfo && (
                <div className="fixed inset-0 z-40 lg:static lg:z-auto w-full lg:w-[304px] shrink-0 bg-white lg:border-l border-[#E4E8EB] flex flex-col">
                  <div className="h-14 px-4 border-b border-[#E4E8EB] flex items-center justify-between gap-2 shrink-0">
                    <span className="font-display text-sm font-bold text-[#0E1C21]">
                      Group Members ({members.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowInfo(false)}
                      aria-label="Close members panel"
                      className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-[#64747C] hover:text-[#0E1C21] hover:bg-[#F4F6F7] cursor-pointer transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex-1 overflow-y-auto p-4 space-y-5">
                    {isAdmin && (
                      <form onSubmit={(e) => void handleAddMemberById(e)} className="space-y-2.5">
                        <label
                          htmlFor="inline-add-member"
                          className="block text-xs font-semibold text-[#526068]"
                        >
                          Add member by RootTalk ID
                        </label>
                        <div className="flex gap-2">
                          <input
                            id="inline-add-member"
                            type="text"
                            autoCapitalize="characters"
                            maxLength={16}
                            value={addMemberId}
                            onChange={(e) => setAddMemberId(e.target.value.toUpperCase())}
                            placeholder="e.g. 4821"
                            className="flex-1 min-w-0 min-h-[40px] px-3.5 rounded-full bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none font-mono tabular-nums text-xs text-[#0E1C21] placeholder:text-[#64747C] transition-colors"
                          />
                          <button
                            type="submit"
                            disabled={memberBusy || !addMemberId.trim()}
                            aria-label="Add member"
                            className="h-10 w-10 rounded-full bg-[#C94626] hover:bg-[#B23B1E] disabled:opacity-40 text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                          >
                            <UserPlus className="w-4 h-4" />
                          </button>
                        </div>
                        {availableContacts.length > 0 && (
                          <div className="pt-1.5 space-y-1.5">
                            <div className="text-[11px] font-medium text-[#64747C]">
                              Quick add from contacts
                            </div>
                            <div className="space-y-1">
                              {availableContacts.slice(0, 5).map((c) => (
                                <button
                                  key={c.contactUid}
                                  type="button"
                                  disabled={memberBusy}
                                  onClick={() => void handleAddFromContact(c)}
                                  className="w-full min-h-[38px] px-3.5 rounded-xl bg-[#F4F6F7] hover:bg-[#FDF1EE] text-xs font-medium text-[#0E1C21] flex items-center justify-between gap-2 cursor-pointer transition-colors"
                                >
                                  <span className="truncate">{c.nickname}</span>
                                  <Plus className="w-3.5 h-3.5 text-[#C94626] shrink-0" />
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </form>
                    )}

                    {memberActionMsg && (
                      <p className="text-xs font-medium text-[#C94626]">
                        {memberActionMsg}
                      </p>
                    )}
                    {memberActionError && (
                      <p
                        role="alert"
                        className="text-xs text-[#B23B1E] bg-[#FDF1EE] border border-[#F3CBC1] rounded-xl px-3 py-2"
                      >
                        {memberActionError}
                      </p>
                    )}

                    <div className="divide-y divide-[#E4E8EB]/70">
                      {members.map((member) => {
                        const isCreator = member.uid === activeGroup.creatorUid;
                        const canRemove = isAdmin && !isCreator && member.uid !== uid;
                        return (
                          <div
                            key={member.uid}
                            className="py-2.5 flex items-center gap-2.5"
                          >
                            <div className="w-8 h-8 rounded-full bg-[#0B1A1F] text-white flex items-center justify-center text-[11px] font-bold shrink-0">
                              {getInitials(member.displayName)}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="text-xs font-semibold text-[#0E1C21] truncate">
                                {member.displayName}
                                {member.uid === uid ? ' (You)' : ''}
                              </div>
                              <div className="text-[11px] text-[#64747C] font-mono tabular-nums truncate">
                                {member.role === 'admin' ? 'Admin' : 'Member'}
                                {member.uniqueId ? ` · ${member.uniqueId}` : ''}
                              </div>
                            </div>
                            {canRemove && (
                              <button
                                type="button"
                                disabled={memberBusy}
                                onClick={() => void handleLeaveOrRemove(member.uid)}
                                aria-label={`Remove ${member.displayName}`}
                                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full text-[#64747C] hover:text-[#B23B1E] hover:bg-[#FDF1EE] cursor-pointer transition-colors"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {activeGroup.creatorUid !== uid && (
                      <button
                        type="button"
                        disabled={memberBusy}
                        onClick={() => void handleLeaveOrRemove(uid)}
                        className="w-full min-h-[42px] px-4 rounded-full border border-[#F3CBC1] bg-[#FDF1EE] text-[#B23B1E] hover:bg-[#F9E1DB] text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        Leave Group
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center p-8 text-center">
            <div className="max-w-sm space-y-4">
              <div className="w-14 h-14 rounded-2xl rt-topo-surface flex items-center justify-center text-[#EC6A4A] mx-auto shadow-sm">
                <Users className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-display text-xl font-bold text-[#0E1C21]">
                  Start a group conversation
                </h2>
                <p className="text-sm text-[#526068] leading-relaxed">
                  Group chats let up to {GROUP_MAX_MEMBERS} friends coordinate
                  plans together in real time.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateOpen(true)}
                className="min-h-[44px] px-6 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors shadow-sm"
              >
                <Plus className="w-4 h-4" />
                Create Group
              </button>
            </div>
          </div>
        )}
      </section>

      <CreateGroupModal
        isOpen={isCreateOpen}
        myProfile={myProfile}
        contacts={contacts}
        onClose={() => setIsCreateOpen(false)}
        onGroupCreated={(id) => {
          setActiveGroupId(id);
          setShowInfo(false);
        }}
      />

      <PhotoLightboxModal
        url={previewPhoto?.url ?? null}
        fileName={previewPhoto?.fileName}
        onClose={() => setPreviewPhoto(null)}
      />

      {activeGroup && (
        <LocationPickerModal
          isOpen={isLocationPickerOpen}
          recipientLabel={activeGroup.name}
          onClose={() => setIsLocationPickerOpen(false)}
          onSendLocation={handleSendLocation}
        />
      )}
    </div>
  );
};
