import React, { useEffect, useState } from 'react';
import { Clock, Loader2, Trash2, X } from 'lucide-react';
import {
  AVAILABILITY_PRESETS,
  AVAILABILITY_TEXT_MAX_LEN,
  clearUserAvailability,
  setUserAvailability,
} from '../services/availabilityService';
import type {
  AvailabilitySticker,
  UserAvailabilityStatus,
} from '../types/chat';
import { StickerIcon } from './AvailabilityBadge';

type DurationKey = '30m' | '1h' | '2h' | '4h' | 'today' | 'never' | 'custom';

const DURATION_OPTIONS: { key: DurationKey; label: string }[] = [
  { key: '30m', label: '30 min' },
  { key: '1h', label: '1 hour' },
  { key: '2h', label: '2 hours' },
  { key: '4h', label: '4 hours' },
  { key: 'today', label: 'Today' },
  { key: 'never', label: "Don't clear" },
  { key: 'custom', label: 'Pick time' },
];

function toDatetimeLocalValue(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

function computeExpiryMs(
  key: DurationKey,
  customDateTime: string,
): number | null {
  const now = Date.now();
  if (key === '30m') return now + 30 * 60 * 1000;
  if (key === '1h') return now + 60 * 60 * 1000;
  if (key === '2h') return now + 2 * 60 * 60 * 1000;
  if (key === '4h') return now + 4 * 60 * 60 * 1000;
  if (key === 'today') {
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    return end.getTime();
  }
  if (key === 'custom') {
    const parsed = new Date(customDateTime).getTime();
    return Number.isFinite(parsed) ? parsed : now + 60 * 60 * 1000;
  }
  return null;
}

interface SetAvailabilityModalProps {
  isOpen: boolean;
  uid: string;
  currentStatus: UserAvailabilityStatus | null;
  onClose: () => void;
}

export const SetAvailabilityModal: React.FC<SetAvailabilityModalProps> = ({
  isOpen,
  uid,
  currentStatus,
  onClose,
}) => {
  const [sticker, setSticker] = useState<AvailabilitySticker>('office');
  const [text, setText] = useState<string>('In office');
  const [durationKey, setDurationKey] = useState<DurationKey>('today');
  const [customDateTime, setCustomDateTime] = useState<string>(() =>
    toDatetimeLocalValue(new Date(Date.now() + 2 * 60 * 60 * 1000)),
  );
  const [saving, setSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    if (currentStatus) {
      setSticker(currentStatus.sticker);
      setText(currentStatus.text);
      if (currentStatus.expiresAt) {
        setDurationKey('custom');
        setCustomDateTime(
          toDatetimeLocalValue(new Date(currentStatus.expiresAt.toMillis())),
        );
      } else {
        setDurationKey('never');
      }
    } else {
      setSticker('office');
      setText('In office');
      setDurationKey('today');
      setCustomDateTime(
        toDatetimeLocalValue(new Date(Date.now() + 2 * 60 * 60 * 1000)),
      );
    }
  }, [isOpen, currentStatus]);

  if (!isOpen) return null;

  const handleSelectPreset = (
    nextSticker: AvailabilitySticker,
    presetLabel: string,
  ) => {
    setSticker(nextSticker);
    if (nextSticker === 'custom') {
      if (
        AVAILABILITY_PRESETS.some(
          (p) => p.sticker !== 'custom' && p.label === text,
        )
      ) {
        setText('');
      }
    } else {
      setText(presetLabel);
    }
    setErrorMsg('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const cleanText = text.trim();
    if (!cleanText) {
      setErrorMsg('Enter a short status note.');
      return;
    }

    const expiresAtMs = computeExpiryMs(durationKey, customDateTime);
    if (expiresAtMs !== null && expiresAtMs <= Date.now()) {
      setErrorMsg('Pick a future time for your status to clear.');
      return;
    }

    setSaving(true);
    try {
      await setUserAvailability(uid, {
        sticker,
        text: cleanText,
        expiresAtMs,
      });
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not update your status.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async () => {
    setErrorMsg('');
    setSaving(true);
    try {
      await clearUserAvailability(uid);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not clear status.',
      );
    } finally {
      setSaving(false);
    }
  };

  const activePreset =
    AVAILABILITY_PRESETS.find((p) => p.sticker === sticker) ??
    AVAILABILITY_PRESETS[0];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="set-availability-title"
    >
      <div className="w-full sm:max-w-md max-h-[90dvh] rounded-t-3xl sm:rounded-3xl bg-white border border-[#E4E8EB] shadow-2xl flex flex-col overflow-hidden">
        <div className="w-10 h-1 rounded-full bg-[#E4E8EB] mx-auto mt-3 sm:hidden shrink-0" />

        <div className="px-5 py-4 border-b border-[#E4E8EB] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <span
              className={`w-10 h-10 rounded-2xl border flex items-center justify-center ${activePreset.lightBg} ${activePreset.lightText}`}
            >
              <StickerIcon sticker={sticker} className="w-4 h-4" />
            </span>
            <div>
              <h2
                id="set-availability-title"
                className="font-display text-base font-bold text-[#0E1C21]"
              >
                Set your status
              </h2>
              <p className="text-[11px] text-[#64747C]">
                Shown under your name to friends and chats
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Close status modal"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-[#64747C] hover:text-[#0E1C21] hover:bg-[#F4F6F7] cursor-pointer transition-colors disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSave(e)}
          className="flex-1 overflow-y-auto p-5 space-y-4"
        >
          {/* Status Input with Live Sticker */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="avail-text"
                className="text-xs font-semibold text-[#526068]"
              >
                Status message
              </label>
              <span className="text-[10px] font-mono tabular-nums text-[#64747C]">
                {text.length}/{AVAILABILITY_TEXT_MAX_LEN}
              </span>
            </div>
            <div className="relative flex items-center">
              <span
                className={`absolute left-3 w-7 h-7 rounded-full border flex items-center justify-center pointer-events-none ${activePreset.lightBg} ${activePreset.lightText}`}
              >
                <StickerIcon sticker={sticker} className="w-3.5 h-3.5" />
              </span>
              <input
                id="avail-text"
                type="text"
                maxLength={AVAILABILITY_TEXT_MAX_LEN}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="What's your status?"
                className="w-full min-h-[48px] pl-12 pr-4 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm font-medium text-[#0E1C21] placeholder:text-[#64747C] transition-colors"
              />
            </div>
          </div>

          {/* Preset Stickers Grid */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[#526068]">
              Quick stickers
            </div>
            <div className="grid grid-cols-2 gap-2">
              {AVAILABILITY_PRESETS.map((preset) => {
                const selected = sticker === preset.sticker;
                return (
                  <button
                    key={preset.sticker}
                    type="button"
                    onClick={() =>
                      handleSelectPreset(preset.sticker, preset.label)
                    }
                    className={`min-h-[40px] px-3 py-2 rounded-2xl border flex items-center gap-2 text-left text-xs font-semibold cursor-pointer transition-all ${
                      selected
                        ? 'border-[#C94626] bg-[#FDF1EE] text-[#0E1C21] shadow-sm'
                        : 'border-[#E4E8EB] bg-white hover:bg-[#F4F6F7] text-[#526068]'
                    }`}
                  >
                    <span
                      className={`w-6 h-6 rounded-full border flex items-center justify-center shrink-0 ${preset.lightBg} ${preset.lightText}`}
                    >
                      <StickerIcon sticker={preset.sticker} className="w-3 h-3" />
                    </span>
                    <span className="truncate">{preset.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Duration / Clear After */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[#526068] inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[#C94626]" />
              Clear after
            </div>
            <div className="flex flex-wrap gap-1.5">
              {DURATION_OPTIONS.map((opt) => {
                const active = durationKey === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      setDurationKey(opt.key);
                      setErrorMsg('');
                    }}
                    className={`min-h-[34px] px-3 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#0B1A1F] text-white'
                        : 'bg-[#F4F6F7] text-[#526068] hover:text-[#0E1C21]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {durationKey === 'custom' && (
              <div className="pt-1">
                <input
                  type="datetime-local"
                  value={customDateTime}
                  min={toDatetimeLocalValue(new Date(Date.now() + 60000))}
                  onChange={(e) => setCustomDateTime(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-2xl bg-[#F4F6F7] border border-[#E4E8EB] focus:bg-white focus:border-[#C94626] focus:outline-none font-mono tabular-nums text-xs text-[#0E1C21]"
                />
              </div>
            )}
          </div>

          {errorMsg && (
            <p
              role="alert"
              className="text-xs text-[#B23B1E] bg-[#FDF1EE] border border-[#F3CBC1] rounded-2xl px-3.5 py-2.5"
            >
              {errorMsg}
            </p>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            {currentStatus ? (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleClear()}
                className="min-h-[42px] px-3.5 rounded-full border border-[#F3CBC1] bg-[#FDF1EE] text-[#B23B1E] hover:bg-[#F9E1DB] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-45"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={onClose}
                className="min-h-[42px] px-4 rounded-full border border-[#E4E8EB] text-xs font-semibold text-[#526068] hover:text-[#0E1C21] hover:bg-[#F4F6F7] cursor-pointer transition-colors disabled:opacity-45"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || !text.trim()}
                className="min-h-[42px] px-5 rounded-full bg-[#C94626] hover:bg-[#B23B1E] disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Saving...
                  </>
                ) : (
                  'Save Status'
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
