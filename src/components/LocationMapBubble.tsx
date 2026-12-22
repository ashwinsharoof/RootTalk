import React from 'react';
import { AdvancedMarker, Map as GoogleMap, Pin } from '@vis.gl/react-google-maps';
import { ExternalLink, MapPin } from 'lucide-react';
import {
  buildGoogleMapsExternalUrl,
  formatCoords,
} from '../services/locationService';

const MAPS_KEY_PRESENT = Boolean(
  (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim(),
);

interface LocationMapBubbleProps {
  lat: number;
  lng: number;
  label?: string;
  accuracyM?: number;
  isMine: boolean;
}

export const LocationMapBubble: React.FC<LocationMapBubbleProps> = ({
  lat,
  lng,
  label,
  accuracyM,
  isMine,
}) => {
  const position = { lat, lng };
  const externalUrl = buildGoogleMapsExternalUrl(lat, lng);

  return (
    <div className="w-[244px] sm:w-[276px] space-y-2">
      <div className="relative h-[168px] w-full rounded-2xl overflow-hidden bg-[#E9EDEF] border border-black/10">
        {MAPS_KEY_PRESENT ? (
          <GoogleMap
            mapId="DEMO_MAP_ID"
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            defaultZoom={15}
            defaultCenter={position}
            center={position}
            gestureHandling="cooperative"
            disableDefaultUI
            className="w-full h-full"
          >
            <AdvancedMarker
              position={position}
              title={label || 'Shared location'}
            >
              <Pin
                background="#C94626"
                borderColor="#8F2E16"
                glyphColor="#FFFFFF"
              />
            </AdvancedMarker>
          </GoogleMap>
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 px-4 text-center text-[#526068]">
            <MapPin className="w-6 h-6 text-[#4B565D]" />
            <span className="text-xs font-medium">Location pin shared</span>
          </div>
        )}
      </div>

      <div className="px-1.5 space-y-1.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div
              className={`text-xs font-semibold flex items-start gap-1 ${
                isMine ? 'text-white' : 'text-[#0E1C21]'
              }`}
            >
              <MapPin className="w-3.5 h-3.5 shrink-0 text-[#EC6A4A] mt-0.5" />
              <span className="line-clamp-2 leading-snug">
                {label || 'Current location'}
              </span>
            </div>
            <div
              className={`font-mono tabular-nums text-[11px] mt-0.5 ${
                isMine ? 'text-white/80' : 'text-[#64747C]'
              }`}
            >
              {formatCoords(lat, lng)}
              {typeof accuracyM === 'number' ? ` · ±${accuracyM}m` : ''}
            </div>
          </div>
        </div>

        <a
          href={externalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={`w-full min-h-[34px] px-3 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
            isMine
              ? 'bg-white/15 hover:bg-white/25 text-white'
              : 'bg-white hover:bg-[#E9EDEF] text-[#0E1C21] border border-[#E4E8EB]'
          }`}
        >
          <span>Open in Google Maps</span>
          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
        </a>
      </div>
    </div>
  );
};
