import React, { useEffect, useState } from 'react';
import { CalendarClock, Clock, Loader2, MapPin, X } from 'lucide-react';
import { createConnectBooking } from '../services/connectService';
import type { ConnectExpert, UserProfile } from '../types/chat';
import {
  BOOKING_TOPIC_MAX_LEN,
  formatConnectPrice,
  getConnectCategoryLabel,
} from '../utils/connect';
import { getTodayIsoDate } from '../utils/social';
import { getInitials } from '../utils/userId';

interface ConnectBookingModalProps {
  expert: ConnectExpert | null;
  myProfile: UserProfile;
  onClose: () => void;
  onBooked: (bookingId: string) => void;
}

export const ConnectBookingModal: React.FC<ConnectBookingModalProps> = ({
  expert,
  myProfile,
  onClose,
  onBooked,
}) => {
  const [bookingDate, setBookingDate] = useState<string>(getTodayIsoDate());
  const [startTime, setStartTime] = useState<string>('11:00');
  const [topic, setTopic] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  useEffect(() => {
    if (expert) {
      setBookingDate(getTodayIsoDate());
      setStartTime('11:00');
      setTopic('');
      setErrorMsg('');
    }
  }, [expert]);

  if (!expert) return null;

  const rateLabel = formatConnectPrice(expert.hourlyRate, expert.currency);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    try {
      const bookingId = await createConnectBooking(myProfile, {
        expert,
        bookingDate,
        startTime,
        topic,
      });
      onBooked(bookingId);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not book session.',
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
      aria-labelledby="connect-booking-title"
    >
      <div className="w-full sm:max-w-md max-h-[90dvh] rounded-t-3xl sm:rounded-3xl bg-white border border-[#E4E8EB] shadow-2xl flex flex-col overflow-hidden">
        <div className="w-10 h-1 rounded-full bg-[#E4E8EB] mx-auto mt-3 sm:hidden shrink-0" />

        <div className="px-6 py-4 border-b border-[#E4E8EB] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-full bg-[#0B1A1F] text-white flex items-center justify-center text-xs font-bold shrink-0">
              {getInitials(expert.displayName)}
            </span>
            <div className="min-w-0">
              <h2
                id="connect-booking-title"
                className="font-display text-base font-bold text-[#0E1C21] truncate"
              >
                Book 1-Hr with {expert.displayName}
              </h2>
              <p className="text-[11px] text-[#64747C] truncate">
                {getConnectCategoryLabel(expert.category, expert.customCategory)} ·{' '}
                {expert.city}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close booking modal"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-[#64747C] hover:text-[#0E1C21] hover:bg-[#F4F6F7] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex-1 overflow-y-auto p-6 space-y-4"
        >
          <div className="rounded-2xl bg-[#F4F6F7] border border-[#E4E8EB] p-3.5 flex items-center justify-between gap-3">
            <div className="space-y-0.5 text-xs text-[#526068]">
              <div className="font-bold text-[#0E1C21] inline-flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[#C94626]" />
                60-Minute Consultation
              </div>
              <div className="inline-flex items-center gap-1 text-[11px] text-[#64747C]">
                <MapPin className="w-3 h-3" />
                {expert.city} · Call or chat in RootTalk
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="font-mono tabular-nums text-lg font-bold text-[#C94626]">
                {rateLabel}
              </div>
              <div className="text-[10px] text-[#64747C]">per hour</div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="bk-date" className="block text-xs font-semibold text-[#526068]">
                Date *
              </label>
              <input
                id="bk-date"
                type="date"
                min={getTodayIsoDate()}
                value={bookingDate}
                onChange={(e) => setBookingDate(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none font-mono tabular-nums text-sm text-[#0E1C21]"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="bk-time" className="block text-xs font-semibold text-[#526068]">
                Start time *
              </label>
              <input
                id="bk-time"
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none font-mono tabular-nums text-sm text-[#0E1C21]"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="bk-topic" className="block text-xs font-semibold text-[#526068]">
              What do you need help with? *
            </label>
            <textarea
              id="bk-topic"
              rows={3}
              maxLength={BOOKING_TOPIC_MAX_LEN}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g. Planning to start a hotel business in Salem — need guidance on location, budget, licensing, and menu setup."
              className="w-full px-4 py-3 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] placeholder:text-[#64747C] resize-none"
            />
          </div>

          {expert.hourlyRate > 0 && (
            <div className="rounded-2xl bg-[#FDF1EE] border border-[#F3CBC1] px-3.5 py-2.5 text-[11px] text-[#B23B1E] leading-relaxed">
              Booking request saved with {rateLabel}/hr fee.{' '}
              {expert.paymentNote
                ? expert.paymentNote
                : 'No card is charged online yet — coordinate direct payment with the expert once confirmed.'}
            </div>
          )}

          {errorMsg && (
            <p
              role="alert"
              className="text-xs text-[#B23B1E] bg-[#FDF1EE] border border-[#F3CBC1] rounded-2xl px-3.5 py-2.5"
            >
              {errorMsg}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-full border border-[#E4E8EB] text-xs font-semibold text-[#526068] hover:text-[#0E1C21] hover:bg-[#F4F6F7] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] px-5 rounded-full bg-[#C94626] hover:bg-[#B23B1E] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CalendarClock className="w-4 h-4" />
              )}
              Request 1-Hr Session
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
