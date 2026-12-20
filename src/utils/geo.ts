export const REVIEW_CHECKIN_MAX_DISTANCE_METERS = 200;

export const LOCAL_RANGE_OPTIONS_KM = [1, 2, 5, 10, 25] as const;
export const DEFAULT_LOCAL_RANGE_KM = 10;

export interface GeoPoint {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_METERS = 6371000;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Great-circle Haversine distance in meters between two WGS84 coordinates.
 */
export function calculateDistanceMeters(a: GeoPoint, b: GeoPoint): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
  return EARTH_RADIUS_METERS * c;
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '—';
  if (meters < 1000) {
    return `${Math.round(meters)} m`;
  }
  const km = meters / 1000;
  return km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
}

export function getFreshHighAccuracyPosition(
  deniedMessage = 'Location permission denied. Enable GPS access to verify you are at this business.',
): Promise<{
  lat: number;
  lng: number;
  accuracyM?: number;
}> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(
        new Error('GPS location access is not supported by this browser.'),
      );
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          lat: Number(position.coords.latitude.toFixed(6)),
          lng: Number(position.coords.longitude.toFixed(6)),
          accuracyM: Number.isFinite(position.coords.accuracy)
            ? Math.round(position.coords.accuracy)
            : undefined,
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(new Error(deniedMessage));
          return;
        }
        if (err.code === err.TIMEOUT) {
          reject(new Error('GPS signal timed out. Please try again.'));
          return;
        }
        reject(
          new Error('Unable to read your current GPS location right now.'),
        );
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      },
    );
  });
}

export function computeAverageRating(
  ratingSum: number,
  reviewCount: number,
): number {
  if (!reviewCount || reviewCount <= 0) return 0;
  return Math.min(5, Math.max(0, ratingSum / reviewCount));
}
