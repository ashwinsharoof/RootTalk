import React, { useCallback, useEffect, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useMap,
  type MapMouseEvent,
} from '@vis.gl/react-google-maps';
import {
  Crosshair,
  ExternalLink,
  Loader2,
  MapPin,
  Send,
  X,
} from 'lucide-react';
import {
  buildGoogleMapsExternalUrl,
  formatCoords,
  LOCATION_LABEL_MAX_LEN,
  type LocationPayload,
} from '../services/locationService';

const MAPS_KEY_PRESENT = Boolean(
  (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim(),
);

const DEFAULT_FALLBACK_CENTER = { lat: 12.9716, lng: 77.5946 };

const MapPanController: React.FC<{
  target: { lat: number; lng: number; seq: number } | null;
}> = ({ target }) => {
  const map = useMap();
  const lat = target?.lat;
  const lng = target?.lng;
  const seq = target?.seq;
  useEffect(() => {
    if (!map || lat === undefined || lng === undefined || seq === undefined) {
      return;
    }
    map.panTo({ lat, lng });
    map.setZoom(15);
  }, [map, lat, lng, seq]);
  return null;
};

interface LocationPickerModalProps {
  isOpen: boolean;
  recipientLabel: string;
  onClose: () => void;
  onSendLocation: (payload: LocationPayload) => Promise<void>;
}

export const LocationPickerModal: React.FC<LocationPickerModalProps> = ({
  isOpen,
  recipientLabel,
  onClose,
  onSendLocation,
}) => {
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(
    null,
  );
  const [accuracyM, setAccuracyM] = useState<number | undefined>(undefined);
  const [panTarget, setPanTarget] = useState<{
    lat: number;
    lng: number;
    seq: number;
  } | null>(null);
  const [locating, setLocating] = useState<boolean>(false);
  const [gpsError, setGpsError] = useState<string>('');
  const [label, setLabel] = useState<string>('');
  const [sending, setSending] = useState<boolean>(false);
  const [sendError, setSendError] = useState<string>('');

  const requestCurrentPosition = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsError(
        'Location access is unavailable in this browser. Tap on the map to place a pin manually.',
      );
      setCoords((prev) => prev ?? DEFAULT_FALLBACK_CENTER);
      return;
    }

    setLocating(true);
    setGpsError('');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const next = {
          lat: Number(position.coords.latitude.toFixed(6)),
          lng: Number(position.coords.longitude.toFixed(6)),
        };
        setCoords(next);
        setPanTarget((prev) => ({
          lat: next.lat,
          lng: next.lng,
          seq: (prev?.seq ?? 0) + 1,
        }));
        setAccuracyM(
          Number.isFinite(position.coords.accuracy)
            ? Math.round(position.coords.accuracy)
            : undefined,
        );
        setLocating(false);
      },
      (err) => {
        setLocating(false);
        const reason =
          err.code === err.PERMISSION_DENIED
            ? 'Location permission was denied. Tap anywhere on the map to pick a spot manually.'
            : err.code === err.TIMEOUT
              ? 'GPS lookup timed out. Tap anywhere on the map or try again.'
              : 'Could not read current GPS location. Tap anywhere on the map to drop a pin.';
        setGpsError(reason);
        setCoords((prev) => prev ?? DEFAULT_FALLBACK_CENTER);
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 15000,
      },
    );
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setLabel('');
    setSendError('');
    setGpsError('');
    setAccuracyM(undefined);
    requestCurrentPosition();
  }, [isOpen, requestCurrentPosition]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !sending) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, sending, onClose]);

  if (!isOpen) return null;

  const activeCoords = coords ?? DEFAULT_FALLBACK_CENTER;

  const handleMapClick = (e: MapMouseEvent) => {
    const latLng = e.detail.latLng;
    if (!latLng) return;
    setCoords({
      lat: Number(latLng.lat.toFixed(6)),
      lng: Number(latLng.lng.toFixed(6)),
    });
    setAccuracyM(undefined);
    setGpsError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    setSending(true);
    setSendError('');
    try {
      await onSendLocation({
        lat: activeCoords.lat,
        lng: activeCoords.lng,
        accuracyM,
        label: label.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setSendError(
        err instanceof Error ? err.message : 'Unable to send location.',
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Share current location"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1A1F]/70 backdrop-blur-xs p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !sending) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-3xl bg-white border border-[#E4E8EB] shadow-[0_24px_60px_rgba(11,26,31,0.32)] overflow-hidden flex flex-col max-h-[92dvh]">
        <div className="rt-topo-surface text-white px-5 py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-full bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
              <MapPin className="w-4 h-4 text-[#EC6A4A]" />
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-white truncate">
                Share Location
              </h2>
              <p className="text-[11px] text-white/75 truncate">
                Inside chat with {recipientLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={sending}
            onClick={onClose}
            aria-label="Close location picker"
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex flex-col min-h-0 overflow-y-auto"
        >
          <div className="relative h-[280px] sm:h-[320px] w-full bg-[#E9EDEF] shrink-0">
            {MAPS_KEY_PRESENT ? (
              <GoogleMap
                mapId="DEMO_MAP_ID"
                internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                defaultZoom={15}
                defaultCenter={DEFAULT_FALLBACK_CENTER}
                onClick={handleMapClick}
                gestureHandling="greedy"
                disableDefaultUI
                zoomControl
                className="w-full h-full"
              >
                <MapPanController target={panTarget} />
                <AdvancedMarker
                  position={activeCoords}
                  title="Selected location"
                >
                  <Pin
                    background="#C94626"
                    borderColor="#8F2E16"
                    glyphColor="#FFFFFF"
                  />
                </AdvancedMarker>
              </GoogleMap>
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center gap-3 p-6 text-center">
                <MapPin className="w-8 h-8 text-[#4B565D]" />
                <p className="text-sm text-[#526068] max-w-xs">
                  Interactive map preview is unavailable because the Google Maps
                  key is not configured. Your GPS coordinates can still be
                  shared.
                </p>
                <a
                  href={buildGoogleMapsExternalUrl(
                    activeCoords.lat,
                    activeCoords.lng,
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4B565D] underline underline-offset-2"
                >
                  Open coordinates in Google Maps
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}

            <button
              type="button"
              disabled={locating}
              onClick={requestCurrentPosition}
              className="absolute bottom-3 right-3 z-10 min-h-[38px] px-3.5 rounded-full bg-white text-[#0E1C21] border border-[#E4E8EB] shadow-md hover:bg-[#F4F6F7] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 transition-colors"
            >
              {locating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#4B565D]" />
              ) : (
                <Crosshair className="w-3.5 h-3.5 text-[#C94626]" />
              )}
              <span>{locating ? 'Locating...' : 'My GPS'}</span>
            </button>
          </div>

          <div className="p-4 sm:p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-[#F4F6F7] px-3.5 py-2.5">
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-[#64747C]">
                  Selected pin · tap map to adjust
                </div>
                <div className="font-mono tabular-nums text-xs font-semibold text-[#0E1C21] truncate mt-0.5">
                  {formatCoords(activeCoords.lat, activeCoords.lng)}
                </div>
              </div>
              {typeof accuracyM === 'number' && (
                <span className="font-mono tabular-nums text-[11px] font-semibold text-[#4B565D] bg-white border border-[#E4E8EB] px-2.5 py-1 rounded-full shrink-0">
                  ±{accuracyM}m
                </span>
              )}
            </div>

            {gpsError && (
              <p
                role="status"
                className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2"
              >
                {gpsError}
              </p>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="chat-location-label"
                className="block text-xs font-semibold text-[#526068]"
              >
                Place label (optional)
              </label>
              <input
                id="chat-location-label"
                type="text"
                maxLength={LOCATION_LABEL_MAX_LEN}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g. Main gate entrance, Court 3, Coffee bar"
                className="w-full min-h-[42px] px-3.5 rounded-2xl bg-[#F4F6F7] border border-[#E4E8EB] focus:bg-white focus:border-[#4B565D] focus:outline-none text-sm text-[#0E1C21] placeholder:text-[#64747C] transition-colors"
              />
            </div>

            {sendError && (
              <p
                role="alert"
                className="text-xs text-[#B23B1E] bg-[#FDF1EE] border border-[#F3CBC1] rounded-xl px-3 py-2"
              >
                {sendError}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={sending}
                onClick={onClose}
                className="min-h-[42px] px-4 rounded-full bg-[#F4F6F7] hover:bg-[#E4E8EB] text-xs font-semibold text-[#526068] cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={sending || locating}
                className="min-h-[42px] px-5 rounded-full bg-[#4B565D] hover:bg-[#3B454B] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors shadow-xs"
              >
                {sending ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>{sending ? 'Sending...' : 'Send Location'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
