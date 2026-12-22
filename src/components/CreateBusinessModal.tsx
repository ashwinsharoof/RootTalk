import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useMap,
  type MapMouseEvent,
} from '@vis.gl/react-google-maps';
import {
  Crosshair,
  Film,
  ImagePlus,
  Loader2,
  MapPin,
  Plus,
  Video,
  X,
} from 'lucide-react';
import {
  createLocalBusiness,
  type BusinessPendingMedia,
} from '../services/businessService';
import { formatCoords } from '../services/locationService';
import type { BusinessCategory, UserProfile } from '../types/chat';
import { getFreshHighAccuracyPosition } from '../utils/geo';
import {
  formatBytesCompact,
  formatDurationCompact,
  preparePhotoFile,
  prepareVideoFile,
} from '../utils/media';
import {
  BUSINESS_ADDRESS_MAX_LEN,
  BUSINESS_CATEGORIES,
  BUSINESS_CUSTOM_CATEGORY_MAX_LEN,
  BUSINESS_DESC_MAX_LEN,
  BUSINESS_EMAIL_MAX_LEN,
  BUSINESS_HOURS_MAX_LEN,
  BUSINESS_MAX_MEDIA_ITEMS,
  BUSINESS_NAME_MAX_LEN,
  BUSINESS_PHONE_MAX_LEN,
  BUSINESS_WEBSITE_MAX_LEN,
  getBusinessCategoryDisplayLabel,
} from '../utils/social';
import type { ShareableLocalPlace } from './ShareBusinessModal';

const MAPS_KEY_PRESENT = Boolean(
  (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim(),
);

const DEFAULT_MAP_CENTER = { lat: 12.9716, lng: 77.5946 };

interface DraftMediaItem extends BusinessPendingMedia {
  localId: string;
  previewUrl: string;
}

const MapPanHelper: React.FC<{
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
    map.setZoom(16);
  }, [map, lat, lng, seq]);
  return null;
};

interface CreateBusinessModalProps {
  isOpen: boolean;
  myProfile: UserProfile;
  initialCenter?: { lat: number; lng: number } | null;
  onClose: () => void;
  onBusinessCreated: (businessId: string, createdPlace: ShareableLocalPlace) => void;
}

