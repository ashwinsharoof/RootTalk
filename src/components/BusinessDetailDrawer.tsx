import React, { useCallback, useEffect, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
} from '@vis.gl/react-google-maps';
import {
  Bell,
  Check,
  CheckCircle2,
  Clock,
  Crosshair,
  ExternalLink,
  Film,
  Globe,
  Loader2,
  Lock,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  Radio,
  Share2,
  ShieldCheck,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteOwnBusinessReview,
  ensureBusinessChannel,
  fetchBusinessMediaBlobUrl,
  getCachedBusinessMediaUrl,
  observeBusinessReviews,
  submitVerifiedBusinessReview,
} from '../services/businessService';
import {
  buildGoogleMapsExternalUrl,
  formatCoords,
} from '../services/locationService';
import type {
  BusinessMediaItem,
  BusinessReview,
  DirectChatPeer,
  LocalBusiness,
  UserProfile,
} from '../types/chat';
import {
  calculateDistanceMeters,
  computeAverageRating,
  formatDistance,
  getFreshHighAccuracyPosition,
  REVIEW_CHECKIN_MAX_DISTANCE_METERS,
} from '../utils/geo';
import { formatDurationCompact } from '../utils/media';
import {
  getBusinessCategoryDisplayLabel,
  REVIEW_COMMENT_MAX_LEN,
} from '../utils/social';
import { formatRelativeDate, getInitials } from '../utils/userId';

