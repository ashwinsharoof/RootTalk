import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { Loader2, MapPin, Search, X } from 'lucide-react';
import {
  useVenueAutocomplete,
  type LatLngPoint,
} from '../hooks/useVenueAutocomplete';
import { buildGoogleMapsExternalUrl } from '../services/locationService';
import { calculateDistanceMeters, formatDistance } from '../utils/geo';
import { isSafeHttpUrl } from '../utils/social';

export interface ResolvedVenuePlace {
  name: string;
  address: string;
  city?: string;
  lat: number;
  lng: number;
  mapUrl: string;
}

interface DropdownOption {
  id: string;
  primaryText: string;
  secondaryText: string;
  distanceMeters?: number;
  prediction?: google.maps.places.PlacePrediction;
  place?: google.maps.places.Place;
}

interface VenueAddressAutocompleteProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  biasCenter: LatLngPoint | null;
  maxLength: number;
  placeholder?: string;
  onSelectPlace: (place: ResolvedVenuePlace) => void;
}

function getCoords(
  location: google.maps.LatLng | google.maps.LatLngLiteral | null | undefined,
): LatLngPoint | null {
  if (!location) return null;
  const lat =
    typeof location.lat === 'function' ? location.lat() : location.lat;
  const lng =
    typeof location.lng === 'function' ? location.lng() : location.lng;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}

function extractCity(
  components: google.maps.places.AddressComponent[] | null | undefined,
): string | undefined {
  if (!components || components.length === 0) return undefined;
  const priority = [
    'locality',
    'administrative_area_level_2',
    'sublocality_level_1',
    'administrative_area_level_1',
  ];
  for (const type of priority) {
    const match = components.find((c) => c.types?.includes(type));
    const text = match?.longText || match?.shortText;
    if (text && text.trim()) return text.trim();
  }
  return undefined;
}

function isQuotaError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  return (
    raw.includes('RESOURCE_EXHAUSTED') ||
    raw.includes('OVER_QUERY_LIMIT') ||
    raw.includes('QuotaExceededError') ||
    raw.includes('429')
  );
}

/**
 * Venue/address input backed by Places API (New) AutocompleteSuggestion and
 * Place.searchByText fallback so hosts can search near them and pin events.
 * Must only be mounted inside <APIProvider>.
 */
export const VenueAddressAutocomplete: React.FC<
  VenueAddressAutocompleteProps
