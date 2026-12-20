import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  Camera,
  Check,
  Copy,
  ImagePlus,
  MessageSquare,
  Phone,
  Search,
  Send,
  Share2,
  SmilePlus,
  Trash2,
  UserPlus,
  Users,
  Video,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  addSavedContact,
  ensureChatThread,
  markChatAsRead,
  removeSavedContact,
  sendChatMessage,
} from '../services/chatService';
import {
  sendDirectLocationMessage,
  type LocationPayload,
} from '../services/locationService';
import {
  sendDirectMediaMessage,
  sendDirectStickerMessage,
} from '../services/mediaService';
import {
  isAvailabilityActive,
  observeAllUserAvailabilities,
} from '../services/availabilityService';
import {
  getPrimaryPhotoUrl,
  observeAllUserPhotos,
} from '../services/profilePhotoService';
import {
  getUtcDateKey,
  isStatusActive,
  loadViewedStatusIds,
  observeActiveStatuses,
  observeTodayStatusQuota,
  saveViewedStatusIds,
} from '../services/statusService';
import type {
  CallType,
  ChatMessage,
  ChatThread,
  Contact,
  DirectChatPeer,
  StatusItem,
  StatusMediaType,
  UserAvailabilityStatus,
  UserPhotoSet,
  UserProfile,
} from '../types/chat';
import {
  prepareDocumentFile,
  preparePhotoFile,
  prepareVideoFile,
  STATUS_LIFETIME_HOURS,
  STATUS_MAX_DAILY_COUNT,
} from '../utils/media';
import {
  formatRelativeDate,
  formatTimeShort,
  makeCanonicalChatId,
  MESSAGE_MAX_LEN,
} from '../utils/userId';
import { AddContactModal } from './AddContactModal';
import { AvailabilityBadge } from './AvailabilityBadge';
import { ChatAttachmentBar } from './ChatAttachmentBar';
import { ChatMediaBubble, PhotoLightboxModal } from './ChatMediaBubble';
import { LocationMapBubble } from './LocationMapBubble';
import { LocationPickerModal } from './LocationPickerModal';
import { ProfilePhotosModal } from './ProfilePhotosModal';
import { SetAvailabilityModal } from './SetAvailabilityModal';
import { StatusComposerModal } from './StatusComposerModal';
import { StatusSidebarPanel } from './StatusSidebarPanel';
import { StatusViewerModal, type StatusUserGroup } from './StatusViewerModal';
import { UserAvatar } from './UserAvatar';

type ActivePeer = DirectChatPeer;

interface ChatWorkspaceProps {
  myProfile: UserProfile;
  contacts: Contact[];
  contactsLoaded: boolean;
  isAddContactOpen: boolean;
  onSetAddContactOpen: (open: boolean) => void;
  pendingPeer: DirectChatPeer | null;
  onPendingPeerConsumed: () => void;
  onTotalUnreadChange?: (count: number) => void;
  onMobileThreadOpenChange?: (isOpen: boolean) => void;
  onStartCall?: (peer: DirectChatPeer, callType: CallType) => void;
}

