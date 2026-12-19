import React, { useState } from 'react';
import { Radio, X } from 'lucide-react';
import { createCommunity } from '../services/communityService';
import type { CommunityCategory, UserProfile } from '../types/chat';
import {
  COMMUNITY_CATEGORIES,
  COMMUNITY_DESC_MAX_LEN,
  COMMUNITY_LOCATION_MAX_LEN,
  COMMUNITY_NAME_MAX_LEN,
} from '../utils/social';

interface CreateCommunityModalProps {
  isOpen: boolean;
  myProfile: UserProfile;
  onClose: () => void;
  onCommunityCreated: (communityId: string) => void;
}

export const CreateCommunityModal: React.FC<CreateCommunityModalProps> = ({
  isOpen,
  myProfile,
  onClose,
  onCommunityCreated,
}) => {
  const [name, setName] = useState<string>('');
  const [category, setCategory] = useState<CommunityCategory>('neighborhood');
  const [location, setLocation] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [rawKeywords, setRawKeywords] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!name.trim()) {
      setErrorMsg('Enter a community channel name.');
      return;
    }

    setSubmitting(true);
    try {
      const id = await createCommunity(myProfile, {
        name,
        category,
        location,
        description,
        rawKeywords,
      });
      setName('');
      setLocation('');
      setDescription('');
      setRawKeywords('');
      setCategory('neighborhood');
      onCommunityCreated(id);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not create community.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-community-title"
    >
      <div className="w-full sm:max-w-lg max-h-[90dvh] rounded-t-3xl sm:rounded-3xl bg-white border border-[#E4E8EB] shadow-2xl flex flex-col overflow-hidden">
        <div className="w-10 h-1 rounded-full bg-[#E4E8EB] mx-auto mt-3 sm:hidden shrink-0" />

        <div className="px-6 py-4 border-b border-[#E4E8EB] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-2xl bg-[#0B1A1F] flex items-center justify-center text-[#EC6A4A]">
              <Radio className="w-4 h-4" />
            </span>
            <h2
              id="create-community-title"
              className="font-display text-lg font-bold text-[#0E1C21]"
            >
              Create local community
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-[#64747C] hover:text-[#0E1C21] hover:bg-[#F4F6F7] cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex-1 overflow-y-auto p-6 space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="comm-name" className="block text-xs font-semibold text-[#526068]">
              Channel name
            </label>
            <input
              id="comm-name"
              type="text"
              maxLength={COMMUNITY_NAME_MAX_LEN}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Indiranagar Badminton Updates"
              autoFocus
              className="w-full min-h-[46px] px-4 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-[15px] text-[#0E1C21] placeholder:text-[#64747C] transition-colors"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="comm-category" className="block text-xs font-semibold text-[#526068]">
                Topic
              </label>
              <select
                id="comm-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as CommunityCategory)}
                className="w-full min-h-[46px] px-3.5 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] transition-colors"
              >
                {COMMUNITY_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value} className="bg-white text-[#0E1C21]">
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="comm-location" className="block text-xs font-semibold text-[#526068]">
                Area / City
              </label>
              <input
                id="comm-location"
                type="text"
                maxLength={COMMUNITY_LOCATION_MAX_LEN}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g. Koramangala, Bengaluru"
                className="w-full min-h-[46px] px-4 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] placeholder:text-[#64747C] transition-colors"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="comm-desc" className="block text-xs font-semibold text-[#526068]">
              About this channel
            </label>
            <textarea
              id="comm-desc"
              rows={2}
              maxLength={COMMUNITY_DESC_MAX_LEN}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Share local updates, meetups, court alerts, or recommendations."
              className="w-full px-4 py-3 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] placeholder:text-[#64747C] resize-none transition-colors"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="comm-keywords" className="block text-xs font-semibold text-[#526068]">
              Search keywords (comma-separated)
            </label>
            <input
              id="comm-keywords"
              type="text"
              value={rawKeywords}
              onChange={(e) => setRawKeywords(e.target.value)}
              placeholder="badminton, shuttle, weekends, indiranagar"
              className="w-full min-h-[46px] px-4 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] placeholder:text-[#64747C] transition-colors"
            />
            <p className="text-[11px] text-[#64747C]">
              People can discover and join your channel by searching any of these
              keywords.
            </p>
          </div>

          {errorMsg && (
            <p
              role="alert"
              className="text-sm text-[#B23B1E] bg-[#FDF1EE] border border-[#F3CBC1] rounded-2xl px-3.5 py-2.5"
            >
              {errorMsg}
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-5 rounded-full border border-[#E4E8EB] text-sm font-semibold text-[#526068] hover:text-[#0E1C21] hover:bg-[#F4F6F7] cursor-pointer transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] px-6 rounded-full bg-[#C94626] hover:bg-[#B23B1E] disabled:opacity-50 text-white font-semibold text-sm cursor-pointer transition-colors"
            >
              {submitting ? 'Creating...' : 'Create Channel'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
