import React, { useState } from 'react';
import { Check, Plus, Users, X } from 'lucide-react';
import { lookupUserByUniqueId } from '../services/chatService';
import {
  createGroupThread,
  type GroupMemberInput,
} from '../services/groupService';
import type { Contact, UserProfile } from '../types/chat';
import {
  GROUP_DESC_MAX_LEN,
  GROUP_MAX_MEMBERS,
  GROUP_NAME_MAX_LEN,
} from '../utils/social';
import {
  getInitials,
  isValidUniqueId,
  normalizeUniqueId,
} from '../utils/userId';

interface CreateGroupModalProps {
  isOpen: boolean;
  myProfile: UserProfile;
  contacts: Contact[];
  onClose: () => void;
  onGroupCreated: (groupId: string) => void;
}

export const CreateGroupModal: React.FC<CreateGroupModalProps> = ({
  isOpen,
  myProfile,
  contacts,
  onClose,
  onGroupCreated,
}) => {
  const [name, setName] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [selectedMap, setSelectedMap] = useState<Map<string, GroupMemberInput>>(
    () => new Map(),
  );
  const [idLookupInput, setIdLookupInput] = useState<string>('');
  const [lookupBusy, setLookupBusy] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  if (!isOpen) return null;

  const toggleContact = (contact: Contact) => {
    setSelectedMap((prev) => {
      const next = new Map(prev);
      if (next.has(contact.contactUid)) {
        next.delete(contact.contactUid);
      } else if (next.size < GROUP_MAX_MEMBERS - 1) {
        next.set(contact.contactUid, {
          uid: contact.contactUid,
          displayName: contact.nickname,
          uniqueId: contact.uniqueId,
        });
      }
      return next;
    });
  };

  const handleAddById = async () => {
    setErrorMsg('');
    const normalized = normalizeUniqueId(idLookupInput);
    if (!isValidUniqueId(normalized)) {
      setErrorMsg('Enter a valid RootTalk ID (format: RT-XXXX-XXXX).');
      return;
    }
    if (normalized === myProfile.uniqueId) {
      setErrorMsg('You are automatically added as the group admin.');
      return;
    }
    if (selectedMap.size >= GROUP_MAX_MEMBERS - 1) {
      setErrorMsg(`Groups can have up to ${GROUP_MAX_MEMBERS} members.`);
      return;
    }
    setLookupBusy(true);
    try {
      const entry = await lookupUserByUniqueId(normalized);
      if (!entry) {
        setErrorMsg('No RootTalk account found for that ID.');
        return;
      }
      setSelectedMap((prev) => {
        const next = new Map(prev);
        next.set(entry.uid, {
          uid: entry.uid,
          displayName: entry.displayName,
          uniqueId: entry.uniqueId,
        });
        return next;
      });
      setIdLookupInput('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to look up that ID.',
      );
    } finally {
      setLookupBusy(false);
    }
  };

  const removeSelected = (uid: string) => {
    setSelectedMap((prev) => {
      const next = new Map(prev);
      next.delete(uid);
      return next;
    });
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!name.trim()) {
      setErrorMsg('Enter a group name.');
      return;
    }
    setSubmitting(true);
    try {
      const groupId = await createGroupThread(
        myProfile,
        name,
        description,
        Array.from(selectedMap.values()),
      );
      setName('');
      setDescription('');
      setSelectedMap(new Map());
      setIdLookupInput('');
      onGroupCreated(groupId);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not create group.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const extraSelected = Array.from(selectedMap.values()).filter(
    (m) => !contacts.some((c) => c.contactUid === m.uid),
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-group-title"
    >
      <div className="w-full sm:max-w-lg max-h-[90dvh] rounded-t-3xl sm:rounded-3xl bg-white border border-[#E4E8EB] shadow-2xl flex flex-col overflow-hidden">
        <div className="w-10 h-1 rounded-full bg-[#E4E8EB] mx-auto mt-3 sm:hidden shrink-0" />

        <div className="px-6 py-4 border-b border-[#E4E8EB] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-2xl bg-[#0B1A1F] flex items-center justify-center text-[#EC6A4A]">
              <Users className="w-4 h-4" />
            </span>
            <h2
              id="create-group-title"
              className="font-display text-lg font-bold text-[#0E1C21]"
            >
              New group chat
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

        <form onSubmit={(e) => void handleCreate(e)} className="flex-1 overflow-y-auto p-6 space-y-5">
          <div className="space-y-1.5">
            <label htmlFor="group-name" className="block text-xs font-semibold text-[#526068]">
              Group name
            </label>
            <input
              id="group-name"
              type="text"
              maxLength={GROUP_NAME_MAX_LEN}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Weekend Badminton Crew"
              autoFocus
              className="w-full min-h-[46px] px-4 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-[15px] text-[#0E1C21] placeholder:text-[#64747C] transition-colors"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="group-desc" className="block text-xs font-semibold text-[#526068]">
              Description (optional)
            </label>
            <textarea
              id="group-desc"
              rows={2}
              maxLength={GROUP_DESC_MAX_LEN}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Court timings, plans, or group rules"
              className="w-full px-4 py-3 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] placeholder:text-[#64747C] resize-none transition-colors"
            />
          </div>

          <div className="space-y-2">
            <label htmlFor="group-add-id" className="block text-xs font-semibold text-[#526068]">
              Add someone by RootTalk ID
            </label>
            <div className="flex gap-2">
              <input
                id="group-add-id"
                type="text"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={16}
                value={idLookupInput}
                onChange={(e) => setIdLookupInput(e.target.value.toUpperCase())}
                placeholder="RT-XXXX-XXXX"
                className="flex-1 min-h-[44px] px-4 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none font-mono tabular-nums tracking-wider text-sm text-[#0E1C21] placeholder:text-[#64747C] transition-colors"
              />
              <button
                type="button"
                disabled={lookupBusy || !idLookupInput.trim()}
                onClick={() => void handleAddById()}
                className="min-h-[44px] px-4 rounded-full bg-[#0B1A1F] hover:bg-[#173038] text-white text-xs font-semibold disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <Plus className="w-4 h-4" />
                {lookupBusy ? 'Checking' : 'Add'}
              </button>
            </div>
          </div>

          {extraSelected.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#526068]">
                Added by ID ({extraSelected.length})
              </div>
              <div className="divide-y divide-[#E4E8EB] rounded-2xl bg-[#F4F6F7] border border-[#E4E8EB]">
                {extraSelected.map((member) => (
                  <div
                    key={member.uid}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#0E1C21] truncate">
                        {member.displayName}
                      </div>
                      {member.uniqueId && (
                        <div className="text-xs font-mono tabular-nums text-[#64747C]">
                          {member.uniqueId}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => removeSelected(member.uid)}
                      aria-label={`Remove ${member.displayName}`}
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full text-[#64747C] hover:text-[#B23B1E] hover:bg-[#FDF1EE] cursor-pointer transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-[#526068]">
              <span className="font-semibold">Select from contacts</span>
              <span className="font-mono tabular-nums text-[#64747C]">
                {selectedMap.size + 1} / {GROUP_MAX_MEMBERS} members
              </span>
            </div>
            {contacts.length === 0 ? (
              <p className="text-xs text-[#64747C] py-2">
                No saved contacts yet. You can create the group now and invite
                people by ID above or anytime later.
              </p>
            ) : (
              <div className="max-h-48 overflow-y-auto divide-y divide-[#E4E8EB] rounded-2xl bg-[#F4F6F7] border border-[#E4E8EB]">
                {contacts.map((contact) => {
                  const selected = selectedMap.has(contact.contactUid);
                  return (
                    <button
                      key={contact.contactUid}
                      type="button"
                      onClick={() => toggleContact(contact)}
                      className="w-full min-h-[54px] px-3.5 py-2 flex items-center gap-3 text-left hover:bg-white/70 transition-colors cursor-pointer"
                    >
                      <div className="w-9 h-9 rounded-full bg-[#0B1A1F] text-white flex items-center justify-center text-[11px] font-bold shrink-0">
                        {getInitials(contact.nickname)}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-semibold text-[#0E1C21] truncate">
                          {contact.nickname}
                        </div>
                        <div className="text-xs font-mono tabular-nums text-[#64747C] truncate">
                          {contact.uniqueId || 'RootTalk User'}
                        </div>
                      </div>
                      <span
                        className={`w-6 h-6 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                          selected
                            ? 'bg-[#C94626] border-[#C94626] text-white'
                            : 'border-[#CBD4D9] bg-white text-transparent'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" />
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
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
              {submitting ? 'Creating...' : 'Create Group'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
