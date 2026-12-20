import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Bell,
  Camera,
  Check,
  Crosshair,
  ExternalLink,
  List,
  Loader2,
  Map as MapIcon,
  MapPin,
  Plus,
  Search,
  ShieldCheck,
  Star,
  Store,
  X,
} from 'lucide-react';
import { observeLocalBusinesses } from '../services/businessService';
import {
  subscribeToChannelById,
  unsubscribeFromChannelById,
} from '../services/communityService';
import { buildGoogleMapsExternalUrl } from '../services/locationService';
import type {
  BusinessCategory,
  DirectChatPeer,
  LocalBusiness,
  UserProfile,
} from '../types/chat';
import {
  calculateDistanceMeters,
  computeAverageRating,
  DEFAULT_LOCAL_RANGE_KM,
  formatDistance,
  getFreshHighAccuracyPosition,
  LOCAL_RANGE_OPTIONS_KM,
  type GeoPoint,
} from '../utils/geo';
import {
  BUSINESS_CATEGORIES,
  getBusinessCategoryDisplayLabel,
  getBusinessCategoryLabel,
} from '../utils/social';
import { BusinessDetailDrawer } from './BusinessDetailDrawer';
import { CreateBusinessModal } from './CreateBusinessModal';

const MAPS_KEY_PRESENT = Boolean(
  (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim(),
);

const DEFAULT_FALLBACK_CENTER: GeoPoint = { lat: 12.9716, lng: 77.5946 };

interface EphemeralPlaceResult {
  placeId: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  rating?: number;
  ratingCount?: number;
  mapsUrl: string;
}

function getZoomForRangeKm(rangeKm: number | null): number {
  if (rangeKm === null) return 11;
  if (rangeKm <= 1) return 15;
  if (rangeKm <= 2) return 14;
  if (rangeKm <= 5) return 13;
  if (rangeKm <= 10) return 12;
  return 10;
}

const RangeOverlayController: React.FC<{
  center: GeoPoint | null;
  rangeKm: number | null;
  panSeq: number;
  focusTarget: { lat: number; lng: number; seq: number } | null;
}> = ({ center, rangeKm, panSeq, focusTarget }) => {
  const map = useMap();
  const circleRef = useRef<google.maps.Circle | null>(null);

  const centerLat = center?.lat;
  const centerLng = center?.lng;

  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps?.Circle) {
      return;
    }

    if (centerLat === undefined || centerLng === undefined || rangeKm === null) {
      if (circleRef.current) {
        circleRef.current.setMap(null);
        circleRef.current = null;
      }
      return;
    }

    if (!circleRef.current) {
      circleRef.current = new google.maps.Circle({
        map,
        center: { lat: centerLat, lng: centerLng },
        radius: rangeKm * 1000,
        strokeColor: '#C94626',
        strokeOpacity: 0.75,
        strokeWeight: 2,
        fillColor: '#C94626',
        fillOpacity: 0.08,
        clickable: false,
      });
    } else {
      circleRef.current.setMap(map);
      circleRef.current.setCenter({ lat: centerLat, lng: centerLng });
      circleRef.current.setRadius(rangeKm * 1000);
    }

    return () => {
      if (circleRef.current) {
        circleRef.current.setMap(null);
        circleRef.current = null;
      }
    };
  }, [map, centerLat, centerLng, rangeKm]);

  useEffect(() => {
    if (!map || centerLat === undefined || centerLng === undefined) return;
    map.panTo({ lat: centerLat, lng: centerLng });
    map.setZoom(getZoomForRangeKm(rangeKm));
  }, [map, centerLat, centerLng, rangeKm, panSeq]);

  const focusLat = focusTarget?.lat;
  const focusLng = focusTarget?.lng;
  const focusSeq = focusTarget?.seq;
  useEffect(() => {
    if (!map || focusLat === undefined || focusLng === undefined || !focusSeq) {
      return;
    }
    map.panTo({ lat: focusLat, lng: focusLng });
    if ((map.getZoom() ?? 12) < 14) {
      map.setZoom(14);
    }
  }, [map, focusLat, focusLng, focusSeq]);

  return null;
};

interface LocalBusinessWorkspaceProps {
  myProfile: UserProfile;
  createSignal?: number;
  onStartDirectChat?: (peer: DirectChatPeer) => void;
  headerSwitcher?: React.ReactNode;
  subscribedChannelIds?: Set<string>;
  onOpenChannel?: (channelId: string) => void;
}

