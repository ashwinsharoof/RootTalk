import React, { useState } from 'react';
import { Check, Copy, UserPlus, X } from 'lucide-react';
import {
  addSavedContact,
  lookupUserByUniqueId,
} from '../services/chatService';
import type { Contact } from '../types/chat';
import {
  DISPLAY_NAME_MAX_LEN,
  isValidUniqueId,
  normalizeUniqueId,
} from '../utils/userId';

interface AddContactModalProps {
  isOpen: boolean;
  ownerUid: string;
  ownerUniqueId: string;
  onClose: () => void;
  onContactAdded: (contact: Contact) => Promise<void>;
}

export const AddContactModal: React.FC<AddContactModalProps> = ({
  isOpen,
  ownerUid,
  ownerUniqueId,
  onClose,
  onContactAdded,
}) => {
  const [uniqueIdInput, setUniqueIdInput] = useState<string>('');
  const [nicknameInput, setNicknameInput] = useState<string>('');
  const [copiedMine, setCopiedMine] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  if (!isOpen) return null;

  const handleCopyOwnId = async () => {
    try {
      await navigator.clipboard.writeText(ownerUniqueId);
      setCopiedMine(true);
      window.setTimeout(() => setCopiedMine(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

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
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white border border-[#E4E8EB] shadow-2xl p-6 space-y-5">
        <div className="w-10 h-1 rounded-full bg-[#E4E8EB] mx-auto sm:hidden" />

        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-2xl bg-[#0B1A1F] flex items-center justify-center text-[#EC6A4A]">
              <UserPlus className="w-4 h-4" />
            </span>
            <h2
              id="add-contact-title"
              className="font-display text-lg font-bold text-[#0E1C21]"
            >
              Add contact by ID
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

        <form onSubmit={handleSubmit} className="space-y-4">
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

          {errorMsg && (
            <p
              role="alert"
              className="text-sm text-[#B23B1E] bg-[#FDF1EE] border border-[#F3CBC1] rounded-2xl px-3.5 py-2.5"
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
              disabled={loading}
              className="min-h-[44px] px-6 rounded-full bg-[#C94626] hover:bg-[#B23B1E] disabled:opacity-50 text-white font-semibold text-sm transition-colors cursor-pointer"
            >
              {loading ? 'Looking up...' : 'Add & Start Chat'}
            </button>
          </div>
        </form>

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
  );
};
