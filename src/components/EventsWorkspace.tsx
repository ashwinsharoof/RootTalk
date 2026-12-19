import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  Calendar,
  CalendarPlus,
  Check,
  MapPin,
  MessageSquare,
  Search,
  Users,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  cancelLocalEvent,
  joinLocalEvent,
  leaveLocalEvent,
} from '../services/eventService';
import type {
  DirectChatPeer,
  EventAttendee,
  EventCategory,
  LocalEvent,
  UserProfile,
} from '../types/chat';
import {
  EVENT_CATEGORIES,
  formatEventSchedule,
  getEventCategoryLabel,
} from '../utils/social';
import { getInitials } from '../utils/userId';
import { CreateEventModal } from './CreateEventModal';

interface EventsWorkspaceProps {
  myProfile: UserProfile;
  onStartDirectChat: (peer: DirectChatPeer) => void;
  createSignal?: number;
}

export const EventsWorkspace: React.FC<EventsWorkspaceProps> = ({
  myProfile,
  onStartDirectChat,
  createSignal,
}) => {
  const [events, setEvents] = useState<LocalEvent[]>([]);
  const [eventsLoaded, setEventsLoaded] = useState<boolean>(false);
  const [joinedIds, setJoinedIds] = useState<Set<string>>(() => new Set());
  const [categoryFilter, setCategoryFilter] = useState<EventCategory | 'all'>('all');
  const [scopeFilter, setScopeFilter] = useState<'all' | 'mine'>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [attendees, setAttendees] = useState<EventAttendee[]>([]);
  const [attendeesLoading, setAttendeesLoading] = useState<boolean>(false);
  const [busyEventId, setBusyEventId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string>('');
  const [isCreateOpen, setIsCreateOpen] = useState<boolean>(false);

  const uid = myProfile.uid;

  useEffect(() => {
    if (createSignal && createSignal > 0) {
      setIsCreateOpen(true);
    }
  }, [createSignal]);

  useEffect(() => {
    const q = query(
      collection(db, 'events'),
      where('status', '==', 'open'),
      limit(100),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<LocalEvent, 'id'>),
          }))
          .sort((a, b) => {
            const ka = `${a.eventDate} ${a.eventTime}`;
            const kb = `${b.eventDate} ${b.eventTime}`;
            return ka.localeCompare(kb);
          });
        setEvents(list);
        setEventsLoaded(true);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'events');
      },
    );
    return unsub;
  }, []);

  useEffect(() => {
    const q = query(collection(db, 'users', uid, 'joinedEvents'), limit(100));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setJoinedIds(new Set(snap.docs.map((d) => d.id)));
      },
      (error) => {
        handleFirestoreError(
          error,
          OperationType.LIST,
          `users/${uid}/joinedEvents`,
        );
      },
    );
    return unsub;
  }, [uid]);

  const selectedEvent = useMemo(
    () => events.find((e) => e.id === selectedEventId) ?? null,
    [events, selectedEventId],
  );

  useEffect(() => {
    if (!selectedEventId) {
      setAttendees([]);
      return;
    }

    setAttendeesLoading(true);
    const q = query(
      collection(db, 'events', selectedEventId, 'attendees'),
      limit(100),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as EventAttendee)
          .sort((a, b) => {
            if (a.role !== b.role) return a.role === 'host' ? -1 : 1;
            const ta = a.joinedAt?.toMillis() ?? 0;
            const tb = b.joinedAt?.toMillis() ?? 0;
            return ta - tb;
          });
        setAttendees(list);
        setAttendeesLoading(false);
      },
      (error) => {
        setAttendeesLoading(false);
        handleFirestoreError(
          error,
          OperationType.LIST,
          `events/${selectedEventId}/attendees`,
        );
      },
    );
    return unsub;
  }, [selectedEventId]);

  const filteredEvents = useMemo(() => {
    const terms = searchTerm
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    return events.filter((ev) => {
      if (categoryFilter !== 'all' && ev.category !== categoryFilter) {
        return false;
      }
      if (scopeFilter === 'mine' && !joinedIds.has(ev.id) && ev.hostUid !== uid) {
        return false;
      }
      if (terms.length === 0) return true;
      const haystack = [
        ev.title,
        ev.location,
        ev.note,
        ev.category,
        getEventCategoryLabel(ev.category),
        ev.hostName,
      ]
        .join(' ')
        .toLowerCase();
      return terms.every((t) => haystack.includes(t));
    });
  }, [events, categoryFilter, scopeFilter, joinedIds, uid, searchTerm]);

  const handleToggleJoin = async (event: LocalEvent, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (event.hostUid === uid || busyEventId) return;
    setActionError('');
    setBusyEventId(event.id);
    try {
      if (joinedIds.has(event.id)) {
        await leaveLocalEvent(event, uid);
      } else {
        await joinLocalEvent(event, myProfile);
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to update your spot.',
      );
    } finally {
      setBusyEventId(null);
    }
  };

  const handleCancelEvent = async (eventId: string) => {
    if (busyEventId) return;
    setActionError('');
    setBusyEventId(eventId);
    try {
      await cancelLocalEvent(eventId);
      setSelectedEventId(null);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Could not cancel event.',
      );
    } finally {
      setBusyEventId(null);
    }
  };

  const defaultModalCategory: EventCategory =
    categoryFilter === 'all' ? 'badminton' : categoryFilter;

  return (
    <div className="flex-1 flex flex-col min-h-0 min-w-0 bg-[#F4F6F7]">
      <div className="rt-topo-surface text-white px-4 sm:px-6 lg:px-8 pt-5 pb-6 space-y-4 shrink-0">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-white">
              Events
            </h1>
            <p className="text-xs text-white/75 mt-0.5">
              Pick a category, see who is playing nearby, and join a game
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="grid grid-cols-2 gap-1 p-1 bg-white/10 rounded-full border border-white/15">
              <button
                type="button"
                onClick={() => setScopeFilter('all')}
                className={`min-h-[34px] px-3.5 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer transition-all ${
                  scopeFilter === 'all'
                    ? 'bg-white text-[#0B1A1F] shadow-sm'
                    : 'text-white/80 hover:text-white'
                }`}
              >
                All Games
              </button>
              <button
                type="button"
                onClick={() => setScopeFilter('mine')}
                className={`min-h-[34px] px-3.5 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer transition-all ${
                  scopeFilter === 'mine'
                    ? 'bg-white text-[#0B1A1F] shadow-sm'
                    : 'text-white/80 hover:text-white'
                }`}
              >
                My Games ({joinedIds.size})
              </button>
            </div>

            <button
              type="button"
              onClick={() => setIsCreateOpen(true)}
              className="min-h-[42px] px-4 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors shadow-sm"
            >
              <CalendarPlus className="w-4 h-4" />
              Host Event
            </button>
          </div>
        </div>

        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative sm:w-72 shrink-0">
            <Search className="w-4 h-4 text-white/60 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search title, venue, or host"
              className="w-full min-h-[40px] pl-10 pr-4 rounded-full bg-white/10 border border-white/15 focus:bg-white/15 focus:border-[#EC6A4A] focus:outline-none text-sm text-white placeholder:text-white/55 transition-colors"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 flex-1 min-w-0 no-scrollbar">
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={`min-h-[34px] px-3.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                categoryFilter === 'all'
                  ? 'bg-[#C94626] text-white'
                  : 'bg-white/10 text-white/80 hover:bg-white/20 hover:text-white'
              }`}
            >
              All
            </button>
            {EVENT_CATEGORIES.map((cat) => (
              <button
                key={cat.value}
                type="button"
                onClick={() => setCategoryFilter(cat.value)}
                className={`min-h-[34px] px-3.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  categoryFilter === cat.value
                    ? 'bg-[#C94626] text-white'
                    : 'bg-white/10 text-white/80 hover:bg-white/20 hover:text-white'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 pt-6 pb-28 lg:pb-8 rounded-t-[24px] -mt-3 relative z-10 bg-[#F4F6F7]">
        <div className="max-w-7xl mx-auto space-y-4">
          {actionError && (
            <p
              role="alert"
              className="text-sm text-[#B23B1E] bg-[#FDF1EE] border border-[#F3CBC1] rounded-2xl px-4 py-2.5"
            >
              {actionError}
            </p>
          )}

          {!eventsLoaded ? (
            <div className="py-12 text-xs text-[#64747C]">
              Loading open events...
            </div>
          ) : filteredEvents.length === 0 ? (
            <div className="py-16 text-center max-w-md mx-auto space-y-4">
              <div className="w-14 h-14 rounded-2xl rt-topo-surface flex items-center justify-center text-[#EC6A4A] mx-auto shadow-sm">
                <Calendar className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-display text-xl font-bold text-[#0E1C21]">
                  No {categoryFilter === 'all' ? '' : `${getEventCategoryLabel(categoryFilter).toLowerCase()} `}
                  events scheduled yet
                </h2>
                <p className="text-sm text-[#526068] leading-relaxed">
                  Post where and when you are playing so others in the area can
                  see who is going and join.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateOpen(true)}
                className="min-h-[44px] px-6 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors shadow-sm"
              >
                <CalendarPlus className="w-4 h-4" />
                Host {categoryFilter === 'all' ? 'an Event' : `${getEventCategoryLabel(categoryFilter)}`}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-stretch">
              {filteredEvents.map((ev) => {
                const isHost = ev.hostUid === uid;
                const isJoined = joinedIds.has(ev.id);
                const isFull = ev.participantCount >= ev.maxPlayers;
                const spotsLeft = Math.max(0, ev.maxPlayers - ev.participantCount);
                return (
                  <article
                    key={ev.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setSelectedEventId(ev.id);
                      setActionError('');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedEventId(ev.id);
                      }
                    }}
                    className="rounded-3xl bg-white border border-[#E4E8EB] hover:border-[#C94626]/40 hover:shadow-md p-5 flex flex-col justify-between gap-4 transition-all cursor-pointer shadow-[0_2px_10px_rgba(11,26,31,0.03)]"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-[#C94626] font-bold">
                          {getEventCategoryLabel(ev.category)}
                        </span>
                        <span className="font-mono tabular-nums text-[#64747C] shrink-0">
                          {formatEventSchedule(ev.eventDate, ev.eventTime)}
                        </span>
                      </div>

                      <h2 className="font-display text-base font-bold text-[#0E1C21] leading-snug">
                        {ev.title}
                      </h2>

                      <div className="flex items-start gap-1.5 text-xs text-[#526068]">
                        <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#C94626]" />
                        <span className="line-clamp-1">{ev.location}</span>
                      </div>

                      {ev.note && (
                        <p className="text-xs text-[#64747C] leading-relaxed line-clamp-2">
                          {ev.note}
                        </p>
                      )}
                    </div>

                    <div className="pt-3 border-t border-[#E4E8EB] flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-mono tabular-nums font-semibold text-[#0E1C21] flex items-center gap-1.5">
                          <Users className="w-3.5 h-3.5 text-[#C94626] shrink-0" />
                          <span>
                            {ev.participantCount} / {ev.maxPlayers} playing
                          </span>
                        </div>
                        <div className="text-[11px] text-[#64747C] truncate mt-0.5">
                          Host: {ev.hostName}
                          {!isFull ? ` · ${spotsLeft} left` : ' · Full'}
                        </div>
                      </div>

                      {isHost ? (
                        <span className="text-xs font-bold text-[#C94626] whitespace-nowrap shrink-0">
                          Hosting
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={busyEventId === ev.id || (!isJoined && isFull)}
                          onClick={(e) => void handleToggleJoin(ev, e)}
                          className={`min-h-[38px] px-4 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors disabled:opacity-40 ${
                            isJoined
                              ? 'bg-[#F4F6F7] border border-[#E4E8EB] text-[#526068] hover:border-[#F3CBC1] hover:bg-[#FDF1EE] hover:text-[#B23B1E]'
                              : 'bg-[#C94626] hover:bg-[#B23B1E] text-white'
                          }`}
                        >
                          {isJoined ? 'Joined' : isFull ? 'Full' : 'Join'}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {selectedEvent && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="event-detail-title"
        >
          <div className="w-full sm:max-w-lg max-h-[90dvh] rounded-t-3xl sm:rounded-3xl bg-white border border-[#E4E8EB] shadow-2xl flex flex-col overflow-hidden">
            <div className="w-10 h-1 rounded-full bg-[#E4E8EB] mx-auto mt-3 sm:hidden shrink-0" />

            <div className="px-6 py-4 border-b border-[#E4E8EB] flex items-start justify-between gap-4 shrink-0">
              <div className="min-w-0 space-y-1">
                <div className="text-xs">
                  <span className="text-[#C94626] font-bold">
                    {getEventCategoryLabel(selectedEvent.category)}
                  </span>
                  <span aria-hidden="true" className="text-[#64747C]"> · </span>
                  <span className="font-mono tabular-nums text-[#64747C]">
                    {formatEventSchedule(
                      selectedEvent.eventDate,
                      selectedEvent.eventTime,
                    )}
                  </span>
                </div>
                <h2
                  id="event-detail-title"
                  className="font-display text-lg font-bold text-[#0E1C21]"
                >
                  {selectedEvent.title}
                </h2>
              </div>

              <button
                type="button"
                onClick={() => setSelectedEventId(null)}
                aria-label="Close event details"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-[#64747C] hover:text-[#0E1C21] hover:bg-[#F4F6F7] cursor-pointer shrink-0 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              <div className="space-y-2">
                <div className="flex items-start gap-2 text-sm text-[#0E1C21] font-medium">
                  <MapPin className="w-4 h-4 text-[#C94626] shrink-0 mt-0.5" />
                  <span>{selectedEvent.location}</span>
                </div>
                {selectedEvent.note && (
                  <p className="text-sm text-[#526068] leading-relaxed">
                    {selectedEvent.note}
                  </p>
                )}
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[#0E1C21]">
                    Who is playing
                  </span>
                  <span className="font-mono tabular-nums text-[#64747C]">
                    {selectedEvent.participantCount} / {selectedEvent.maxPlayers}{' '}
                    spots filled
                  </span>
                </div>

                {attendeesLoading ? (
                  <p className="text-xs text-[#64747C]">Loading players...</p>
                ) : (
                  <div className="divide-y divide-[#E4E8EB] rounded-2xl bg-[#F4F6F7] border border-[#E4E8EB]">
                    {attendees.map((player) => (
                      <div
                        key={player.uid}
                        className="px-3.5 py-3 flex items-center gap-3"
                      >
                        <div className="w-9 h-9 rounded-full bg-[#0B1A1F] text-white flex items-center justify-center text-[11px] font-bold shrink-0">
                          {getInitials(player.displayName)}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-semibold text-[#0E1C21] truncate">
                            {player.displayName}
                            {player.uid === uid ? ' (You)' : ''}
                          </div>
                          <div className="text-[11px] text-[#64747C] font-mono tabular-nums truncate">
                            {player.role === 'host' ? 'Host' : 'Player'}
                            {player.uniqueId ? ` · ${player.uniqueId}` : ''}
                          </div>
                        </div>
                        {player.uid !== uid && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedEventId(null);
                              onStartDirectChat({
                                uid: player.uid,
                                displayName: player.displayName,
                                uniqueId: player.uniqueId,
                              });
                            }}
                            aria-label={`Message ${player.displayName}`}
                            className="min-h-[36px] px-3.5 rounded-full bg-white border border-[#E4E8EB] hover:border-[#C94626]/40 text-xs font-semibold text-[#C94626] inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            Chat
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="px-6 py-4 border-t border-[#E4E8EB] bg-white flex items-center justify-between gap-3 shrink-0">
              {selectedEvent.hostUid === uid ? (
                <>
                  <span className="text-xs text-[#64747C]">
                    You are hosting this game
                  </span>
                  <button
                    type="button"
                    disabled={busyEventId === selectedEvent.id}
                    onClick={() => void handleCancelEvent(selectedEvent.id)}
                    className="min-h-[42px] px-4 rounded-full border border-[#F3CBC1] bg-[#FDF1EE] text-[#B23B1E] hover:bg-[#F9E1DB] text-xs font-semibold cursor-pointer transition-colors"
                  >
                    Cancel Event
                  </button>
                </>
              ) : (
                <>
                  <span className="text-xs font-mono tabular-nums text-[#64747C]">
                    {selectedEvent.participantCount >= selectedEvent.maxPlayers
                      ? 'Event is full'
                      : `${
                          selectedEvent.maxPlayers -
                          selectedEvent.participantCount
                        } spot(s) left`}
                  </span>
                  <button
                    type="button"
                    disabled={
                      busyEventId === selectedEvent.id ||
                      (!joinedIds.has(selectedEvent.id) &&
                        selectedEvent.participantCount >=
                          selectedEvent.maxPlayers)
                    }
                    onClick={() => void handleToggleJoin(selectedEvent)}
                    className={`min-h-[44px] px-6 rounded-full text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-40 transition-colors ${
                      joinedIds.has(selectedEvent.id)
                        ? 'bg-[#F4F6F7] border border-[#E4E8EB] text-[#0E1C21] hover:border-[#F3CBC1] hover:bg-[#FDF1EE] hover:text-[#B23B1E]'
                        : 'bg-[#C94626] hover:bg-[#B23B1E] text-white'
                    }`}
                  >
                    {joinedIds.has(selectedEvent.id) ? (
                      <>
                        <Check className="w-4 h-4 text-[#C94626]" />
                        Leave Game
                      </>
                    ) : (
                      'Join Game'
                    )}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      <CreateEventModal
        isOpen={isCreateOpen}
        defaultCategory={defaultModalCategory}
        myProfile={myProfile}
        onClose={() => setIsCreateOpen(false)}
        onEventCreated={(eventId, cat) => {
          setCategoryFilter(cat);
          setSelectedEventId(eventId);
        }}
      />
    </div>
  );
};
