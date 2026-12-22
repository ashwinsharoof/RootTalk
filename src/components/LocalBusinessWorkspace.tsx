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
  ChevronLeft,
  ChevronRight,
  Crosshair,
  ExternalLink,
  List,
  Loader2,
  Map as MapIcon,
  MapPin,
  Plus,
  Search,
  Share2,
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
import {
  ShareBusinessModal,
  type ShareableLocalPlace,
} from './ShareBusinessModal';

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

const PLACES_PAGE_SIZE = 10;
const MAX_PLACES_PER_REQUEST = 20;

type LocalSortMode = 'distance' | 'rating';

type UnifiedLocalEntry =
  | {
      kind: 'business';
      id: string;
      business: LocalBusiness;
      distanceMeters: number | null;
      rating: number;
      ratingCount: number;
    }
  | {
      kind: 'place';
      id: string;
      place: EphemeralPlaceResult;
      distanceMeters: number | null;
      rating: number;
      ratingCount: number;
    };

function offsetGeoPoint(
  center: GeoPoint,
  bearingDeg: number,
  distanceMeters: number,
): GeoPoint {
  const rad = (bearingDeg * Math.PI) / 180;
  const dLat = (distanceMeters * Math.cos(rad)) / 111320;
  const lngScale = Math.max(0.1, Math.cos((center.lat * Math.PI) / 180));
  const dLng = (distanceMeters * Math.sin(rad)) / (111320 * lngScale);
  return {
    lat: Math.max(-89.9, Math.min(89.9, center.lat + dLat)),
    lng: Math.max(-179.9, Math.min(179.9, center.lng + dLng)),
  };
}

