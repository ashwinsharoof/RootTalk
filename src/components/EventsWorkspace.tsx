import React, { useEffect, useMemo, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
} from '@vis.gl/react-google-maps';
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
  Crosshair,
  ExternalLink,
  Loader2,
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
import { buildGoogleMapsExternalUrl } from '../services/locationService';
import type {
  DirectChatPeer,
  EventAttendee,
  EventCategory,
  LocalEvent,
  UserProfile,
} from '../types/chat';
import {
  calculateDistanceMeters,
  formatDistance,
  getFreshHighAccuracyPosition,
  type GeoPoint,
} from '../utils/geo';
import {
  EVENT_CATEGORIES,
  EVENT_RANGE_OPTIONS_KM,
  formatEventSchedule,
  getEventCategoryLabel,
  isSafeHttpUrl,
  normalizeCityKey,
} from '../utils/social';
import { getInitials } from '../utils/userId';
import { CreateEventModal } from './CreateEventModal';

const MAPS_KEY_PRESENT = Boolean(
  (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim(),
);

function getEventMapUrl(ev: LocalEvent): string | null {
  if (ev.mapUrl && isSafeHttpUrl(ev.mapUrl)) {
    return ev.mapUrl;
  }
  if (typeof ev.lat === 'number' && typeof ev.lng === 'number') {
    return buildGoogleMapsExternalUrl(ev.lat, ev.lng);
  }
  return null;
}

function hasValidCoords(ev: LocalEvent): ev is LocalEvent & { lat: number; lng: number } {
  return (
    typeof ev.lat === 'number' &&
    typeof ev.lng === 'number' &&
    Number.isFinite(ev.lat) &&
    Number.isFinite(ev.lng)
  );
}

function formatEventLocationLabel(ev: LocalEvent): string {
  const loc = ev.location.trim();
  const city = ev.city?.trim() ?? '';
  if (!city) return loc;
  if (loc.toLowerCase().includes(city.toLowerCase())) return loc;
  return `${loc}, ${city}`;
}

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
  const [cityFilter, setCityFilter] = useState<string>('');
  const [rangeKm, setRangeKm] = useState<number | null>(null);
  const [userLocation, setUserLocation] = useState<GeoPoint | null>(null);
  const [locating, setLocating] = useState<boolean>(false);
  const [locationError, setLocationError] = useState<string>('');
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

  const availableCities = useMemo(() => {
    const map = new Map<string, string>();
    for (const ev of events) {
      const raw = ev.city?.trim();
      if (!raw) continue;
      const key = normalizeCityKey(raw);
      if (key && !map.has(key)) {
        map.set(key, raw);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [events]);

  const distancesByEventId = useMemo(() => {
    const map = new Map<string, number>();
    if (!userLocation) return map;
    for (const ev of events) {
      if (hasValidCoords(ev)) {
        map.set(
          ev.id,
          calculateDistanceMeters(userLocation, { lat: ev.lat, lng: ev.lng }),
        );
      }
    }
    return map;
  }, [events, userLocation]);

  const filteredEvents = useMemo(() => {
    const terms = searchTerm
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    const targetCityKey = normalizeCityKey(cityFilter);
    const maxMeters =
      rangeKm !== null && userLocation !== null ? rangeKm * 1000 : null;

    const list = events.filter((ev) => {
      if (categoryFilter !== 'all' && ev.category !== categoryFilter) {
        return false;
      }
      if (scopeFilter === 'mine' && !joinedIds.has(ev.id) && ev.hostUid !== uid) {
        return false;
      }
      if (targetCityKey) {
        const evCityKey = normalizeCityKey(ev.city);
        if (evCityKey) {
          if (evCityKey !== targetCityKey) return false;
        } else if (!ev.location.toLowerCase().includes(targetCityKey)) {
          return false;
        }
      }
      if (maxMeters !== null) {
        const dist = distancesByEventId.get(ev.id);
        if (dist === undefined || dist > maxMeters) {
          return false;
        }
      }
      if (terms.length === 0) return true;
      const haystack = [
        ev.title,
        ev.location,
        ev.city ?? '',
        ev.note,
        ev.category,
        getEventCategoryLabel(ev.category),
        ev.hostName,
      ]
        .join(' ')
        .toLowerCase();
      return terms.every((t) => haystack.includes(t));
    });

    if (maxMeters !== null) {
      return [...list].sort((a, b) => {
        const da = distancesByEventId.get(a.id) ?? Number.POSITIVE_INFINITY;
        const dbDist = distancesByEventId.get(b.id) ?? Number.POSITIVE_INFINITY;
        return da - dbDist;
      });
    }
    return list;
  }, [
    events,
    categoryFilter,
    scopeFilter,
    joinedIds,
    uid,
    cityFilter,
    rangeKm,
    userLocation,
    distancesByEventId,
    searchTerm,
  ]);

  const requestUserLocation = async (targetRangeKm: number | null) => {
    setLocationError('');
    setLocating(true);
    try {
      const pos = await getFreshHighAccuracyPosition(
        'Location permission denied. Enable GPS access to find events near you.',
      );
      setUserLocation({ lat: pos.lat, lng: pos.lng });
      if (targetRangeKm !== null) {
        setRangeKm(targetRangeKm);
      }
    } catch (err) {
      setLocationError(
        err instanceof Error ? err.message : 'Unable to get your current location.',
      );
    } finally {
      setLocating(false);
    }
  };

  const handleRangeChange = (raw: string) => {
    setLocationError('');
    if (!raw) {
      setRangeKm(null);
      return;
    }
    const km = Number(raw);
    if (!Number.isFinite(km) || km <= 0) return;
    if (!userLocation) {
      void requestUserLocation(km);
    } else {
      setRangeKm(km);
    }
  };

  const handleNearMeClick = () => {
    if (userLocation && rangeKm !== null) {
      setRangeKm(null);
      setLocationError('');
      return;
    }
    void requestUserLocation(rangeKm ?? 10);
  };

  const handleClearLocationFilters = () => {
    setCityFilter('');
    setRangeKm(null);
    setLocationError('');
  };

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
  const activeCityTrimmed = cityFilter.trim();
  const hasLocationFilter =
    Boolean(activeCityTrimmed) || (rangeKm !== null && userLocation !== null);

  return (
    <div className="flex-1 flex flex-col min-h-0 min-w-0 bg-[#F4F6F7]">
      <div className="rt-topo-surface text-white px-4 sm:px-6 lg:px-8 pt-5 pb-6 space-y-3.5 shrink-0">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-white">
              Events
            </h1>
            <p className="text-xs text-white/75 mt-0.5">
              Filter by city or km range from your current location and join in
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

        <div className="max-w-7xl mx-auto flex flex-col lg:flex-row lg:items-center gap-2.5">
          <div className="relative lg:w-64 shrink-0">
            <Search className="w-4 h-4 text-white/60 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search title, venue, or host"
              className="w-full min-h-[40px] pl-10 pr-4 rounded-full bg-white/10 border border-white/15 focus:bg-white/15 focus:border-[#EC6A4A] focus:outline-none text-sm text-white placeholder:text-white/55 transition-colors"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
            <div className="relative flex-1 min-w-[170px] sm:flex-none sm:w-52">
              <MapPin className="w-4 h-4 text-[#EC6A4A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                list="events-city-options"
                value={cityFilter}
                onChange={(e) => setCityFilter(e.target.value)}
                placeholder="City (e.g. Chennai)"
                aria-label="Filter events by city"
                className="w-full min-h-[40px] pl-9 pr-8 rounded-full bg-white/10 border border-white/15 focus:bg-white/15 focus:border-[#EC6A4A] focus:outline-none text-sm text-white placeholder:text-white/55 transition-colors"
              />
              {cityFilter && (
                <button
                  type="button"
                  onClick={() => setCityFilter('')}
                  aria-label="Clear city filter"
                  className="w-6 h-6 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/15 absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
              <datalist id="events-city-options">
                {availableCities.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>

            <button
              type="button"
              disabled={locating}
              onClick={handleNearMeClick}
              className={`min-h-[40px] px-3.5 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors disabled:opacity-60 ${
                rangeKm !== null && userLocation !== null
                  ? 'bg-[#C94626] border-[#C94626] text-white'
                  : 'bg-white/10 border-white/15 text-white/90 hover:bg-white/20'
              }`}
            >
              {locating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Crosshair className="w-3.5 h-3.5" />
              )}
              {locating
                ? 'Locating...'
                : rangeKm !== null && userLocation !== null
                  ? `Near Me (${rangeKm} km)`
                  : 'Near Me'}
            </button>

            <select
              aria-label="Distance range in kilometers"
              value={rangeKm ?? ''}
              onChange={(e) => handleRangeChange(e.target.value)}
              disabled={locating}
              className="min-h-[40px] px-3.5 rounded-full bg-white/10 border border-white/15 focus:border-[#EC6A4A] focus:outline-none text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
            >
              <option value="" className="bg-[#0B1A1F] text-white">
                Any distance
              </option>
              {EVENT_RANGE_OPTIONS_KM.map((km) => (
                <option key={km} value={km} className="bg-[#0B1A1F] text-white">
                  Within {km} km
                </option>
              ))}
            </select>

            {availableCities.length > 0 && (
              <div className="hidden xl:flex items-center gap-1 overflow-x-auto no-scrollbar">
                {availableCities.slice(0, 4).map((c) => {
                  const active = normalizeCityKey(cityFilter) === normalizeCityKey(c);
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setCityFilter(active ? '' : c)}
                      className={`min-h-[34px] px-3 rounded-full text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                        active
                          ? 'bg-white text-[#0B1A1F]'
                          : 'bg-white/10 text-white/80 hover:bg-white/20 hover:text-white'
                      }`}
                    >
                      {c}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="max-w-7xl mx-auto flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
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

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 pt-6 pb-28 lg:pb-8 rounded-t-[24px] -mt-3 relative z-10 bg-[#F4F6F7]">
        <div className="max-w-7xl mx-auto space-y-4">
          {locationError && (
            <p
              role="alert"
              className="text-sm text-[#B23B1E] bg-[#FDF1EE] border border-[#F3CBC1] rounded-2xl px-4 py-2.5 flex items-center justify-between gap-2"
            >
              <span>{locationError}</span>
              <button
                type="button"
                onClick={() => setLocationError('')}
                aria-label="Dismiss location notice"
                className="text-[#B23B1E] hover:opacity-70 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </p>
          )}

          {actionError && (
            <p
              role="alert"
              className="text-sm text-[#B23B1E] bg-[#FDF1EE] border border-[#F3CBC1] rounded-2xl px-4 py-2.5"
            >
              {actionError}
            </p>
          )}

          {hasLocationFilter && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-2xl bg-white border border-[#E4E8EB] text-xs">
              <div className="flex items-center gap-2 text-[#0E1C21]">
                <MapPin className="w-3.5 h-3.5 text-[#C94626] shrink-0" />
                <span>
                  Showing{' '}
                  <strong className="font-semibold">
                    {filteredEvents.length} event{filteredEvents.length === 1 ? '' : 's'}
                  </strong>
                  {activeCityTrimmed ? ` in ${activeCityTrimmed}` : ''}
                  {rangeKm !== null && userLocation !== null
                    ? ` within ${rangeKm} km of your location`
                    : ''}
                </span>
              </div>
              <button
                type="button"
                onClick={handleClearLocationFilters}
                className="font-semibold text-[#C94626] hover:text-[#B23B1E] cursor-pointer"
              >
                Clear location filter
              </button>
            </div>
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
                  No{' '}
                  {categoryFilter === 'all'
                    ? ''
                    : `${getEventCategoryLabel(categoryFilter).toLowerCase()} `}
                  events found
                  {activeCityTrimmed ? ` in ${activeCityTrimmed}` : ''}
                  {rangeKm !== null && userLocation !== null
                    ? ` within ${rangeKm} km`
                    : ''}
                </h2>
                <p className="text-sm text-[#526068] leading-relaxed">
                  {hasLocationFilter
                    ? 'Try widening your km range, switching city, or host a new event here.'
                    : 'Post where and when you are playing with a map link so others nearby can join.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                {hasLocationFilter && (
                  <button
                    type="button"
                    onClick={handleClearLocationFilters}
                    className="min-h-[44px] px-5 rounded-full bg-white border border-[#E4E8EB] hover:border-[#C94626]/40 text-[#0E1C21] text-sm font-semibold cursor-pointer transition-colors"
                  >
                    Show All Locations
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(true)}
                  className="min-h-[44px] px-6 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors shadow-sm"
                >
                  <CalendarPlus className="w-4 h-4" />
                  Host{' '}
                  {categoryFilter === 'all'
                    ? 'an Event'
                    : getEventCategoryLabel(categoryFilter)}
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-stretch">
              {filteredEvents.map((ev) => {
                const isHost = ev.hostUid === uid;
                const isJoined = joinedIds.has(ev.id);
                const isFull = ev.participantCount >= ev.maxPlayers;
                const spotsLeft = Math.max(0, ev.maxPlayers - ev.participantCount);
                const distanceM = distancesByEventId.get(ev.id);
                const externalMapUrl = getEventMapUrl(ev);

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

                      <div className="flex items-start justify-between gap-2 text-xs text-[#526068]">
                        <div className="flex items-start gap-1.5 min-w-0">
                          <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#C94626]" />
                          <span className="line-clamp-1">
                            {formatEventLocationLabel(ev)}
                          </span>
                        </div>
                        {distanceM !== undefined && (
                          <span className="font-mono tabular-nums text-[11px] font-semibold text-[#C94626] shrink-0">
                            {formatDistance(distanceM)}
                          </span>
                        )}
                      </div>

                      {externalMapUrl && (
                        <div>
                          <a
                            href={externalMapUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#C94626] hover:text-[#B23B1E] transition-colors"
                          >
                            <ExternalLink className="w-3 h-3" />
                            Open Map
                          </a>
                        </div>
                      )}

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

      {selectedEvent && (() => {
        const selectedMapUrl = getEventMapUrl(selectedEvent);
        const selectedDistanceM = distancesByEventId.get(selectedEvent.id);
        const selectedHasCoords = hasValidCoords(selectedEvent);

        return (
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
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2 text-sm text-[#0E1C21] font-medium min-w-0">
                      <MapPin className="w-4 h-4 text-[#C94626] shrink-0 mt-0.5" />
                      <div>
                        <div>{formatEventLocationLabel(selectedEvent)}</div>
                        {selectedDistanceM !== undefined && (
                          <div className="text-xs font-mono tabular-nums text-[#64747C] font-normal mt-0.5">
                            {formatDistance(selectedDistanceM)} away from you
                          </div>
                        )}
                      </div>
                    </div>

                    {selectedMapUrl && (
                      <a
                        href={selectedMapUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[36px] px-3.5 rounded-full bg-[#FDF1EE] border border-[#F3CBC1] hover:bg-[#F9E1DB] text-[#B23B1E] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Open Map
                      </a>
                    )}
                  </div>

                  {MAPS_KEY_PRESENT && selectedHasCoords && (
                    <div className="w-full h-40 rounded-2xl overflow-hidden border border-[#E4E8EB] bg-[#F4F6F7]">
                      <GoogleMap
                        key={selectedEvent.id}
                        defaultCenter={{
                          lat: selectedEvent.lat,
                          lng: selectedEvent.lng,
                        }}
                        defaultZoom={15}
                        mapId="DEMO_MAP_ID"
                        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                        gestureHandling="cooperative"
                        disableDefaultUI
                        zoomControl
                        className="w-full h-full"
                      >
                        <AdvancedMarker
                          position={{
                            lat: selectedEvent.lat,
                            lng: selectedEvent.lng,
                          }}
                        >
                          <Pin
                            background="#C94626"
                            borderColor="#FFFFFF"
                            glyphColor="#FFFFFF"
                          />
                        </AdvancedMarker>
                      </GoogleMap>
                    </div>
                  )}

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
        );
      })()}

      <CreateEventModal
        isOpen={isCreateOpen}
        defaultCategory={defaultModalCategory}
        defaultCity={activeCityTrimmed}
        initialCenter={userLocation}
        myProfile={myProfile}
        onClose={() => setIsCreateOpen(false)}
        onEventCreated={(eventId, cat, createdCity) => {
          setCategoryFilter(cat);
          if (
            activeCityTrimmed &&
            normalizeCityKey(activeCityTrimmed) !== normalizeCityKey(createdCity)
          ) {
            setCityFilter(createdCity);
          }
          setSelectedEventId(eventId);
        }}
      />
    </div>
  );
};
