import React, { useEffect, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  Loader2,
  Smartphone,
  UserCog,
  X,
} from 'lucide-react';
import { updateDisplayName } from '../services/chatService';
import type { UserProfile } from '../types/chat';
import { formatPhoneDisplay } from '../utils/phone';
import { DISPLAY_NAME_MAX_LEN } from '../utils/userId';

interface EditProfileModalProps {
  isOpen: boolean;
  profile: UserProfile;
  onClose: () => void;
  onProfileUpdated: (updated: UserProfile) => void;
  onOpenPhotos: () => void;
  onOpenLinkPhone: () => void;
}

export const EditProfileModal: React.FC<EditProfileModalProps> = ({
  isOpen,
  profile,
  onClose,
  onProfileUpdated,
  onOpenPhotos,
  onOpenLinkPhone,
}) => {
  const [nameInput, setNameInput] = useState<string>(profile.displayName);
  const [copiedId, setCopiedId] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [savedNotice, setSavedNotice] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  useEffect(() => {
    if (!isOpen) return;
    setNameInput(profile.displayName);
    setErrorMsg('');
    setSavedNotice(false);
  }, [isOpen, profile.displayName]);

  if (!isOpen) return null;

  const trimmedName = nameInput.trim();
  const isDirty = trimmedName !== profile.displayName.trim();

  const handleCopyId = async () => {
    try {
      await navigator.clipboard.writeText(profile.uniqueId);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSavedNotice(false);

    if (!trimmedName) {
      setErrorMsg('Display name cannot be empty.');
      return;
    }

    if (!isDirty) {
      onClose();
      return;
    }

    setSaving(true);
    try {
      const updated = await updateDisplayName(profile, trimmedName);
      onProfileUpdated(updated);
      setSavedNotice(true);
      window.setTimeout(() => {
        setSavedNotice(false);
        onClose();
      }, 600);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not update your profile name.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-profile-title"
    >
      <div className="w-full sm:max-w-md max-h-[92dvh] rounded-t-3xl sm:rounded-3xl bg-white border border-[#E4E8EB] shadow-2xl flex flex-col overflow-hidden">
        <div className="w-10 h-1 rounded-full bg-[#E4E8EB] mx-auto mt-3 sm:hidden shrink-0" />

        <div className="px-6 py-4 border-b border-[#E4E8EB] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-2xl bg-[#0B1A1F] text-[#EC6A4A] flex items-center justify-center">
              <UserCog className="w-4 h-4" />
            </span>
            <div>
              <h2
                id="edit-profile-title"
                className="font-display text-base font-bold text-[#0E1C21]"
              >
                Edit Profile
              </h2>
              <p className="text-[11px] text-[#64747C]">
                Update your name, photos &amp; phone number
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Close edit profile modal"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-[#64747C] hover:text-[#0E1C21] hover:bg-[#F4F6F7] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSaveName(e)}
          className="p-6 space-y-5 overflow-y-auto"
        >
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="edit-profile-name"
                className="block text-xs font-semibold text-[#526068]"
              >
                Profile name
              </label>
              <span className="font-mono tabular-nums text-[10px] text-[#64747C]">
                {nameInput.length}/{DISPLAY_NAME_MAX_LEN}
              </span>
            </div>
            <input
              id="edit-profile-name"
              type="text"
              maxLength={DISPLAY_NAME_MAX_LEN}
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Enter your name"
              autoFocus
              className="w-full min-h-[46px] px-4 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-[15px] text-[#0E1C21] placeholder:text-[#64747C] transition-colors"
            />
          </div>

          <div className="rounded-2xl bg-[#F4F6F7] border border-[#E4E8EB] p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-[#64747C]">
                  RootTalk ID
                </div>
                <div className="font-mono tabular-nums text-sm font-bold tracking-wider text-[#C94626]">
                  {profile.uniqueId}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleCopyId()}
                className="min-h-[34px] px-3 rounded-full bg-white border border-[#E4E8EB] hover:border-[#C94626]/40 text-xs font-semibold text-[#0E1C21] inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copiedId ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#1E7A50]" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-[#526068]" />
                    Copy
                  </>
                )}
              </button>
            </div>

            <div className="h-px bg-[#E4E8EB]" />

            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex items-center gap-2.5">
                <Smartphone className="w-4 h-4 text-[#C94626] shrink-0" />
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-[#64747C]">
                    Phone number
                  </div>
                  {profile.phoneNumber ? (
                    <div className="text-xs font-mono tabular-nums font-semibold text-[#0E1C21] inline-flex items-center gap-1.5">
                      <span>{formatPhoneDisplay(profile.phoneNumber)}</span>
                      <Check
                        className="w-3.5 h-3.5 text-[#1E7A50] shrink-0"
                        aria-label="Linked"
                      />
                    </div>
                  ) : (
                    <div className="text-xs text-[#64747C]">
                      Not linked (visible only via ID)
                    </div>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenLinkPhone();
                }}
                className="min-h-[34px] px-3 rounded-full bg-white border border-[#E4E8EB] hover:border-[#C94626]/40 text-xs font-semibold text-[#C94626] shrink-0 cursor-pointer"
              >
                {profile.phoneNumber ? 'Change' : 'Add'}
              </button>
            </div>

            <div className="h-px bg-[#E4E8EB]" />

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs text-[#0E1C21] font-medium">
                <Camera className="w-4 h-4 text-[#C94626] shrink-0" />
                <span>Profile photos (up to 3)</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenPhotos();
                }}
                className="min-h-[34px] px-3 rounded-full bg-white border border-[#E4E8EB] hover:border-[#C94626]/40 text-xs font-semibold text-[#0E1C21] shrink-0 cursor-pointer"
              >
                Manage
              </button>
            </div>
          </div>

          {errorMsg && (
            <p
              role="alert"
              className="text-xs text-[#B23B1E] bg-[#FDF1EE] border border-[#F3CBC1] rounded-2xl px-3.5 py-2.5"
            >
              {errorMsg}
            </p>
          )}

          {savedNotice && (
            <p className="text-xs text-[#1E7A50] bg-[#E8F4EF] border border-[#B8DEC9] rounded-2xl px-3.5 py-2.5 inline-flex items-center gap-1.5 w-full">
              <Check className="w-3.5 h-3.5" />
              Profile name updated!
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="min-h-[42px] px-5 rounded-full border border-[#E4E8EB] text-xs font-semibold text-[#526068] hover:text-[#0E1C21] hover:bg-[#F4F6F7] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !trimmedName}
              className="min-h-[42px] px-6 rounded-full bg-[#C94626] hover:bg-[#B23B1E] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {saving ? 'Saving...' : 'Save Name'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
