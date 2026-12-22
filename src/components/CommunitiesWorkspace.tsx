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
  Calendar,
  Check,
  Copy,
  ImagePlus,
  Loader2,
  MapPin,
  Megaphone,
  Radio,
  Search,
  Send,
  Store,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  deleteCommunityPost,
  fetchCommunityMediaBlobUrl,
  getCachedCommunityMediaUrl,
  joinCommunity,
  leaveCommunity,
  publishCommunityPost,
} from '../services/communityService';
import type {
  Community,
  CommunityCategory,
  CommunityPost,
  DirectChatPeer,
  UserProfile,
} from '../types/chat';
import { preparePhotoFile, type PreparedMedia } from '../utils/media';
import {
  COMMUNITY_CATEGORIES,
  getCommunityCategoryLabel,
  OFFER_CODE_MAX_LEN,
  OFFER_TITLE_MAX_LEN,
} from '../utils/social';
import {
  formatRelativeDate,
  formatTimeShort,
  getInitials,
  MESSAGE_MAX_LEN,
} from '../utils/userId';
import { LocalBusinessWorkspace } from './LocalBusinessWorkspace';

const ChannelPostPhoto: React.FC<{
  communityId: string;
  mediaId: string;
  mimeType: string;
  fileName: string;
  onExpand: (url: string, name: string) => void;
}> = ({ communityId, mediaId, mimeType, fileName, onExpand }) => {
  const [url, setUrl] = useState<string | null>(
    () => getCachedCommunityMediaUrl(communityId, mediaId) ?? null,
  );
  const [failed, setFailed] = useState<boolean>(false);

  useEffect(() => {
    const cached = getCachedCommunityMediaUrl(communityId, mediaId);
    if (cached) {
      setUrl(cached);
      setFailed(false);
      return;
    }
    let cancelled = false;
    setFailed(false);
    fetchCommunityMediaBlobUrl(communityId, mediaId, mimeType)
      .then((resolved) => {
        if (!cancelled) setUrl(resolved);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [communityId, mediaId, mimeType]);

  if (failed) {
    return (
      <div className="rounded-2xl bg-white border border-[#E4E8EB] p-4 text-xs text-[#64747C] text-center">
        Photo unavailable
      </div>
    );
  }

  if (!url) {
    return (
      <div className="h-44 rounded-2xl bg-white border border-[#E4E8EB] flex items-center justify-center">
        <Loader2 className="w-5 h-5 animate-spin text-[#C94626]" />
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onExpand(url, fileName)}
      className="block w-full overflow-hidden rounded-2xl bg-[#0B1A1F] border border-[#E4E8EB] cursor-pointer group"
    >
      <img
        src={url}
        alt={fileName}
        className="w-full max-h-[340px] object-cover group-hover:scale-[1.02] transition-transform duration-200"
      />
    </button>
  );
};

interface CommunitiesWorkspaceProps {
  myProfile: UserProfile;
  onMobileDetailOpenChange?: (isOpen: boolean) => void;
  createSignal?: number;
  onStartDirectChat?: (peer: DirectChatPeer) => void;
}

export const CommunitiesWorkspace: React.FC<CommunitiesWorkspaceProps> = ({
  myProfile,
  onMobileDetailOpenChange,
  createSignal,
  onStartDirectChat,
}) => {
  const [localMode, setLocalMode] = useState<'businesses' | 'channels'>(
    'businesses',
  );
  const [businessCreateSignal, setBusinessCreateSignal] = useState<number>(0);
  const lastCreateSignalRef = useRef<number>(0);
  const [communities, setCommunities] = useState<Community[]>([]);
  const [communitiesLoaded, setCommunitiesLoaded] = useState<boolean>(false);
  const [joinedIds, setJoinedIds] = useState<Set<string>>(() => new Set());
  const [viewFilter, setViewFilter] = useState<'joined' | 'mine'>('joined');
  const [categoryFilter, setCategoryFilter] = useState<CommunityCategory | 'all'>('all');
  const [keywordQuery, setKeywordQuery] = useState<string>('');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [postsLoading, setPostsLoading] = useState<boolean>(false);
  const [postDraft, setPostDraft] = useState<string>('');
  const [postMode, setPostMode] = useState<'update' | 'offer'>('update');
  const [offerTitle, setOfferTitle] = useState<string>('');
  const [offerCode, setOfferCode] = useState<string>('');
  const [offerExpiry, setOfferExpiry] = useState<string>('');
  const [draftPhoto, setDraftPhoto] = useState<{
    prepared: PreparedMedia;
    previewUrl: string;
  } | null>(null);
  const [preparingPhoto, setPreparingPhoto] = useState<boolean>(false);
  const [expandedPhoto, setExpandedPhoto] = useState<{
    url: string;
    name: string;
  } | null>(null);
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);
  const [posting, setPosting] = useState<boolean>(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string>('');

  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const draftPhotoRef = useRef<typeof draftPhoto>(null);
  const uid = myProfile.uid;

  useEffect(() => {
    draftPhotoRef.current = draftPhoto;
  }, [draftPhoto]);

  useEffect(() => {
    return () => {
      if (draftPhotoRef.current) {
        URL.revokeObjectURL(draftPhotoRef.current.previewUrl);
      }
    };
  }, []);

  useEffect(() => {
    if (
      createSignal &&
      createSignal > 0 &&
      createSignal !== lastCreateSignalRef.current
    ) {
      lastCreateSignalRef.current = createSignal;
      setLocalMode('businesses');
      setBusinessCreateSignal((n) => n + 1);
    }
  }, [createSignal]);

  useEffect(() => {
    const q = query(
      collection(db, 'communities'),
      where('isPublic', '==', true),
      limit(100),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<Community, 'id'>),
          }))
          .sort((a, b) => {
            const ta = a.lastPostAt?.toMillis() ?? a.createdAt?.toMillis() ?? 0;
            const tb = b.lastPostAt?.toMillis() ?? b.createdAt?.toMillis() ?? 0;
            return tb - ta;
          });
        setCommunities(list);
        setCommunitiesLoaded(true);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'communities');
      },
    );
    return unsub;
  }, []);

  useEffect(() => {
    const q = query(
      collection(db, 'users', uid, 'joinedCommunities'),
      limit(100),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setJoinedIds(new Set(snap.docs.map((d) => d.id)));
      },
      (error) => {
        handleFirestoreError(
          error,
          OperationType.LIST,
          `users/${uid}/joinedCommunities`,
        );
      },
    );
    return unsub;
  }, [uid]);

  const activeCommunity = useMemo(
    () => communities.find((c) => c.id === activeId) ?? null,
    [communities, activeId],
  );

  useEffect(() => {
    onMobileDetailOpenChange?.(
      localMode === 'channels' && Boolean(activeCommunity),
    );
    return () => onMobileDetailOpenChange?.(false);
  }, [localMode, activeCommunity, onMobileDetailOpenChange]);

  useEffect(() => {
    setPostDraft('');
    setPostMode('update');
    setOfferTitle('');
    setOfferCode('');
    setOfferExpiry('');
    setDraftPhoto((prev) => {
      if (prev) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
    if (!activeId) {
      setPosts([]);
      return;
    }

    setPostsLoading(true);
    const q = query(
      collection(db, 'communities', activeId, 'posts'),
      orderBy('createdAt', 'asc'),
      limitToLast(60),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setPosts(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<CommunityPost, 'id'>),
          })),
        );
        setPostsLoading(false);
      },
      (error) => {
        setPostsLoading(false);
        handleFirestoreError(
          error,
          OperationType.LIST,
          `communities/${activeId}/posts`,
        );
      },
    );
    return unsub;
  }, [activeId]);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [posts.length, activeId]);

  const { subscribedCount, myChannelsCount } = useMemo(() => {
    let subscribed = 0;
    let mine = 0;
    for (const comm of communities) {
      if (comm.creatorUid === uid) {
        mine += 1;
      } else if (joinedIds.has(comm.id)) {
        subscribed += 1;
      }
    }
    return { subscribedCount: subscribed, myChannelsCount: mine };
  }, [communities, joinedIds, uid]);

  const filteredCommunities = useMemo(() => {
    const terms = keywordQuery
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    return communities.filter((comm) => {
      if (viewFilter === 'joined' && (comm.creatorUid === uid || !joinedIds.has(comm.id))) {
        return false;
      }
      if (viewFilter === 'mine' && comm.creatorUid !== uid) {
        return false;
      }
      if (categoryFilter !== 'all' && comm.category !== categoryFilter) {
        return false;
      }
      if (terms.length === 0) return true;

      const haystack = [
        comm.name,
        comm.description,
        comm.location,
        comm.category,
        getCommunityCategoryLabel(comm.category),
        comm.creatorName,
        ...comm.keywords,
      ]
        .join(' ')
        .toLowerCase();

      return terms.every((t) => haystack.includes(t));
    });
  }, [communities, viewFilter, joinedIds, uid, categoryFilter, keywordQuery]);

  const handleToggleMembership = async (
    comm: Community,
    e?: React.MouseEvent,
  ) => {
    e?.stopPropagation();
    if (comm.creatorUid === uid || actionBusyId) return;
    setActionError('');
    setActionBusyId(comm.id);
    try {
      if (joinedIds.has(comm.id)) {
        await leaveCommunity(comm, uid);
      } else {
        await joinCommunity(comm, myProfile);
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Could not update membership.',
      );
    } finally {
      setActionBusyId(null);
    }
  };

  const handleClearDraftPhoto = () => {
    setDraftPhoto((prev) => {
      if (prev) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
  };

  const handlePhotoSelected = async (fileList: FileList | null) => {
    const file = fileList?.[0];
    if (!file) return;
    setPreparingPhoto(true);
    setActionError('');
    try {
      const prepared = await preparePhotoFile(file);
      setDraftPhoto((prev) => {
        if (prev) URL.revokeObjectURL(prev.previewUrl);
        return {
          prepared,
          previewUrl: URL.createObjectURL(prepared.blob),
        };
      });
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Could not prepare selected photo.',
      );
    } finally {
      setPreparingPhoto(false);
    }
  };

  const handlePublish = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!activeCommunity || posting || preparingPhoto) return;
    const text = postDraft.trim();
    const hasOffer = postMode === 'offer' && Boolean(offerTitle.trim());
    const hasPhoto = Boolean(draftPhoto);
    if (!text && !hasOffer && !hasPhoto) return;

    setPosting(true);
    setActionError('');
    try {
      await publishCommunityPost(activeCommunity.id, myProfile, text, {
        postType: postMode,
        offerTitle: postMode === 'offer' ? offerTitle : undefined,
        offerCode: postMode === 'offer' ? offerCode : undefined,
        offerExpiry: postMode === 'offer' ? offerExpiry : undefined,
        photo: draftPhoto?.prepared,
      });
      setPostDraft('');
      setOfferTitle('');
      setOfferCode('');
      setOfferExpiry('');
      setPostMode('update');
      handleClearDraftPhoto();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Could not post update.',
      );
    } finally {
      setPosting(false);
    }
  };

  const handleCopyCode = async (postId: string, code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCodeId(postId);
      window.setTimeout(() => {
        setCopiedCodeId((curr) => (curr === postId ? null : curr));
      }, 2000);
    } catch {
      // Clipboard API may be blocked in some contexts
    }
  };

  const handleOpenChannel = (channelId: string) => {
    const target = communities.find((c) => c.id === channelId);
    setActiveId(channelId);
    setLocalMode('channels');
    setViewFilter(target?.creatorUid === uid ? 'mine' : 'joined');
    setActionError('');
  };

  const isCreator = activeCommunity ? activeCommunity.creatorUid === uid : false;
  const isJoinedActive = activeCommunity ? joinedIds.has(activeCommunity.id) : false;
  const isBusinessChannel = activeCommunity?.channelType === 'business';
  const canPublishNow =
    !posting &&
    !preparingPhoto &&
    (postMode === 'offer'
      ? Boolean(offerTitle.trim())
      : Boolean(postDraft.trim() || draftPhoto));

  const headerSwitcher = (
    <div
      role="tablist"
      aria-label="Local view switcher"
      className="inline-flex items-center gap-0.5 p-1 bg-[#F4F6F7] rounded-full shrink-0"
    >
      <button
        type="button"
        role="tab"
        aria-selected={localMode === 'businesses'}
        onClick={() => setLocalMode('businesses')}
        className={`min-h-[34px] px-3.5 rounded-full text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
          localMode === 'businesses'
            ? 'bg-white text-[#0E1C21] shadow-sm'
            : 'text-[#64747C] hover:text-[#0E1C21]'
        }`}
      >
        Places
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={localMode === 'channels'}
        onClick={() => setLocalMode('channels')}
        className={`min-h-[34px] px-3.5 rounded-full text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
          localMode === 'channels'
            ? 'bg-white text-[#0E1C21] shadow-sm'
            : 'text-[#64747C] hover:text-[#0E1C21]'
        }`}
      >
        Channels
      </button>
    </div>
  );

  if (localMode === 'businesses') {
    return (
      <LocalBusinessWorkspace
        myProfile={myProfile}
        createSignal={businessCreateSignal}
        onStartDirectChat={onStartDirectChat}
        headerSwitcher={headerSwitcher}
        subscribedChannelIds={joinedIds}
        onOpenChannel={handleOpenChannel}
      />
    );
  }

  return (
    <div className="flex-1 flex min-h-0 min-w-0 bg-white">
      <aside
        className={`${
          activeCommunity ? 'hidden lg:flex' : 'flex'
        } w-full lg:w-[392px] shrink-0 bg-white border-r border-[#E4E8EB] flex-col min-h-0`}
      >
        <div className="px-4 sm:px-5 pt-5 pb-3.5 space-y-3.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-[#0E1C21]">
                Local
              </h1>
              <p className="text-xs text-[#64747C] mt-0.5">
                Business updates, photos & offers
              </p>
            </div>
          </div>

          <div>{headerSwitcher}</div>

          <div className="relative">
            <Search className="w-4 h-4 text-[#64747C] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={keywordQuery}
              onChange={(e) => setKeywordQuery(e.target.value)}
              placeholder="Search subscribed or my channels"
              className="w-full min-h-[42px] pl-10 pr-4 rounded-full bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] placeholder:text-[#64747C] transition-colors"
            />
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 bg-[#F4F6F7] rounded-full">
            <button
              type="button"
              onClick={() => setViewFilter('joined')}
              className={`min-h-[36px] rounded-full text-xs font-semibold transition-all cursor-pointer ${
                viewFilter === 'joined'
                  ? 'bg-white text-[#0E1C21] shadow-sm'
                  : 'text-[#64747C] hover:text-[#0E1C21]'
              }`}
            >
              Subscribed ({subscribedCount})
            </button>
            <button
              type="button"
              onClick={() => setViewFilter('mine')}
              className={`min-h-[36px] rounded-full text-xs font-semibold transition-all cursor-pointer ${
                viewFilter === 'mine'
                  ? 'bg-white text-[#0E1C21] shadow-sm'
                  : 'text-[#64747C] hover:text-[#0E1C21]'
              }`}
            >
              My Channels ({myChannelsCount})
            </button>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={`min-h-[34px] px-3.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                categoryFilter === 'all'
                  ? 'bg-[#0B1A1F] text-white'
                  : 'bg-[#F4F6F7] text-[#526068] hover:text-[#0E1C21]'
              }`}
            >
              All
            </button>
            {COMMUNITY_CATEGORIES.map((cat) => (
              <button
                key={cat.value}
                type="button"
                onClick={() => setCategoryFilter(cat.value)}
                className={`min-h-[34px] px-3.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  categoryFilter === cat.value
                    ? 'bg-[#0B1A1F] text-white'
                    : 'bg-[#F4F6F7] text-[#526068] hover:text-[#0E1C21]'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-2 sm:px-3 pb-24 lg:pb-3 space-y-0.5">
          {!communitiesLoaded ? (
            <div className="p-6 text-xs text-[#64747C]">
              Loading communities...
            </div>
          ) : filteredCommunities.length === 0 ? (
            <div className="p-6 text-center space-y-3">
              <p className="text-sm text-[#526068] leading-relaxed">
                {keywordQuery
                  ? `No channels matched "${keywordQuery}".`
                  : viewFilter === 'joined'
                    ? 'No subscribed channels yet. Subscribe to a business in Places to see its updates, photos, and offers here.'
                    : "You don't have any channels yet. Add a business in Places to automatically create your channel."}
              </p>
              <button
                type="button"
                onClick={() => setLocalMode('businesses')}
                className="min-h-[40px] px-5 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white text-xs font-semibold cursor-pointer transition-colors"
              >
                Browse Places
              </button>
            </div>
          ) : (
            filteredCommunities.map((comm) => {
              const isSelected = activeId === comm.id;
              const isJoined = joinedIds.has(comm.id);
              const isOwner = comm.creatorUid === uid;
              return (
                <div
                  key={comm.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    setActiveId(comm.id);
                    setActionError('');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveId(comm.id);
                    }
                  }}
                  className={`w-full px-3 py-3.5 rounded-2xl flex items-start gap-3 text-left transition-colors cursor-pointer ${
                    isSelected ? 'bg-[#F4F6F7]' : 'hover:bg-[#F4F6F7]/70'
                  }`}
                >
                  <div
                    className={`w-11 h-11 rounded-2xl flex items-center justify-center text-xs font-bold shrink-0 mt-0.5 ${
                      isSelected
                        ? 'bg-[#C94626] text-white'
                        : 'bg-[#0B1A1F] text-white'
                    }`}
                  >
                    {getInitials(comm.name)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex items-center gap-1.5">
                        <span className="text-sm font-semibold text-[#0E1C21] truncate">
                          {comm.name}
                        </span>
                        {comm.channelType === 'business' && (
                          <span
                            title="Business channel"
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-[#FDF1EE] text-[#C94626] text-[10px] font-bold shrink-0"
                          >
                            <Store className="w-2.5 h-2.5" />
                            Biz
                          </span>
                        )}
                      </div>
                      {!isOwner && (
                        <button
                          type="button"
                          disabled={actionBusyId === comm.id}
                          onClick={(e) => void handleToggleMembership(comm, e)}
                          className={`min-h-[30px] px-3 rounded-full text-[11px] font-semibold shrink-0 cursor-pointer transition-colors ${
                            isJoined
                              ? 'bg-white border border-[#E4E8EB] text-[#526068] hover:text-[#B23B1E] hover:border-[#F3CBC1]'
                              : 'bg-[#C94626] hover:bg-[#B23B1E] text-white'
                          }`}
                        >
                          {isJoined ? 'Subscribed' : 'Subscribe'}
                        </button>
                      )}
                    </div>
                    <div className="text-[11px] text-[#64747C] mt-0.5 font-mono tabular-nums truncate">
                      {comm.channelType === 'business'
                        ? 'Business'
                        : getCommunityCategoryLabel(comm.category)}
                      {comm.location ? ` · ${comm.location}` : ''}
                      {` · ${comm.memberCount} subscriber${comm.memberCount === 1 ? '' : 's'}`}
                    </div>
                    <p className="text-xs text-[#526068] line-clamp-1 mt-1">
                      {comm.lastPostText || comm.description || 'Broadcast channel'}
                    </p>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>

      <section
        className={`${
          activeCommunity ? 'flex' : 'hidden lg:flex'
        } flex-1 flex-col min-w-0 min-h-0 bg-[#F4F6F7]`}
      >
        {activeCommunity ? (
          <>
            <div className="rt-topo-surface text-white shrink-0 px-4 sm:px-6 pt-3 pb-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setActiveId(null)}
                  aria-label="Back to communities"
                  className="lg:hidden w-10 h-10 rounded-full bg-white text-[#0B1A1F] flex items-center justify-center shadow-sm cursor-pointer shrink-0 hover:bg-[#F4F6F7] transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <div className="w-10 h-10 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center text-xs font-bold text-white shrink-0">
                  {getInitials(activeCommunity.name)}
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-base font-bold text-white truncate">
                    {activeCommunity.name}
                  </h2>
                  <div className="text-[11px] text-white/75 truncate">
                    {getCommunityCategoryLabel(activeCommunity.category)}
                    {activeCommunity.location ? ` · ${activeCommunity.location}` : ''}
                  </div>
                </div>
              </div>

              {!isCreator && (
                <button
                  type="button"
                  disabled={actionBusyId === activeCommunity.id}
                  onClick={() => void handleToggleMembership(activeCommunity)}
                  className={`min-h-[38px] px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    isJoinedActive
                      ? 'bg-white text-[#0B1A1F] hover:bg-[#FDF1EE] hover:text-[#B23B1E] shadow-sm'
                      : 'bg-[#C94626] hover:bg-[#B23B1E] text-white'
                  }`}
                >
                  {isJoinedActive ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#C94626]" />
                      Subscribed
                    </>
                  ) : (
                    'Subscribe'
                  )}
                </button>
              )}
            </div>

            <div className="bg-[#C94626] text-white shrink-0 px-4 sm:px-6 pt-1.5 pb-5 flex items-center justify-between gap-2 text-xs font-medium">
              <span className="font-mono tabular-nums">
                {activeCommunity.memberCount} subscriber
                {activeCommunity.memberCount === 1 ? '' : 's'}
                {isBusinessChannel ? ' · Business Channel' : ''}
              </span>
              <span className="text-white/85 truncate">
                {activeCommunity.location || 'Local broadcast channel'}
              </span>
            </div>

            <div className="flex-1 flex flex-col min-h-0 bg-white rounded-t-[24px] -mt-3 relative z-10 overflow-hidden shadow-[0_-4px_20px_rgba(11,26,31,0.06)]">
              <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-4">
                <div className="max-w-2xl rounded-2xl bg-[#F4F6F7] p-4 space-y-2">
                  <p className="text-sm text-[#0E1C21] leading-relaxed">
                    {activeCommunity.description ||
                      'A local broadcast channel for updates, photos, and offers.'}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#64747C]">
                    <span>
                      {isBusinessChannel ? 'Business owner: ' : 'Hosted by '}
                      {activeCommunity.creatorName}
                    </span>
                    {activeCommunity.location && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3 h-3" />
                          {activeCommunity.location}
                        </span>
                      </>
                    )}
                    {activeCommunity.keywords.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Keywords: {activeCommunity.keywords.join(', ')}</span>
                      </>
                    )}
                  </div>
                </div>

                {actionError && (
                  <p
                    role="alert"
                    className="max-w-2xl text-xs text-[#B23B1E] bg-[#FDF1EE] border border-[#F3CBC1] rounded-xl px-3.5 py-2"
                  >
                    {actionError}
                  </p>
                )}

                {postsLoading ? (
                  <div className="py-10 text-xs text-[#64747C]">
                    Loading updates...
                  </div>
                ) : posts.length === 0 ? (
                  <div className="py-12 text-sm text-[#64747C] max-w-md">
                    {isCreator
                      ? 'Send your first message, photo, or special offer below. All subscribers receive updates even when they are away from your location.'
                      : 'No updates posted yet. Subscribe to receive messages, photos, and offers wherever you are.'}
                  </div>
                ) : (
                  <div className="max-w-2xl space-y-3">
                    {posts.map((post) => {
                      const isOffer = post.postType === 'offer';
                      return (
                        <article
                          key={post.id}
                          className={`rounded-3xl px-5 py-4 space-y-2.5 ${
                            isOffer
                              ? 'bg-[#FDF1EE] border border-[#F3CBC1]'
                              : 'bg-[#F4F6F7]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="text-xs text-[#526068] flex flex-wrap items-center gap-1.5">
                              {isOffer && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#C94626] text-white text-[10px] font-bold uppercase tracking-wide">
                                  <Tag className="w-2.5 h-2.5" />
                                  Offer
                                </span>
                              )}
                              <span className="font-semibold text-[#C94626]">
                                {post.authorName}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums text-[#64747C]">
                                {formatRelativeDate(post.createdAt)} ·{' '}
                                {formatTimeShort(post.createdAt)}
                              </span>
                            </div>
                            {isCreator && (
                              <button
                                type="button"
                                onClick={() =>
                                  void deleteCommunityPost(
                                    activeCommunity.id,
                                    post.id,
                                  )
                                }
                                aria-label="Delete update"
                                className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-full text-[#64747C] hover:text-[#B23B1E] hover:bg-white cursor-pointer transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          {isOffer && post.offerTitle && (
                            <h3 className="font-display text-base font-bold text-[#0E1C21]">
                              {post.offerTitle}
                            </h3>
                          )}

                          {post.photoMediaId && post.photoMimeType && (
                            <ChannelPostPhoto
                              communityId={activeCommunity.id}
                              mediaId={post.photoMediaId}
                              mimeType={post.photoMimeType}
                              fileName={post.photoFileName || 'Channel photo'}
                              onExpand={(url, name) =>
                                setExpandedPhoto({ url, name })
                              }
                            />
                          )}

                          {(!isOffer || post.text !== post.offerTitle) && (
                            <p className="text-[15px] text-[#0E1C21] leading-relaxed whitespace-pre-wrap break-words">
                              {post.text}
                            </p>
                          )}

                          {isOffer && (post.offerCode || post.offerExpiry) && (
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              {post.offerCode && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleCopyCode(post.id, post.offerCode!)
                                  }
                                  className="min-h-[32px] px-3 rounded-xl bg-white border border-dashed border-[#C94626] text-xs font-mono font-bold text-[#B23B1E] inline-flex items-center gap-1.5 cursor-pointer hover:bg-white/80"
                                >
                                  <span>{post.offerCode}</span>
                                  {copiedCodeId === post.id ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                </button>
                              )}
                              {post.offerExpiry && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[#526068]">
                                  <Calendar className="w-3 h-3 text-[#C94626]" />
                                  Valid until {post.offerExpiry}
                                </span>
                              )}
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
                <div ref={feedEndRef} />
              </div>

              {isCreator ? (
                <form
                  onSubmit={(e) => void handlePublish(e)}
                  className="shrink-0 border-t border-[#E4E8EB] bg-white p-3 sm:p-4 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="inline-flex items-center gap-1 p-0.5 bg-[#F4F6F7] rounded-full">
                      <button
                        type="button"
                        onClick={() => setPostMode('update')}
                        className={`min-h-[30px] px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                          postMode === 'update'
                            ? 'bg-white text-[#0E1C21] shadow-xs'
                            : 'text-[#64747C] hover:text-[#0E1C21]'
                        }`}
                      >
                        <Megaphone className="w-3 h-3" />
                        Update
                      </button>
                      <button
                        type="button"
                        onClick={() => setPostMode('offer')}
                        className={`min-h-[30px] px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                          postMode === 'offer'
                            ? 'bg-[#C94626] text-white shadow-xs'
                            : 'text-[#64747C] hover:text-[#0E1C21]'
                        }`}
                      >
                        <Tag className="w-3 h-3" />
                        Offer
                      </button>
                    </div>

                    <input
                      ref={photoInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      className="hidden"
                      onChange={(e) => {
                        void handlePhotoSelected(e.target.files);
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      disabled={preparingPhoto || posting}
                      onClick={() => photoInputRef.current?.click()}
                      className="min-h-[30px] px-3 rounded-full bg-[#F4F6F7] hover:bg-[#E4E8EB] text-xs font-semibold text-[#0E1C21] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      {preparingPhoto ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C94626]" />
                      ) : (
                        <ImagePlus className="w-3.5 h-3.5 text-[#C94626]" />
                      )}
                      <span>{draftPhoto ? 'Change Photo' : 'Add Photo'}</span>
                    </button>
                  </div>

                  {postMode === 'offer' && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        required
                        maxLength={OFFER_TITLE_MAX_LEN}
                        value={offerTitle}
                        onChange={(e) => setOfferTitle(e.target.value)}
                        placeholder="Offer title * (e.g. 20% Off)"
                        className="sm:col-span-1 min-h-[38px] px-3 rounded-xl bg-[#FDF1EE]/60 border border-[#F3CBC1] focus:bg-white focus:border-[#C94626] focus:outline-none text-xs text-[#0E1C21]"
                      />
                      <input
                        type="text"
                        maxLength={OFFER_CODE_MAX_LEN}
                        value={offerCode}
                        onChange={(e) => setOfferCode(e.target.value)}
                        placeholder="Code (optional, e.g. SAVE20)"
                        className="min-h-[38px] px-3 rounded-xl bg-[#F4F6F7] border border-[#E4E8EB] focus:bg-white focus:border-[#C94626] focus:outline-none text-xs font-mono uppercase text-[#0E1C21]"
                      />
                      <input
                        type="date"
                        value={offerExpiry}
                        onChange={(e) => setOfferExpiry(e.target.value)}
                        aria-label="Offer valid until date"
                        className="min-h-[38px] px-3 rounded-xl bg-[#F4F6F7] border border-[#E4E8EB] focus:bg-white focus:border-[#C94626] focus:outline-none text-xs text-[#0E1C21]"
                      />
                    </div>
                  )}

                  {draftPhoto && (
                    <div className="relative inline-block">
                      <img
                        src={draftPhoto.previewUrl}
                        alt="Attached update preview"
                        className="h-20 w-28 rounded-2xl object-cover border border-[#E4E8EB]"
                      />
                      <button
                        type="button"
                        onClick={handleClearDraftPhoto}
                        aria-label="Remove attached photo"
                        className="absolute -top-1.5 -right-1.5 w-6 h-6 rounded-full bg-[#0B1A1F] text-white flex items-center justify-center cursor-pointer hover:bg-[#C94626]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  <div className="flex items-end gap-2">
                    <div className="flex-1 min-w-0 flex items-end rounded-[24px] bg-[#F4F6F7] border border-[#E4E8EB] focus-within:bg-white focus-within:border-[#C94626] px-3.5 py-0.5 transition-colors">
                      <textarea
                        rows={1}
                        maxLength={MESSAGE_MAX_LEN}
                        value={postDraft}
                        onChange={(e) => setPostDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            void handlePublish();
                          }
                        }}
                        placeholder={
                          postMode === 'offer'
                            ? 'Add offer details...'
                            : 'Share an update...'
                        }
                        className="flex-1 min-w-0 min-h-[38px] max-h-28 py-2 px-0.5 bg-transparent focus:outline-none text-sm leading-snug text-[#0E1C21] placeholder:text-[#64747C] resize-none overflow-y-auto"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={!canPublishNow}
                      aria-label={
                        postMode === 'offer' ? 'Publish offer' : 'Publish update'
                      }
                      className="h-10 w-10 rounded-full bg-[#0B1A1F] hover:bg-[#173038] disabled:opacity-35 text-white inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors shadow-sm"
                    >
                      {posting ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Send className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </form>
              ) : (
                <div className="shrink-0 border-t border-[#E4E8EB] bg-white px-4 sm:px-6 py-3.5 text-xs text-[#64747C] flex items-center justify-between gap-3">
                  <span>
                    {isBusinessChannel
                      ? 'Only the business owner can send updates, photos, and offers.'
                      : 'Broadcast channel · only the creator can post updates.'}
                  </span>
                  {!isJoinedActive && (
                    <button
                      type="button"
                      disabled={actionBusyId === activeCommunity.id}
                      onClick={() => void handleToggleMembership(activeCommunity)}
                      className="min-h-[38px] px-4 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                    >
                      Subscribe
                    </button>
                  )}
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center p-8 text-center">
            <div className="max-w-sm space-y-4">
              <div className="w-14 h-14 rounded-2xl rt-topo-surface flex items-center justify-center text-[#EC6A4A] mx-auto shadow-sm">
                <Radio className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-display text-xl font-bold text-[#0E1C21]">
                  Your Business Channels
                </h2>
                <p className="text-sm text-[#526068] leading-relaxed">
                  Subscribe to any business in Places to receive updates, photos,
                  and offers here—even when you are away from that location.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLocalMode('businesses')}
                className="min-h-[44px] px-6 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors shadow-sm"
              >
                <Store className="w-4 h-4" />
                Browse Places
              </button>
            </div>
          </div>
        )}
      </section>

      {expandedPhoto && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={expandedPhoto.name}
          className="fixed inset-0 z-[60] bg-[#0B1A1F]/90 flex items-center justify-center p-4"
          onClick={() => setExpandedPhoto(null)}
        >
          <button
            type="button"
            onClick={() => setExpandedPhoto(null)}
            aria-label="Close photo preview"
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={expandedPhoto.url}
            alt={expandedPhoto.name}
            className="max-w-full max-h-[88dvh] rounded-2xl object-contain shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
};
