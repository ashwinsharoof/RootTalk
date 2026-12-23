import React, { useRef, useState } from 'react';
import {
  Check,
  Copy,
  Fingerprint,
  Loader2,
  Phone,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import {
  addSavedContact,
  lookupUserByUniqueId,
} from '../services/chatService';
import {
  lookupUserByPhone,
  matchAndSavePhoneContacts,
  selectAndSyncDeviceContacts,
} from '../services/phoneService';
import type { Contact, UserProfile } from '../types/chat';
import {
  COUNTRY_CODES,
  DEFAULT_COUNTRY_CODE,
  extractCountryCodeFromE164,
  formatPhoneDisplay,
  normalizePhoneToE164,
  parseVcfContacts,
  supportsContactPickerApi,
} from '../utils/phone';
import {
  DISPLAY_NAME_MAX_LEN,
  isValidUniqueId,
  normalizeUniqueId,
} from '../utils/userId';

interface AddContactModalProps {
  isOpen: boolean;
  myProfile: UserProfile;
  existingContactUids: Set<string>;
  onClose: () => void;
  onContactAdded: (contact: Contact) => Promise<void>;
}

export const AddContactModal: React.FC<AddContactModalProps> = ({
  isOpen,
  myProfile,
  existingContactUids,
  onClose,
  onContactAdded,
}) => {
  const [mode, setMode] = useState<'phone' | 'id'>('phone');
  const [countryCode, setCountryCode] = useState<string>(() =>
    extractCountryCodeFromE164(myProfile.phoneNumber) || DEFAULT_COUNTRY_CODE,
  );
  const [phoneInput, setPhoneInput] = useState<string>('');
  const [uniqueIdInput, setUniqueIdInput] = useState<string>('');
  const [nicknameInput, setNicknameInput] = useState<string>('');
  const [copiedMine, setCopiedMine] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [syncingBook, setSyncingBook] = useState<boolean>(false);
  const [syncMsg, setSyncMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const vcfInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const ownerUid = myProfile.uid;
  const ownerUniqueId = myProfile.uniqueId;
  const hasNativePicker = supportsContactPickerApi();

  const handleCopyOwnId = async () => {
    try {
      await navigator.clipboard.writeText(ownerUniqueId);
      setCopiedMine(true);
      window.setTimeout(() => setCopiedMine(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleSyncPhonebook = async () => {
    setErrorMsg('');
    setSyncMsg('');
    setSyncingBook(true);
    try {
      const result = await selectAndSyncDeviceContacts(
        myProfile,
        new Set(existingContactUids),
      );
      if (!result) return;
      if (result.addedContacts.length > 0) {
        setSyncMsg(
          `Added ${result.addedContacts.length} RootTalk contact${result.addedContacts.length === 1 ? '' : 's'} from your phone.`,
        );
      } else if (result.alreadySavedCount > 0) {
        setSyncMsg(
          `All ${result.alreadySavedCount} matched friend${result.alreadySavedCount === 1 ? '' : 's'} are already in your contacts.`,
        );
      } else {
        setSyncMsg(
          `Checked ${result.scannedCount} phone number${result.scannedCount === 1 ? '' : 's'} — none have added a RootTalk account yet. Share your ID (${ownerUniqueId}) to invite them.`,
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not sync phone contacts.',
      );
    } finally {
      setSyncingBook(false);
    }
  };

  const handleImportVcf = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    setErrorMsg('');
    setSyncMsg('');
    setSyncingBook(true);
    try {
      const text = await file.text();
      const entries = parseVcfContacts(text);
      if (entries.length === 0) {
        setErrorMsg('No valid phone numbers found in that .vcf contact file.');
        return;
      }
      const result = await matchAndSavePhoneContacts(
        myProfile,
        entries,
        new Set(existingContactUids),
      );
      if (result.addedContacts.length > 0) {
        setSyncMsg(
          `Added ${result.addedContacts.length} RootTalk contact${result.addedContacts.length === 1 ? '' : 's'} from ${file.name}.`,
        );
      } else {
        setSyncMsg(
          `Checked ${result.scannedCount} number${result.scannedCount === 1 ? '' : 's'} from ${file.name} — ${result.alreadySavedCount > 0 ? `${result.alreadySavedCount} already saved` : 'no new matches yet'}.`,
        );
      }
    } catch {
      setErrorMsg('Could not read the selected .vcf file.');
    } finally {
      setSyncingBook(false);
      if (vcfInputRef.current) {
        vcfInputRef.current.value = '';
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSyncMsg('');

    if (mode === 'phone') {
      const normalizedPhone = normalizePhoneToE164(phoneInput, countryCode);
      if (!normalizedPhone) {
        setErrorMsg('Enter a valid mobile number (e.g. 98765 43210).');
        return;
      }
      if (myProfile.phoneNumber && normalizedPhone === myProfile.phoneNumber) {
        setErrorMsg('This is your own linked phone number.');
        return;
      }

      setLoading(true);
      try {
        const entry = await lookupUserByPhone(normalizedPhone, countryCode);
        if (!entry) {
          setErrorMsg(
            `No RootTalk user found for ${formatPhoneDisplay(normalizedPhone)}. Ask them to add their phone number or connect using their RootTalk ID.`,
          );
          return;
        }
        if (entry.uid === ownerUid) {
          setErrorMsg('This is your own RootTalk account.');
          return;
        }
        const contact = await addSavedContact(ownerUid, entry, nicknameInput);
        await onContactAdded(contact);
        setPhoneInput('');
        setNicknameInput('');
        onClose();
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Could not add contact.',
        );
      } finally {
        setLoading(false);
      }
      return;
    }

    const normalized = normalizeUniqueId(uniqueIdInput);
    if (!isValidUniqueId(normalized)) {
      setErrorMsg('Enter a valid 4-digit RootTalk ID (e.g. 4821).');
      return;
    }
    if (normalized === ownerUniqueId) {
      setErrorMsg('This is your own RootTalk ID.');
      return;
    }

    setLoading(true);
    try {
      const entry = await lookupUserByUniqueId(normalized);
      if (!entry) {
        setErrorMsg(
          'No RootTalk account found for that ID. Double-check the digits (or legacy RT- code).',
        );
        return;
      }

      const contact = await addSavedContact(ownerUid, entry, nicknameInput);
      await onContactAdded(contact);
      setUniqueIdInput('');
      setNicknameInput('');
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not add contact.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-contact-title"
    >
      <div className="w-full sm:max-w-md max-h-[92dvh] rounded-t-3xl sm:rounded-3xl bg-white border border-[#E4E8EB] shadow-2xl flex flex-col overflow-hidden">
        <div className="w-10 h-1 rounded-full bg-[#E4E8EB] mx-auto mt-3 sm:hidden shrink-0" />

        <div className="px-6 pt-4 pb-3 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-2xl bg-[#0B1A1F] flex items-center justify-center text-[#EC6A4A]">
              <UserPlus className="w-4 h-4" />
            </span>
            <h2
              id="add-contact-title"
              className="font-display text-lg font-bold text-[#0E1C21]"
            >
              Add contact
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-[#64747C] hover:text-[#0E1C21] hover:bg-[#F4F6F7] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-6 pb-6 space-y-4 overflow-y-auto">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-[#F4F6F7]">
            <button
              type="button"
              onClick={() => {
                setMode('phone');
                setErrorMsg('');
              }}
              className={`min-h-[38px] rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                mode === 'phone'
                  ? 'bg-white text-[#0E1C21] shadow-sm'
                  : 'text-[#64747C] hover:text-[#0E1C21]'
              }`}
            >
              <Phone className="w-3.5 h-3.5" />
              By Phone
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('id');
                setErrorMsg('');
              }}
              className={`min-h-[38px] rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                mode === 'id'
                  ? 'bg-white text-[#0E1C21] shadow-sm'
                  : 'text-[#64747C] hover:text-[#0E1C21]'
              }`}
            >
              <Fingerprint className="w-3.5 h-3.5" />
              By ID
            </button>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {mode === 'phone' ? (
              <div className="space-y-1.5">
                <label
                  htmlFor="contact-phone-number"
                  className="block text-xs font-semibold text-[#526068]"
                >
                  Friend&apos;s phone number
                </label>
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Country code"
                    value={countryCode}
                    onChange={(e) => setCountryCode(e.target.value)}
                    className="min-h-[46px] px-3 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-xs font-semibold text-[#0E1C21] shrink-0"
                  >
                    {COUNTRY_CODES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code}
                      </option>
                    ))}
                  </select>
                  <input
                    id="contact-phone-number"
                    type="tel"
                    inputMode="tel"
                    maxLength={18}
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    placeholder="98765 43210"
                    autoFocus
                    className="flex-1 min-w-0 min-h-[46px] px-4 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none font-mono tabular-nums text-[15px] text-[#0E1C21] placeholder:text-[#64747C] transition-colors"
                  />
                </div>
                <p className="text-[11px] text-[#64747C]">
                  Finds anyone who added this phone number on RootTalk.
                </p>
              </div>
            ) : (
              <div className="space-y-1.5">
                <label
                  htmlFor="contact-unique-id"
                  className="block text-xs font-semibold text-[#526068]"
                >
                  RootTalk User ID
                </label>
                <input
                  id="contact-unique-id"
                  type="text"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={16}
                  value={uniqueIdInput}
                  onChange={(e) => setUniqueIdInput(e.target.value.toUpperCase())}
                  placeholder="e.g. 4821"
                  autoFocus
                  className="w-full min-h-[46px] px-4 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none font-mono tabular-nums tracking-wider text-[15px] text-[#0E1C21] placeholder:text-[#64747C] transition-colors"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="contact-nickname"
                className="block text-xs font-semibold text-[#526068]"
              >
                Nickname (optional)
              </label>
              <input
                id="contact-nickname"
                type="text"
                maxLength={DISPLAY_NAME_MAX_LEN}
                value={nicknameInput}
                onChange={(e) => setNicknameInput(e.target.value)}
                placeholder="Uses their profile name if left blank"
                className="w-full min-h-[46px] px-4 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-[15px] text-[#0E1C21] placeholder:text-[#64747C] transition-colors"
              />
            </div>

            {syncMsg && (
              <p
                role="status"
                className="text-xs text-[#1E7A50] bg-[#E8F4EF] border border-[#B8DEC9] rounded-2xl px-3.5 py-2.5 leading-relaxed"
              >
                {syncMsg}
              </p>
            )}

            {errorMsg && (
              <p
                role="alert"
                className="text-xs text-[#B23B1E] bg-[#FDF1EE] border border-[#F3CBC1] rounded-2xl px-3.5 py-2.5 leading-relaxed"
              >
                {errorMsg}
              </p>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-5 rounded-full border border-[#E4E8EB] text-sm font-semibold text-[#526068] hover:text-[#0E1C21] hover:bg-[#F4F6F7] transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading || syncingBook}
                className="min-h-[44px] px-6 rounded-full bg-[#C94626] hover:bg-[#B23B1E] disabled:opacity-50 text-white font-semibold text-sm transition-colors cursor-pointer"
              >
                {loading ? 'Looking up...' : 'Add & Start Chat'}
              </button>
            </div>
          </form>

          {mode === 'phone' && (
            <div className="pt-3 border-t border-[#E4E8EB] flex flex-wrap items-center gap-2">
              <input
                ref={vcfInputRef}
                type="file"
                accept=".vcf,text/vcard"
                className="hidden"
                onChange={(e) => void handleImportVcf(e.target.files)}
              />
              {hasNativePicker && (
                <button
                  type="button"
                  disabled={syncingBook}
                  onClick={() => void handleSyncPhonebook()}
                  className="flex-1 min-h-[38px] px-3.5 rounded-full bg-[#0B1A1F] hover:bg-[#173038] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {syncingBook ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Phone className="w-3.5 h-3.5 text-[#EC6A4A]" />
                  )}
                  Sync Phone Contacts
                </button>
              )}
              <button
                type="button"
                disabled={syncingBook}
                onClick={() => vcfInputRef.current?.click()}
                className="flex-1 min-h-[38px] px-3.5 rounded-full bg-[#F4F6F7] hover:bg-[#E4E8EB] text-[#0E1C21] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {syncingBook && !hasNativePicker ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5 text-[#C94626]" />
                )}
                Import .vcf
              </button>
            </div>
          )}

          <div className="pt-4 border-t border-[#E4E8EB] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-[#64747C]">
                Your RootTalk ID
              </div>
              <div className="font-mono tabular-nums text-xs font-bold tracking-wider text-[#0E1C21] truncate">
                {ownerUniqueId}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyOwnId()}
              className="min-h-[40px] px-4 rounded-full bg-[#F4F6F7] border border-[#E4E8EB] hover:border-[#C94626]/40 text-xs font-semibold text-[#0E1C21] inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
            >
              {copiedMine ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#C94626]" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[#526068]" />
                  Copy ID
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
