import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';
import {
  BookOpen,
  Briefcase,
  Calendar,
  Camera,
  Check,
  Clock,
  Loader2,
  MapPin,
  MessageSquare,
  Search,
  Send,
  Star,
  Users,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { sendChatMessage } from '../services/chatService';
import { sendGroupMessage } from '../services/groupService';
import {
  sendDirectLocationMessage,
  sendGroupLocationMessage,
} from '../services/locationService';
import {
  getUtcDateKey,
  observeTodayStatusQuota,
  uploadStatus,
} from '../services/statusService';
import type {
  ChatThread,
  Contact,
  DirectChatPeer,
  GroupThread,
  UserProfile,
} from '../types/chat';
import {
  STATUS_CAPTION_MAX_LEN,
  STATUS_LIFETIME_HOURS,
  STATUS_MAX_DAILY_COUNT,
} from '../utils/media';
import {
  buildShareChatMessage,
  buildShareLocationLabel,
  buildShareStatusCaption,
  generateShareStatusCardMedia,
  hasShareableCoords,
  renderShareCardDataUrl,
  type ShareableContent,
} from '../utils/shareCard';

interface ShareContentModalProps {
  item: ShareableContent | null;
  myProfile: UserProfile;
  heading?: string;
  onClose: () => void;
  onOpenDirectChat?: (peer: DirectChatPeer) => void;
}

export const ShareContentModal: React.FC<ShareContentModalProps> = ({
  item,
  myProfile,
  heading,
  onClose,
  onOpenDirectChat,
}) => {
  const [loading, setLoading] = useState<boolean>(false);
  const [peers, setPeers] = useState<DirectChatPeer[]>([]);
  const [groups, setGroups] = useState<GroupThread[]>([]);
  const [filterText, setFilterText] = useState<string>('');
  const [sendingKey, setSendingKey] = useState<string | null>(null);
  const [sentKeys, setSentKeys] = useState<Set<string>>(() => new Set());
  const [errorMsg, setErrorMsg] = useState<string>('');

  const [todayCount, setTodayCount] = useState<number>(0);
  const [statusCaption, setStatusCaption] = useState<string>('');
  const [statusPreviewUrl, setStatusPreviewUrl] = useState<string>('');
  const [postingStatus, setPostingStatus] = useState<boolean>(false);
  const [statusPosted, setStatusPosted] = useState<boolean>(false);
  const [statusError, setStatusError] = useState<string>('');

  const uid = myProfile.uid;
  const remaining = Math.max(0, STATUS_MAX_DAILY_COUNT - todayCount);
  const limitReached = remaining <= 0;

  useEffect(() => {
    if (!item) return;
    const dateKey = getUtcDateKey();
    return observeTodayStatusQuota(uid, dateKey, (count) => {
      setTodayCount(count);
    });
  }, [item, uid]);

  useEffect(() => {
    if (!item) return;
    setStatusCaption(buildShareStatusCaption(item));
    setStatusPosted(false);
    setStatusError('');
    try {
      setStatusPreviewUrl(renderShareCardDataUrl(item));
    } catch {
      setStatusPreviewUrl('');
    }
  }, [item]);

  useEffect(() => {
    if (!item) return;
    let active = true;
    setLoading(true);
    setFilterText('');
    setSendingKey(null);
    setSentKeys(new Set());
    setErrorMsg('');

    const loadTargets = async () => {
      try {
        const [contactsSnap, chatsSnap, groupsSnap] = await Promise.all([
          getDocs(query(collection(db, 'users', uid, 'contacts'), limit(50))),
          getDocs(
            query(
              collection(db, 'chats'),
              where('participantIds', 'array-contains', uid),
              limit(50),
            ),
          ),
          getDocs(
            query(
              collection(db, 'groups'),
              where('memberIds', 'array-contains', uid),
              limit(50),
            ),
          ),
        ]);

        if (!active) return;

        const peerMap = new Map<string, DirectChatPeer>();

        for (const d of contactsSnap.docs) {
          const c = d.data() as Contact;
          if (!c.contactUid || c.contactUid === uid) continue;
          peerMap.set(c.contactUid, {
            uid: c.contactUid,
            displayName: c.nickname || 'Contact',
            uniqueId: c.uniqueId,
            phoneNumber: c.phoneNumber,
          });
        }

        for (const d of chatsSnap.docs) {
          const thread = { id: d.id, ...(d.data() as Omit<ChatThread, 'id'>) };
          const idx = thread.participantIds[0] === uid ? 1 : 0;
          const peerUid = thread.participantIds[idx];
          if (!peerUid || peerUid === uid) continue;
          if (!peerMap.has(peerUid)) {
            peerMap.set(peerUid, {
              uid: peerUid,
              displayName: thread.participantNames[idx] || 'User',
              uniqueId: thread.participantUniqueIds?.[idx],
              phoneNumber: thread.participantPhones?.[idx],
            });
          }
        }

        const peerList = Array.from(peerMap.values()).sort((a, b) =>
          a.displayName.localeCompare(b.displayName),
        );
        const groupList = groupsSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<GroupThread, 'id'>) }))
          .sort((a, b) => a.name.localeCompare(b.name));

        setPeers(peerList);
        setGroups(groupList);
      } catch (err) {
        if (!active) return;
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Could not load your chats and groups.',
        );
        handleFirestoreError(err, OperationType.LIST, 'shareTargets');
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadTargets();
    return () => {
      active = false;
    };
  }, [item, uid]);

  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [item, onClose]);

  const filteredPeers = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return peers;
    return peers.filter(
      (p) =>
        p.displayName.toLowerCase().includes(q) ||
        (p.uniqueId ?? '').toLowerCase().includes(q),
    );
  }, [peers, filterText]);

  const filteredGroups = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter((g) => g.name.toLowerCase().includes(q));
  }, [groups, filterText]);

  if (!item) return null;

  const sendWithLocation = hasShareableCoords(item);

  const handlePostToStatus = async () => {
    if (postingStatus || statusPosted || limitReached) return;
    setPostingStatus(true);
    setStatusError('');
    try {
      const { prepared } = await generateShareStatusCardMedia(item);
      await uploadStatus(myProfile, {
        mediaType: 'photo',
        prepared,
        caption: statusCaption,
      });
      setStatusPosted(true);
    } catch (err) {
      setStatusError(
        err instanceof Error ? err.message : 'Could not post to Status.',
      );
    } finally {
      setPostingStatus(false);
    }
  };

  const handleSendToPeer = async (peer: DirectChatPeer) => {
    const key = `dm:${peer.uid}`;
    if (sendingKey || sentKeys.has(key)) return;
    setSendingKey(key);
    setErrorMsg('');
    try {
      if (sendWithLocation) {
        await sendDirectLocationMessage(myProfile, peer, {
          lat: item.lat,
          lng: item.lng,
          label: buildShareLocationLabel(item),
        });
      } else {
        await sendChatMessage(myProfile, peer, buildShareChatMessage(item));
      }
      setSentKeys((prev) => new Set(prev).add(key));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not send to this chat.',
      );
    } finally {
      setSendingKey(null);
    }
  };

  const handleSendToGroup = async (group: GroupThread) => {
    const key = `grp:${group.id}`;
    if (sendingKey || sentKeys.has(key)) return;
    setSendingKey(key);
    setErrorMsg('');
    try {
      if (sendWithLocation) {
        await sendGroupLocationMessage(group.id, myProfile, {
          lat: item.lat,
          lng: item.lng,
          label: buildShareLocationLabel(item),
        });
      } else {
        await sendGroupMessage(group.id, myProfile, buildShareChatMessage(item));
      }
      setSentKeys((prev) => new Set(prev).add(key));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not send to this group.',
      );
    } finally {
      setSendingKey(null);
    }
  };

  const hasAny = filteredPeers.length > 0 || filteredGroups.length > 0;

  const summaryTitle =
    item.kind === 'business'
      ? item.name
      : item.kind === 'expert'
        ? `${item.displayName} — ${item.headline}`
        : item.title;

  const summarySubtitle =
    item.kind === 'event'
      ? `${item.schedule}${item.location ? ` · ${item.location}` : ''}`
      : item.kind === 'business'
        ? item.address || item.categoryLabel || 'Local place'
        : item.kind === 'expert'
          ? `${item.categoryLabel} · ${item.city} · ${item.rateLabel}`
          : `${item.categoryLabel} · By ${item.creatorName} · ${item.priceLabel}`;

  const SummaryIcon =
    item.kind === 'event'
      ? Calendar
      : item.kind === 'business'
        ? MapPin
        : item.kind === 'expert'
          ? Briefcase
          : BookOpen;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-[#0B1A1F]/55 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Share to Status or Chat"
    >
      <div
        className="w-full sm:max-w-md max-h-[88dvh] rounded-t-3xl sm:rounded-3xl bg-white shadow-2xl border border-[#E4E8EB] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#E4E8EB] flex items-center justify-between gap-3 shrink-0">
          <h2 className="font-display text-lg font-bold text-[#0E1C21]">
            {heading || 'Share to Status or Chat'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="h-9 w-9 rounded-full bg-[#F4F6F7] hover:bg-[#E4E8EB] text-[#526068] hover:text-[#0E1C21] flex items-center justify-center cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-3.5 space-y-4">
          {/* Item Summary */}
          <div className="rounded-2xl bg-[#F4F6F7] border border-[#E4E8EB] p-3 flex items-start gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#0B1A1F] text-[#EC6A4A] flex items-center justify-center shrink-0">
              <SummaryIcon className="w-4 h-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="font-display text-sm font-bold text-[#0E1C21] truncate">
                  {summaryTitle}
                </span>
                {item.kind === 'business' &&
                  typeof item.rating === 'number' &&
                  item.rating > 0 && (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-white border border-[#E4E8EB] font-mono tabular-nums text-[10px] font-bold text-[#0E1C21] shrink-0">
                      <Star className="w-2.5 h-2.5 fill-[#C94626] text-[#C94626]" />
                      {item.rating.toFixed(1)}
                    </span>
                  )}
              </div>
              <p className="text-xs text-[#526068] line-clamp-2 mt-0.5">
                {summarySubtitle}
              </p>
            </div>
          </div>

          {/* Post to Status Card */}
          <div className="rounded-2xl bg-[#FDF1EE]/70 border border-[#F3CBC1] p-3 space-y-2.5">
            <div className="flex items-center gap-3">
              {statusPreviewUrl ? (
                <img
                  src={statusPreviewUrl}
                  alt="Status card preview"
                  className="w-12 h-[84px] rounded-xl object-cover border border-[#E4E8EB] shrink-0 shadow-xs bg-[#0B1A1F]"
                />
              ) : (
                <div className="w-12 h-[84px] rounded-xl bg-[#0B1A1F] text-[#EC6A4A] flex items-center justify-center shrink-0">
                  <Camera className="w-5 h-5" />
                </div>
              )}

              <div className="flex-1 min-w-0 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#0E1C21]">
                    My Status ({STATUS_LIFETIME_HOURS}h)
                  </span>
                  <span className="text-[10px] font-mono tabular-nums font-semibold text-[#526068]">
                    {todayCount}/{STATUS_MAX_DAILY_COUNT} today
                  </span>
                </div>
                <input
                  type="text"
                  maxLength={STATUS_CAPTION_MAX_LEN}
                  disabled={postingStatus || statusPosted || limitReached}
                  value={statusCaption}
                  onChange={(e) => setStatusCaption(e.target.value)}
                  placeholder="Optional caption for your status..."
                  className="w-full min-h-[34px] px-2.5 rounded-xl bg-white border border-[#E4E8EB] focus:border-[#C94626] focus:outline-none text-xs text-[#0E1C21] placeholder:text-[#64747C] disabled:opacity-55"
                />
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="text-[10px] text-[#64747C] inline-flex items-center gap-1">
                    <Clock className="w-3 h-3 text-[#C94626]" />
                    {limitReached
                      ? 'Daily limit reached'
                      : `${remaining} left today`}
                  </span>
                  <button
                    type="button"
                    disabled={postingStatus || statusPosted || limitReached}
                    onClick={() => void handlePostToStatus()}
                    className={`min-h-[32px] px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50 ${
                      statusPosted
                        ? 'bg-emerald-600 text-white cursor-default'
                        : 'bg-[#C94626] hover:bg-[#B23B1E] text-white'
                    }`}
                  >
                    {postingStatus ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : statusPosted ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Camera className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {postingStatus
                        ? 'Posting...'
                        : statusPosted
                          ? 'Added to Status'
                          : 'Add to Status'}
                    </span>
                  </button>
                </div>
              </div>
            </div>

            {statusError && (
              <p className="text-[11px] text-[#B23B1E] bg-white border border-[#F3CBC1] rounded-xl px-2.5 py-1.5">
                {statusError}
              </p>
            )}
          </div>

          {/* Search chats & groups */}
          <div className="space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#64747C] px-1">
              Share in Chats or Groups
            </div>
            <div className="relative">
              <Search className="w-4 h-4 text-[#64747C] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Search contacts, chats, or groups..."
                className="w-full min-h-[40px] pl-9 pr-4 rounded-full bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#0B1A1F] focus:outline-none text-sm text-[#0E1C21] placeholder:text-[#64747C] transition-colors"
              />
            </div>

            {errorMsg && (
              <p className="text-xs text-[#B23B1E] bg-[#FDF1EE] border border-[#F3CBC1] rounded-xl px-3 py-2">
                {errorMsg}
              </p>
            )}
          </div>

          {loading ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#64747C]">
              <Loader2 className="w-4 h-4 animate-spin text-[#C94626]" />
              <span>Loading chats & groups...</span>
            </div>
          ) : !hasAny ? (
            <div className="py-8 text-center text-xs text-[#64747C]">
              {filterText.trim()
                ? 'No matching chats or groups.'
                : 'Add a RootTalk contact or join a group to share in chat.'}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredPeers.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#64747C] px-1">
                    Chats
                  </div>
                  {filteredPeers.map((peer) => {
                    const key = `dm:${peer.uid}`;
                    const isSending = sendingKey === key;
                    const isSent = sentKeys.has(key);
                    return (
                      <div
                        key={key}
                        className="flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-2xl hover:bg-[#F4F6F7] transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-9 h-9 rounded-full bg-[#0B1A1F]/10 text-[#0B1A1F] flex items-center justify-center shrink-0">
                            <MessageSquare className="w-4 h-4" />
                          </span>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-[#0E1C21] truncate">
                              {peer.displayName}
                            </div>
                            {peer.uniqueId && (
                              <div className="text-[11px] font-mono tabular-nums text-[#64747C]">
                                ID {peer.uniqueId}
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {isSent && onOpenDirectChat && (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenDirectChat(peer);
                              }}
                              className="min-h-[32px] px-2.5 rounded-full text-[11px] font-semibold text-[#C94626] hover:bg-[#FDF1EE] cursor-pointer"
                            >
                              Open
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={Boolean(sendingKey) || isSent}
                            onClick={() => void handleSendToPeer(peer)}
                            className={`min-h-[32px] px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                              isSent
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 cursor-default'
                                : 'bg-[#0B1A1F] hover:bg-[#173038] disabled:opacity-45 text-white'
                            }`}
                          >
                            {isSending ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : isSent ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>Sent</span>
                              </>
                            ) : (
                              <>
                                <Send className="w-3 h-3" />
                                <span>Send</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {filteredGroups.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#64747C] px-1">
                    Groups
                  </div>
                  {filteredGroups.map((group) => {
                    const key = `grp:${group.id}`;
                    const isSending = sendingKey === key;
                    const isSent = sentKeys.has(key);
                    return (
                      <div
                        key={key}
                        className="flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-2xl hover:bg-[#F4F6F7] transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-9 h-9 rounded-full bg-[#C94626]/12 text-[#C94626] flex items-center justify-center shrink-0">
                            <Users className="w-4 h-4" />
                          </span>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-[#0E1C21] truncate">
                              {group.name}
                            </div>
                            <div className="text-[11px] font-mono tabular-nums text-[#64747C]">
                              {group.memberIds.length} member
                              {group.memberIds.length === 1 ? '' : 's'}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={Boolean(sendingKey) || isSent}
                          onClick={() => void handleSendToGroup(group)}
                          className={`min-h-[32px] px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors ${
                            isSent
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 cursor-default'
                              : 'bg-[#0B1A1F] hover:bg-[#173038] disabled:opacity-45 text-white'
                          }`}
                        >
                          {isSending ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : isSent ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>Sent</span>
                            </>
                          ) : (
                            <>
                              <Send className="w-3 h-3" />
                              <span>Send</span>
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#E4E8EB] flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-5 rounded-full bg-[#F4F6F7] hover:bg-[#E4E8EB] text-xs font-semibold text-[#0E1C21] cursor-pointer transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