> = ({
  id = 'ev-location',
  value,
  onChange,
  biasCenter,
  maxLength,
  placeholder = 'Search venue or address (e.g. Gopichand Academy)',
  onSelectPlace,
}) => {
  const placesLib = useMapsLibrary('places');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lastSelectedTextRef = useRef<string>('');

  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [selecting, setSelecting] = useState(false);
  const [textSearching, setTextSearching] = useState(false);
  const [textResults, setTextResults] = useState<DropdownOption[] | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const shouldQuery =
    isOpen &&
    value.trim().length >= 2 &&
    value.trim() !== lastSelectedTextRef.current &&
    textResults === null;

  const { suggestions, isLoading, error, retry, resetSession } =
    useVenueAutocomplete(value, {
      biasCenter,
      radiusMeters: 50000,
      enabled: shouldQuery,
    });

  const autocompleteOptions: DropdownOption[] = suggestions
    .filter((s) => Boolean(s.placePrediction))
    .slice(0, 6)
    .map((s) => {
      const pred = s.placePrediction!;
      return {
        id: pred.placeId || pred.text.text,
        primaryText: pred.mainText?.text || pred.text.text,
        secondaryText: pred.secondaryText?.text || '',
        distanceMeters:
          typeof pred.distanceMeters === 'number'
            ? pred.distanceMeters
            : undefined,
        prediction: pred,
      };
    });

  const options = textResults ?? autocompleteOptions;

  useEffect(() => {
    setHighlightedIndex(-1);
  }, [options.length, isOpen]);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const finalizePlace = useCallback(
    (place: google.maps.places.Place, fallbackName: string) => {
      const coords = getCoords(place.location);
      if (!coords) {
        setLocalError('Selected place has no map coordinates. Try another match.');
        return;
      }
      const roundedLat = Number(coords.lat.toFixed(6));
      const roundedLng = Number(coords.lng.toFixed(6));
      const displayName = (place.displayName || fallbackName || '').trim();
      const formattedAddress = (place.formattedAddress || '').trim();
      const rawMapUrl = place.googleMapsURI?.trim() ?? '';
      const mapUrl =
        rawMapUrl && isSafeHttpUrl(rawMapUrl)
          ? rawMapUrl
          : buildGoogleMapsExternalUrl(roundedLat, roundedLng);
      const city = extractCity(place.addressComponents);

      let label = displayName || formattedAddress;
      if (
        displayName &&
        formattedAddress &&
        !formattedAddress.toLowerCase().includes(displayName.toLowerCase())
      ) {
        label = `${displayName}, ${formattedAddress}`;
      }
      const cleanLabel = label.slice(0, maxLength);
      lastSelectedTextRef.current = cleanLabel.trim();

      setLocalError(null);
      setTextResults(null);
      setIsOpen(false);
      resetSession();
      onSelectPlace({
        name: displayName || fallbackName,
        address: formattedAddress,
        city,
        lat: roundedLat,
        lng: roundedLng,
        mapUrl,
      });
    },
    [maxLength, onSelectPlace, resetSession],
  );

  const handleSelectOption = useCallback(
    async (opt: DropdownOption) => {
      if (selecting) return;
      setLocalError(null);

      if (opt.place) {
        finalizePlace(opt.place, opt.primaryText);
        return;
      }
      if (!opt.prediction) return;

      setSelecting(true);
      try {
        const place = opt.prediction.toPlace();
        await place.fetchFields({
          fields: [
            'displayName',
            'formattedAddress',
            'location',
            'googleMapsURI',
            'addressComponents',
          ],
        });
        finalizePlace(place, opt.primaryText);
      } catch (err: unknown) {
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setLocalError('Could not load details for this venue. Please try again.');
        console.error('Place fetchFields failed:', err);
      } finally {
        setSelecting(false);
      }
    },
    [finalizePlace, selecting],
  );

  const handleExplicitSearch = useCallback(async () => {
    const queryText = value.trim();
    if (!placesLib || queryText.length < 2 || textSearching) return;
    setLocalError(null);
    setTextSearching(true);
    setIsOpen(true);
    try {
      const request: google.maps.places.SearchByTextRequest = {
        textQuery: queryText,
        fields: [
          'id',
          'displayName',
          'formattedAddress',
          'location',
          'googleMapsURI',
          'addressComponents',
        ],
        maxResultCount: 6,
      };
      if (biasCenter) {
        request.locationBias = {
          center: { lat: biasCenter.lat, lng: biasCenter.lng },
          radius: 50000,
        };
      }
      const { places } = await placesLib.Place.searchByText(request);
      if (!places || places.length === 0) {
        setTextResults([]);
        setLocalError('No matching venues found. Try adding the area or city name.');
        return;
      }

      const mapped: DropdownOption[] = places
        .map((p) => {
          const coords = getCoords(p.location);
          const dist =
            coords && biasCenter
              ? calculateDistanceMeters(biasCenter, coords)
              : undefined;
          return {
            id: p.id || `${p.displayName}-${p.formattedAddress}`,
            primaryText: p.displayName || queryText,
            secondaryText: p.formattedAddress || '',
            distanceMeters: dist,
            place: p,
          };
        })
        .sort(
          (a, b) =>
            (a.distanceMeters ?? Number.POSITIVE_INFINITY) -
            (b.distanceMeters ?? Number.POSITIVE_INFINITY),
        );

      if (mapped.length === 1) {
        finalizePlace(mapped[0].place!, mapped[0].primaryText);
      } else {
        setTextResults(mapped);
      }
    } catch (err: unknown) {
      if (isQuotaError(err)) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      setLocalError('Venue search failed. Please check your connection and try again.');
      console.error('Venue text search failed:', err);
    } finally {
      setTextSearching(false);
    }
  }, [biasCenter, finalizePlace, placesLib, textSearching, value]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setIsOpen(false);
      return;
    }
    if (e.key === 'ArrowDown' && options.length > 0) {
      e.preventDefault();
      setIsOpen(true);
      setHighlightedIndex((prev) => (prev + 1) % options.length);
      return;
    }
    if (e.key === 'ArrowUp' && options.length > 0) {
      e.preventDefault();
      setIsOpen(true);
      setHighlightedIndex((prev) => (prev <= 0 ? options.length - 1 : prev - 1));
      return;
    }
    if (e.key === 'Enter') {
      if (isOpen && highlightedIndex >= 0 && options[highlightedIndex]) {
        e.preventDefault();
        void handleSelectOption(options[highlightedIndex]);
      } else if (value.trim().length >= 2) {
        e.preventDefault();
        void handleExplicitSearch();
      }
    }
  };

  const showDropdown =
    isOpen &&
    value.trim().length >= 2 &&
    (options.length > 0 ||
      isLoading ||
      textSearching ||
      Boolean(error) ||
      Boolean(localError) ||
      (textResults !== null && textResults.length === 0));

  const busy = isLoading || textSearching || selecting;

  return (
    <div ref={containerRef} className="relative">
      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-[#64747C] absolute left-3.5 pointer-events-none" />
        <input
          id={id}
          type="text"
          role="combobox"
          aria-expanded={showDropdown}
          aria-autocomplete="list"
          aria-controls={`${id}-listbox`}
          maxLength={maxLength}
          value={value}
          onFocus={() => {
            if (value.trim().length >= 2) setIsOpen(true);
          }}
          onChange={(e) => {
            const next = e.target.value;
            if (next.trim() !== lastSelectedTextRef.current) {
              lastSelectedTextRef.current = '';
            }
            setTextResults(null);
            setLocalError(null);
            setIsOpen(true);
            onChange(next);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className="w-full min-h-[46px] pl-10 pr-20 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] placeholder:text-[#64747C] transition-colors"
        />

        <div className="absolute right-1.5 flex items-center gap-1">
          {value && (
            <button
              type="button"
              onClick={() => {
                lastSelectedTextRef.current = '';
                setTextResults(null);
                setLocalError(null);
                resetSession();
                onChange('');
              }}
              aria-label="Clear venue search"
              className="w-7 h-7 rounded-full flex items-center justify-center text-[#64747C] hover:text-[#0E1C21] hover:bg-[#E4E8EB]/70 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            disabled={busy || value.trim().length < 2}
            onClick={() => void handleExplicitSearch()}
            aria-label="Search venue near me"
            title="Search nearby venues"
            className="w-8 h-8 rounded-full bg-[#0B1A1F] hover:bg-[#173038] disabled:opacity-35 text-white flex items-center justify-center cursor-pointer transition-colors"
          >
            {busy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Search className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {showDropdown && (
        <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-40 rounded-2xl bg-white border border-[#E4E8EB] shadow-xl overflow-hidden">
          {busy && options.length === 0 ? (
            <div className="px-4 py-3 text-xs text-[#64747C] flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C94626]" />
              <span>
                {selecting
                  ? 'Pinning venue on map...'
                  : biasCenter
                    ? 'Searching venues near you...'
                    : 'Searching venues...'}
              </span>
            </div>
          ) : null}

          {options.length > 0 && (
            <ul
              id={`${id}-listbox`}
              role="listbox"
              className="max-h-60 overflow-y-auto divide-y divide-[#F4F6F7]"
            >
              {options.map((opt, idx) => {
                const highlighted = idx === highlightedIndex;
                return (
                  <li key={opt.id} role="option" aria-selected={highlighted}>
                    <button
                      type="button"
                      disabled={selecting}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => void handleSelectOption(opt)}
                      className={`w-full px-3.5 py-2.5 text-left flex items-start justify-between gap-2.5 cursor-pointer transition-colors ${
                        highlighted ? 'bg-[#FDF1EE]' : 'hover:bg-[#F4F6F7]'
                      }`}
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span className="w-7 h-7 rounded-full bg-[#FDF1EE] text-[#C94626] flex items-center justify-center shrink-0 mt-0.5">
                          <MapPin className="w-3.5 h-3.5" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#0E1C21] truncate">
                            {opt.primaryText}
                          </div>
                          {opt.secondaryText && (
                            <div className="text-[11px] text-[#64747C] line-clamp-1 mt-0.5">
                              {opt.secondaryText}
                            </div>
                          )}
                        </div>
                      </div>
                      {opt.distanceMeters !== undefined && (
                        <span className="text-[10px] font-mono tabular-nums font-semibold text-[#C94626] bg-[#FDF1EE] px-2 py-0.5 rounded-full shrink-0 mt-0.5">
                          {formatDistance(opt.distanceMeters)}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {(error || localError) && (
            <div
              role="alert"
              className="px-3.5 py-2.5 text-[11px] text-[#B23B1E] bg-[#FDF1EE] flex items-center justify-between gap-2 border-t border-[#F3CBC1]/60"
            >
              <span>{localError || error}</span>
              {error && !localError && (
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={retry}
                  className="font-semibold underline cursor-pointer shrink-0"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {options.length > 0 && (
            <div className="px-3.5 py-1.5 bg-[#F8FAFB] border-t border-[#E4E8EB] flex items-center justify-between text-[10px] text-[#64747C]">
              <span>
                {biasCenter
                  ? 'Sorted near your location'
                  : 'Tap a venue to pin on map'}
              </span>
              <span>Powered by Google</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
