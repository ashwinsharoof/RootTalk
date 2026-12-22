import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useMap,
  type MapMouseEvent,
} from '@vis.gl/react-google-maps';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import {
  CalendarPlus,
  Check,
  Crosshair,
  ExternalLink,
  Link2,
  Loader2,
  MapPin,
  Search,
  UserPlus,
  X,
} from 'lucide-react';
import { db } from '../firebase';
import { addContactToEvent, createLocalEvent } from '../services/eventService';
import {
  buildGoogleMapsExternalUrl,
  formatCoords,
} from '../services/locationService';
import type { Contact, EventCategory, UserProfile } from '../types/chat';
import { getFreshHighAccuracyPosition } from '../utils/geo';
import type { ShareableContent } from '../utils/shareCard';
import {
  EVENT_CATEGORIES,
  EVENT_CITY_MAX_LEN,
  EVENT_LOCATION_MAX_LEN,
  EVENT_MAP_URL_MAX_LEN,
  EVENT_MAX_PLAYERS,
  EVENT_MIN_PLAYERS,
  EVENT_NOTE_MAX_LEN,
  EVENT_TITLE_MAX_LEN,
  formatEventSchedule,
  getEventCategoryLabel,
  getTodayIsoDate,
  isSafeHttpUrl,
} from '../utils/social';
import {
  VenueAddressAutocomplete,
  type ResolvedVenuePlace,
} from './VenueAddressAutocomplete';

