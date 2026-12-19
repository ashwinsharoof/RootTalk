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
  Check,
  MapPin,
  Plus,
  Radio,
  Search,
  Send,
  Trash2,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  deleteCommunityPost,
  joinCommunity,
  leaveCommunity,
  publishCommunityPost,
} from '../services/communityService';
import type {
  Community,
  CommunityCategory,
  CommunityPost,
  UserProfile,
} from '../types/chat';
import {
  COMMUNITY_CATEGORIES,
  getCommunityCategoryLabel,
} from '../utils/social';
import {
  formatRelativeDate,
  formatTimeShort,
  getInitials,
  MESSAGE_MAX_LEN,
} from '../utils/userId';
import { CreateCommunityModal } from './CreateCommunityModal';

interface CommunitiesWorkspaceProps {
  myProfile: UserProfile;
  onMobileDetailOpenChange?: (isOpen: boolean) => void;
  createSignal?: number;
}

export const CommunitiesWorkspace: React.FC<CommunitiesWorkspaceProps> = ({
  myProfile,
  onMobileDetailOpenChange,
  createSignal,
}) => {
  const [communities, setCommunities] = useState<Community[]>([]);
  const [communitiesLoaded, setCommunitiesLoaded] = useState<boolean>(false);
  const [joinedIds, setJoinedIds] = useState<Set<string>>(() => new Set());
  const [viewFilter, setViewFilter] = useState<'discover' | 'joined'>('discover');
  const [categoryFilter, setCategoryFilter] = useState<CommunityCategory | 'all'>('all');
  const [keywordQuery, setKeywordQuery] = useState<string>('');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [postsLoading, setPostsLoading] = useState<boolean>(false);
  const [postDraft, setPostDraft] = useState<string>('');
  const [posting, setPosting] = useState<boolean>(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string>('');
  const [isCreateOpen, setIsCreateOpen] = useState<boolean>(false);

  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const uid = myProfile.uid;

  useEffect(() => {
    if (createSignal && createSignal > 0) {
      setIsCreateOpen(true);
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
    onMobileDetailOpenChange?.(Boolean(activeCommunity));
    return () => onMobileDetailOpenChange?.(false);
  }, [activeCommunity, onMobileDetailOpenChange]);

  useEffect(() => {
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

  const filteredCommunities = useMemo(() => {
    const terms = keywordQuery
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    return communities.filter((comm) => {
      if (viewFilter === 'joined' && !joinedIds.has(comm.id)) return false;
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
  }, [communities, viewFilter, joinedIds, categoryFilter, keywordQuery]);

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

  const handlePublish = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!activeCommunity || posting) return;
    const text = postDraft.trim();
    if (!text) return;

    setPosting(true);
    setActionError('');
    setPostDraft('');
    try {
      await publishCommunityPost(activeCommunity.id, myProfile, text);
    } catch (err) {
      setPostDraft(text);
      setActionError(
        err instanceof Error ? err.message : 'Could not post update.',
      );
    } finally {
      setPosting(false);
    }
  };

  const isCreator = activeCommunity ? activeCommunity.creatorUid === uid : false;
  const isJoinedActive = activeCommunity ? joinedIds.has(activeCommunity.id) : false;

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
                Search by keyword and follow channels
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsCreateOpen(true)}
              className="min-h-[40px] px-4 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors shadow-sm"
            >
              <Plus className="w-4 h-4" />
              Create
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-[#64747C] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={keywordQuery}
              onChange={(e) => setKeywordQuery(e.target.value)}
              placeholder="Search keyword (e.g. badminton, tech, area)"
              className="w-full min-h-[42px] pl-10 pr-4 rounded-full bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] placeholder:text-[#64747C] transition-colors"
            />
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 bg-[#F4F6F7] rounded-full">
            <button
              type="button"
              onClick={() => setViewFilter('discover')}
              className={`min-h-[36px] rounded-full text-xs font-semibold transition-all cursor-pointer ${
                viewFilter === 'discover'
                  ? 'bg-white text-[#0E1C21] shadow-sm'
                  : 'text-[#64747C] hover:text-[#0E1C21]'
              }`}
            >
              Discover ({communities.length})
            </button>
            <button
              type="button"
              onClick={() => setViewFilter('joined')}
              className={`min-h-[36px] rounded-full text-xs font-semibold transition-all cursor-pointer ${
                viewFilter === 'joined'
                  ? 'bg-white text-[#0E1C21] shadow-sm'
                  : 'text-[#64747C] hover:text-[#0E1C21]'
              }`}
            >
              Joined ({joinedIds.size})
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
                  ? `No communities matched "${keywordQuery}". Start one for your neighborhood or interest.`
                  : viewFilter === 'joined'
                    ? 'You have not joined any channels yet. Switch to Discover to find local communities.'
                    : 'No local communities yet. Create the first channel.'}
              </p>
              <button
                type="button"
                onClick={() => setIsCreateOpen(true)}
                className="min-h-[42px] px-5 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white text-xs font-semibold cursor-pointer transition-colors"
              >
                Create Channel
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
                      <span className="text-sm font-semibold text-[#0E1C21] truncate">
                        {comm.name}
                      </span>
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
                          {isJoined ? 'Joined' : 'Join'}
                        </button>
                      )}
                    </div>
                    <div className="text-[11px] text-[#64747C] mt-0.5 font-mono tabular-nums truncate">
                      {getCommunityCategoryLabel(comm.category)}
                      {comm.location ? ` · ${comm.location}` : ''}
                      {` · ${comm.memberCount} follower${comm.memberCount === 1 ? '' : 's'}`}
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
                      Following
                    </>
                  ) : (
                    'Join Channel'
                  )}
                </button>
              )}
            </div>

            <div className="bg-[#C94626] text-white shrink-0 px-4 sm:px-6 pt-1.5 pb-5 flex items-center justify-between gap-2 text-xs font-medium">
              <span className="font-mono tabular-nums">
                {activeCommunity.memberCount} follower
                {activeCommunity.memberCount === 1 ? '' : 's'}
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
                      'A local broadcast channel for updates and announcements.'}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#64747C]">
                    <span>Hosted by {activeCommunity.creatorName}</span>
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
                      ? 'Publish your first announcement below. Everyone who joins this channel will receive it instantly.'
                      : 'No announcements posted yet. Join to stay updated when the channel admin posts.'}
                  </div>
                ) : (
                  <div className="max-w-2xl space-y-3">
                    {posts.map((post) => (
                      <article
                        key={post.id}
                        className="rounded-3xl bg-[#F4F6F7] px-5 py-4 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-xs text-[#526068]">
                            <span className="font-semibold text-[#C94626]">
                              {post.authorName}
                            </span>
                            <span aria-hidden="true"> · </span>
                            <span className="font-mono tabular-nums text-[#64747C]">
                              {formatRelativeDate(post.createdAt)} ·{' '}
                              {formatTimeShort(post.createdAt)}
                            </span>
                          </div>
                          {isCreator && (
                            <button
                              type="button"
                              onClick={() =>
                                void deleteCommunityPost(activeCommunity.id, post.id)
                              }
                              aria-label="Delete update"
                              className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-full text-[#64747C] hover:text-[#B23B1E] hover:bg-[#FDF1EE] cursor-pointer transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        <p className="text-[15px] text-[#0E1C21] leading-relaxed whitespace-pre-wrap break-words">
                          {post.text}
                        </p>
                      </article>
                    ))}
                  </div>
                )}
                <div ref={feedEndRef} />
              </div>

              {isCreator ? (
                <form
                  onSubmit={(e) => void handlePublish(e)}
                  className="shrink-0 border-t border-[#E4E8EB] bg-white p-3 sm:p-4"
                >
                  <div className="flex items-end gap-2">
                    <div className="flex-1 min-w-0 flex items-end rounded-[28px] bg-[#F4F6F7] border border-[#E4E8EB] focus-within:bg-white focus-within:border-[#C94626] px-3 py-1 transition-colors">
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
                        placeholder="Post an announcement to followers..."
                        className="flex-1 min-w-0 min-h-[40px] max-h-32 py-2 px-1 bg-transparent focus:outline-none text-[15px] text-[#0E1C21] placeholder:text-[#64747C] resize-none"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={!postDraft.trim() || posting}
                      aria-label="Publish announcement"
                      className="h-12 w-12 rounded-full bg-[#0B1A1F] hover:bg-[#173038] disabled:opacity-35 text-white inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors shadow-sm"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </div>
                </form>
              ) : (
                <div className="shrink-0 border-t border-[#E4E8EB] bg-white px-4 sm:px-6 py-3.5 text-xs text-[#64747C] flex items-center justify-between gap-3">
                  <span>
                    Broadcast channel · only the creator can post updates.
                  </span>
                  {!isJoinedActive && (
                    <button
                      type="button"
                      disabled={actionBusyId === activeCommunity.id}
                      onClick={() => void handleToggleMembership(activeCommunity)}
                      className="min-h-[38px] px-4 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                    >
                      Join Channel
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
                  Discover local channels
                </h2>
                <p className="text-sm text-[#526068] leading-relaxed">
                  Search any keyword to join nearby neighborhood, sports, or
                  hobby channels—or launch your own broadcast feed.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateOpen(true)}
                className="min-h-[44px] px-6 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors shadow-sm"
              >
                <Plus className="w-4 h-4" />
                Create Community
              </button>
            </div>
          </div>
        )}
      </section>

      <CreateCommunityModal
        isOpen={isCreateOpen}
        myProfile={myProfile}
        onClose={() => setIsCreateOpen(false)}
        onCommunityCreated={(id) => {
          setActiveId(id);
          setViewFilter('discover');
        }}
      />
    </div>
  );
};