export const ChatWorkspace: React.FC<ChatWorkspaceProps> = ({
  myProfile,
  contacts,
  contactsLoaded,
  isAddContactOpen,
  onSetAddContactOpen,
  pendingPeer,
  onPendingPeerConsumed,
  onTotalUnreadChange,
  onMobileThreadOpenChange,
  onStartCall,
}) => {
  const [sidebarTab, setSidebarTab] = useState<'chats' | 'status' | 'contacts'>('chats');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [chats, setChats] = useState<ChatThread[]>([]);
  const [chatsLoaded, setChatsLoaded] = useState<boolean>(false);
  const [activePeer, setActivePeer] = useState<ActivePeer | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState<boolean>(false);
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
  const [savingPeerContact, setSavingPeerContact] = useState<boolean>(false);
  const [copiedOwnId, setCopiedOwnId] = useState<boolean>(false);
  const [isLocationPickerOpen, setIsLocationPickerOpen] =
    useState<boolean>(false);
  const [rawStatuses, setRawStatuses] = useState<StatusItem[]>([]);
  const [statusesLoaded, setStatusesLoaded] = useState<boolean>(false);
  const [todayUtcKey, setTodayUtcKey] = useState<string>(() => getUtcDateKey());
  const [todayStatusCount, setTodayStatusCount] = useState<number>(0);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [viewedStatusIds, setViewedStatusIds] = useState<Set<string>>(() =>
    loadViewedStatusIds(myProfile.uid),
  );
  const [isStatusComposerOpen, setIsStatusComposerOpen] = useState<boolean>(false);
  const [statusComposerPickType, setStatusComposerPickType] =
    useState<StatusMediaType | null>(null);
  const [viewerOwnerUid, setViewerOwnerUid] = useState<string | null>(null);
  const [availabilities, setAvailabilities] = useState<
    Map<string, UserAvailabilityStatus>
  >(() => new Map());
  const [isAvailabilityOpen, setIsAvailabilityOpen] = useState<boolean>(false);
  const [userPhotos, setUserPhotos] = useState<Map<string, UserPhotoSet>>(
    () => new Map(),
  );
  const [isMyPhotosOpen, setIsMyPhotosOpen] = useState<boolean>(false);
  const [viewingPhotoUser, setViewingPhotoUser] = useState<{
    uid: string;
    displayName: string;
  } | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const uid = myProfile.uid;

  useEffect(() => {
    const unsub = observeAllUserAvailabilities((map) => {
      setAvailabilities(map);
    });
    return unsub;
  }, []);

  useEffect(() => {
    const unsub = observeAllUserPhotos((map) => {
      setUserPhotos(map);
    });
    return unsub;
  }, []);

  const getPrimaryAvatar = useCallback(
    (targetUid: string): string | null =>
      getPrimaryPhotoUrl(userPhotos.get(targetUid)),
    [userPhotos],
  );

  const getActiveAvailability = useCallback(
    (targetUid: string): UserAvailabilityStatus | null => {
      const entry = availabilities.get(targetUid);
      return isAvailabilityActive(entry, nowMs) ? entry : null;
    },
    [availabilities, nowMs],
  );

  const myAvailability = getActiveAvailability(uid);

  useEffect(() => {
    setViewedStatusIds(loadViewedStatusIds(uid));
  }, [uid]);

  useEffect(() => {
    const tick = window.setInterval(() => {
      setNowMs(Date.now());
      const nextKey = getUtcDateKey();
      setTodayUtcKey((prev) => (prev === nextKey ? prev : nextKey));
    }, 30000);
    return () => window.clearInterval(tick);
  }, []);

  useEffect(() => {
    const unsub = observeActiveStatuses((items) => {
      setRawStatuses(items);
      setStatusesLoaded(true);
    });
    return unsub;
  }, []);

  useEffect(() => {
    const unsub = observeTodayStatusQuota(uid, todayUtcKey, (count) => {
      setTodayStatusCount(count);
    });
    return unsub;
  }, [uid, todayUtcKey]);

  const handleMarkStatusViewed = useCallback(
    (statusId: string) => {
      setViewedStatusIds((prev) => {
        if (prev.has(statusId)) return prev;
        const next = new Set(prev);
        next.add(statusId);
        saveViewedStatusIds(uid, next);
        return next;
      });
    },
    [uid],
  );

  const handleOpenStatusComposer = useCallback((pickType?: StatusMediaType) => {
    setStatusComposerPickType(pickType ?? null);
    setIsStatusComposerOpen(true);
  }, []);

  const visibleOwnerUids = useMemo(() => {
    const set = new Set<string>([uid]);
    for (const c of contacts) set.add(c.contactUid);
    for (const ch of chats) {
      for (const pid of ch.participantIds) set.add(pid);
    }
    return set;
  }, [uid, contacts, chats]);

  const { myStatusGroup, otherStatusGroups, allStatusGroups, unseenStatusGroupCount } =
    useMemo(() => {
      const grouped = new Map<string, StatusItem[]>();
      for (const item of rawStatuses) {
        if (!isStatusActive(item, nowMs)) continue;
        if (!visibleOwnerUids.has(item.ownerUid)) continue;
        const arr = grouped.get(item.ownerUid) ?? [];
        arr.push(item);
        grouped.set(item.ownerUid, arr);
      }

      const toGroup = (ownerUid: string, items: StatusItem[]): StatusUserGroup => {
        const sorted = [...items].sort((a, b) => {
          const ta = a.createdAt?.toMillis() ?? 0;
          const tb = b.createdAt?.toMillis() ?? 0;
          return ta - tb;
        });
        const contactMatch = contacts.find((c) => c.contactUid === ownerUid);
        const displayName =
          ownerUid === uid
            ? myProfile.displayName
            : (contactMatch?.nickname ?? sorted[sorted.length - 1].ownerName);
        const latest = sorted[sorted.length - 1];
        return {
          ownerUid,
          ownerName: displayName,
          ownerUniqueId: latest.ownerUniqueId,
          items: sorted,
          hasUnseen: ownerUid !== uid && sorted.some((s) => !viewedStatusIds.has(s.id)),
          isMe: ownerUid === uid,
        };
      };

      const mineItems = grouped.get(uid);
      const mine = mineItems && mineItems.length > 0 ? toGroup(uid, mineItems) : null;
      const term = searchTerm.trim().toLowerCase();

      const others: StatusUserGroup[] = [];
      for (const [ownerUid, items] of grouped.entries()) {
        if (ownerUid === uid) continue;
        const group = toGroup(ownerUid, items);
        if (
          term &&
          !group.ownerName.toLowerCase().includes(term) &&
          !group.items.some((s) => (s.caption ?? '').toLowerCase().includes(term))
        ) {
          continue;
        }
        others.push(group);
      }

      others.sort((a, b) => {
        if (a.hasUnseen !== b.hasUnseen) return a.hasUnseen ? -1 : 1;
        const ta = a.items[a.items.length - 1].createdAt?.toMillis() ?? 0;
        const tb = b.items[b.items.length - 1].createdAt?.toMillis() ?? 0;
        return tb - ta;
      });

      const all: StatusUserGroup[] = [];
      if (mine) all.push(mine);
      for (const g of others) all.push(g);

      const unseenCount = others.filter((g) => g.hasUnseen).length;
      return {
        myStatusGroup: mine,
        otherStatusGroups: others,
        allStatusGroups: all,
        unseenStatusGroupCount: unseenCount,
      };
    }, [rawStatuses, nowMs, visibleOwnerUids, contacts, uid, myProfile.displayName, viewedStatusIds, searchTerm]);

  const handleReplyFromStatus = useCallback(
    async (peer: DirectChatPeer) => {
      setViewerOwnerUid(null);
      setSidebarTab('chats');
      try {
        await ensureChatThread(myProfile, peer);
        setActivePeer(peer);
        setSendError('');
      } catch (err) {
        setSendError(err instanceof Error ? err.message : 'Unable to start chat.');
      }
    },
    [myProfile],
  );

  useEffect(() => {
    const chatsPath = 'chats';
    const q = query(
      collection(db, 'chats'),
      where('participantIds', 'array-contains', uid),
      limit(50),
    );
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ChatThread, 'id'>),
          }))
          .sort((a, b) => {
            const ta = a.lastMessageAt?.toMillis() ?? 0;
            const tb = b.lastMessageAt?.toMillis() ?? 0;
            return tb - ta;
          });
        setChats(list);
        setChatsLoaded(true);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, chatsPath);
      },
    );
    return unsubscribe;
  }, [uid]);

  const activeChatId = activePeer
    ? makeCanonicalChatId(uid, activePeer.uid)
    : null;

  useEffect(() => {
    if (!activeChatId) {
      setMessages([]);
      return;
    }

    setMessagesLoading(true);
    const messagesPath = `chats/${activeChatId}/messages`;
    const q = query(
      collection(db, 'chats', activeChatId, 'messages'),
      orderBy('createdAt', 'asc'),
      limitToLast(60),
    );
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ChatMessage, 'id'>),
        }));
        setMessages(list);
        setMessagesLoading(false);
      },
      (error) => {
        setMessagesLoading(false);
        handleFirestoreError(error, OperationType.LIST, messagesPath);
      },
    );
    return unsubscribe;
  }, [activeChatId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeChatId]);

  const contactByUid = useMemo(() => {
    const map = new Map<string, Contact>();
    for (const c of contacts) {
      map.set(c.contactUid, c);
    }
    return map;
  }, [contacts]);

  const getMyUnreadCount = (thread: ChatThread): number =>
    thread.participantIds[0] === uid
      ? (thread.unreadCount0 ?? 0)
      : (thread.unreadCount1 ?? 0);

  const unreadByPeerUid = useMemo(() => {
    const map = new Map<string, number>();
    for (const chat of chats) {
      const peerUid =
        chat.participantIds[0] === uid
          ? chat.participantIds[1]
          : chat.participantIds[0];
      const count = getMyUnreadCount(chat);
      if (count > 0) {
        map.set(peerUid, count);
      }
    }
    return map;
  }, [chats, uid]);

  const totalUnreadCount = useMemo(() => {
    let total = 0;
    for (const chat of chats) {
      total += getMyUnreadCount(chat);
    }
    return total;
  }, [chats, uid]);

  useEffect(() => {
    onTotalUnreadChange?.(totalUnreadCount);
  }, [totalUnreadCount, onTotalUnreadChange]);

  useEffect(() => {
    onMobileThreadOpenChange?.(Boolean(activePeer));
    return () => onMobileThreadOpenChange?.(false);
  }, [activePeer, onMobileThreadOpenChange]);

  useEffect(() => {
    if (!pendingPeer) return;
    let cancelled = false;
    void (async () => {
      try {
        await ensureChatThread(myProfile, pendingPeer);
        if (!cancelled) {
          setActivePeer(pendingPeer);
          setSendError('');
          onPendingPeerConsumed();
        }
      } catch (err) {
        if (!cancelled) {
          setSendError(
            err instanceof Error ? err.message : 'Unable to start chat.',
          );
          onPendingPeerConsumed();
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pendingPeer, myProfile, onPendingPeerConsumed]);

  useEffect(() => {
    if (!activeChatId) return;
    const openChat = chats.find((c) => c.id === activeChatId);
    if (openChat && getMyUnreadCount(openChat) > 0) {
      void markChatAsRead(openChat, uid);
    }
  }, [activeChatId, chats, uid]);

  const getPeerFromChat = (thread: ChatThread): ActivePeer => {
    const idx = thread.participantIds[0] === uid ? 1 : 0;
    const peerUid = thread.participantIds[idx];
    const saved = contactByUid.get(peerUid);
    return {
      uid: peerUid,
      displayName: saved?.nickname ?? thread.participantNames[idx] ?? 'Unknown',
      uniqueId: saved?.uniqueId ?? thread.participantUniqueIds?.[idx],
      phoneNumber: saved?.phoneNumber ?? thread.participantPhones?.[idx],
    };
  };

  const getPeerSubtitle = (peer: { uniqueId?: string }) =>
    peer.uniqueId || 'RootTalk User';

  const filteredChats = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (!term) return chats;
    return chats.filter((chat) => {
      const peer = getPeerFromChat(chat);
      return (
        peer.displayName.toLowerCase().includes(term) ||
        (peer.uniqueId?.toLowerCase().includes(term) ?? false) ||
        chat.lastMessageText.toLowerCase().includes(term)
      );
    });
  }, [chats, searchTerm, contactByUid]);

  const filteredContacts = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (!term) return contacts;
    return contacts.filter(
      (c) =>
        c.nickname.toLowerCase().includes(term) ||
        (c.uniqueId?.toLowerCase().includes(term) ?? false),
    );
  }, [contacts, searchTerm]);

  const handleSelectContact = async (contact: Contact) => {
    const peer: ActivePeer = {
      uid: contact.contactUid,
      displayName: contact.nickname,
      uniqueId: contact.uniqueId,
      phoneNumber: contact.phoneNumber,
    };
    setSendError('');
    const chatId = await ensureChatThread(myProfile, peer);
    setActivePeer(peer);
    const existingThread = chats.find((c) => c.id === chatId);
    if (existingThread) {
      void markChatAsRead(existingThread, uid);
    }
  };

  const handleSelectChat = (thread: ChatThread) => {
    setActivePeer(getPeerFromChat(thread));
    setSendError('');
    void markChatAsRead(thread, uid);
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!activePeer || sending) return;
    const text = draft.trim();
    if (!text) return;

    setSending(true);
    setSendError('');
    setDraft('');
    try {
      await sendChatMessage(myProfile, activePeer, text);
    } catch (err) {
      setDraft(text);
      setSendError(
        err instanceof Error ? err.message : 'Message failed to send.',
      );
    } finally {
      setSending(false);
    }
  };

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
    if (!activePeer || sending || uploadState) return;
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
      await sendDirectMediaMessage(
        myProfile,
        activePeer,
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
        err instanceof Error
          ? err.message
          : `Failed to send ${kind}.`,
      );
    } finally {
      setUploadState(null);
      setSending(false);
    }
  };

  const handleSendSticker = async (stickerId: string) => {
    if (!activePeer || sending || uploadState) return;
    setSendError('');
    setSending(true);
    try {
      await sendDirectStickerMessage(myProfile, activePeer, stickerId);
    } catch (err) {
      setSendError(
        err instanceof Error ? err.message : 'Failed to send sticker.',
      );
    } finally {
      setSending(false);
    }
  };

  const handleSendLocation = async (payload: LocationPayload) => {
    if (!activePeer) return;
    setSendError('');
    await sendDirectLocationMessage(myProfile, activePeer, payload);
  };

  const handleSaveUnknownPeer = async () => {
    if (!activePeer || savingPeerContact) return;
    setSavingPeerContact(true);
    try {
      await addSavedContact(uid, {
        uid: activePeer.uid,
        uniqueId: activePeer.uniqueId,
        phoneNumber: activePeer.phoneNumber,
        displayName: activePeer.displayName,
      });
    } finally {
      setSavingPeerContact(false);
    }
  };

  const handleCopyOwnId = async () => {
    try {
      await navigator.clipboard.writeText(myProfile.uniqueId);
      setCopiedOwnId(true);
      window.setTimeout(() => setCopiedOwnId(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleShareOwnId = async () => {
    const shareText = `Add me on RootTalk using my unique ID: ${myProfile.uniqueId}`;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Connect on RootTalk',
          text: shareText,
        });
        return;
      } catch {
        // User canceled or share unsupported — fall back to clipboard
      }
    }
    await handleCopyOwnId();
  };

  const handleDeleteContact = async (
    e: React.MouseEvent,
    contactUid: string,
  ) => {
    e.stopPropagation();
    await removeSavedContact(uid, contactUid);
  };

  const activePeerIsSaved = activePeer ? contactByUid.has(activePeer.uid) : true;

  return (
    <div className="flex-1 flex min-h-0 min-w-0 bg-white">
      <aside
        className={`${
          activePeer ? 'hidden lg:flex' : 'flex'
        } w-full lg:w-[356px] shrink-0 bg-white border-r border-[#E4E8EB] flex-col min-h-0`}
      >
        <div className="px-4 sm:px-5 pt-5 pb-3.5 space-y-3.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#0E1C21]">
              Chats
            </h1>
            <button
              type="button"
              onClick={() => onSetAddContactOpen(true)}
              aria-label="Add contact by ID"
              className="sm:hidden min-h-[40px] px-3.5 rounded-full bg-[#FDF1EE] text-[#C94626] hover:bg-[#F9E1DB] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Add ID
            </button>
          </div>

          <div className="flex items-center justify-between gap-2.5 rounded-2xl bg-[#F4F6F7] px-3 py-2.5">
            <UserAvatar
              name={myProfile.displayName}
              photoUrl={getPrimaryAvatar(uid)}
              sizeClassName="w-11 h-11"
              fallbackClassName="bg-[#0B1A1F] text-white"
              onClick={() => setIsMyPhotosOpen(true)}
              ariaLabel="Manage your profile photos (up to 3)"
              badge={
                <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[#C94626] text-white flex items-center justify-center ring-2 ring-[#F4F6F7]">
                  <Camera className="w-2.5 h-2.5" />
                </span>
              }
            />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-[#0E1C21] truncate">
                {myProfile.displayName}
              </div>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="text-[11px] font-medium text-[#64747C]">ID</span>
                <span className="font-mono tabular-nums text-xs font-semibold tracking-wider text-[#C94626] truncate">
                  {myProfile.uniqueId}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsAvailabilityOpen(true)}
                className="mt-1.5 max-w-full inline-flex items-center cursor-pointer hover:opacity-85 transition-opacity"
                aria-label="Set your availability status"
              >
                {myAvailability ? (
                  <AvailabilityBadge status={myAvailability} nowMs={nowMs} compact />
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#526068] hover:text-[#C94626]">
                    <SmilePlus className="w-3.5 h-3.5 text-[#C94626]" />
                    Set status (in office, busy, lunch)
                  </span>
                )}
              </button>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void handleCopyOwnId()}
                aria-label="Copy your RootTalk ID"
                title="Copy ID"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full bg-white border border-[#E4E8EB] hover:border-[#C94626]/40 text-[#526068] hover:text-[#C94626] transition-colors cursor-pointer"
              >
                {copiedOwnId ? (
                  <Check className="w-3.5 h-3.5 text-[#C94626]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => void handleShareOwnId()}
                aria-label="Share your RootTalk ID"
                title="Share ID"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full bg-white border border-[#E4E8EB] hover:border-[#C94626]/40 text-[#526068] hover:text-[#C94626] transition-colors cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-[#64747C] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search chats, status, or contacts"
              className="w-full min-h-[42px] pl-10 pr-4 rounded-full bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] placeholder:text-[#64747C] transition-colors"
            />
          </div>

          <div className="grid grid-cols-3 gap-1 p-1 bg-[#F4F6F7] rounded-full">
            <button
              type="button"
              onClick={() => setSidebarTab('chats')}
              className={`min-h-[38px] px-1 rounded-full text-[11px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap transition-all cursor-pointer ${
                sidebarTab === 'chats'
                  ? 'bg-white text-[#0E1C21] shadow-sm'
                  : 'text-[#64747C] hover:text-[#0E1C21]'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5 shrink-0" />
              <span>Chats</span>
              {totalUnreadCount > 0 && (
                <span className="min-w-[17px] h-[17px] px-1 rounded-full bg-[#C94626] text-white font-mono tabular-nums text-[10px] font-bold inline-flex items-center justify-center">
                  {totalUnreadCount > 99 ? '99+' : totalUnreadCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setSidebarTab('status')}
              className={`min-h-[38px] px-1 rounded-full text-[11px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap transition-all cursor-pointer ${
                sidebarTab === 'status'
                  ? 'bg-white text-[#0E1C21] shadow-sm'
                  : 'text-[#64747C] hover:text-[#0E1C21]'
              }`}
            >
              <Camera className="w-3.5 h-3.5 shrink-0" />
              <span>Status</span>
              {unseenStatusGroupCount > 0 && (
                <span
                  aria-label={`${unseenStatusGroupCount} unseen status updates`}
                  className="w-2 h-2 rounded-full bg-[#C94626] shrink-0"
                />
              )}
            </button>
            <button
              type="button"
              onClick={() => setSidebarTab('contacts')}
              className={`min-h-[38px] px-1 rounded-full text-[11px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap transition-all cursor-pointer ${
                sidebarTab === 'contacts'
                  ? 'bg-white text-[#0E1C21] shadow-sm'
                  : 'text-[#64747C] hover:text-[#0E1C21]'
              }`}
            >
              <Users className="w-3.5 h-3.5 shrink-0" />
              <span>Contacts</span>
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-2 sm:px-3 pb-24 lg:pb-3 space-y-0.5">
          {sidebarTab === 'status' ? (
            <StatusSidebarPanel
              myDisplayName={myProfile.displayName}
              myGroup={myStatusGroup}
              otherGroups={otherStatusGroups}
              statusesLoaded={statusesLoaded}
              todayCount={todayStatusCount}
              nowMs={nowMs}
              searchTerm={searchTerm}
              onOpenComposer={handleOpenStatusComposer}
              onOpenViewer={(ownerUid) => setViewerOwnerUid(ownerUid)}
            />
          ) : sidebarTab === 'chats' ? (
            !chatsLoaded ? (
              <div className="p-6 text-xs text-[#64747C]">
                Loading conversations...
              </div>
            ) : filteredChats.length === 0 ? (
              <div className="p-6 text-center space-y-3">
                <p className="text-sm text-[#526068] leading-relaxed">
                  {searchTerm
                    ? 'No chats match your search.'
                    : 'No conversations yet. Add a friend using their unique RootTalk ID to start chatting.'}
                </p>
                {!searchTerm && (
                  <button
                    type="button"
                    onClick={() => onSetAddContactOpen(true)}
                    className="min-h-[42px] px-5 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Add Contact by ID
                  </button>
                )}
              </div>
            ) : (
              filteredChats.map((chat) => {
                const peer = getPeerFromChat(chat);
                const isActive = activePeer?.uid === peer.uid;
                const unread = isActive ? 0 : getMyUnreadCount(chat);
                return (
                  <button
                    key={chat.id}
                    type="button"
                    onClick={() => handleSelectChat(chat)}
                    className={`w-full min-h-[72px] px-3 py-3 rounded-2xl flex items-center gap-3 text-left transition-colors cursor-pointer ${
                      isActive ? 'bg-[#F4F6F7]' : 'hover:bg-[#F4F6F7]/70'
                    }`}
                  >
                    <UserAvatar
                      name={peer.displayName}
                      photoUrl={getPrimaryAvatar(peer.uid)}
                      sizeClassName="w-11 h-11"
                      fallbackClassName={
                        isActive
                          ? 'bg-[#C94626] text-white'
                          : 'bg-[#0B1A1F] text-white'
                      }
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-sm font-semibold text-[#0E1C21] truncate">
                          {peer.displayName}
                        </span>
                        <span
                          className={`text-[11px] font-mono tabular-nums shrink-0 ${
                            unread > 0
                              ? 'text-[#C94626] font-bold'
                              : 'text-[#64747C]'
                          }`}
                        >
                          {formatRelativeDate(chat.lastMessageAt)}
                        </span>
                      </div>
                      {(() => {
                        const peerAvail = getActiveAvailability(peer.uid);
                        return peerAvail ? (
                          <div className="mt-0.5">
                            <AvailabilityBadge
                              status={peerAvail}
                              nowMs={nowMs}
                              compact
                            />
                          </div>
                        ) : null;
                      })()}
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <p
                          className={`text-xs truncate ${
                            unread > 0
                              ? 'text-[#0E1C21] font-medium'
                              : 'text-[#64747C]'
                          }`}
                        >
                          {chat.lastMessageText
                            ? `${
                                chat.lastMessageSenderId === uid ? 'You: ' : ''
                              }${chat.lastMessageText}`
                            : getPeerSubtitle(peer)}
                        </p>
                        {unread > 0 && (
                          <span
                            aria-label={`${unread} unread messages`}
                            className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#C94626] text-white font-mono tabular-nums text-[11px] font-bold inline-flex items-center justify-center shrink-0"
                          >
                            {unread > 99 ? '99+' : unread}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )
          ) : !contactsLoaded ? (
            <div className="p-6 text-xs text-[#64747C]">
              Loading contacts...
            </div>
          ) : filteredContacts.length === 0 ? (
            <div className="p-6 text-center space-y-3">
              <p className="text-sm text-[#526068] leading-relaxed">
                {searchTerm
                  ? 'No contacts match your search.'
                  : 'Your contact list is empty. Add someone using their unique RootTalk ID.'}
              </p>
              {!searchTerm && (
                <button
                  type="button"
                  onClick={() => onSetAddContactOpen(true)}
                  className="min-h-[42px] px-5 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  Add First Contact
                </button>
              )}
            </div>
          ) : (
            filteredContacts.map((contact) => {
              const isActive = activePeer?.uid === contact.contactUid;
              const unread = isActive
                ? 0
                : (unreadByPeerUid.get(contact.contactUid) ?? 0);
              return (
                <div
                  key={contact.contactUid}
                  onClick={() => void handleSelectContact(contact)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      void handleSelectContact(contact);
                    }
                  }}
                  className={`w-full min-h-[68px] px-3 py-3 rounded-2xl flex items-center gap-3 text-left transition-colors cursor-pointer ${
                    isActive ? 'bg-[#F4F6F7]' : 'hover:bg-[#F4F6F7]/70'
                  }`}
                >
                  <UserAvatar
                    name={contact.nickname}
                    photoUrl={getPrimaryAvatar(contact.contactUid)}
                    sizeClassName="w-11 h-11"
                    fallbackClassName={
                      isActive
                        ? 'bg-[#C94626] text-white'
                        : 'bg-[#FDF1EE] text-[#C94626]'
                    }
                  />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-[#0E1C21] truncate">
                      {contact.nickname}
                    </div>
                    {(() => {
                      const contactAvail = getActiveAvailability(contact.contactUid);
                      return contactAvail ? (
                        <div className="mt-0.5">
                          <AvailabilityBadge
                            status={contactAvail}
                            nowMs={nowMs}
                            compact
                          />
                        </div>
                      ) : (
                        <div className="text-xs font-mono tabular-nums text-[#64747C] truncate mt-0.5">
                          {getPeerSubtitle(contact)}
                        </div>
                      );
                    })()}
                  </div>
                  {unread > 0 && (
                    <span
                      aria-label={`${unread} unread messages`}
                      className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#C94626] text-white font-mono tabular-nums text-[11px] font-bold inline-flex items-center justify-center shrink-0"
                    >
                      {unread > 99 ? '99+' : unread}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={(e) =>
                      void handleDeleteContact(e, contact.contactUid)
                    }
                    aria-label={`Remove ${contact.nickname}`}
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-[#64747C] hover:text-[#B23B1E] hover:bg-[#FDF1EE] transition-colors shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </aside>

      <section
        className={`${
          activePeer ? 'flex' : 'hidden lg:flex'
        } flex-1 flex-col min-w-0 min-h-0 bg-[#F4F6F7]`}
      >
        {activePeer ? (
          <>
            <div className="rt-topo-surface text-white shrink-0 px-4 sm:px-6 pt-3 pb-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setActivePeer(null)}
                  aria-label="Back to chats"
                  className="lg:hidden w-10 h-10 rounded-full bg-white text-[#0B1A1F] flex items-center justify-center shadow-sm cursor-pointer shrink-0 hover:bg-[#F4F6F7] transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <UserAvatar
                  name={activePeer.displayName}
                  photoUrl={getPrimaryAvatar(activePeer.uid)}
                  sizeClassName="w-10 h-10"
                  fallbackClassName="bg-white/15 border border-white/25 text-white"
                  onClick={
                    getPrimaryAvatar(activePeer.uid)
                      ? () =>
                          setViewingPhotoUser({
                            uid: activePeer.uid,
                            displayName: activePeer.displayName,
                          })
                      : undefined
                  }
                  ariaLabel={`View ${activePeer.displayName}'s profile photos`}
                />
                <div className="min-w-0">
                  <h2 className="font-display text-base font-bold text-white truncate">
                    {activePeer.displayName}
                  </h2>
                  {(() => {
                    const activeAvail = getActiveAvailability(activePeer.uid);
                    return activeAvail ? (
                      <div className="mt-0.5">
                        <AvailabilityBadge
                          status={activeAvail}
                          nowMs={nowMs}
                          variant="dark"
                          compact
                        />
                      </div>
                    ) : (
                      <div className="text-[11px] font-mono tabular-nums text-white/75 truncate">
                        {getPeerSubtitle(activePeer)}
                      </div>
                    );
                  })()}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {onStartCall && (
                  <>
                    <button
                      type="button"
                      onClick={() => onStartCall(activePeer, 'audio')}
                      aria-label={`Audio call ${activePeer.displayName}`}
                      title="Audio call"
                      className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white text-[#0B1A1F] hover:bg-[#F4F6F7] flex items-center justify-center shadow-sm cursor-pointer transition-colors"
                    >
                      <Phone className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onStartCall(activePeer, 'video')}
                      aria-label={`Video call ${activePeer.displayName}`}
                      title="Video call"
                      className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white text-[#0B1A1F] hover:bg-[#F4F6F7] flex items-center justify-center shadow-sm cursor-pointer transition-colors"
                    >
                      <Video className="w-4 h-4" />
                    </button>
                  </>
                )}

                {!activePeerIsSaved && (
                  <button
                    type="button"
                    disabled={savingPeerContact}
                    onClick={() => void handleSaveUnknownPeer()}
                    className="min-h-[38px] px-3.5 sm:px-4 rounded-full bg-white text-[#0B1A1F] hover:bg-[#F4F6F7] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer shadow-sm transition-colors"
                  >
                    {savingPeerContact ? 'Saving...' : 'Save Contact'}
                  </button>
                )}
              </div>
            </div>

            <div className="bg-[#4B565D] text-white shrink-0 px-4 sm:px-6 pt-1.5 pb-5 flex items-center justify-between gap-2 text-xs font-medium">
              <span className="truncate font-mono tabular-nums">
                ID: {getPeerSubtitle(activePeer)}
              </span>
              <span className="text-white/85 shrink-0">
                Direct chat
              </span>
            </div>

            <div className="flex-1 flex flex-col min-h-0 bg-white rounded-t-[24px] -mt-3 relative z-10 overflow-hidden shadow-[0_-4px_20px_rgba(11,26,31,0.06)]">
              <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-2.5">
                {messagesLoading ? (
                  <div className="h-full flex items-center justify-center text-xs text-[#64747C]">
                    Loading messages...
                  </div>
                ) : messages.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-center px-6">
                    <p className="text-sm text-[#64747C] max-w-xs leading-relaxed">
                      Say hello to {activePeer.displayName}. Messages sync in
                      real time across web and Android.
                    </p>
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isMine = msg.senderId === uid;
                    const msgType = msg.messageType ?? 'text';
                    const isSticker = msgType === 'sticker';
                    const isLocation =
                      msgType === 'location' &&
                      typeof msg.locationLat === 'number' &&
                      typeof msg.locationLng === 'number';
                    const isMedia =
                      msgType === 'photo' ||
                      msgType === 'video' ||
                      msgType === 'document';
                    const isFramedBubble = isMedia || isLocation;
                    return (
                      <div
                        key={msg.id}
                        className={`flex ${
                          isMine ? 'justify-end' : 'justify-start'
                        }`}
                      >
                        {isSticker ? (
                          <div className="flex flex-col items-end">
                            {activeChatId && (
                              <ChatMediaBubble
                                scope="chats"
                                parentId={activeChatId}
                                message={msg}
                                isMine={isMine}
                                onPreviewPhoto={(url, fileName) =>
                                  setPreviewPhoto({ url, fileName })
                                }
                              />
                            )}
                            <div
                              className={`mt-0.5 px-1 text-[11px] font-mono tabular-nums text-[#64747C] ${
                                isMine ? 'text-right' : 'w-full text-left'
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
                            {isLocation ? (
                              <LocationMapBubble
                                lat={msg.locationLat!}
                                lng={msg.locationLng!}
                                label={msg.locationLabel}
                                accuracyM={msg.locationAccuracyM}
                                isMine={isMine}
                              />
                            ) : isMedia && activeChatId ? (
                              <ChatMediaBubble
                                scope="chats"
                                parentId={activeChatId}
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
                <div className="flex items-end gap-2">
                  <div className="flex-1 min-w-0 flex items-end gap-1 rounded-[28px] bg-[#F4F6F7] border border-[#E4E8EB] focus-within:bg-white focus-within:border-[#4B565D] px-1.5 py-1 transition-colors">
                    <ChatAttachmentBar
                      disabled={sending || Boolean(uploadState)}
                      onPickPhoto={(file) => void handleSendMedia('photo', file)}
                      onPickVideo={(file) => void handleSendMedia('video', file)}
                      onPickDocument={(file) =>
                        void handleSendMedia('document', file)
                      }
                      onPickSticker={(id) => void handleSendSticker(id)}
                      onPickLocation={() => setIsLocationPickerOpen(true)}
                    />
                    <textarea
                      rows={1}
                      maxLength={MESSAGE_MAX_LEN}
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={handleKeyDown}
                      placeholder={`Message ${activePeer.displayName}...`}
                      className="flex-1 min-w-0 min-h-[40px] max-h-32 py-2 px-2 bg-transparent focus:outline-none text-[15px] text-[#0E1C21] placeholder:text-[#64747C] resize-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={!draft.trim() || sending || Boolean(uploadState)}
                    aria-label="Send message"
                    className="h-12 w-12 rounded-full bg-[#0B1A1F] hover:bg-[#173038] disabled:opacity-35 text-white inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer shadow-sm"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </div>
              </form>
            </div>
          </>
        ) : sidebarTab === 'status' ? (
          <div className="flex-1 flex items-center justify-center p-8 text-center">
            <div className="max-w-sm space-y-4">
              <div className="w-14 h-14 rounded-2xl rt-topo-surface flex items-center justify-center text-[#EC6A4A] mx-auto shadow-sm">
                <Camera className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-display text-xl font-bold text-[#0E1C21]">
                  12-Hour Status Updates
                </h2>
                <p className="text-sm text-[#526068] leading-relaxed">
                  Share a photo or up to 30-second video visible for{' '}
                  {STATUS_LIFETIME_HOURS} hours. Daily limit:{' '}
                  <span className="font-mono tabular-nums font-semibold text-[#0E1C21]">
                    {todayStatusCount}/{STATUS_MAX_DAILY_COUNT}
                  </span>{' '}
                  used today.
                </p>
              </div>
              <div className="flex items-center justify-center gap-2.5">
                <button
                  type="button"
                  disabled={todayStatusCount >= STATUS_MAX_DAILY_COUNT}
                  onClick={() => handleOpenStatusComposer('photo')}
                  className="min-h-[42px] px-5 rounded-full bg-[#C94626] hover:bg-[#B23B1E] disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm"
                >
                  <ImagePlus className="w-4 h-4" />
                  Post Photo
                </button>
                <button
                  type="button"
                  disabled={todayStatusCount >= STATUS_MAX_DAILY_COUNT}
                  onClick={() => handleOpenStatusComposer('video')}
                  className="min-h-[42px] px-5 rounded-full bg-white border border-[#E4E8EB] hover:border-[#C94626]/40 disabled:opacity-45 text-[#0E1C21] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm"
                >
                  <Video className="w-4 h-4 text-[#C94626]" />
                  30s Video
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1 flex items-center justify-center p-8 text-center">
            <div className="max-w-sm space-y-4">
              <div className="w-14 h-14 rounded-2xl rt-topo-surface flex items-center justify-center text-[#EC6A4A] mx-auto shadow-sm">
                <MessageSquare className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-display text-xl font-bold text-[#0E1C21]">
                  Select a contact to chat
                </h2>
                <p className="text-sm text-[#526068] leading-relaxed">
                  Choose an existing conversation on the left or add a friend
                  using their unique RootTalk ID.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onSetAddContactOpen(true)}
                className="min-h-[44px] px-6 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer shadow-sm"
              >
                <UserPlus className="w-4 h-4" />
                Add Contact by ID
              </button>
            </div>
          </div>
        )}
      </section>

      <AddContactModal
        isOpen={isAddContactOpen}
        ownerUid={uid}
        ownerUniqueId={myProfile.uniqueId}
        onClose={() => onSetAddContactOpen(false)}
        onContactAdded={handleSelectContact}
      />

      <PhotoLightboxModal
        url={previewPhoto?.url ?? null}
        fileName={previewPhoto?.fileName}
        onClose={() => setPreviewPhoto(null)}
      />

      <StatusComposerModal
        isOpen={isStatusComposerOpen}
        myProfile={myProfile}
        todayCount={todayStatusCount}
        initialPickType={statusComposerPickType}
        onClose={() => {
          setIsStatusComposerOpen(false);
          setStatusComposerPickType(null);
        }}
        onUploaded={() => {
          setSidebarTab('status');
        }}
      />

      {viewerOwnerUid && allStatusGroups.length > 0 && (
        <StatusViewerModal
          groups={allStatusGroups}
          initialGroupUid={viewerOwnerUid}
          myUid={uid}
          nowMs={nowMs}
          onClose={() => setViewerOwnerUid(null)}
          onMarkViewed={handleMarkStatusViewed}
          onReply={(peer) => void handleReplyFromStatus(peer)}
        />
      )}

      {activePeer && (
        <LocationPickerModal
          isOpen={isLocationPickerOpen}
          recipientLabel={activePeer.displayName}
          onClose={() => setIsLocationPickerOpen(false)}
          onSendLocation={handleSendLocation}
        />
      )}

      <SetAvailabilityModal
        isOpen={isAvailabilityOpen}
        uid={uid}
        currentStatus={myAvailability}
        onClose={() => setIsAvailabilityOpen(false)}
      />

      <ProfilePhotosModal
        isOpen={isMyPhotosOpen}
        mode="edit"
        uid={uid}
        displayName={myProfile.displayName}
        photoSet={userPhotos.get(uid) ?? null}
        onClose={() => setIsMyPhotosOpen(false)}
      />

      <ProfilePhotosModal
        isOpen={Boolean(viewingPhotoUser)}
        mode="view"
        uid={viewingPhotoUser?.uid ?? ''}
        displayName={viewingPhotoUser?.displayName ?? ''}
        photoSet={
          viewingPhotoUser ? (userPhotos.get(viewingPhotoUser.uid) ?? null) : null
        }
        onClose={() => setViewingPhotoUser(null)}
      />
    </div>
  );
};