const BusinessMediaTile: React.FC<{
  businessId: string;
  item: BusinessMediaItem;
  onExpandPhoto: (url: string, name: string) => void;
}> = ({ businessId, item, onExpandPhoto }) => {
  const [url, setUrl] = useState<string | null>(
    () => getCachedBusinessMediaUrl(businessId, item.id) ?? null,
  );
  const [failed, setFailed] = useState<boolean>(false);

  useEffect(() => {
    const cached = getCachedBusinessMediaUrl(businessId, item.id);
    if (cached) {
      setUrl(cached);
      setFailed(false);
      return;
    }
    let cancelled = false;
    setFailed(false);
    fetchBusinessMediaBlobUrl(businessId, item.id, item.mimeType)
      .then((resolved) => {
        if (!cancelled) setUrl(resolved);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [businessId, item.id, item.mimeType]);

  if (failed) {
    return (
      <div className="aspect-square rounded-2xl bg-[#F4F6F7] border border-[#E4E8EB] flex items-center justify-center text-[11px] text-[#64747C] p-2 text-center">
        Unavailable
      </div>
    );
  }

  if (!url) {
    return (
      <div className="aspect-square rounded-2xl bg-[#F4F6F7] border border-[#E4E8EB] flex items-center justify-center">
        <Loader2 className="w-4 h-4 animate-spin text-[#C94626]" />
      </div>
    );
  }

  if (item.mediaType === 'photo') {
    return (
      <button
        type="button"
        onClick={() => onExpandPhoto(url, item.fileName)}
        aria-label={`View photo ${item.fileName}`}
        className="relative aspect-square rounded-2xl overflow-hidden bg-[#0B1A1F] border border-[#E4E8EB] cursor-pointer group"
      >
        <img
          src={url}
          alt={item.fileName}
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
        />
      </button>
    );
  }

  return (
    <div className="relative aspect-square rounded-2xl overflow-hidden bg-[#0B1A1F] border border-[#E4E8EB]">
      <video
        src={url}
        controls
        playsInline
        preload="metadata"
        className="w-full h-full object-cover"
      />
      <div className="pointer-events-none absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-[#0B1A1F]/75 text-white text-[10px] font-mono tabular-nums inline-flex items-center gap-1">
        <Film className="w-2.5 h-2.5 text-[#EC6A4A]" />
        <span>{item.durationSec ? formatDurationCompact(item.durationSec) : 'Video'}</span>
      </div>
    </div>
  );
};

const MAPS_KEY_PRESENT = Boolean(
  (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim(),
);

interface BusinessDetailDrawerProps {
  business: LocalBusiness | null;
  myProfile: UserProfile;
  distanceFromUserM: number | null;
  onClose: () => void;
  onStartDirectChat?: (peer: DirectChatPeer) => void;
  isSubscribed?: boolean;
  subscribeBusy?: boolean;
  onToggleSubscribe?: (business: LocalBusiness) => Promise<void> | void;
  onOpenChannel?: (channelId: string) => void;
  onShare?: (business: LocalBusiness) => void;
}

type CheckInState =
  | { status: 'idle' }
  | { status: 'checking' }
  | {
      status: 'verified';
      lat: number;
      lng: number;
      distanceMeters: number;
      accuracyM?: number;
    }
  | {
      status: 'too-far';
      distanceMeters: number;
      accuracyM?: number;
    }
  | { status: 'error'; message: string };

export const BusinessDetailDrawer: React.FC<BusinessDetailDrawerProps> = ({
  business,
  myProfile,
  distanceFromUserM,
  onClose,
  onStartDirectChat,
  isSubscribed = false,
  subscribeBusy = false,
  onToggleSubscribe,
  onOpenChannel,
  onShare,
}) => {
  const [reviews, setReviews] = useState<BusinessReview[]>([]);
  const [reviewsLoaded, setReviewsLoaded] = useState<boolean>(false);
  const [checkIn, setCheckIn] = useState<CheckInState>({ status: 'idle' });
  const [rating, setRating] = useState<number>(5);
  const [comment, setComment] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string>('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [activatingChannel, setActivatingChannel] = useState<boolean>(false);
  const [channelError, setChannelError] = useState<string>('');
  const [expandedPhoto, setExpandedPhoto] = useState<{
    url: string;
    name: string;
  } | null>(null);

  useEffect(() => {
    setCheckIn({ status: 'idle' });
    setRating(5);
    setComment('');
    setSubmitError('');
    setChannelError('');
    setExpandedPhoto(null);
    if (!business) {
      setReviews([]);
      setReviewsLoaded(false);
      return;
    }
    setReviewsLoaded(false);
    return observeBusinessReviews(business.id, (list) => {
      setReviews(list);
      setReviewsLoaded(true);
    });
  }, [business?.id]);

  useEffect(() => {
    if (!business) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [business, onClose]);

  const handleVerifyLocation = useCallback(async () => {
    if (!business || business.ownerUid === myProfile.uid) return;
    setCheckIn({ status: 'checking' });
    setSubmitError('');
    try {
      const fresh = await getFreshHighAccuracyPosition();
      const distanceMeters = Math.round(
        calculateDistanceMeters(
          { lat: fresh.lat, lng: fresh.lng },
          { lat: business.lat, lng: business.lng },
        ),
      );
      if (distanceMeters <= REVIEW_CHECKIN_MAX_DISTANCE_METERS) {
        setCheckIn({
          status: 'verified',
          lat: fresh.lat,
          lng: fresh.lng,
          distanceMeters,
          accuracyM: fresh.accuracyM,
        });
      } else {
        setCheckIn({
          status: 'too-far',
          distanceMeters,
          accuracyM: fresh.accuracyM,
        });
      }
    } catch (err) {
      setCheckIn({
        status: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Could not verify your GPS location.',
      });
    }
  }, [business, myProfile.uid]);

  if (!business) return null;

  const avgRating = computeAverageRating(
    business.ratingSum,
    business.reviewCount,
  );
  const myReview = reviews.find((r) => r.reviewerUid === myProfile.uid) ?? null;
  const directionsUrl = buildGoogleMapsExternalUrl(business.lat, business.lng);
  const isOwner = business.ownerUid === myProfile.uid;

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isOwner || checkIn.status !== 'verified' || submitting) return;
    setSubmitting(true);
    setSubmitError('');
    try {
      await submitVerifiedBusinessReview(business, myProfile, {
        rating,
        comment,
        reviewerLat: checkIn.lat,
        reviewerLng: checkIn.lng,
      });
      setComment('');
      setRating(5);
      setCheckIn({ status: 'idle' });
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Could not publish review.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteReview = async (review: BusinessReview) => {
    if (deletingId) return;
    setDeletingId(review.id);
    try {
      await deleteOwnBusinessReview(business, review);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${business.name} details and reviews`}
      className="fixed inset-0 z-50 flex justify-end bg-[#0B1A1F]/55 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md h-full bg-white shadow-[-16px_0_48px_rgba(11,26,31,0.22)] flex flex-col overflow-hidden">
        <div className="rt-topo-surface text-white px-5 py-4 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#EC6A4A] mb-0.5">
              <span>
                {getBusinessCategoryDisplayLabel(
                  business.category,
                  business.customCategory,
                )}
              </span>
              {distanceFromUserM !== null && (
                <>
                  <span className="text-white/40">·</span>
                  <span className="font-mono tabular-nums text-white/80">
                    {formatDistance(distanceFromUserM)} away
                  </span>
                </>
              )}
            </div>
            <h2 className="font-display text-lg font-bold text-white leading-snug">
              {business.name}
            </h2>
            <div className="flex items-center gap-2 mt-1.5">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#C94626] text-white font-mono tabular-nums text-xs font-bold">
                <Star className="w-3 h-3 fill-white" />
                {business.reviewCount > 0 ? avgRating.toFixed(1) : 'New'}
              </span>
              <span className="text-xs text-white/75 font-mono tabular-nums">
                {business.reviewCount} verified review
                {business.reviewCount === 1 ? '' : 's'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onShare && (
              <button
                type="button"
                onClick={() => onShare(business)}
                aria-label="Share business to Status or Chat"
                title="Share to Status or Chat"
                className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
              >
                <Share2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close business details"
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {MAPS_KEY_PRESENT && (
            <div className="relative h-[156px] w-full rounded-2xl overflow-hidden bg-[#E9EDEF] border border-[#E4E8EB]">
              <GoogleMap
                mapId="DEMO_MAP_ID"
                internalUsageAttributionIds={[
                  'gmp_mcp_codeassist_v1_aistudio',
                ]}
                defaultZoom={16}
                defaultCenter={{ lat: business.lat, lng: business.lng }}
                center={{ lat: business.lat, lng: business.lng }}
                gestureHandling="cooperative"
                disableDefaultUI
                className="w-full h-full"
              >
                <AdvancedMarker
                  position={{ lat: business.lat, lng: business.lng }}
                  title={business.name}
                >
                  <Pin
                    background="#C94626"
                    borderColor="#8F2E16"
                    glyphColor="#FFFFFF"
                  />
                </AdvancedMarker>
              </GoogleMap>
            </div>
          )}

          <div className="space-y-2.5 text-sm text-[#0E1C21]">
            <div className="flex items-start gap-2.5">
              <MapPin className="w-4 h-4 text-[#C94626] mt-0.5 shrink-0" />
              <div className="min-w-0">
                <div>{business.address}</div>
                <div className="font-mono tabular-nums text-[11px] text-[#64747C] mt-0.5">
                  {formatCoords(business.lat, business.lng)}
                </div>
              </div>
            </div>

            {business.hours && (
              <div className="flex items-center gap-2.5 text-[#526068]">
                <Clock className="w-4 h-4 text-[#64747C] shrink-0" />
                <span>{business.hours}</span>
              </div>
            )}

            {business.contactPhone && (
              <div className="flex items-center gap-2.5 text-[#526068]">
                <Phone className="w-4 h-4 text-[#64747C] shrink-0" />
                <a
                  href={`tel:${business.contactPhone}`}
                  className="font-mono tabular-nums hover:text-[#C94626] underline-offset-2 hover:underline"
                >
                  {business.contactPhone}
                </a>
              </div>
            )}

            {business.website && /^https?:\/\//i.test(business.website) && (
              <div className="flex items-center gap-2.5 text-[#526068] min-w-0">
                <Globe className="w-4 h-4 text-[#64747C] shrink-0" />
                <a
                  href={business.website}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#C94626] hover:underline underline-offset-2 truncate"
                >
                  {business.website.replace(/^https?:\/\//i, '')}
                </a>
              </div>
            )}

            {business.contactEmail && (
              <div className="flex items-center gap-2.5 text-[#526068] min-w-0">
                <Mail className="w-4 h-4 text-[#64747C] shrink-0" />
                <a
                  href={`mailto:${business.contactEmail}`}
                  className="hover:text-[#C94626] underline-offset-2 hover:underline truncate"
                >
                  {business.contactEmail}
                </a>
              </div>
            )}

            {business.description && (
              <p className="text-sm text-[#526068] leading-relaxed pt-1">
                {business.description}
              </p>
            )}
          </div>

          {business.mediaItems && business.mediaItems.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-bold text-[#0E1C21]">
                  Photos & Videos
                </h3>
                <span className="font-mono tabular-nums text-[11px] text-[#64747C]">
                  {business.mediaItems.length} item
                  {business.mediaItems.length === 1 ? '' : 's'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {business.mediaItems.map((item) => (
                  <BusinessMediaTile
                    key={item.id}
                    businessId={business.id}
                    item={item}
                    onExpandPhoto={(url, name) => setExpandedPhoto({ url, name })}
                  />
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <a
              href={directionsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 min-w-[140px] min-h-[42px] px-4 rounded-full bg-[#0B1A1F] hover:bg-[#173038] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <span>Directions</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>

            {!isOwner && onStartDirectChat && (
              <button
                type="button"
                onClick={() =>
                  onStartDirectChat({
                    uid: business.ownerUid,
                    displayName: business.ownerName,
                    uniqueId: business.ownerUniqueId,
                  })
                }
                className="flex-1 min-w-[140px] min-h-[42px] px-4 rounded-full bg-[#F4F6F7] hover:bg-[#E4E8EB] text-[#0E1C21] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <MessageSquare className="w-3.5 h-3.5 text-[#C94626]" />
                <span>Message Listing</span>
              </button>
            )}
          </div>

          <div className="rounded-2xl bg-[#FDF1EE]/65 border border-[#F3CBC1] p-3.5 space-y-2.5">
            <div className="flex items-start gap-2.5">
              <span className="w-8 h-8 rounded-xl bg-[#C94626] text-white flex items-center justify-center shrink-0 mt-0.5">
                <Radio className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-bold text-[#0E1C21]">
                  Business Updates Channel
                </div>
                <p className="text-[11px] text-[#526068] leading-relaxed">
                  {isOwner
                    ? 'Post messages, photos, and special offers to all subscribers—even when they are away.'
                    : 'Subscribe to receive updates, photos, and offers in your Channels list even when away from this area.'}
                </p>
              </div>
            </div>

            {channelError && (
              <p
                role="alert"
                className="text-xs text-[#B23B1E] bg-white border border-[#F3CBC1] rounded-xl px-3 py-1.5"
              >
                {channelError}
              </p>
            )}

            {business.channelId ? (
              <div className="flex flex-wrap gap-2">
                {!isOwner && onToggleSubscribe && (
                  <button
                    type="button"
                    disabled={subscribeBusy}
                    onClick={() => void onToggleSubscribe(business)}
                    className={`flex-1 min-w-[130px] min-h-[38px] px-4 rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      isSubscribed
                        ? 'bg-white border border-[#E4E8EB] text-[#0E1C21] hover:bg-[#FDF1EE] hover:text-[#B23B1E]'
                        : 'bg-[#C94626] hover:bg-[#B23B1E] text-white'
                    }`}
                  >
                    {subscribeBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : isSubscribed ? (
                      <Check className="w-3.5 h-3.5 text-[#C94626]" />
                    ) : (
                      <Bell className="w-3.5 h-3.5" />
                    )}
                    <span>{isSubscribed ? 'Subscribed' : 'Subscribe'}</span>
                  </button>
                )}

                {onOpenChannel && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenChannel(business.channelId!);
                    }}
                    className="flex-1 min-w-[130px] min-h-[38px] px-4 rounded-full bg-[#0B1A1F] hover:bg-[#173038] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Radio className="w-3.5 h-3.5 text-[#EC6A4A]" />
                    <span>{isOwner ? 'Open My Channel' : 'View Updates'}</span>
                  </button>
                )}
              </div>
            ) : isOwner ? (
              <button
                type="button"
                disabled={activatingChannel}
                onClick={async () => {
                  setActivatingChannel(true);
                  setChannelError('');
                  try {
                    const chId = await ensureBusinessChannel(
                      business,
                      myProfile,
                    );
                    onClose();
                    onOpenChannel?.(chId);
                  } catch (err) {
                    setChannelError(
                      err instanceof Error
                        ? err.message
                        : 'Could not activate business channel.',
                    );
                  } finally {
                    setActivatingChannel(false);
                  }
                }}
                className="w-full min-h-[38px] px-4 rounded-full bg-[#C94626] hover:bg-[#B23B1E] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                {activatingChannel ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Radio className="w-3.5 h-3.5" />
                )}
                <span>Launch Business Channel</span>
              </button>
            ) : (
              <p className="text-[11px] text-[#64747C]">
                The owner has not launched their broadcast channel yet.
              </p>
            )}
          </div>

          <div className="border-t border-[#E4E8EB] pt-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#C94626]" />
                <h3 className="font-display text-sm font-bold text-[#0E1C21]">
                  On-Site Verified Reviews
                </h3>
              </div>
              <span className="font-mono tabular-nums text-[11px] text-[#64747C]">
                Within {REVIEW_CHECKIN_MAX_DISTANCE_METERS}m
              </span>
            </div>

            {myReview ? (
              <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-900 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>You posted a verified on-site review for this place.</span>
              </div>
            ) : isOwner ? (
              <div className="rounded-2xl bg-[#F4F6F7] border border-[#E4E8EB] px-3.5 py-3 text-xs text-[#526068] flex items-start gap-2.5">
                <Lock className="w-4 h-4 text-[#526068] mt-0.5 shrink-0" />
                <span>
                  You listed this business — only other visitors who are
                  physically on-site can leave reviews.
                </span>
              </div>
            ) : (
              <div className="rounded-2xl bg-[#F4F6F7] border border-[#E4E8EB] p-4 space-y-3">
                {checkIn.status === 'idle' && (
                  <>
                    <div className="flex items-start gap-2.5">
                      <Lock className="w-4 h-4 text-[#526068] mt-0.5 shrink-0" />
                      <p className="text-xs text-[#526068] leading-relaxed">
                        Reviews can only be submitted while you are physically
                        at <strong>{business.name}</strong> (within{' '}
                        {REVIEW_CHECKIN_MAX_DISTANCE_METERS} m). Remote reviews
                        are blocked.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleVerifyLocation()}
                      className="w-full min-h-[42px] px-4 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors shadow-xs"
                    >
                      <Crosshair className="w-3.5 h-3.5" />
                      <span>Verify My Location to Review</span>
                    </button>
                  </>
                )}

                {checkIn.status === 'checking' && (
                  <div className="flex items-center justify-center gap-2 py-3 text-xs font-medium text-[#526068]">
                    <Loader2 className="w-4 h-4 animate-spin text-[#C94626]" />
                    <span>Checking live high-accuracy GPS...</span>
                  </div>
                )}

                {checkIn.status === 'too-far' && (
                  <div className="space-y-3">
                    <div className="rounded-xl bg-[#FDF1EE] border border-[#F3CBC1] p-3 text-xs text-[#B23B1E] space-y-1">
                      <div className="font-bold flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 shrink-0" />
                        <span>Review locked — not at business location</span>
                      </div>
                      <p>
                        Your GPS shows you are{' '}
                        <strong className="font-mono tabular-nums">
                          {formatDistance(checkIn.distanceMeters)}
                        </strong>{' '}
                        away. Visit within{' '}
                        {REVIEW_CHECKIN_MAX_DISTANCE_METERS} m to unlock your
                        review.
                        {typeof checkIn.accuracyM === 'number'
                          ? ` (GPS accuracy ±${checkIn.accuracyM}m)`
                          : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleVerifyLocation()}
                        className="flex-1 min-h-[38px] px-3 rounded-full bg-white border border-[#E4E8EB] hover:bg-[#F4F6F7] text-xs font-semibold text-[#0E1C21] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Crosshair className="w-3.5 h-3.5 text-[#C94626]" />
                        <span>Re-check GPS</span>
                      </button>
                      <a
                        href={directionsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 min-h-[38px] px-3 rounded-full bg-[#0B1A1F] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                      >
                        <span>Go There</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                )}

                {checkIn.status === 'error' && (
                  <div className="space-y-2.5">
                    <p
                      role="alert"
                      className="text-xs text-[#B23B1E] bg-[#FDF1EE] border border-[#F3CBC1] rounded-xl px-3 py-2"
                    >
                      {checkIn.message}
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleVerifyLocation()}
                      className="w-full min-h-[38px] px-4 rounded-full bg-white border border-[#E4E8EB] text-xs font-semibold text-[#0E1C21] cursor-pointer"
                    >
                      Try GPS Verification Again
                    </button>
                  </div>
                )}

                {checkIn.status === 'verified' && (
                  <form
                    onSubmit={(e) => void handleSubmitReview(e)}
                    className="space-y-3"
                  >
                    <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-900 flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>
                        On-site verified ·{' '}
                        <strong className="font-mono tabular-nums">
                          {checkIn.distanceMeters} m
                        </strong>{' '}
                        from {business.name}
                      </span>
                    </div>

                    <div className="space-y-1">
                      <span className="text-xs font-semibold text-[#526068]">
                        Your rating
                      </span>
                      <div className="flex items-center gap-1">
                        {[1, 2, 3, 4, 5].map((value) => (
                          <button
                            key={value}
                            type="button"
                            onClick={() => setRating(value)}
                            aria-label={`Rate ${value} star${value === 1 ? '' : 's'}`}
                            className="p-1.5 rounded-full hover:bg-black/5 cursor-pointer transition-colors"
                          >
                            <Star
                              className={`w-6 h-6 ${
                                value <= rating
                                  ? 'fill-[#C94626] text-[#C94626]'
                                  : 'text-[#C2CBD0]'
                              }`}
                            />
                          </button>
                        ))}
                      </div>
                    </div>

                    <textarea
                      rows={3}
                      required
                      maxLength={REVIEW_COMMENT_MAX_LEN}
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      placeholder="Share your real experience from this visit..."
                      className="w-full p-3 rounded-2xl bg-white border border-[#E4E8EB] focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] resize-none"
                    />

                    {submitError && (
                      <p
                        role="alert"
                        className="text-xs text-[#B23B1E] bg-[#FDF1EE] border border-[#F3CBC1] rounded-xl px-3 py-2"
                      >
                        {submitError}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={submitting || !comment.trim()}
                      className="w-full min-h-[42px] px-4 rounded-full bg-[#C94626] hover:bg-[#B23B1E] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                    >
                      {submitting && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      )}
                      <span>
                        {submitting ? 'Publishing...' : 'Post Verified Review'}
                      </span>
                    </button>
                  </form>
                )}
              </div>
            )}

            <div className="space-y-2.5 pt-1">
              {!reviewsLoaded ? (
                <div className="text-xs text-[#64747C] py-3">
                  Loading reviews...
                </div>
              ) : reviews.length === 0 ? (
                <div className="text-xs text-[#64747C] py-4 text-center rounded-2xl bg-[#F4F6F7]/70 px-4">
                  No verified on-site reviews yet. Visit this place to leave the
                  first review.
                </div>
              ) : (
                reviews.map((rev) => (
                  <article
                    key={rev.id}
                    className="rounded-2xl bg-[#F4F6F7] p-3.5 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-full bg-[#0B1A1F] text-white flex items-center justify-center text-[11px] font-bold shrink-0">
                          {getInitials(rev.reviewerName)}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#0E1C21] truncate">
                            {rev.reviewerName}
                          </div>
                          <div className="flex items-center gap-1.5 text-[11px] text-[#64747C] font-mono tabular-nums">
                            <span>{formatRelativeDate(rev.createdAt)}</span>
                            <span>·</span>
                            <span className="text-emerald-700 font-semibold inline-flex items-center gap-0.5">
                              <ShieldCheck className="w-3 h-3" />
                              {Math.round(rev.distanceMeters)}m on-site
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-lg bg-[#0B1A1F] text-white font-mono tabular-nums text-[11px] font-bold">
                          <Star className="w-2.5 h-2.5 fill-[#EC6A4A] text-[#EC6A4A]" />
                          {rev.rating}
                        </span>
                        {rev.reviewerUid === myProfile.uid && (
                          <button
                            type="button"
                            disabled={deletingId === rev.id}
                            onClick={() => void handleDeleteReview(rev)}
                            aria-label="Delete my review"
                            className="p-1.5 rounded-full text-[#64747C] hover:text-[#B23B1E] hover:bg-[#FDF1EE] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-sm text-[#0E1C21] leading-relaxed whitespace-pre-wrap break-words">
                      {rev.comment}
                    </p>
                  </article>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {expandedPhoto && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={expandedPhoto.name}
          className="fixed inset-0 z-[60] bg-[#0B1A1F]/90 flex items-center justify-center p-4"
          onClick={() => setExpandedPhoto(null)}
        >
          <button
            type="button"
            onClick={() => setExpandedPhoto(null)}
            aria-label="Close photo preview"
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={expandedPhoto.url}
            alt={expandedPhoto.name}
            className="max-w-full max-h-[88dvh] rounded-2xl object-contain shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
};