export const LocalBusinessWorkspace: React.FC<LocalBusinessWorkspaceProps> = ({
  myProfile,
  createSignal,
  onStartDirectChat,
  headerSwitcher,
  subscribedChannelIds,
  onOpenChannel,
}) => {
  const placesLib = useMapsLibrary('places');

  const [subscribeBusyId, setSubscribeBusyId] = useState<string | null>(null);
  const [businesses, setBusinesses] = useState<LocalBusiness[]>([]);
  const [businessesLoaded, setBusinessesLoaded] = useState<boolean>(false);
  const [userLocation, setUserLocation] = useState<GeoPoint | null>(null);
  const [locating, setLocating] = useState<boolean>(false);
  const [locationNotice, setLocationNotice] = useState<string>('');
  const [rangeKm, setRangeKm] = useState<number | null>(DEFAULT_LOCAL_RANGE_KM);
  const [categoryFilter, setCategoryFilter] = useState<
    BusinessCategory | 'all'
  >('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [selectedBusinessId, setSelectedBusinessId] = useState<string | null>(
    null,
  );
  const [drawerBusinessId, setDrawerBusinessId] = useState<string | null>(null);
  const [selectedPlace, setSelectedPlace] =
    useState<EphemeralPlaceResult | null>(null);
  const [placesResults, setPlacesResults] = useState<EphemeralPlaceResult[]>(
    [],
  );
  const [placesSearching, setPlacesSearching] = useState<boolean>(false);
  const [placesError, setPlacesError] = useState<string>('');
  const [mobileView, setMobileView] = useState<'list' | 'map'>('map');
  const [isCreateOpen, setIsCreateOpen] = useState<boolean>(false);
  const [panSeq, setPanSeq] = useState<number>(0);
  const [focusTarget, setFocusTarget] = useState<{
    lat: number;
    lng: number;
    seq: number;
  } | null>(null);

  useEffect(() => {
    if (createSignal && createSignal > 0) {
      setIsCreateOpen(true);
    }
  }, [createSignal]);

  useEffect(() => {
    return observeLocalBusinesses((list) => {
      setBusinesses(list);
      setBusinessesLoaded(true);
    });
  }, []);

  const requestUserLocation = useCallback(async () => {
    setLocating(true);
    setLocationNotice('');
    try {
      const pos = await getFreshHighAccuracyPosition();
      setUserLocation({ lat: pos.lat, lng: pos.lng });
      setPanSeq((n) => n + 1);
    } catch (err) {
      setLocationNotice(
        err instanceof Error
          ? err.message
          : 'Enable GPS to filter nearby businesses within your range.',
      );
      setUserLocation((prev) => prev ?? DEFAULT_FALLBACK_CENTER);
    } finally {
      setLocating(false);
    }
  }, []);

  useEffect(() => {
    void requestUserLocation();
  }, [requestUserLocation]);

  const handleToggleSubscribe = useCallback(
    async (business: LocalBusiness, e?: React.MouseEvent) => {
      e?.stopPropagation();
      if (!business.channelId || business.ownerUid === myProfile.uid) return;
      if (subscribeBusyId) return;
      setSubscribeBusyId(business.id);
      try {
        if (subscribedChannelIds?.has(business.channelId)) {
          await unsubscribeFromChannelById(
            business.channelId,
            business.ownerUid,
            myProfile.uid,
          );
        } else {
          await subscribeToChannelById(business.channelId, myProfile);
        }
      } catch (err) {
        setLocationNotice(
          err instanceof Error
            ? err.message
            : 'Could not update channel subscription.',
        );
      } finally {
        setSubscribeBusyId(null);
      }
    },
    [myProfile, subscribedChannelIds, subscribeBusyId],
  );

  const activeCenter = userLocation ?? DEFAULT_FALLBACK_CENTER;

  const businessesWithDistance = useMemo(() => {
    return businesses.map((biz) => ({
      business: biz,
      distanceMeters: userLocation
        ? calculateDistanceMeters(userLocation, { lat: biz.lat, lng: biz.lng })
        : null,
    }));
  }, [businesses, userLocation]);

  const filteredBusinesses = useMemo(() => {
    const terms = searchQuery.toLowerCase().split(/\s+/).filter(Boolean);
    return businessesWithDistance
      .filter(({ business, distanceMeters }) => {
        if (categoryFilter !== 'all' && business.category !== categoryFilter) {
          return false;
        }
        if (
          rangeKm !== null &&
          distanceMeters !== null &&
          distanceMeters > rangeKm * 1000
        ) {
          return false;
        }
        if (terms.length === 0) return true;
        const haystack = [
          business.name,
          business.description,
          business.address,
          business.category,
          business.customCategory ?? '',
          getBusinessCategoryDisplayLabel(
            business.category,
            business.customCategory,
          ),
          ...business.keywords,
        ]
          .join(' ')
          .toLowerCase();
        return terms.every((t) => haystack.includes(t));
      })
      .sort((a, b) => {
        const da = a.distanceMeters ?? Number.MAX_SAFE_INTEGER;
        const db = b.distanceMeters ?? Number.MAX_SAFE_INTEGER;
        return da - db;
      });
  }, [businessesWithDistance, categoryFilter, rangeKm, searchQuery]);

  const filteredPlaces = useMemo(() => {
    if (rangeKm === null || !userLocation) return placesResults;
    return placesResults.filter(
      (p) =>
        calculateDistanceMeters(userLocation, { lat: p.lat, lng: p.lng }) <=
        rangeKm * 1000,
    );
  }, [placesResults, rangeKm, userLocation]);

  const selectedBusinessEntry = useMemo(
    () =>
      businessesWithDistance.find(
        (item) => item.business.id === selectedBusinessId,
      ) ?? null,
    [businessesWithDistance, selectedBusinessId],
  );

  const drawerBusinessEntry = useMemo(
    () =>
      businessesWithDistance.find(
        (item) => item.business.id === drawerBusinessId,
      ) ?? null,
    [businessesWithDistance, drawerBusinessId],
  );

  const handleSearchGooglePlaces = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!placesLib || !MAPS_KEY_PRESENT) {
      setPlacesError(
        'Google Places search is not ready yet. You can still browse or add RootTalk businesses.',
      );
      return;
    }

    const queryLabel =
      searchQuery.trim() ||
      (categoryFilter !== 'all'
        ? getBusinessCategoryLabel(categoryFilter)
        : 'salon');

    setPlacesSearching(true);
    setPlacesError('');
    setSelectedPlace(null);
    setSelectedBusinessId(null);

    try {
      const radiusMeters = Math.min(50000, (rangeKm ?? 10) * 1000);
      const request: google.maps.places.SearchByTextRequest = {
        textQuery: queryLabel,
        fields: [
          'id',
          'displayName',
          'formattedAddress',
          'location',
          'rating',
          'userRatingCount',
          'googleMapsURI',
        ],
        locationBias: {
          center: activeCenter,
          radius: radiusMeters,
        },
        maxResultCount: 12,
      };
      const response = await placesLib.Place.searchByText(request);
      const found: EphemeralPlaceResult[] = [];
      for (const place of response.places ?? []) {
        const loc = place.location;
        if (!loc) continue;
        const lat = loc.lat();
        const lng = loc.lng();
        found.push({
          placeId: place.id,
          name: place.displayName || 'Local place',
          address: place.formattedAddress || '',
          lat,
          lng,
          rating: typeof place.rating === 'number' ? place.rating : undefined,
          ratingCount:
            typeof place.userRatingCount === 'number'
              ? place.userRatingCount
              : undefined,
          mapsUrl: place.googleMapsURI || buildGoogleMapsExternalUrl(lat, lng),
        });
      }
      setPlacesResults(found);
      if (found.length === 0) {
        setPlacesError(
          `No nearby places found for "${queryLabel}" within ${rangeKm ?? 10} km.`,
        );
      } else {
        setMobileView('map');
      }
    } catch {
      setPlacesError(
        'Nearby Google Places lookup is unavailable on this key right now. Add or browse RootTalk businesses directly on the map.',
      );
    } finally {
      setPlacesSearching(false);
    }
  };

  const focusOnCoords = (lat: number, lng: number) => {
    setFocusTarget((prev) => ({ lat, lng, seq: (prev?.seq ?? 0) + 1 }));
  };

  const rangeLabel = rangeKm === null ? 'Any distance' : `Within ${rangeKm} km`;
  const totalShownCount = filteredBusinesses.length + filteredPlaces.length;

  return (
    <div className="flex-1 flex flex-col min-h-0 min-w-0 bg-white">
      <div className="shrink-0 bg-white border-b border-[#E4E8EB] px-4 sm:px-5 pt-4 pb-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-3 min-w-0">
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#0E1C21]">
              Local
            </h1>
            {headerSwitcher}
          </div>

          <button
            type="button"
            onClick={() => setIsCreateOpen(true)}
            className="min-h-[38px] px-4 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>Add Business</span>
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSearchGooglePlaces(e)}
          className="flex flex-col sm:flex-row gap-2"
        >
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[#64747C] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search salon, cafe, gym, or street..."
              className="w-full min-h-[42px] pl-10 pr-9 rounded-full bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] placeholder:text-[#64747C] transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-[#64747C] hover:text-[#0E1C21] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {MAPS_KEY_PRESENT && (
              <button
                type="submit"
                disabled={placesSearching}
                className="min-h-[42px] px-4 rounded-full bg-[#0B1A1F] hover:bg-[#173038] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                {placesSearching ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <MapPin className="w-3.5 h-3.5 text-[#EC6A4A]" />
                )}
                <span>Search Maps</span>
              </button>
            )}

            <button
              type="button"
              disabled={locating}
              onClick={() => void requestUserLocation()}
              title="Re-center on my GPS location"
              className="min-h-[42px] px-3.5 rounded-full bg-[#F4F6F7] hover:bg-[#E4E8EB] text-[#0E1C21] text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              {locating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C94626]" />
              ) : (
                <Crosshair className="w-3.5 h-3.5 text-[#C94626]" />
              )}
              <span className="hidden md:inline">My GPS</span>
            </button>
          </div>
        </form>

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={`min-h-[32px] px-3 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                categoryFilter === 'all'
                  ? 'bg-[#0B1A1F] text-white'
                  : 'bg-[#F4F6F7] text-[#526068] hover:text-[#0E1C21]'
              }`}
            >
              All
            </button>
            {BUSINESS_CATEGORIES.map((cat) => (
              <button
                key={cat.value}
                type="button"
                onClick={() => setCategoryFilter(cat.value)}
                className={`min-h-[32px] px-3 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  categoryFilter === cat.value
                    ? 'bg-[#0B1A1F] text-white'
                    : 'bg-[#F4F6F7] text-[#526068] hover:text-[#0E1C21]'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 overflow-x-auto pb-0.5 no-scrollbar shrink-0">
            <span className="text-[11px] font-semibold text-[#64747C] mr-1 whitespace-nowrap">
              Range:
            </span>
            {LOCAL_RANGE_OPTIONS_KM.map((km) => (
              <button
                key={km}
                type="button"
                onClick={() => setRangeKm(km)}
                className={`min-h-[30px] px-2.5 rounded-full font-mono tabular-nums text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  rangeKm === km
                    ? 'bg-[#C94626] text-white'
                    : 'bg-[#F4F6F7] text-[#526068] hover:text-[#0E1C21]'
                }`}
              >
                {km}km
              </button>
            ))}
            <button
              type="button"
              onClick={() => setRangeKm(null)}
              className={`min-h-[30px] px-2.5 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                rangeKm === null
                  ? 'bg-[#C94626] text-white'
                  : 'bg-[#F4F6F7] text-[#526068] hover:text-[#0E1C21]'
              }`}
            >
              All
            </button>
          </div>
        </div>
      </div>

      <div className="flex-1 flex min-h-0 relative">
        <aside
          className={`${
            mobileView === 'list' ? 'flex' : 'hidden lg:flex'
          } w-full lg:w-[412px] xl:w-[448px] shrink-0 bg-white lg:border-r border-[#E4E8EB] flex-col min-h-0`}
        >
          <div className="px-4 sm:px-5 py-2.5 border-b border-[#E4E8EB]/70 flex items-center justify-between gap-2 text-xs text-[#526068] shrink-0 bg-[#F4F6F7]/50">
            <span className="font-semibold text-[#0E1C21] tabular-nums">
              {totalShownCount} place{totalShownCount === 1 ? '' : 's'} ·{' '}
              {rangeLabel}
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] text-[#64747C]">
              <ShieldCheck className="w-3.5 h-3.5 text-[#C94626]" />
              On-site reviews
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-3 sm:p-4 pb-28 lg:pb-4 space-y-2.5">
            {locationNotice && (
              <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                {locationNotice}
              </p>
            )}

            {placesError && (
              <p className="text-xs text-[#526068] bg-[#F4F6F7] border border-[#E4E8EB] rounded-xl px-3 py-2 flex items-start justify-between gap-2">
                <span>{placesError}</span>
                <button
                  type="button"
                  onClick={() => setPlacesError('')}
                  aria-label="Dismiss notice"
                  className="text-[#64747C] hover:text-[#0E1C21] cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </p>
            )}

            {!businessesLoaded ? (
              <div className="py-10 text-center text-xs text-[#64747C]">
                Loading nearby businesses...
              </div>
            ) : filteredBusinesses.length === 0 &&
              filteredPlaces.length === 0 ? (
              <div className="rounded-3xl bg-[#F4F6F7] p-6 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl rt-topo-surface text-[#EC6A4A] flex items-center justify-center mx-auto">
                  <Store className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h2 className="font-display text-base font-bold text-[#0E1C21]">
                    No listed places in {rangeLabel.toLowerCase()}
                  </h2>
                  <p className="text-xs text-[#526068] leading-relaxed">
                    Add a salon, cafe, or shop pinned on the map—or expand your
                    range / search Google Maps nearby.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setIsCreateOpen(true)}
                    className="min-h-[40px] px-4 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Business
                  </button>
                  {rangeKm !== null && rangeKm < 25 && (
                    <button
                      type="button"
                      onClick={() => setRangeKm(null)}
                      className="min-h-[40px] px-4 rounded-full bg-white border border-[#E4E8EB] text-xs font-semibold text-[#0E1C21] cursor-pointer"
                    >
                      Show All
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
                {filteredBusinesses.map(({ business, distanceMeters }) => {
                  const avg = computeAverageRating(
                    business.ratingSum,
                    business.reviewCount,
                  );
                  const isActive =
                    selectedBusinessId === business.id ||
                    hoveredId === business.id;
                  return (
                    <article
                      key={business.id}
                      onMouseEnter={() => setHoveredId(business.id)}
                      onMouseLeave={() => setHoveredId(null)}
                      onClick={() => {
                        setSelectedPlace(null);
                        setSelectedBusinessId(business.id);
                        setDrawerBusinessId(business.id);
                        focusOnCoords(business.lat, business.lng);
                      }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedPlace(null);
                          setSelectedBusinessId(business.id);
                          setDrawerBusinessId(business.id);
                          focusOnCoords(business.lat, business.lng);
                        }
                      }}
                      className={`rounded-2xl border p-3.5 transition-all cursor-pointer space-y-2 ${
                        isActive
                          ? 'bg-[#FDF1EE]/60 border-[#C94626] shadow-sm'
                          : 'bg-white border-[#E4E8EB] hover:border-[#CFD6DA] hover:bg-[#F4F6F7]/50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="min-w-0">
                          <div className="text-[11px] font-semibold text-[#C94626] flex items-center gap-1.5">
                            <span>
                              {getBusinessCategoryDisplayLabel(
                                business.category,
                                business.customCategory,
                              )}
                            </span>
                            {distanceMeters !== null && (
                              <>
                                <span className="text-[#CBD3D8]">·</span>
                                <span className="font-mono tabular-nums text-[#526068]">
                                  {formatDistance(distanceMeters)}
                                </span>
                              </>
                            )}
                          </div>
                          <h3 className="font-display text-sm font-bold text-[#0E1C21] truncate mt-0.5">
                            {business.name}
                          </h3>
                        </div>

                        <div className="shrink-0 text-right">
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-xl bg-[#0B1A1F] text-white font-mono tabular-nums text-xs font-bold">
                            <Star className="w-3 h-3 fill-[#EC6A4A] text-[#EC6A4A]" />
                            {business.reviewCount > 0 ? avg.toFixed(1) : 'New'}
                          </span>
                          <div className="text-[10px] font-mono tabular-nums text-[#64747C] mt-0.5">
                            {business.reviewCount} review
                            {business.reviewCount === 1 ? '' : 's'}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 text-xs text-[#526068]">
                        <MapPin className="w-3.5 h-3.5 text-[#64747C] shrink-0" />
                        <span className="truncate">{business.address}</span>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[11px] text-emerald-700 font-semibold inline-flex items-center gap-1 whitespace-nowrap">
                            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                            On-site review
                          </span>
                          {business.mediaItems && business.mediaItems.length > 0 && (
                            <span className="text-[11px] text-[#64747C] font-mono tabular-nums inline-flex items-center gap-1 whitespace-nowrap">
                              <Camera className="w-3 h-3 shrink-0" />
                              {business.mediaItems.length}
                            </span>
                          )}
                        </div>
                        {business.channelId &&
                        business.ownerUid !== myProfile.uid ? (
                          <button
                            type="button"
                            disabled={subscribeBusyId === business.id}
                            onClick={(e) =>
                              void handleToggleSubscribe(business, e)
                            }
                            className={`min-h-[28px] px-2.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors ${
                              subscribedChannelIds?.has(business.channelId)
                                ? 'bg-white border border-[#E4E8EB] text-[#526068] hover:text-[#B23B1E]'
                                : 'bg-[#C94626] hover:bg-[#B23B1E] text-white'
                            }`}
                          >
                            {subscribedChannelIds?.has(business.channelId) ? (
                              <>
                                <Check className="w-3 h-3 text-[#C94626]" />
                                Subscribed
                              </>
                            ) : (
                              <>
                                <Bell className="w-3 h-3" />
                                Subscribe
                              </>
                            )}
                          </button>
                        ) : (
                          <span className="text-[11px] font-semibold text-[#0E1C21] shrink-0">
                            Details →
                          </span>
                        )}
                      </div>
                    </article>
                  );
                })}

                {filteredPlaces.length > 0 && (
                  <div className="pt-2 space-y-2">
                    <div className="flex items-center justify-between gap-2 px-1">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#64747C]">
                        Nearby on Google Maps
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setPlacesResults([]);
                          setSelectedPlace(null);
                        }}
                        className="text-[11px] font-semibold text-[#C94626] hover:underline cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                    {filteredPlaces.map((place) => {
                      const dist = userLocation
                        ? calculateDistanceMeters(userLocation, {
                            lat: place.lat,
                            lng: place.lng,
                          })
                        : null;
                      const isActive =
                        selectedPlace?.placeId === place.placeId ||
                        hoveredId === place.placeId;
                      return (
                        <article
                          key={place.placeId}
                          onMouseEnter={() => setHoveredId(place.placeId)}
                          onMouseLeave={() => setHoveredId(null)}
                          onClick={() => {
                            setSelectedBusinessId(null);
                            setSelectedPlace(place);
                            focusOnCoords(place.lat, place.lng);
                          }}
                          className={`rounded-2xl border p-3.5 transition-all cursor-pointer space-y-1.5 ${
                            isActive
                              ? 'bg-[#F4F6F7] border-[#0B1A1F] shadow-sm'
                              : 'bg-white border-[#E4E8EB] hover:border-[#CFD6DA]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-[11px] font-medium text-[#64747C] flex items-center gap-1">
                                <span>Google Maps</span>
                                {dist !== null && (
                                  <>
                                    <span>·</span>
                                    <span className="font-mono tabular-nums">
                                      {formatDistance(dist)}
                                    </span>
                                  </>
                                )}
                              </div>
                              <h3 className="font-display text-sm font-bold text-[#0E1C21] truncate mt-0.5">
                                {place.name}
                              </h3>
                            </div>
                            {typeof place.rating === 'number' && (
                              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-xl bg-[#F4F6F7] text-[#0E1C21] font-mono tabular-nums text-xs font-bold shrink-0">
                                <Star className="w-3 h-3 fill-[#C94626] text-[#C94626]" />
                                {place.rating.toFixed(1)}
                              </span>
                            )}
                          </div>
                          {place.address && (
                            <p className="text-xs text-[#526068] truncate">
                              {place.address}
                            </p>
                          )}
                          <a
                            href={place.mapsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0B1A1F] hover:text-[#C94626] pt-0.5"
                          >
                            <span>View on Google Maps</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </article>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        </aside>

        <div
          className={`${
            mobileView === 'map' ? 'flex' : 'hidden lg:flex'
          } flex-1 relative min-h-[400px] h-full bg-[#E9EDEF]`}
        >
          {MAPS_KEY_PRESENT ? (
            <GoogleMap
              mapId="DEMO_MAP_ID"
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              defaultZoom={getZoomForRangeKm(rangeKm)}
              defaultCenter={activeCenter}
              gestureHandling="greedy"
              disableDefaultUI
              zoomControl
              className="w-full h-full"
            >
              <RangeOverlayController
                center={userLocation}
                rangeKm={rangeKm}
                panSeq={panSeq}
                focusTarget={focusTarget}
              />

              {userLocation && (
                <AdvancedMarker
                  position={userLocation}
                  title="Your current location"
                  zIndex={5}
                >
                  <div className="relative flex items-center justify-center">
                    <span className="w-7 h-7 rounded-full bg-[#2563EB]/25 animate-ping absolute" />
                    <span className="w-4 h-4 rounded-full bg-[#2563EB] border-2 border-white shadow-md relative" />
                  </div>
                </AdvancedMarker>
              )}

              {filteredBusinesses.map(({ business }) => {
                const avg = computeAverageRating(
                  business.ratingSum,
                  business.reviewCount,
                );
                const isSelected =
                  selectedBusinessId === business.id ||
                  hoveredId === business.id;
                return (
                  <AdvancedMarker
                    key={business.id}
                    position={{ lat: business.lat, lng: business.lng }}
                    title={business.name}
                    zIndex={isSelected ? 40 : 20}
                    onClick={() => {
                      setSelectedPlace(null);
                      setSelectedBusinessId(business.id);
                    }}
                  >
                    <div
                      className={`px-2.5 py-1 rounded-full font-mono tabular-nums text-[11px] font-bold inline-flex items-center gap-1 shadow-md border transition-transform cursor-pointer whitespace-nowrap ${
                        isSelected
                          ? 'bg-[#C94626] text-white border-white scale-110'
                          : 'bg-[#0B1A1F] text-white border-white/90 hover:scale-105'
                      }`}
                    >
                      <Star
                        className={`w-2.5 h-2.5 ${
                          isSelected
                            ? 'fill-white text-white'
                            : 'fill-[#EC6A4A] text-[#EC6A4A]'
                        }`}
                      />
                      <span>
                        {business.reviewCount > 0 ? avg.toFixed(1) : 'New'}
                      </span>
                    </div>
                  </AdvancedMarker>
                );
              })}

              {filteredPlaces.map((place) => {
                const isSelected =
                  selectedPlace?.placeId === place.placeId ||
                  hoveredId === place.placeId;
                return (
                  <AdvancedMarker
                    key={place.placeId}
                    position={{ lat: place.lat, lng: place.lng }}
                    title={place.name}
                    zIndex={isSelected ? 35 : 15}
                    onClick={() => {
                      setSelectedBusinessId(null);
                      setSelectedPlace(place);
                    }}
                  >
                    <div
                      className={`px-2.5 py-1 rounded-full font-mono tabular-nums text-[11px] font-bold inline-flex items-center gap-1 shadow-md border transition-transform cursor-pointer whitespace-nowrap ${
                        isSelected
                          ? 'bg-[#0B1A1F] text-white border-white scale-110'
                          : 'bg-white text-[#0E1C21] border-[#0B1A1F]/25 hover:scale-105'
                      }`}
                    >
                      <span>
                        {typeof place.rating === 'number'
                          ? `${place.rating.toFixed(1)}★`
                          : 'Map'}
                      </span>
                    </div>
                  </AdvancedMarker>
                );
              })}
            </GoogleMap>
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center gap-3 p-6 text-center text-[#526068]">
              <MapPin className="w-8 h-8 text-[#C94626]" />
              <p className="text-sm max-w-sm">
                Google Maps API key is not configured. Switch to List view to
                browse local businesses.
              </p>
            </div>
          )}

          {rangeKm !== null && MAPS_KEY_PRESENT && (
            <div className="absolute top-3 left-3 z-10 px-3 py-1.5 rounded-full bg-white/95 backdrop-blur-xs border border-[#E4E8EB] shadow-md text-xs font-semibold text-[#0E1C21] inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#C94626]" />
              <span className="font-mono tabular-nums">{rangeKm} km range</span>
            </div>
          )}

          {selectedBusinessEntry && (
            <div className="absolute bottom-20 lg:bottom-4 left-3 right-3 sm:left-4 sm:right-auto sm:w-[348px] z-20 rounded-3xl bg-white border border-[#E4E8EB] shadow-[0_16px_42px_rgba(11,26,31,0.22)] p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-[#C94626]">
                    {getBusinessCategoryDisplayLabel(
                      selectedBusinessEntry.business.category,
                      selectedBusinessEntry.business.customCategory,
                    )}
                    {selectedBusinessEntry.distanceMeters !== null
                      ? ` · ${formatDistance(selectedBusinessEntry.distanceMeters)} away`
                      : ''}
                  </div>
                  <h3 className="font-display text-base font-bold text-[#0E1C21] truncate">
                    {selectedBusinessEntry.business.name}
                  </h3>
                  <p className="text-xs text-[#526068] truncate mt-0.5">
                    {selectedBusinessEntry.business.address}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedBusinessId(null)}
                  aria-label="Close preview"
                  className="p-1.5 rounded-full hover:bg-[#F4F6F7] text-[#64747C] cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#0B1A1F] text-white font-mono tabular-nums font-bold">
                    <Star className="w-3 h-3 fill-[#EC6A4A] text-[#EC6A4A]" />
                    {selectedBusinessEntry.business.reviewCount > 0
                      ? computeAverageRating(
                          selectedBusinessEntry.business.ratingSum,
                          selectedBusinessEntry.business.reviewCount,
                        ).toFixed(1)
                      : 'New'}
                  </span>
                  <span className="text-[#64747C] font-mono tabular-nums text-[11px]">
                    ({selectedBusinessEntry.business.reviewCount})
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <a
                    href={buildGoogleMapsExternalUrl(
                      selectedBusinessEntry.business.lat,
                      selectedBusinessEntry.business.lng,
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[34px] px-3 rounded-full bg-[#F4F6F7] hover:bg-[#E4E8EB] text-[11px] font-semibold text-[#0E1C21] inline-flex items-center gap-1"
                  >
                    <span>Map</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  <button
                    type="button"
                    onClick={() =>
                      setDrawerBusinessId(selectedBusinessEntry.business.id)
                    }
                    className="min-h-[34px] px-3.5 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white text-[11px] font-semibold cursor-pointer"
                  >
                    View & Review
                  </button>
                </div>
              </div>
            </div>
          )}

          {selectedPlace && !selectedBusinessEntry && (
            <div className="absolute bottom-20 lg:bottom-4 left-3 right-3 sm:left-4 sm:right-auto sm:w-[348px] z-20 rounded-3xl bg-white border border-[#E4E8EB] shadow-[0_16px_42px_rgba(11,26,31,0.22)] p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-[#64747C]">
                    Google Maps result
                  </div>
                  <h3 className="font-display text-base font-bold text-[#0E1C21] truncate">
                    {selectedPlace.name}
                  </h3>
                  {selectedPlace.address && (
                    <p className="text-xs text-[#526068] truncate mt-0.5">
                      {selectedPlace.address}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPlace(null)}
                  aria-label="Close preview"
                  className="p-1.5 rounded-full hover:bg-[#F4F6F7] text-[#64747C] cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex items-center justify-between gap-2">
                {typeof selectedPlace.rating === 'number' ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#F4F6F7] text-[#0E1C21] font-mono tabular-nums text-xs font-bold">
                    <Star className="w-3 h-3 fill-[#C94626] text-[#C94626]" />
                    {selectedPlace.rating.toFixed(1)}
                    {selectedPlace.ratingCount
                      ? ` (${selectedPlace.ratingCount})`
                      : ''}
                  </span>
                ) : (
                  <span className="text-[11px] text-[#64747C]">
                    External listing
                  </span>
                )}
                <a
                  href={selectedPlace.mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[34px] px-3.5 rounded-full bg-[#0B1A1F] hover:bg-[#173038] text-white text-[11px] font-semibold inline-flex items-center gap-1.5"
                >
                  <span>Open in Google Maps</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setMobileView((v) => (v === 'list' ? 'map' : 'list'))}
          className="lg:hidden fixed bottom-20 left-1/2 -translate-x-1/2 z-30 min-h-[42px] px-5 rounded-full bg-[#0B1A1F] text-white shadow-[0_8px_24px_rgba(11,26,31,0.38)] text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
        >
          {mobileView === 'list' ? (
            <>
              <MapIcon className="w-4 h-4 text-[#EC6A4A]" />
              <span>Map view</span>
            </>
          ) : (
            <>
              <List className="w-4 h-4 text-[#EC6A4A]" />
              <span>List ({totalShownCount})</span>
            </>
          )}
        </button>
      </div>

      <CreateBusinessModal
        isOpen={isCreateOpen}
        myProfile={myProfile}
        initialCenter={userLocation}
        onClose={() => setIsCreateOpen(false)}
        onBusinessCreated={(id) => {
          setSelectedPlace(null);
          setSelectedBusinessId(id);
          setDrawerBusinessId(id);
        }}
      />

      <BusinessDetailDrawer
        business={drawerBusinessEntry?.business ?? null}
        myProfile={myProfile}
        distanceFromUserM={drawerBusinessEntry?.distanceMeters ?? null}
        onClose={() => setDrawerBusinessId(null)}
        onStartDirectChat={onStartDirectChat}
        isSubscribed={Boolean(
          drawerBusinessEntry?.business.channelId &&
            subscribedChannelIds?.has(drawerBusinessEntry.business.channelId),
        )}
        subscribeBusy={
          Boolean(drawerBusinessEntry) &&
          subscribeBusyId === drawerBusinessEntry?.business.id
        }
        onToggleSubscribe={(biz) => void handleToggleSubscribe(biz)}
        onOpenChannel={onOpenChannel}
      />
    </div>
  );
};