export const CreateBusinessModal: React.FC<CreateBusinessModalProps> = ({
  isOpen,
  myProfile,
  initialCenter,
  onClose,
  onBusinessCreated,
}) => {
  const [name, setName] = useState<string>('');
  const [category, setCategory] = useState<BusinessCategory>('salon');
  const [customCategory, setCustomCategory] = useState<string>('');
  const [address, setAddress] = useState<string>('');
  const [hours, setHours] = useState<string>('');
  const [contactPhone, setContactPhone] = useState<string>('');
  const [website, setWebsite] = useState<string>('');
  const [contactEmail, setContactEmail] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [keywords, setKeywords] = useState<string>('');
  const [mediaDrafts, setMediaDrafts] = useState<DraftMediaItem[]>([]);
  const [preparingMedia, setPreparingMedia] = useState<boolean>(false);
  const [uploadProgressText, setUploadProgressText] = useState<string>('');
  const [pinCoords, setPinCoords] = useState<{ lat: number; lng: number }>(
    DEFAULT_MAP_CENTER,
  );
  const [panTarget, setPanTarget] = useState<{
    lat: number;
    lng: number;
    seq: number;
  } | null>(null);
  const [locating, setLocating] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string>('');

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const mediaDraftsRef = useRef<DraftMediaItem[]>([]);

  useEffect(() => {
    mediaDraftsRef.current = mediaDrafts;
  }, [mediaDrafts]);

  const revokeDraftUrls = useCallback((items: DraftMediaItem[]) => {
    for (const item of items) {
      URL.revokeObjectURL(item.previewUrl);
    }
  }, []);

  const detectCurrentLocation = useCallback(async () => {
    setLocating(true);
    setError('');
    try {
      const pos = await getFreshHighAccuracyPosition();
      const next = { lat: pos.lat, lng: pos.lng };
      setPinCoords(next);
      setPanTarget((prev) => ({
        ...next,
        seq: (prev?.seq ?? 0) + 1,
      }));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not read GPS location. Tap on the map to pin manually.',
      );
    } finally {
      setLocating(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setName('');
    setCategory('salon');
    setCustomCategory('');
    setAddress('');
    setHours('');
    setContactPhone('');
    setWebsite('');
    setContactEmail('');
    setDescription('');
    setKeywords('');
    setMediaDrafts((prev) => {
      revokeDraftUrls(prev);
      return [];
    });
    setPreparingMedia(false);
    setUploadProgressText('');
    setError('');
    const start = initialCenter ?? DEFAULT_MAP_CENTER;
    setPinCoords(start);
    setPanTarget((prev) => ({ ...start, seq: (prev?.seq ?? 0) + 1 }));
    if (!initialCenter) {
      void detectCurrentLocation();
    }
  }, [isOpen, initialCenter, detectCurrentLocation, revokeDraftUrls]);

  useEffect(() => {
    return () => {
      revokeDraftUrls(mediaDraftsRef.current);
    };
  }, [revokeDraftUrls]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, submitting, onClose]);

  if (!isOpen) return null;

  const handleMapClick = (e: MapMouseEvent) => {
    const ll = e.detail.latLng;
    if (!ll) return;
    setPinCoords({
      lat: Number(ll.lat.toFixed(6)),
      lng: Number(ll.lng.toFixed(6)),
    });
  };

  const handleMediaPick = async (
    fileList: FileList | null,
    mediaType: 'photo' | 'video',
  ) => {
    if (!fileList || fileList.length === 0) return;
    const remaining = BUSINESS_MAX_MEDIA_ITEMS - mediaDrafts.length;
    if (remaining <= 0) {
      setError(`You can attach up to ${BUSINESS_MAX_MEDIA_ITEMS} photos/videos.`);
      return;
    }

    setPreparingMedia(true);
    setError('');
    const selected = Array.from(fileList).slice(0, remaining);
    const added: DraftMediaItem[] = [];
    const failures: string[] = [];

    for (const file of selected) {
      try {
        const prepared =
          mediaType === 'photo'
            ? await preparePhotoFile(file)
            : await prepareVideoFile(file);
        added.push({
          localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          mediaType,
          prepared,
          previewUrl: URL.createObjectURL(prepared.blob),
        });
      } catch (err) {
        failures.push(
          `${file.name}: ${err instanceof Error ? err.message : 'Unsupported file.'}`,
        );
      }
    }

    if (added.length > 0) {
      setMediaDrafts((prev) =>
        [...prev, ...added].slice(0, BUSINESS_MAX_MEDIA_ITEMS),
      );
    }
    if (failures.length > 0) {
      setError(failures[0]);
    } else if (fileList.length > remaining) {
      setError(
        `Only ${remaining} more item${remaining === 1 ? '' : 's'} allowed (max ${BUSINESS_MAX_MEDIA_ITEMS} total).`,
      );
    }
    setPreparingMedia(false);
  };

  const handleRemoveMedia = (localId: string) => {
    setMediaDrafts((prev) => {
      const target = prev.find((i) => i.localId === localId);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((i) => i.localId !== localId);
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || preparingMedia) return;
    setError('');
    setUploadProgressText('');
    setSubmitting(true);
    try {
      const id = await createLocalBusiness(
        myProfile,
        {
          name,
          category,
          customCategory: category === 'other' ? customCategory : undefined,
          address,
          hours,
          contactPhone,
          website,
          contactEmail,
          description,
          rawKeywords: keywords,
          mediaFiles: mediaDrafts.map(({ mediaType, prepared }) => ({
            mediaType,
            prepared,
          })),
          lat: pinCoords.lat,
          lng: pinCoords.lng,
        },
        (completed, total) => {
          setUploadProgressText(`Uploading media ${Math.min(completed + 1, total)} of ${total}...`);
        },
      );
      onBusinessCreated(id, {
        id,
        name: name.trim(),
        categoryLabel: getBusinessCategoryDisplayLabel(
          category,
          category === 'other' ? customCategory.trim() : undefined,
        ),
        address: address.trim(),
        hours: hours.trim() || undefined,
        phone: contactPhone.trim() || undefined,
        description: description.trim() || undefined,
        lat: pinCoords.lat,
        lng: pinCoords.lng,
      });
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to add business listing.',
      );
    } finally {
      setSubmitting(false);
      setUploadProgressText('');
    }
  };

  const canSubmit =
    !submitting &&
    !preparingMedia &&
    Boolean(name.trim()) &&
    Boolean(address.trim()) &&
    contactPhone.trim().length >= 5 &&
    (category !== 'other' || Boolean(customCategory.trim()));

  const slotsLeft = BUSINESS_MAX_MEDIA_ITEMS - mediaDrafts.length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Add local business"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1A1F]/70 backdrop-blur-xs p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="w-full max-w-xl rounded-3xl bg-white border border-[#E4E8EB] shadow-[0_24px_60px_rgba(11,26,31,0.32)] overflow-hidden flex flex-col max-h-[92dvh]">
        <div className="rt-topo-surface text-white px-5 py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-full bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
              <MapPin className="w-4 h-4 text-[#EC6A4A]" />
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-white truncate">
                Add a Local Business
              </h2>
              <p className="text-[11px] text-white/75 truncate">
                Pin the exact spot — reviewers must verify within 200 m on site
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close add business dialog"
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="overflow-y-auto p-4 sm:p-5 space-y-4"
        >
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#526068]">
                Exact business location (tap map to move pin)
              </span>
              <span className="font-mono tabular-nums text-[11px] text-[#64747C]">
                {formatCoords(pinCoords.lat, pinCoords.lng)}
              </span>
            </div>

            <div className="relative h-[200px] w-full rounded-2xl overflow-hidden bg-[#E9EDEF] border border-[#E4E8EB]">
              {MAPS_KEY_PRESENT ? (
                <GoogleMap
                  mapId="DEMO_MAP_ID"
                  internalUsageAttributionIds={[
                    'gmp_mcp_codeassist_v1_aistudio',
                  ]}
                  defaultZoom={15}
                  defaultCenter={initialCenter ?? DEFAULT_MAP_CENTER}
                  onClick={handleMapClick}
                  gestureHandling="greedy"
                  disableDefaultUI
                  zoomControl
                  className="w-full h-full"
                >
                  <MapPanHelper target={panTarget} />
                  <AdvancedMarker position={pinCoords} title="Business pin">
                    <Pin
                      background="#C94626"
                      borderColor="#8F2E16"
                      glyphColor="#FFFFFF"
                    />
                  </AdvancedMarker>
                </GoogleMap>
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center gap-2 p-4 text-center text-xs text-[#526068]">
                  <MapPin className="w-6 h-6 text-[#C94626]" />
                  <span>
                    Map preview unavailable. GPS coordinates will still be
                    saved.
                  </span>
                </div>
              )}

              <button
                type="button"
                disabled={locating}
                onClick={() => void detectCurrentLocation()}
                className="absolute bottom-2.5 right-2.5 z-10 min-h-[34px] px-3 rounded-full bg-white border border-[#E4E8EB] shadow-md text-xs font-semibold text-[#0E1C21] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#F4F6F7]"
              >
                {locating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C94626]" />
                ) : (
                  <Crosshair className="w-3.5 h-3.5 text-[#C94626]" />
                )}
                <span>{locating ? 'Locating...' : 'Pin My GPS'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="biz-name"
                className="block text-xs font-semibold text-[#526068]"
              >
                Business name *
              </label>
              <input
                id="biz-name"
                type="text"
                required
                maxLength={BUSINESS_NAME_MAX_LEN}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Velvet Studio Salon"
                className="w-full min-h-[42px] px-3.5 rounded-2xl bg-[#F4F6F7] border border-[#E4E8EB] focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21]"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="biz-cat"
                className="block text-xs font-semibold text-[#526068]"
              >
                Category *
              </label>
              <select
                id="biz-cat"
                value={category}
                onChange={(e) => {
                  const next = e.target.value as BusinessCategory;
                  setCategory(next);
                  if (next !== 'other') setCustomCategory('');
                }}
                className="w-full min-h-[42px] px-3.5 rounded-2xl bg-[#F4F6F7] border border-[#E4E8EB] focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21]"
              >
                {BUSINESS_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {category === 'other' && (
            <div className="space-y-1">
              <label
                htmlFor="biz-custom-cat"
                className="block text-xs font-semibold text-[#526068]"
              >
                Enter your category *
              </label>
              <input
                id="biz-custom-cat"
                type="text"
                required
                maxLength={BUSINESS_CUSTOM_CATEGORY_MAX_LEN}
                value={customCategory}
                onChange={(e) => setCustomCategory(e.target.value)}
                placeholder="e.g. Pet Grooming, Tailor, Flower Shop"
                className="w-full min-h-[42px] px-3.5 rounded-2xl bg-[#FDF1EE]/50 border border-[#F3CBC1] focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21]"
              />
            </div>
          )}

          <div className="space-y-1">
            <label
              htmlFor="biz-address"
              className="block text-xs font-semibold text-[#526068]"
            >
              Street address / landmark *
            </label>
            <input
              id="biz-address"
              type="text"
              required
              maxLength={BUSINESS_ADDRESS_MAX_LEN}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="e.g. 12th Main Road, Indiranagar"
              className="w-full min-h-[42px] px-3.5 rounded-2xl bg-[#F4F6F7] border border-[#E4E8EB] focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="biz-phone"
                className="block text-xs font-semibold text-[#526068]"
              >
                Phone *
              </label>
              <input
                id="biz-phone"
                type="tel"
                required
                minLength={5}
                maxLength={BUSINESS_PHONE_MAX_LEN}
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="e.g. +91 98765 43210"
                className="w-full min-h-[42px] px-3.5 rounded-2xl bg-[#F4F6F7] border border-[#E4E8EB] focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21]"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="biz-hours"
                className="block text-xs font-semibold text-[#526068]"
              >
                Opening hours (optional)
              </label>
              <input
                id="biz-hours"
                type="text"
                maxLength={BUSINESS_HOURS_MAX_LEN}
                value={hours}
                onChange={(e) => setHours(e.target.value)}
                placeholder="e.g. Daily 9:30 AM – 8:30 PM"
                className="w-full min-h-[42px] px-3.5 rounded-2xl bg-[#F4F6F7] border border-[#E4E8EB] focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="biz-website"
                className="block text-xs font-semibold text-[#526068]"
              >
                Website (optional)
              </label>
              <input
                id="biz-website"
                type="text"
                inputMode="url"
                maxLength={BUSINESS_WEBSITE_MAX_LEN}
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="e.g. https://mybusiness.com"
                className="w-full min-h-[42px] px-3.5 rounded-2xl bg-[#F4F6F7] border border-[#E4E8EB] focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21]"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="biz-email"
                className="block text-xs font-semibold text-[#526068]"
              >
                Email address (optional)
              </label>
              <input
                id="biz-email"
                type="email"
                maxLength={BUSINESS_EMAIL_MAX_LEN}
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="e.g. hello@mybusiness.com"
                className="w-full min-h-[42px] px-3.5 rounded-2xl bg-[#F4F6F7] border border-[#E4E8EB] focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21]"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="biz-desc"
              className="block text-xs font-semibold text-[#526068]"
            >
              About & services (optional)
            </label>
            <textarea
              id="biz-desc"
              rows={2}
              maxLength={BUSINESS_DESC_MAX_LEN}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Haircuts, beard styling, spa, walk-ins welcome..."
              className="w-full p-3.5 rounded-2xl bg-[#F4F6F7] border border-[#E4E8EB] focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] resize-none"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="biz-keywords"
              className="block text-xs font-semibold text-[#526068]"
            >
              Search keywords (comma-separated, optional)
            </label>
            <input
              id="biz-keywords"
              type="text"
              value={keywords}
              onChange={(e) => setKeywords(e.target.value)}
              placeholder="e.g. haircut, bridal, unisex salon"
              className="w-full min-h-[42px] px-3.5 rounded-2xl bg-[#F4F6F7] border border-[#E4E8EB] focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21]"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#526068]">
                Photos & videos (optional)
              </span>
              <span className="font-mono tabular-nums text-[11px] text-[#64747C]">
                {mediaDrafts.length}/{BUSINESS_MAX_MEDIA_ITEMS}
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              <input
                ref={photoInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                multiple
                className="hidden"
                onChange={(e) => {
                  void handleMediaPick(e.target.files, 'photo');
                  e.target.value = '';
                }}
              />
              <input
                ref={videoInputRef}
                type="file"
                accept="video/mp4,video/webm,video/quicktime"
                multiple
                className="hidden"
                onChange={(e) => {
                  void handleMediaPick(e.target.files, 'video');
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={slotsLeft <= 0 || preparingMedia || submitting}
                onClick={() => photoInputRef.current?.click()}
                className="min-h-[38px] px-3.5 rounded-full bg-[#F4F6F7] hover:bg-[#E4E8EB] disabled:opacity-50 border border-[#E4E8EB] text-xs font-semibold text-[#0E1C21] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <ImagePlus className="w-3.5 h-3.5 text-[#C94626]" />
                <span>Add Photos</span>
              </button>
              <button
                type="button"
                disabled={slotsLeft <= 0 || preparingMedia || submitting}
                onClick={() => videoInputRef.current?.click()}
                className="min-h-[38px] px-3.5 rounded-full bg-[#F4F6F7] hover:bg-[#E4E8EB] disabled:opacity-50 border border-[#E4E8EB] text-xs font-semibold text-[#0E1C21] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Video className="w-3.5 h-3.5 text-[#C94626]" />
                <span>Add Videos</span>
              </button>
              {preparingMedia && (
                <span className="inline-flex items-center gap-1.5 text-xs text-[#64747C] self-center">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C94626]" />
                  Preparing...
                </span>
              )}
            </div>

            {mediaDrafts.length > 0 && (
              <div className="grid grid-cols-3 gap-2 pt-1">
                {mediaDrafts.map((item) => (
                  <div
                    key={item.localId}
                    className="relative aspect-square rounded-2xl overflow-hidden bg-[#0B1A1F] border border-[#E4E8EB]"
                  >
                    {item.mediaType === 'photo' ? (
                      <img
                        src={item.previewUrl}
                        alt={item.prepared.fileName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <video
                        src={item.previewUrl}
                        muted
                        playsInline
                        preload="metadata"
                        className="w-full h-full object-cover"
                      />
                    )}
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleRemoveMedia(item.localId)}
                      aria-label={`Remove ${item.prepared.fileName}`}
                      className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-[#0B1A1F]/80 hover:bg-[#C94626] text-white flex items-center justify-center cursor-pointer transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                    <div className="absolute bottom-1 left-1 right-1 flex items-center justify-between gap-1 px-1.5 py-0.5 rounded-lg bg-[#0B1A1F]/70 text-white text-[10px] font-mono tabular-nums">
                      <span className="inline-flex items-center gap-1 truncate">
                        {item.mediaType === 'video' && (
                          <Film className="w-2.5 h-2.5 text-[#EC6A4A] shrink-0" />
                        )}
                        {item.mediaType === 'video' && item.prepared.durationSec
                          ? formatDurationCompact(item.prepared.durationSec)
                          : formatBytesCompact(item.prepared.totalBytes)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <p className="text-[11px] text-[#64747C]">
              JPEG, PNG, WebP, GIF photos (auto-compressed) or MP4/WebM/MOV clips up to 4 MB each.
            </p>
          </div>

          {error && (
            <p
              role="alert"
              className="text-xs text-[#B23B1E] bg-[#FDF1EE] border border-[#F3CBC1] rounded-xl px-3 py-2"
            >
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-[#64747C] truncate">
              {uploadProgressText}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="min-h-[42px] px-4 rounded-full bg-[#F4F6F7] hover:bg-[#E4E8EB] text-xs font-semibold text-[#526068] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!canSubmit}
                className="min-h-[42px] px-5 rounded-full bg-[#C94626] hover:bg-[#B23B1E] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                {submitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                <span>{submitting ? 'Saving...' : 'List Business'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