function getPaginationNumbers(current: number, total: number): number[] {
  if (total <= 5) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const start = Math.max(1, Math.min(current - 2, total - 4));
  return Array.from({ length: 5 }, (_, i) => start + i);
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
  const [placesLoadingMore, setPlacesLoadingMore] = useState<boolean>(false);
  const [placesError, setPlacesError] = useState<string>('');
  const [lastPlacesQuery, setLastPlacesQuery] = useState<string>('');
  const [mapsWave, setMapsWave] = useState<number>(0);
  const [mapsExhausted, setMapsExhausted] = useState<boolean>(false);
  const [sortBy, setSortBy] = useState<LocalSortMode>('distance');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [mobileView, setMobileView] = useState<'list' | 'map'>('map');
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState<boolean>(false);
  const [sharingPlace, setSharingPlace] = useState<ShareableLocalPlace | null>(
    null,
  );
  const [shareHeading, setShareHeading] = useState<string | undefined>(undefined);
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
    const terms = searchQuery.toLowerCase().split(/\s+/).filter(Boolean);
    return placesResults.filter((p) => {
      if (rangeKm !== null && userLocation) {
        if (
          calculateDistanceMeters(userLocation, { lat: p.lat, lng: p.lng }) >
          rangeKm * 1000
        ) {
          return false;
        }
      }
      if (terms.length > 0 && lastPlacesQuery) {
        // Keep results returned for the active Maps search; only filter locally when query differs significantly
        if (searchQuery.trim().toLowerCase() !== lastPlacesQuery.toLowerCase()) {
          const hay = `${p.name} ${p.address}`.toLowerCase();
          return terms.every((t) => hay.includes(t));
        }
      }
      return true;
    });
  }, [placesResults, rangeKm, userLocation, searchQuery, lastPlacesQuery]);

  const sortedEntries = useMemo<UnifiedLocalEntry[]>(() => {
    const items: UnifiedLocalEntry[] = [];

    for (const { business, distanceMeters } of filteredBusinesses) {
      items.push({
        kind: 'business',
        id: business.id,
        business,
        distanceMeters,
        rating:
          business.reviewCount > 0
            ? computeAverageRating(business.ratingSum, business.reviewCount)
            : 0,
        ratingCount: business.reviewCount,
      });
    }

    for (const place of filteredPlaces) {
      const distanceMeters = userLocation
        ? calculateDistanceMeters(userLocation, {
            lat: place.lat,
            lng: place.lng,
          })
        : null;
      items.push({
        kind: 'place',
        id: place.placeId,
        place,
        distanceMeters,
        rating: typeof place.rating === 'number' ? place.rating : 0,
        ratingCount: typeof place.ratingCount === 'number' ? place.ratingCount : 0,
      });
    }

    return items.sort((a, b) => {
      if (sortBy === 'rating') {
        if (b.rating !== a.rating) return b.rating - a.rating;
        if (b.ratingCount !== a.ratingCount) return b.ratingCount - a.ratingCount;
      }
      const da = a.distanceMeters ?? Number.MAX_SAFE_INTEGER;
      const db = b.distanceMeters ?? Number.MAX_SAFE_INTEGER;
      if (da !== db) return da - db;
      if (b.rating !== a.rating) return b.rating - a.rating;
      return b.ratingCount - a.ratingCount;
    });
  }, [filteredBusinesses, filteredPlaces, userLocation, sortBy]);

  const totalShownCount = sortedEntries.length;
  const totalPages = Math.max(1, Math.ceil(totalShownCount / PLACES_PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const pageStartIndex = (safePage - 1) * PLACES_PAGE_SIZE;
  const paginatedEntries = useMemo(
    () => sortedEntries.slice(pageStartIndex, pageStartIndex + PLACES_PAGE_SIZE),
    [sortedEntries, pageStartIndex],
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [categoryFilter, rangeKm, searchQuery, sortBy]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const goToPage = (page: number) => {
    const clamped = Math.max(1, Math.min(page, totalPages));
    setCurrentPage(clamped);
    listScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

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

  const runPlacesSearchAtPoints = useCallback(
    async (
      queryLabel: string,
      centers: GeoPoint[],
      radiusMeters: number,
      rankPref: 'DISTANCE' | 'RELEVANCE',
    ): Promise<EphemeralPlaceResult[]> => {
      if (!placesLib) return [];
      const clampedRadius = Math.min(50000, Math.max(600, radiusMeters));
      const responses = await Promise.allSettled(
        centers.map((center) => {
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
              center,
              radius: clampedRadius,
            },
            rankPreference: rankPref,
            maxResultCount: MAX_PLACES_PER_REQUEST,
            internalUsageAttributionIds: ['gmp_mcp_codeassist_v1_aistudio'],
          };
          return placesLib.Place.searchByText(request);
        }),
      );

      const collected: EphemeralPlaceResult[] = [];
      let anySucceeded = false;
      for (const result of responses) {
        if (result.status !== 'fulfilled') continue;
        anySucceeded = true;
        for (const place of result.value.places ?? []) {
          const loc = place.location;
          if (!loc) continue;
          const lat = loc.lat();
          const lng = loc.lng();
          collected.push({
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
      }

      if (!anySucceeded) {
        throw new Error('Places lookup failed');
      }
      return collected;
    },
    [placesLib],
  );

  const handleSearchGooglePlaces = async (
    e?: React.FormEvent,
    options?: {
      queryOverride?: string;
      categoryOverride?: BusinessCategory | 'all';
      keepMobileView?: boolean;
    },
  ) => {
    e?.preventDefault();
    if (!placesLib || !MAPS_KEY_PRESENT) {
      if (!options?.keepMobileView) {
        setPlacesError(
          'Google Places search is not ready yet. You can still browse or add RootTalk businesses.',
        );
      }
      return;
    }

    const effectiveCategory = options?.categoryOverride ?? categoryFilter;
    const rawQuery = options?.queryOverride ?? searchQuery;
    const queryLabel =
      rawQuery.trim() ||
      (effectiveCategory !== 'all'
        ? getBusinessCategoryLabel(effectiveCategory)
        : 'salon');

    setPlacesSearching(true);
    setPlacesError('');
    setSelectedPlace(null);
    setSelectedBusinessId(null);
    setMapsWave(0);
    setMapsExhausted(false);
    setCurrentPage(1);

    try {
      const radiusMeters = Math.min(50000, (rangeKm ?? 10) * 1000);
      const found = await runPlacesSearchAtPoints(
        queryLabel,
        [activeCenter],
        radiusMeters,
        sortBy === 'rating' ? 'RELEVANCE' : 'DISTANCE',
      );
      const seen = new Set<string>();
      const deduped = found.filter((p) => {
        if (seen.has(p.placeId)) return false;
        seen.add(p.placeId);
        return true;
      });
      setPlacesResults(deduped);
      setLastPlacesQuery(queryLabel);
      setMapsWave(1);
      if (deduped.length === 0) {
        setMapsExhausted(true);
        setPlacesError(
          `No nearby places found for "${queryLabel}" within ${rangeKm ?? 10} km.`,
        );
      } else if (!options?.keepMobileView) {
        setMobileView('list');
      }
    } catch {
      setPlacesError(
        'Nearby Google Places lookup is unavailable on this key right now. Add or browse RootTalk businesses directly on the map.',
      );
    } finally {
      setPlacesSearching(false);
    }
  };

  const handleLoadMoreGooglePlaces = async () => {
    if (!placesLib || !MAPS_KEY_PRESENT || placesLoadingMore || mapsExhausted) {
      return;
    }
    const queryLabel =
      lastPlacesQuery ||
      searchQuery.trim() ||
      (categoryFilter !== 'all'
        ? getBusinessCategoryLabel(categoryFilter)
        : 'salon');

    const baseMeters = Math.min(50000, (rangeKm ?? 10) * 1000);
    const bearings =
      mapsWave === 1 ? [0, 90, 180, 270] : [45, 135, 225, 315];
    const offsetMeters = mapsWave === 1 ? baseMeters * 0.45 : baseMeters * 0.6;
    const tileRadius = baseMeters * (mapsWave === 1 ? 0.65 : 0.6);
    const ringCenters = bearings.map((deg) =>
      offsetGeoPoint(activeCenter, deg, offsetMeters),
    );

    setPlacesLoadingMore(true);
    setPlacesError('');

    try {
      const incoming = await runPlacesSearchAtPoints(
        queryLabel,
        ringCenters,
        tileRadius,
        'DISTANCE',
      );
      const existingIds = new Set(placesResults.map((p) => p.placeId));
      const newUnique = incoming.filter((p) => {
        if (existingIds.has(p.placeId)) return false;
        existingIds.add(p.placeId);
        return true;
      });

      if (newUnique.length > 0) {
        setPlacesResults((prev) => [...prev, ...newUnique]);
      }

      const nextWave = mapsWave + 1;
      setMapsWave(nextWave);
      if (nextWave >= 3 || (newUnique.length === 0 && nextWave >= 2)) {
        setMapsExhausted(true);
      }
    } catch {
      setPlacesError('Could not load more places from Google Maps right now.');
    } finally {
      setPlacesLoadingMore(false);
    }
  };

  const focusOnCoords = (lat: number, lng: number) => {
    setFocusTarget((prev) => ({ lat, lng, seq: (prev?.seq ?? 0) + 1 }));
  };

  const rangeLabel = rangeKm === null ? 'Any distance' : `Within ${rangeKm} km`;
  const canLoadMoreFromMaps =
    MAPS_KEY_PRESENT &&
    placesResults.length > 0 &&
    !mapsExhausted &&
    mapsWave > 0 &&
    mapsWave < 3;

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
            aria-label="Add business"
            title="Add business"
            className="h-9 w-9 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors shadow-xs"
          >
            <Plus className="w-5 h-5" />
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSearchGooglePlaces(e)}
          className="flex items-center gap-2"
        >
          <div className="relative flex-1 min-w-0">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search salon, cafe, gym, or street..."
              className="w-full min-h-[44px] pl-4 pr-20 rounded-full bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#0B1A1F] focus:outline-none text-sm text-[#0E1C21] placeholder:text-[#64747C] transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-12 top-1/2 -translate-y-1/2 p-1.5 rounded-full text-[#64747C] hover:text-[#0E1C21] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="submit"
              disabled={placesSearching}
              aria-label="Search nearby places"
              title="Search nearby places"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-[#0B1A1F] hover:bg-[#173038] disabled:opacity-50 text-white inline-flex items-center justify-center cursor-pointer transition-colors shadow-xs"
            >
              {placesSearching ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Search className="w-4 h-4" />
              )}
            </button>
          </div>

          <button
            type="button"
            disabled={locating}
            onClick={() => void requestUserLocation()}
            aria-label="Re-center on my GPS location"
            title="Re-center on my GPS location"
            className="min-h-[44px] px-3.5 rounded-full bg-[#F4F6F7] hover:bg-[#E4E8EB] text-[#0E1C21] text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            {locating ? (
              <Loader2 className="w-4 h-4 animate-spin text-[#C94626]" />
            ) : (
              <Crosshair className="w-4 h-4 text-[#C94626]" />
            )}
            <span className="hidden md:inline">My GPS</span>
          </button>
        </form>

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
            <button
              type="button"
              onClick={() => {
                setCategoryFilter('all');
                if (searchQuery.trim()) {
                  void handleSearchGooglePlaces(undefined, {
                    queryOverride: searchQuery.trim(),
                    categoryOverride: 'all',
                    keepMobileView: true,
                  });
                } else {
                  setPlacesResults([]);
                  setSelectedPlace(null);
                  setLastPlacesQuery('');
                  setMapsWave(0);
                  setMapsExhausted(false);
                }
              }}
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
                onClick={() => {
                  setCategoryFilter(cat.value);
                  setSearchQuery('');
                  void handleSearchGooglePlaces(undefined, {
                    queryOverride: cat.label,
                    categoryOverride: cat.value,
                    keepMobileView: true,
                  });
                }}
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
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-semibold text-[#0E1C21] tabular-nums truncate">
                {totalShownCount} place{totalShownCount === 1 ? '' : 's'} ·{' '}
                {rangeLabel}
              </span>
              {placesResults.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setPlacesResults([]);
                    setSelectedPlace(null);
                    setLastPlacesQuery('');
                    setMapsWave(0);
                    setMapsExhausted(false);
                  }}
                  className="text-[11px] font-semibold text-[#C94626] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Clear Maps
                </button>
              )}
            </div>

            <div
              role="group"
              aria-label="Sort local places"
              className="inline-flex items-center gap-0.5 p-0.5 rounded-full bg-white border border-[#E4E8EB] shrink-0"
            >
              <button
                type="button"
                onClick={() => setSortBy('distance')}
                aria-pressed={sortBy === 'distance'}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  sortBy === 'distance'
                    ? 'bg-[#0B1A1F] text-white'
                    : 'text-[#526068] hover:text-[#0E1C21]'
                }`}
              >
                Nearest
              </button>
              <button
                type="button"
                onClick={() => setSortBy('rating')}
                aria-pressed={sortBy === 'rating'}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
                  sortBy === 'rating'
                    ? 'bg-[#0B1A1F] text-white'
                    : 'text-[#526068] hover:text-[#0E1C21]'
                }`}
              >
                <Star
                  className={`w-2.5 h-2.5 ${
                    sortBy === 'rating'
                      ? 'fill-[#EC6A4A] text-[#EC6A4A]'
                      : 'text-[#64747C]'
                  }`}
                />
                <span>Rating</span>
              </button>
            </div>
          </div>

          <div
            ref={listScrollRef}
            className="flex-1 overflow-y-auto p-3 sm:p-4 pb-24 lg:pb-4 space-y-2.5"
          >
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
            ) : sortedEntries.length === 0 ? (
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
                {paginatedEntries.map((entry) => {
                  if (entry.kind === 'business') {
                    const { business, distanceMeters, rating } = entry;
                    const isActive =
                      selectedBusinessId === business.id ||
                      hoveredId === business.id;
                    return (
                      <article
                        key={`biz-${business.id}`}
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
                              {business.reviewCount > 0 ? rating.toFixed(1) : 'New'}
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
                            {business.mediaItems &&
                              business.mediaItems.length > 0 && (
                                <span className="text-[11px] text-[#64747C] font-mono tabular-nums inline-flex items-center gap-1 whitespace-nowrap">
                                  <Camera className="w-3 h-3 shrink-0" />
                                  {business.mediaItems.length}
                                </span>
                              )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSharingPlace({
                                  name: business.name,
                                  address: business.address,
                                  lat: business.lat,
                                  lng: business.lng,
                                  rating:
                                    business.reviewCount > 0
                                      ? rating
                                      : undefined,
                                  ratingCount: business.reviewCount,
                                  categoryLabel:
                                    getBusinessCategoryDisplayLabel(
                                      business.category,
                                      business.customCategory,
                                    ),
                                });
                              }}
                              aria-label={`Share ${business.name} to chat`}
                              title="Share to chat"
                              className="h-7 w-7 rounded-full bg-[#F4F6F7] hover:bg-[#E4E8EB] text-[#4B565D] hover:text-[#0B1A1F] inline-flex items-center justify-center cursor-pointer transition-colors"
                            >
                              <Share2 className="w-3.5 h-3.5" />
                            </button>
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
                                {subscribedChannelIds?.has(
                                  business.channelId,
                                ) ? (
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
                        </div>
                      </article>
                    );
                  }

                  const { place, distanceMeters, ratingCount } = entry;
                  const isActive =
                    selectedPlace?.placeId === place.placeId ||
                    hoveredId === place.placeId;
                  return (
                    <article
                      key={`place-${place.placeId}`}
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
                            {distanceMeters !== null && (
                              <>
                                <span>·</span>
                                <span className="font-mono tabular-nums font-semibold text-[#0E1C21]">
                                  {formatDistance(distanceMeters)}
                                </span>
                              </>
                            )}
                          </div>
                          <h3 className="font-display text-sm font-bold text-[#0E1C21] truncate mt-0.5">
                            {place.name}
                          </h3>
                        </div>
                        {typeof place.rating === 'number' ? (
                          <div className="shrink-0 text-right">
                            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-xl bg-[#F4F6F7] text-[#0E1C21] font-mono tabular-nums text-xs font-bold">
                              <Star className="w-3 h-3 fill-[#C94626] text-[#C94626]" />
                              {place.rating.toFixed(1)}
                            </span>
                            {ratingCount > 0 && (
                              <div className="text-[10px] font-mono tabular-nums text-[#64747C] mt-0.5">
                                {ratingCount} rating{ratingCount === 1 ? '' : 's'}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-[10px] font-medium text-[#64747C] shrink-0 pt-1">
                            Unrated
                          </span>
                        )}
                      </div>
                      {place.address && (
                        <p className="text-xs text-[#526068] truncate">
                          {place.address}
                        </p>
                      )}
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <a
                          href={place.mapsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0B1A1F] hover:text-[#C94626]"
                        >
                          <span>View on Google Maps</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSharingPlace({
                              name: place.name,
                              address: place.address,
                              lat: place.lat,
                              lng: place.lng,
                              rating: place.rating,
                              ratingCount: place.ratingCount,
                            });
                          }}
                          aria-label={`Share ${place.name} to chat`}
                          title="Share to chat"
                          className="min-h-[28px] px-2.5 rounded-full bg-[#F4F6F7] hover:bg-[#E4E8EB] text-[11px] font-semibold text-[#0E1C21] inline-flex items-center gap-1 cursor-pointer transition-colors shrink-0"
                        >
                          <Share2 className="w-3 h-3 text-[#4B565D]" />
                          <span>Share</span>
                        </button>
                      </div>
                    </article>
                  );
                })}

                {canLoadMoreFromMaps && (
                  <div className="pt-1.5 flex justify-center">
                    <button
                      type="button"
                      disabled={placesLoadingMore}
                      onClick={() => void handleLoadMoreGooglePlaces()}
                      className="min-h-[38px] px-4 rounded-full bg-[#F4F6F7] hover:bg-[#E4E8EB] disabled:opacity-50 text-[#0E1C21] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors"
                    >
                      {placesLoadingMore ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C94626]" />
                      ) : (
                        <MapPin className="w-3.5 h-3.5 text-[#C94626]" />
                      )}
                      <span>
                        {placesLoadingMore
                          ? 'Searching nearby areas...'
                          : 'Load more places from Maps'}
                      </span>
                    </button>
                  </div>
                )}

                {placesResults.length > 0 && mapsExhausted && (
                  <p className="text-center text-[11px] text-[#64747C] pt-1">
                    All surrounding sectors within {rangeLabel.toLowerCase()} checked.
                  </p>
                )}
              </>
            )}
          </div>

          {totalPages > 1 && (
            <div className="shrink-0 border-t border-[#E4E8EB] bg-white px-3.5 py-2.5 pb-20 lg:pb-2.5 flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono tabular-nums text-[#64747C] whitespace-nowrap">
                {pageStartIndex + 1}–
                {Math.min(pageStartIndex + PLACES_PAGE_SIZE, totalShownCount)} of{' '}
                {totalShownCount}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => goToPage(safePage - 1)}
                  aria-label="Previous page"
                  className="h-8 w-8 rounded-full border border-[#E4E8EB] text-[#0E1C21] hover:bg-[#F4F6F7] disabled:opacity-35 disabled:cursor-not-allowed inline-flex items-center justify-center cursor-pointer transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                {getPaginationNumbers(safePage, totalPages).map((pageNum) => (
                  <button
                    key={pageNum}
                    type="button"
                    onClick={() => goToPage(pageNum)}
                    aria-current={pageNum === safePage ? 'page' : undefined}
                    className={`h-8 min-w-[32px] px-2 rounded-full font-mono tabular-nums text-xs font-semibold cursor-pointer transition-colors ${
                      pageNum === safePage
                        ? 'bg-[#0B1A1F] text-white'
                        : 'text-[#526068] hover:bg-[#F4F6F7] hover:text-[#0E1C21]'
                    }`}
                  >
                    {pageNum}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => goToPage(safePage + 1)}
                  aria-label="Next page"
                  className="h-8 w-8 rounded-full border border-[#E4E8EB] text-[#0E1C21] hover:bg-[#F4F6F7] disabled:opacity-35 disabled:cursor-not-allowed inline-flex items-center justify-center cursor-pointer transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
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
                      focusOnCoords(business.lat, business.lng);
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
                      focusOnCoords(place.lat, place.lng);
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
            <div className="fixed bottom-[76px] left-3 right-3 z-40 lg:absolute lg:bottom-4 lg:left-4 lg:right-auto lg:w-[356px] lg:z-20 rounded-3xl bg-white border border-[#E4E8EB] shadow-[0_16px_42px_rgba(11,26,31,0.24)] p-4 space-y-3">
              <div className="flex items-start justify-between gap-2.5">
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-semibold text-[#C94626]">
                    {getBusinessCategoryDisplayLabel(
                      selectedBusinessEntry.business.category,
                      selectedBusinessEntry.business.customCategory,
                    )}
                    {selectedBusinessEntry.distanceMeters !== null
                      ? ` · ${formatDistance(selectedBusinessEntry.distanceMeters)} away`
                      : ''}
                  </div>
                  <h3 className="font-display text-base font-bold text-[#0E1C21] leading-snug line-clamp-2 mt-0.5">
                    {selectedBusinessEntry.business.name}
                  </h3>
                  <p className="text-xs text-[#526068] leading-snug line-clamp-2 mt-1">
                    {selectedBusinessEntry.business.address}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedBusinessId(null)}
                  aria-label="Close preview"
                  className="h-9 w-9 rounded-full bg-[#F4F6F7] hover:bg-[#E4E8EB] text-[#526068] hover:text-[#0E1C21] flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0B1A1F] text-white font-mono tabular-nums font-bold">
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
                  <button
                    type="button"
                    onClick={() =>
                      setSharingPlace({
                        name: selectedBusinessEntry.business.name,
                        address: selectedBusinessEntry.business.address,
                        lat: selectedBusinessEntry.business.lat,
                        lng: selectedBusinessEntry.business.lng,
                        rating:
                          selectedBusinessEntry.business.reviewCount > 0
                            ? computeAverageRating(
                                selectedBusinessEntry.business.ratingSum,
                                selectedBusinessEntry.business.reviewCount,
                              )
                            : undefined,
                        ratingCount: selectedBusinessEntry.business.reviewCount,
                      })
                    }
                    aria-label="Share business to chat"
                    title="Share to chat"
                    className="h-[38px] w-[38px] rounded-full bg-[#F4F6F7] hover:bg-[#E4E8EB] text-[#0E1C21] inline-flex items-center justify-center cursor-pointer transition-colors shrink-0"
                  >
                    <Share2 className="w-4 h-4" />
                  </button>
                  <a
                    href={buildGoogleMapsExternalUrl(
                      selectedBusinessEntry.business.lat,
                      selectedBusinessEntry.business.lng,
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[38px] px-3.5 rounded-full bg-[#F4F6F7] hover:bg-[#E4E8EB] text-xs font-semibold text-[#0E1C21] inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <span>Map</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  <button
                    type="button"
                    onClick={() =>
                      setDrawerBusinessId(selectedBusinessEntry.business.id)
                    }
                    className="min-h-[38px] px-4 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    View & Review
                  </button>
                </div>
              </div>
            </div>
          )}

          {selectedPlace && !selectedBusinessEntry && (
            <div className="fixed bottom-[76px] left-3 right-3 z-40 lg:absolute lg:bottom-4 lg:left-4 lg:right-auto lg:w-[356px] lg:z-20 rounded-3xl bg-white border border-[#E4E8EB] shadow-[0_16px_42px_rgba(11,26,31,0.24)] p-4 space-y-3">
              <div className="flex items-start justify-between gap-2.5">
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-semibold text-[#64747C]">
                    Google Maps result
                    {userLocation
                      ? ` · ${formatDistance(
                          calculateDistanceMeters(userLocation, {
                            lat: selectedPlace.lat,
                            lng: selectedPlace.lng,
                          }),
                        )} away`
                      : ''}
                  </div>
                  <h3 className="font-display text-base font-bold text-[#0E1C21] leading-snug line-clamp-2 mt-0.5">
                    {selectedPlace.name}
                  </h3>
                  {selectedPlace.address && (
                    <p className="text-xs text-[#526068] leading-snug line-clamp-2 mt-1">
                      {selectedPlace.address}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPlace(null)}
                  aria-label="Close preview"
                  className="h-9 w-9 rounded-full bg-[#F4F6F7] hover:bg-[#E4E8EB] text-[#526068] hover:text-[#0E1C21] flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                {typeof selectedPlace.rating === 'number' ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F4F6F7] text-[#0E1C21] font-mono tabular-nums text-xs font-bold">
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
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setSharingPlace({
                        name: selectedPlace.name,
                        address: selectedPlace.address,
                        lat: selectedPlace.lat,
                        lng: selectedPlace.lng,
                        rating: selectedPlace.rating,
                        ratingCount: selectedPlace.ratingCount,
                      })
                    }
                    aria-label="Share place to chat"
                    title="Share to chat"
                    className="h-[38px] w-[38px] rounded-full bg-[#F4F6F7] hover:bg-[#E4E8EB] text-[#0E1C21] inline-flex items-center justify-center cursor-pointer transition-colors shrink-0"
                  >
                    <Share2 className="w-4 h-4" />
                  </button>
                  <a
                    href={selectedPlace.mapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[38px] px-4 rounded-full bg-[#0B1A1F] hover:bg-[#173038] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <span>Open Maps</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            </div>
          )}
        </div>

        {!(mobileView === 'map' && (selectedBusinessEntry || selectedPlace)) && (
          <button
            type="button"
            onClick={() => setMobileView((v) => (v === 'list' ? 'map' : 'list'))}
            className="lg:hidden fixed bottom-[76px] left-1/2 -translate-x-1/2 z-30 min-h-[42px] px-5 rounded-full bg-[#0B1A1F] text-white shadow-[0_8px_24px_rgba(11,26,31,0.38)] text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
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
        )}
      </div>

      <CreateBusinessModal
        isOpen={isCreateOpen}
        myProfile={myProfile}
        initialCenter={userLocation}
        onClose={() => setIsCreateOpen(false)}
        onBusinessCreated={(id, createdPlace) => {
          setSelectedPlace(null);
          setSelectedBusinessId(id);
          setDrawerBusinessId(id);
          setShareHeading('Business Listed — Share It!');
          setSharingPlace(createdPlace);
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
        onShare={(biz) => {
          setShareHeading(undefined);
          setSharingPlace({
            id: biz.id,
            name: biz.name,
            categoryLabel: getBusinessCategoryDisplayLabel(
              biz.category,
              biz.customCategory,
            ),
            address: biz.address,
            rating:
              biz.reviewCount > 0
                ? computeAverageRating(biz.ratingSum, biz.reviewCount)
                : undefined,
            ratingCount: biz.reviewCount,
            hours: biz.hours,
            phone: biz.contactPhone,
            description: biz.description,
            lat: biz.lat,
            lng: biz.lng,
          });
        }}
      />

      <ShareBusinessModal
        place={sharingPlace}
        heading={shareHeading}
        myProfile={myProfile}
        onClose={() => {
          setSharingPlace(null);
          setShareHeading(undefined);
        }}
        onOpenDirectChat={onStartDirectChat}
      />
    </div>
  );
};
