import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Plus,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  compressProfilePhoto,
  getSafePhotoList,
  MAX_PROFILE_PHOTOS,
  saveUserPhotos,
} from '../services/profilePhotoService';
import type { UserPhotoSet } from '../types/chat';

interface ProfilePhotosModalProps {
  isOpen: boolean;
  mode: 'edit' | 'view';
  uid: string;
  displayName: string;
  photoSet: UserPhotoSet | null;
  onClose: () => void;
}

export const ProfilePhotosModal: React.FC<ProfilePhotosModalProps> = ({
  isOpen,
  mode,
  uid,
  displayName,
  photoSet,
  onClose,
}) => {
  const [photos, setPhotos] = useState<string[]>([]);
  const [primaryIndex, setPrimaryIndex] = useState<number>(0);
  const [activeViewIndex, setActiveViewIndex] = useState<number>(0);
  const [processing, setProcessing] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const list = getSafePhotoList(photoSet);
    const safePrimary =
      photoSet && photoSet.primaryIndex >= 0 && photoSet.primaryIndex < list.length
        ? photoSet.primaryIndex
        : 0;
    setPhotos(list);
    setPrimaryIndex(safePrimary);
    setActiveViewIndex(safePrimary);
    setErrorMsg('');
  }, [isOpen, photoSet]);

  if (!isOpen) return null;

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const remaining = MAX_PROFILE_PHOTOS - photos.length;
    if (remaining <= 0) {
      setErrorMsg(`You can add up to ${MAX_PROFILE_PHOTOS} profile photos.`);
      return;
    }

    setErrorMsg('');
    setProcessing(true);
    try {
      const selected = Array.from(files).slice(0, remaining);
      const compressed: string[] = [];
      for (const file of selected) {
        const dataUrl = await compressProfilePhoto(file);
        compressed.push(dataUrl);
      }
      setPhotos((prev) => [...prev, ...compressed].slice(0, MAX_PROFILE_PHOTOS));
      if (files.length > remaining) {
        setErrorMsg(
          `Only ${remaining} more photo${remaining === 1 ? '' : 's'} added (max ${MAX_PROFILE_PHOTOS}).`,
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not process the selected photo.',
      );
    } finally {
      setProcessing(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleRemove = (index: number) => {
    setPhotos((prev) => {
      const next = prev.filter((_, i) => i !== index);
      setPrimaryIndex((cur) => {
        if (next.length === 0) return 0;
        if (cur === index) return 0;
        if (cur > index) return cur - 1;
        return cur;
      });
      return next;
    });
    setErrorMsg('');
  };

  const handleSave = async () => {
    setErrorMsg('');
    setSaving(true);
    try {
      await saveUserPhotos(uid, photos, primaryIndex);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not save profile photos.',
      );
    } finally {
      setSaving(false);
    }
  };

  if (mode === 'view') {
    const viewPhotos = getSafePhotoList(photoSet);
    const currentUrl = viewPhotos[activeViewIndex] ?? null;

    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
        role="dialog"
        aria-modal="true"
        aria-label={`${displayName}'s profile photos`}
        onClick={onClose}
      >
        <div
          className="relative w-full max-w-md rounded-3xl bg-[#0B1A1F] border border-white/15 overflow-hidden shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-5 py-3.5 flex items-center justify-between gap-3 border-b border-white/10 text-white">
            <div className="min-w-0">
              <h2 className="font-display text-sm font-bold truncate">
                {displayName}
              </h2>
              <p className="text-[11px] text-white/65">
                {viewPhotos.length > 0
                  ? `Photo ${activeViewIndex + 1} of ${viewPhotos.length}`
                  : 'No profile photos'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close photo viewer"
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="relative aspect-square bg-black flex items-center justify-center">
            {currentUrl ? (
              <img
                src={currentUrl}
                alt={`${displayName} photo ${activeViewIndex + 1}`}
                className="w-full h-full object-cover"
              />
            ) : (
              <p className="text-xs text-white/60">No photos uploaded yet.</p>
            )}

            {viewPhotos.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setActiveViewIndex(
                      (i) => (i - 1 + viewPhotos.length) % viewPhotos.length,
                    )
                  }
                  aria-label="Previous photo"
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center cursor-pointer"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setActiveViewIndex((i) => (i + 1) % viewPhotos.length)
                  }
                  aria-label="Next photo"
                  className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center cursor-pointer"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </>
            )}
          </div>

          {viewPhotos.length > 1 && (
            <div className="px-4 py-3 flex items-center justify-center gap-2 bg-[#0B1A1F]">
              {viewPhotos.map((url, idx) => (
                <button
                  key={`${uid}-${idx}`}
                  type="button"
                  onClick={() => setActiveViewIndex(idx)}
                  aria-label={`View photo ${idx + 1}`}
                  className={`w-12 h-12 rounded-xl overflow-hidden border-2 transition-all cursor-pointer ${
                    idx === activeViewIndex
                      ? 'border-[#EC6A4A] scale-105'
                      : 'border-white/20 opacity-70 hover:opacity-100'
                  }`}
                >
                  <img
                    src={url}
                    alt={`${displayName} thumbnail ${idx + 1}`}
                    className="w-full h-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-photos-title"
    >
      <div className="w-full sm:max-w-md max-h-[90dvh] rounded-t-3xl sm:rounded-3xl bg-white border border-[#E4E8EB] shadow-2xl flex flex-col overflow-hidden">
        <div className="w-10 h-1 rounded-full bg-[#E4E8EB] mx-auto mt-3 sm:hidden shrink-0" />

        <div className="px-6 py-4 border-b border-[#E4E8EB] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-2xl bg-[#0B1A1F] text-[#EC6A4A] flex items-center justify-center">
              <Camera className="w-4 h-4" />
            </span>
            <div>
              <h2
                id="profile-photos-title"
                className="font-display text-base font-bold text-[#0E1C21]"
              >
                Profile Photos
              </h2>
              <p className="text-[11px] text-[#64747C]">
                Add up to {MAX_PROFILE_PHOTOS} photos ({photos.length}/
                {MAX_PROFILE_PHOTOS} used)
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={saving || processing}
            onClick={onClose}
            aria-label="Close profile photos modal"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-[#64747C] hover:text-[#0E1C21] hover:bg-[#F4F6F7] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4 overflow-y-auto">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => void handleFilesSelected(e.target.files)}
          />

          <div className="grid grid-cols-3 gap-3">
            {[0, 1, 2].map((slotIndex) => {
              const url = photos[slotIndex];
              const isPrimary = slotIndex === primaryIndex && Boolean(url);
              if (url) {
                return (
                  <div
                    key={`slot-${slotIndex}`}
                    className={`relative aspect-square rounded-2xl overflow-hidden border-2 bg-[#F4F6F7] ${
                      isPrimary ? 'border-[#C94626]' : 'border-[#E4E8EB]'
                    }`}
                  >
                    <img
                      src={url}
                      alt={`Profile photo ${slotIndex + 1}`}
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setPrimaryIndex(slotIndex)}
                      aria-label={
                        isPrimary
                          ? 'Primary profile photo'
                          : `Set photo ${slotIndex + 1} as primary`
                      }
                      title={isPrimary ? 'Main avatar' : 'Set as main avatar'}
                      className={`absolute top-1.5 left-1.5 w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors shadow-sm ${
                        isPrimary
                          ? 'bg-[#C94626] text-white'
                          : 'bg-black/55 hover:bg-black/75 text-white'
                      }`}
                    >
                      <Star
                        className="w-3.5 h-3.5"
                        fill={isPrimary ? 'currentColor' : 'none'}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemove(slotIndex)}
                      aria-label={`Remove photo ${slotIndex + 1}`}
                      className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-black/55 hover:bg-rose-600 text-white flex items-center justify-center cursor-pointer transition-colors shadow-sm"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                    {isPrimary && (
                      <span className="absolute bottom-1.5 left-1.5 right-1.5 text-center px-1.5 py-0.5 rounded-full bg-[#C94626]/90 text-white text-[9px] font-bold uppercase tracking-wide">
                        Main
                      </span>
                    )}
                  </div>
                );
              }

              const isNextSlot = slotIndex === photos.length;
              return (
                <button
                  key={`empty-${slotIndex}`}
                  type="button"
                  disabled={processing || saving || !isNextSlot}
                  onClick={() => fileInputRef.current?.click()}
                  className={`aspect-square rounded-2xl border-2 border-dashed flex flex-col items-center justify-center gap-1 text-center transition-colors ${
                    isNextSlot
                      ? 'border-[#C94626]/50 bg-[#FDF1EE]/50 hover:bg-[#FDF1EE] text-[#C94626] cursor-pointer'
                      : 'border-[#E4E8EB] bg-[#F4F6F7]/60 text-[#98A6AD] cursor-not-allowed'
                  }`}
                >
                  {processing && isNextSlot ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <Plus className="w-5 h-5" />
                  )}
                  <span className="text-[10px] font-semibold">
                    {processing && isNextSlot ? 'Adding...' : 'Add Photo'}
                  </span>
                </button>
              );
            })}
          </div>

          <p className="text-[11px] text-[#64747C] leading-relaxed">
            Tap the star on any photo to choose your main avatar shown across Chats, Contacts, and Connect. People can tap your photo to view all {MAX_PROFILE_PHOTOS}.
          </p>

          {errorMsg && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E4E8EB]">
            <button
              type="button"
              disabled={saving || processing}
              onClick={onClose}
              className="min-h-[40px] px-4 rounded-xl border border-[#E4E8EB] bg-white hover:bg-[#F4F6F7] text-xs font-semibold text-[#0E1C21] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving || processing}
              onClick={() => void handleSave()}
              className="min-h-[40px] px-5 rounded-xl bg-[#C94626] hover:bg-[#B23B1E] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Save Photos
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
