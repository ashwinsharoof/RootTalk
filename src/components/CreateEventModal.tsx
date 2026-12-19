import React, { useEffect, useState } from 'react';
import { CalendarPlus, X } from 'lucide-react';
import { createLocalEvent } from '../services/eventService';
import type { EventCategory, UserProfile } from '../types/chat';
import {
  EVENT_CATEGORIES,
  EVENT_LOCATION_MAX_LEN,
  EVENT_MAX_PLAYERS,
  EVENT_MIN_PLAYERS,
  EVENT_NOTE_MAX_LEN,
  EVENT_TITLE_MAX_LEN,
  getTodayIsoDate,
} from '../utils/social';

interface CreateEventModalProps {
  isOpen: boolean;
  defaultCategory: EventCategory;
  myProfile: UserProfile;
  onClose: () => void;
  onEventCreated: (eventId: string, category: EventCategory) => void;
}

export const CreateEventModal: React.FC<CreateEventModalProps> = ({
  isOpen,
  defaultCategory,
  myProfile,
  onClose,
  onEventCreated,
}) => {
  const [category, setCategory] = useState<EventCategory>(defaultCategory);
  const [title, setTitle] = useState<string>('');
  const [location, setLocation] = useState<string>('');
  const [eventDate, setEventDate] = useState<string>(getTodayIsoDate());
  const [eventTime, setEventTime] = useState<string>('18:30');
  const [maxPlayers, setMaxPlayers] = useState<number>(4);
  const [note, setNote] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  useEffect(() => {
    if (isOpen) {
      setCategory(defaultCategory);
      setEventDate(getTodayIsoDate());
    }
  }, [isOpen, defaultCategory]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!title.trim()) {
      setErrorMsg('Add a short title for your game or meetup.');
      return;
    }
    if (!location.trim()) {
      setErrorMsg('Enter the location or venue.');
      return;
    }

    setSubmitting(true);
    try {
      const eventId = await createLocalEvent(myProfile, {
        title,
        category,
        note,
        location,
        eventDate,
        eventTime,
        maxPlayers,
      });
      setTitle('');
      setLocation('');
      setNote('');
      setMaxPlayers(4);
      onEventCreated(eventId, category);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not create event.',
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
      aria-labelledby="create-event-title"
    >
      <div className="w-full sm:max-w-lg max-h-[90dvh] rounded-t-3xl sm:rounded-3xl bg-white border border-[#E4E8EB] shadow-2xl flex flex-col overflow-hidden">
        <div className="w-10 h-1 rounded-full bg-[#E4E8EB] mx-auto mt-3 sm:hidden shrink-0" />

        <div className="px-6 py-4 border-b border-[#E4E8EB] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-2xl bg-[#0B1A1F] flex items-center justify-center text-[#EC6A4A]">
              <CalendarPlus className="w-4 h-4" />
            </span>
            <h2
              id="create-event-title"
              className="font-display text-lg font-bold text-[#0E1C21]"
            >
              Host an event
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="ev-category" className="block text-xs font-semibold text-[#526068]">
                Category
              </label>
              <select
                id="ev-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as EventCategory)}
                className="w-full min-h-[46px] px-3.5 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] transition-colors"
              >
                {EVENT_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value} className="bg-white text-[#0E1C21]">
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="ev-max" className="block text-xs font-semibold text-[#526068]">
                Max players
              </label>
              <input
                id="ev-max"
                type="number"
                min={EVENT_MIN_PLAYERS}
                max={EVENT_MAX_PLAYERS}
                value={maxPlayers}
                onChange={(e) => setMaxPlayers(Number(e.target.value) || 2)}
                className="w-full min-h-[46px] px-4 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none font-mono tabular-nums text-sm text-[#0E1C21] transition-colors"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="ev-title" className="block text-xs font-semibold text-[#526068]">
              Title
            </label>
            <input
              id="ev-title"
              type="text"
              maxLength={EVENT_TITLE_MAX_LEN}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Evening Badminton Doubles"
              autoFocus
              className="w-full min-h-[46px] px-4 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-[15px] text-[#0E1C21] placeholder:text-[#64747C] transition-colors"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="ev-location" className="block text-xs font-semibold text-[#526068]">
              Location / Venue
            </label>
            <input
              id="ev-location"
              type="text"
              maxLength={EVENT_LOCATION_MAX_LEN}
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="e.g. PlayArena Court 3, Indiranagar"
              className="w-full min-h-[46px] px-4 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] placeholder:text-[#64747C] transition-colors"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="ev-date" className="block text-xs font-semibold text-[#526068]">
                Date
              </label>
              <input
                id="ev-date"
                type="date"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                className="w-full min-h-[46px] px-3.5 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none font-mono tabular-nums text-sm text-[#0E1C21] transition-colors"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="ev-time" className="block text-xs font-semibold text-[#526068]">
                Start time
              </label>
              <input
                id="ev-time"
                type="time"
                value={eventTime}
                onChange={(e) => setEventTime(e.target.value)}
                className="w-full min-h-[46px] px-3.5 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none font-mono tabular-nums text-sm text-[#0E1C21] transition-colors"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="ev-note" className="block text-xs font-semibold text-[#526068]">
              Note for players (optional)
            </label>
            <textarea
              id="ev-note"
              rows={2}
              maxLength={EVENT_NOTE_MAX_LEN}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Today I'm playing badminton here—bringing feather shuttles, all levels welcome!"
              className="w-full px-4 py-3 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] placeholder:text-[#64747C] resize-none transition-colors"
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
              {submitting ? 'Posting...' : 'Publish Event'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
