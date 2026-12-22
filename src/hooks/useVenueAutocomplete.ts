import { useCallback, useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface UseVenueAutocompleteOptions {
  biasCenter: LatLngPoint | null;
  radiusMeters?: number;
  enabled?: boolean;
}

export interface UseVenueAutocompleteResult {
  suggestions: google.maps.places.AutocompleteSuggestion[];
  isLoading: boolean;
  error: string | null;
  retry: () => void;
  resetSession: () => void;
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
 * Debounced Places API (New) autocomplete hook using session tokens and
 * optional proximity bias around the user's current location.
 */
export function useVenueAutocomplete(
  inputString: string,
  {
    biasCenter,
    radiusMeters = 50000,
    enabled = true,
  }: UseVenueAutocompleteOptions,
): UseVenueAutocompleteResult {
  const placesLib = useMapsLibrary('places');

  const sessionTokenRef =
    useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const biasRef = useRef<LatLngPoint | null>(biasCenter);

  useEffect(() => {
    biasRef.current = biasCenter;
  }, [biasCenter]);

  const [suggestions, setSuggestions] = useState<
    google.maps.places.AutocompleteSuggestion[]
  >([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const trimmed = inputString.trim();
  const biasKey = biasCenter
    ? `${biasCenter.lat.toFixed(3)},${biasCenter.lng.toFixed(3)}:${radiusMeters}`
    : 'none';

  useEffect(() => {
    if (!placesLib || !enabled) {
      setIsLoading(false);
      return;
    }

    if (trimmed.length < 2) {
      lastFetchedKeyRef.current = null;
      setSuggestions((prev) => (prev.length > 0 ? [] : prev));
      setError(null);
      setIsLoading(false);
      return;
    }

    const requestKey = `${trimmed}::${biasKey}::${retryCount}`;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    let completed = false;

    const timerId = window.setTimeout(() => {
      if (cancelled) return;
      lastFetchedKeyRef.current = requestKey;

      const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new AutocompleteSessionToken();
      }

      const request: google.maps.places.AutocompleteRequest = {
        input: trimmed,
        sessionToken: sessionTokenRef.current,
      };

      const center = biasRef.current;
      if (center) {
        request.locationBias = {
          center: { lat: center.lat, lng: center.lng },
          radius: radiusMeters,
        };
        request.origin = { lat: center.lat, lng: center.lng };
      }

      setIsLoading(true);
      setError(null);

      AutocompleteSuggestion.fetchAutocompleteSuggestions(request)
        .then((res) => {
          if (cancelled) return;
          completed = true;
          setSuggestions(res.suggestions ?? []);
          setIsLoading(false);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          completed = true;
          if (isQuotaError(err)) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          }
          setSuggestions([]);
          setIsLoading(false);
          setError('Could not load venue suggestions right now.');
          console.error('Venue autocomplete failed:', err);
        });
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      if (!completed) {
        if (lastFetchedKeyRef.current === requestKey) {
          lastFetchedKeyRef.current = null;
        }
        setIsLoading(false);
      }
    };
  }, [placesLib, enabled, trimmed, biasKey, radiusMeters, retryCount]);

  const retry = useCallback(() => {
    lastFetchedKeyRef.current = null;
    setError(null);
    setRetryCount((c) => c + 1);
  }, []);

  const resetSession = useCallback(() => {
    sessionTokenRef.current = null;
    lastFetchedKeyRef.current = null;
    setError(null);
    setSuggestions([]);
    setIsLoading(false);
  }, []);

  return {
    suggestions,
    isLoading,
    error,
    retry,
    resetSession,
  };
}