const MAPS_KEY_PRESENT = Boolean(
  (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim(),
);

const DEFAULT_MAP_CENTER = { lat: 13.0827, lng: 80.2707 };

const MapPanHelper: React.FC<{
  target: { lat: number; lng: number; zoom?: number; seq: number } | null;
}> = ({ target }) => {
  const map = useMap();
  const lat = target?.lat;
  const lng = target?.lng;
  const zoom = target?.zoom;
  const seq = target?.seq;
  useEffect(() => {
    if (!map || lat === undefined || lng === undefined || seq === undefined) {
      return;
    }
    map.panTo({ lat, lng });
    map.setZoom(zoom ?? 15);
  }, [map, lat, lng, zoom, seq]);
  return null;
};

interface CreateEventModalProps {
  isOpen: boolean;
  defaultCategory: EventCategory;
  defaultCity?: string;
  initialCenter?: { lat: number; lng: number } | null;
  myProfile: UserProfile;
  onClose: () => void;
  onEventCreated: (
    eventId: string,
    category: EventCategory,
    city: string,
    shareItem: ShareableContent,
  ) => void;
}

export const CreateEventModal: React.FC<CreateEventModalProps> = ({
  isOpen,
  defaultCategory,
  defaultCity,
  initialCenter,
  myProfile,
  onClose,
  onEventCreated,
}) => {
  const [category, setCategory] = useState<EventCategory>(defaultCategory);
  const [title, setTitle] = useState<string>('');
  const [city, setCity] = useState<string>('');
  const [location, setLocation] = useState<string>('');
  const [mapUrl, setMapUrl] = useState<string>('');
  const [pinCoords, setPinCoords] = useState<{ lat: number; lng: number } | null>(
    null,
  );
  const [panTarget, setPanTarget] = useState<{
    lat: number;
    lng: number;
    zoom?: number;
    seq: number;
  } | null>(null);
  const [userBiasCoords, setUserBiasCoords] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [locating, setLocating] = useState<boolean>(false);
  const [eventDate, setEventDate] = useState<string>(getTodayIsoDate());
  const [eventTime, setEventTime] = useState<string>('18:30');
  const [maxPlayers, setMaxPlayers] = useState<number>(4);
  const [note, setNote] = useState<string>('');
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [contactsLoading, setContactsLoading] = useState<boolean>(false);
  const [contactSearch, setContactSearch] = useState<string>('');
  const [selectedContactUids, setSelectedContactUids] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  useEffect(() => {
    if (isOpen) {
      setCategory(defaultCategory);
      setEventDate(getTodayIsoDate());
      setErrorMsg('');
      setContactSearch('');
      setSelectedContactUids([]);
      if (defaultCity && !city) {
        setCity(defaultCity);
      }
      let active = true;
      setContactsLoading(true);
      if (initialCenter) {
        setUserBiasCoords(initialCenter);
        setPanTarget((prev) => ({
          lat: initialCenter.lat,
          lng: initialCenter.lng,
          zoom: 14,
          seq: (prev?.seq ?? 0) + 1,
        }));
      } else if (typeof navigator !== 'undefined' && navigator.geolocation) {
        // Silently bias venue suggestions near the user without blocking UI
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            if (!active) return;
            const next = {
              lat: Number(pos.coords.latitude.toFixed(5)),
              lng: Number(pos.coords.longitude.toFixed(5)),
            };
            setUserBiasCoords(next);
            setPanTarget((prev) =>
              prev
                ? prev
                : { lat: next.lat, lng: next.lng, zoom: 13, seq: 1 },
            );
          },
          () => {
            // Ignore passive geolocation denial; user can tap Pin My GPS anytime
          },
          { enableHighAccuracy: false, timeout: 6000, maximumAge: 120000 },
        );
      }
      getDocs(
        query(
          collection(db, 'users', myProfile.uid, 'contacts'),
          orderBy('nickname', 'asc'),
          limit(100),
        ),
      )
        .then((snap) => {
          if (!active) return;
          setContacts(
            snap.docs
              .map((d) => d.data() as Contact)
              .filter((c) => c.contactUid && c.contactUid !== myProfile.uid),
          );
        })
        .catch(() => {
          if (active) setContacts([]);
        })
        .finally(() => {
          if (active) setContactsLoading(false);
        });
      return () => {
        active = false;
      };
    }
    return undefined;
    // Only sync defaults when opening the modal
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, defaultCategory, defaultCity, myProfile.uid]);

  const maxInviteCount = Math.max(0, maxPlayers - 1);

  useEffect(() => {
    setSelectedContactUids((prev) =>
      prev.length > maxInviteCount ? prev.slice(0, maxInviteCount) : prev,
    );
  }, [maxInviteCount]);

  const filteredContacts = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        c.nickname.toLowerCase().includes(q) ||
        (c.uniqueId ?? '').toLowerCase().includes(q),
    );
  }, [contacts, contactSearch]);

  const toggleContact = (contactUid: string) => {
    setSelectedContactUids((prev) => {
      if (prev.includes(contactUid)) {
        return prev.filter((id) => id !== contactUid);
      }
      if (prev.length >= maxInviteCount) {
        return prev;
      }
      return [...prev, contactUid];
    });
  };

  const applyPin = useCallback(
    (
      lat: number,
      lng: number,
      shouldPan = false,
      customMapUrl?: string,
      zoom = 15,
    ) => {
      const roundedLat = Number(lat.toFixed(6));
      const roundedLng = Number(lng.toFixed(6));
      setPinCoords({ lat: roundedLat, lng: roundedLng });
      setMapUrl(
        customMapUrl && isSafeHttpUrl(customMapUrl)
          ? customMapUrl
          : buildGoogleMapsExternalUrl(roundedLat, roundedLng),
      );
      setErrorMsg('');
      if (shouldPan) {
        setPanTarget((prev) => ({
          lat: roundedLat,
          lng: roundedLng,
          zoom,
          seq: (prev?.seq ?? 0) + 1,
        }));
      }
    },
    [],
  );

  const handleVenuePlaceSelected = useCallback(
    (place: ResolvedVenuePlace) => {
      let label = place.name || place.address;
      if (
        place.name &&
        place.address &&
        !place.address.toLowerCase().includes(place.name.toLowerCase())
      ) {
        label = `${place.name}, ${place.address}`;
      }
      setLocation(label.slice(0, EVENT_LOCATION_MAX_LEN));
      if (place.city) {
        setCity(place.city.slice(0, EVENT_CITY_MAX_LEN));
      }
      applyPin(place.lat, place.lng, true, place.mapUrl, 16);
    },
    [applyPin],
  );

  const handleMapClick = useCallback(
    (e: MapMouseEvent) => {
      const latLng = e.detail.latLng;
      if (!latLng) return;
      applyPin(latLng.lat, latLng.lng, false);
    },
    [applyPin],
  );

  const handleUseMyGps = async () => {
    setErrorMsg('');
    setLocating(true);
    try {
      const pos = await getFreshHighAccuracyPosition(
        'Location permission denied. Enable GPS access to pin your event location.',
      );
      setUserBiasCoords({ lat: pos.lat, lng: pos.lng });
      applyPin(pos.lat, pos.lng, true, undefined, 16);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to fetch your GPS location.',
      );
    } finally {
      setLocating(false);
    }
  };

  const biasCenter = pinCoords ?? userBiasCoords ?? initialCenter ?? null;

  if (!isOpen) return null;

  const trimmedMapUrl = mapUrl.trim();
  const previewUrl =
    trimmedMapUrl && /^https?:\/\//i.test(trimmedMapUrl)
      ? trimmedMapUrl
      : trimmedMapUrl
        ? `https://${trimmedMapUrl}`
        : '';
  const hasValidPreviewUrl = isSafeHttpUrl(previewUrl);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const cleanCity = city.trim().replace(/\s+/g, ' ');
    if (!title.trim()) {
      setErrorMsg('Add a short title for your event.');
      return;
    }
    if (!cleanCity) {
      setErrorMsg('Enter the city or area (e.g. Chennai).');
      return;
    }
    if (!location.trim()) {
      setErrorMsg('Enter the venue or street address.');
      return;
    }
    if (!trimmedMapUrl && !pinCoords) {
      setErrorMsg('Pin the event on the map or paste a Google Maps URL.');
      return;
    }

    setSubmitting(true);
    try {
      const eventTitle = title.trim();
      const eventLoc = location.trim();
      const eventNote = note.trim();
      const clampedMax = Math.min(
        EVENT_MAX_PLAYERS,
        Math.max(EVENT_MIN_PLAYERS, Math.round(maxPlayers)),
      );
      const eventId = await createLocalEvent(myProfile, {
        title: eventTitle,
        category,
        note: eventNote,
        location: eventLoc,
        city: cleanCity,
        mapUrl: trimmedMapUrl || undefined,
        lat: pinCoords?.lat,
        lng: pinCoords?.lng,
        eventDate,
        eventTime,
        maxPlayers: clampedMax,
      });

      const invitedContacts = contacts.filter((c) =>
        selectedContactUids.includes(c.contactUid),
      );
      let addedCount = 0;
      for (const c of invitedContacts) {
        try {
          await addContactToEvent(eventId, {
            uid: c.contactUid,
            displayName: c.nickname,
            uniqueId: c.uniqueId,
          });
          addedCount += 1;
        } catch {
          // Best-effort per contact so created event isn't lost
        }
      }

      const totalJoined = 1 + addedCount;
      const spotsLeft = Math.max(0, clampedMax - totalJoined);
      const fullLoc =
        cleanCity && !eventLoc.toLowerCase().includes(cleanCity.toLowerCase())
          ? `${eventLoc}, ${cleanCity}`
          : eventLoc;
      const shareItem: ShareableContent = {
        kind: 'event',
        id: eventId,
        title: eventTitle,
        categoryLabel: getEventCategoryLabel(category),
        schedule: formatEventSchedule(eventDate, eventTime),
        location: fullLoc,
        city: cleanCity,
        note: eventNote || undefined,
        mapUrl:
          trimmedMapUrl ||
          (pinCoords
            ? buildGoogleMapsExternalUrl(pinCoords.lat, pinCoords.lng)
            : undefined),
        lat: pinCoords?.lat,
        lng: pinCoords?.lng,
        spotsText: `${totalJoined}/${clampedMax} joined${spotsLeft > 0 ? ` · ${spotsLeft} left` : ' · Full'}`,
        hostName: myProfile.displayName,
      };

      setTitle('');
      setCity('');
      setLocation('');
      setMapUrl('');
      setPinCoords(null);
      setNote('');
      setSelectedContactUids([]);
      setContactSearch('');
      setMaxPlayers(4);
      onEventCreated(eventId, category, cleanCity, shareItem);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not create event.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-event-title"
    >
      <div className="w-full sm:max-w-lg max-h-[92dvh] rounded-t-3xl sm:rounded-3xl bg-white border border-[#E4E8EB] shadow-2xl flex flex-col overflow-hidden">
        <div className="w-10 h-1 rounded-full bg-[#E4E8EB] mx-auto mt-3 sm:hidden shrink-0" />

        <div className="px-6 py-4 border-b border-[#E4E8EB] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-2xl bg-[#0B1A1F] flex items-center justify-center text-[#EC6A4A]">
              <CalendarPlus className="w-4 h-4" />
            </span>
            <h2
              id="create-event-title"
              className="font-display text-lg font-bold text-[#0E1C21]"
            >
              Host an event
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-[#64747C] hover:text-[#0E1C21] hover:bg-[#F4F6F7] cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex-1 overflow-y-auto p-6 space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="ev-category" className="block text-xs font-semibold text-[#526068]">
                Category
              </label>
              <select
                id="ev-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as EventCategory)}
                className="w-full min-h-[46px] px-3.5 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] transition-colors"
              >
                {EVENT_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value} className="bg-white text-[#0E1C21]">
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="ev-max" className="block text-xs font-semibold text-[#526068]">
                Max guests / spots
              </label>
              <input
                id="ev-max"
                type="number"
                min={EVENT_MIN_PLAYERS}
                max={EVENT_MAX_PLAYERS}
                value={maxPlayers}
                onChange={(e) => setMaxPlayers(Number(e.target.value) || 2)}
                className="w-full min-h-[46px] px-4 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none font-mono tabular-nums text-sm text-[#0E1C21] transition-colors"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="ev-title" className="block text-xs font-semibold text-[#526068]">
              Title *
            </label>
            <input
              id="ev-title"
              type="text"
              maxLength={EVENT_TITLE_MAX_LEN}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Weekend Trip to Ooty or Karthik's Marriage"
              autoFocus
              className="w-full min-h-[46px] px-4 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-[15px] text-[#0E1C21] placeholder:text-[#64747C] transition-colors"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="ev-location" className="block text-xs font-semibold text-[#526068]">
                Venue / Address *
              </label>
              {biasCenter && (
                <span className="text-[10px] font-medium text-[#64747C] inline-flex items-center gap-1">
                  <MapPin className="w-3 h-3 text-[#C94626]" />
                  Searching near you
                </span>
              )}
            </div>
            {MAPS_KEY_PRESENT ? (
              <VenueAddressAutocomplete
                id="ev-location"
                value={location}
                onChange={setLocation}
                biasCenter={biasCenter}
                maxLength={EVENT_LOCATION_MAX_LEN}
                placeholder="Search venue, hotel, hall, stadium, or city..."
                onSelectPlace={handleVenuePlaceSelected}
              />
            ) : (
              <input
                id="ev-location"
                type="text"
                maxLength={EVENT_LOCATION_MAX_LEN}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g. PlayArena Court 3, Adyar"
                className="w-full min-h-[46px] px-4 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] placeholder:text-[#64747C] transition-colors"
              />
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="ev-city" className="block text-xs font-semibold text-[#526068]">
              City / Location *
            </label>
            <input
              id="ev-city"
              type="text"
              maxLength={EVENT_CITY_MAX_LEN}
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Auto-filled when you pick a venue (e.g. Chennai)"
              className="w-full min-h-[46px] px-4 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] placeholder:text-[#64747C] transition-colors"
            />
          </div>

          <div className="space-y-2 rounded-2xl bg-[#F4F6F7] border border-[#E4E8EB] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0E1C21]">
                <MapPin className="w-3.5 h-3.5 text-[#C94626]" />
                <span>Pin event on map</span>
              </div>

              <div className="flex items-center gap-1.5">
                {pinCoords && (
                  <button
                    type="button"
                    onClick={() => setPinCoords(null)}
                    className="min-h-[32px] px-2.5 rounded-full text-[11px] font-semibold text-[#526068] hover:text-[#0E1C21] hover:bg-white cursor-pointer transition-colors"
                  >
                    Clear pin
                  </button>
                )}
                <button
                  type="button"
                  disabled={locating}
                  onClick={() => void handleUseMyGps()}
                  className="min-h-[32px] px-3 rounded-full bg-white border border-[#E4E8EB] hover:border-[#C94626]/50 text-[#0E1C21] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60"
                >
                  {locating ? (
                    <Loader2 className="w-3 h-3 animate-spin text-[#C94626]" />
                  ) : (
                    <Crosshair className="w-3 h-3 text-[#C94626]" />
                  )}
                  Pin My GPS
                </button>
              </div>
            </div>

            {MAPS_KEY_PRESENT ? (
              <div className="w-full h-44 rounded-xl overflow-hidden border border-[#E4E8EB] bg-white">
                <GoogleMap
                  defaultCenter={pinCoords ?? initialCenter ?? DEFAULT_MAP_CENTER}
                  defaultZoom={pinCoords ? 15 : 12}
                  mapId="DEMO_MAP_ID"
                  internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                  gestureHandling="greedy"
                  disableDefaultUI
                  zoomControl
                  onClick={handleMapClick}
                  className="w-full h-full"
                >
                  <MapPanHelper target={panTarget} />
                  {pinCoords && (
                    <AdvancedMarker position={pinCoords}>
                      <Pin
                        background="#C94626"
                        borderColor="#FFFFFF"
                        glyphColor="#FFFFFF"
                      />
                    </AdvancedMarker>
                  )}
                </GoogleMap>
              </div>
            ) : (
              <p className="text-[11px] text-[#64747C] py-2">
                Use &ldquo;Pin My GPS&rdquo; or paste your Google Maps link below.
              </p>
            )}

            <p className="text-[11px] text-[#64747C] flex items-center justify-between gap-2">
              <span>
                {pinCoords
                  ? `Pinned: ${formatCoords(pinCoords.lat, pinCoords.lng)}`
                  : 'Tap the map or search a venue so people nearby can see distance and join.'}
              </span>
            </p>

            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="ev-map-url"
                  className="text-xs font-semibold text-[#526068] inline-flex items-center gap-1"
                >
                  <Link2 className="w-3.5 h-3.5 text-[#C94626]" />
                  Map URL *
                </label>
                {hasValidPreviewUrl && (
                  <a
                    href={previewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[11px] font-semibold text-[#C94626] hover:text-[#B23B1E] inline-flex items-center gap-1"
                  >
                    Open link
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
              <input
                id="ev-map-url"
                type="url"
                inputMode="url"
                maxLength={EVENT_MAP_URL_MAX_LEN}
                value={mapUrl}
                onChange={(e) => setMapUrl(e.target.value)}
                placeholder="https://maps.google.com/?q=..."
                className="w-full min-h-[42px] px-3.5 rounded-xl bg-white border border-[#E4E8EB] focus:border-[#C94626] focus:outline-none text-xs text-[#0E1C21] placeholder:text-[#64747C] transition-colors"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="ev-date" className="block text-xs font-semibold text-[#526068]">
                Date
              </label>
              <input
                id="ev-date"
                type="date"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                className="w-full min-h-[46px] px-3.5 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none font-mono tabular-nums text-sm text-[#0E1C21] transition-colors"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="ev-time" className="block text-xs font-semibold text-[#526068]">
                Start time
              </label>
              <input
                id="ev-time"
                type="time"
                value={eventTime}
                onChange={(e) => setEventTime(e.target.value)}
                className="w-full min-h-[46px] px-3.5 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none font-mono tabular-nums text-sm text-[#0E1C21] transition-colors"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="ev-note" className="block text-xs font-semibold text-[#526068]">
              Details / note for guests (optional)
            </label>
            <textarea
              id="ev-note"
              rows={2}
              maxLength={EVENT_NOTE_MAX_LEN}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Share itinerary, dress code, meeting point, or what to bring (trips, weddings, meetups, games)..."
              className="w-full px-4 py-3 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] placeholder:text-[#64747C] resize-none transition-colors"
            />
          </div>

          <div className="space-y-2 rounded-2xl bg-[#F4F6F7] border border-[#E4E8EB] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0E1C21]">
                <UserPlus className="w-3.5 h-3.5 text-[#C94626]" />
                <span>Add RootTalk contacts (optional)</span>
              </div>
              <span className="font-mono tabular-nums text-[11px] text-[#64747C]">
                {selectedContactUids.length}/{maxInviteCount}
              </span>
            </div>

            {contactsLoading ? (
              <div className="flex items-center gap-2 text-xs text-[#64747C] py-1">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C94626]" />
                <span>Loading contacts...</span>
              </div>
            ) : contacts.length === 0 ? (
              <p className="text-[11px] text-[#64747C]">
                No saved RootTalk contacts yet. You can still share this event to chats or Status after publishing.
              </p>
            ) : (
              <div className="space-y-2">
                {contacts.length > 5 && (
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#64747C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={contactSearch}
                      onChange={(e) => setContactSearch(e.target.value)}
                      placeholder="Filter contacts..."
                      className="w-full min-h-[36px] pl-8 pr-3 rounded-xl bg-white border border-[#E4E8EB] focus:border-[#C94626] focus:outline-none text-xs text-[#0E1C21]"
                    />
                  </div>
                )}
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                  {filteredContacts.map((c) => {
                    const active = selectedContactUids.includes(c.contactUid);
                    const disabled = !active && selectedContactUids.length >= maxInviteCount;
                    return (
                      <button
                        key={c.contactUid}
                        type="button"
                        disabled={disabled}
                        onClick={() => toggleContact(c.contactUid)}
                        className={`min-h-[32px] px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-40 ${
                          active
                            ? 'bg-[#0B1A1F] text-white'
                            : 'bg-white border border-[#E4E8EB] text-[#0E1C21] hover:border-[#C94626]/50'
                        }`}
                      >
                        {active && <Check className="w-3 h-3 text-[#EC6A4A]" />}
                        <span>{c.nickname}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {errorMsg && (
            <p
              role="alert"
              className="text-sm text-[#B23B1E] bg-[#FDF1EE] border border-[#F3CBC1] rounded-2xl px-3.5 py-2.5"
            >
              {errorMsg}
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-5 rounded-full border border-[#E4E8EB] text-sm font-semibold text-[#526068] hover:text-[#0E1C21] hover:bg-[#F4F6F7] cursor-pointer transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] px-6 rounded-full bg-[#C94626] hover:bg-[#B23B1E] disabled:opacity-50 text-white font-semibold text-sm cursor-pointer transition-colors"
            >
              {submitting ? 'Posting...' : 'Publish Event'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
