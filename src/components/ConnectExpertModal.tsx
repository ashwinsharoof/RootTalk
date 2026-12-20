import React, { useEffect, useState } from 'react';
import { Briefcase, Loader2, X } from 'lucide-react';
import { upsertExpertProfile } from '../services/connectService';
import type {
  ConnectCategory,
  ConnectCurrency,
  ConnectExpert,
  UserProfile,
} from '../types/chat';
import {
  CONNECT_BIO_MAX_LEN,
  CONNECT_CATEGORIES,
  CONNECT_CITY_MAX_LEN,
  CONNECT_CUSTOM_CATEGORY_MAX_LEN,
  CONNECT_HEADLINE_MAX_LEN,
  CONNECT_MAX_HOURLY_RATE,
  CONNECT_PAYMENT_NOTE_MAX_LEN,
} from '../utils/connect';

interface ConnectExpertModalProps {
  isOpen: boolean;
  myProfile: UserProfile;
  existingExpert: ConnectExpert | null;
  onClose: () => void;
  onSaved: () => void;
}

export const ConnectExpertModal: React.FC<ConnectExpertModalProps> = ({
  isOpen,
  myProfile,
  existingExpert,
  onClose,
  onSaved,
}) => {
  const [category, setCategory] = useState<ConnectCategory>('food-hospitality');
  const [customCategory, setCustomCategory] = useState<string>('');
  const [headline, setHeadline] = useState<string>('');
  const [skills, setSkills] = useState<string>('');
  const [city, setCity] = useState<string>('');
  const [experienceYears, setExperienceYears] = useState<number>(3);
  const [currency, setCurrency] = useState<ConnectCurrency>('INR');
  const [hourlyRate, setHourlyRate] = useState<number>(1000);
  const [paymentNote, setPaymentNote] = useState<string>('');
  const [bio, setBio] = useState<string>('');
  const [saving, setSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    if (existingExpert) {
      setCategory(existingExpert.category);
      setCustomCategory(existingExpert.customCategory ?? '');
      setHeadline(existingExpert.headline);
      setSkills(existingExpert.skills.join(', '));
      setCity(existingExpert.city);
      setExperienceYears(existingExpert.experienceYears);
      setCurrency(existingExpert.currency);
      setHourlyRate(existingExpert.hourlyRate);
      setPaymentNote(existingExpert.paymentNote ?? '');
      setBio(existingExpert.bio);
    } else {
      setCategory('food-hospitality');
      setCustomCategory('');
      setHeadline('');
      setSkills('');
      setCity('');
      setExperienceYears(3);
      setCurrency('INR');
      setHourlyRate(1000);
      setPaymentNote('');
      setBio('');
    }
  }, [isOpen, existingExpert]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSaving(true);
    try {
      await upsertExpertProfile(myProfile, existingExpert, {
        category,
        customCategory: category === 'other' ? customCategory : undefined,
        headline,
        rawSkills: skills,
        city,
        experienceYears,
        currency,
        hourlyRate,
        paymentNote,
        bio,
      });
      onSaved();
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not save expert profile.',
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
      aria-labelledby="connect-expert-title"
    >
      <div className="w-full sm:max-w-lg max-h-[92dvh] rounded-t-3xl sm:rounded-3xl bg-white border border-[#E4E8EB] shadow-2xl flex flex-col overflow-hidden">
        <div className="w-10 h-1 rounded-full bg-[#E4E8EB] mx-auto mt-3 sm:hidden shrink-0" />

        <div className="px-6 py-4 border-b border-[#E4E8EB] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-2xl bg-[#0B1A1F] text-[#EC6A4A] flex items-center justify-center">
              <Briefcase className="w-4 h-4" />
            </span>
            <div>
              <h2
                id="connect-expert-title"
                className="font-display text-lg font-bold text-[#0E1C21]"
              >
                {existingExpert ? 'Edit expert profile' : 'List your skills'}
              </h2>
              <p className="text-[11px] text-[#64747C]">
                Offer 1-hour paid consultations & publish courses
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-full text-[#64747C] hover:text-[#0E1C21] hover:bg-[#F4F6F7] cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex-1 overflow-y-auto p-6 space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="ex-cat" className="block text-xs font-semibold text-[#526068]">
                Category *
              </label>
              <select
                id="ex-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value as ConnectCategory)}
                className="w-full min-h-[44px] px-3.5 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21]"
              >
                {CONNECT_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="ex-city" className="block text-xs font-semibold text-[#526068]">
                City / Location *
              </label>
              <input
                id="ex-city"
                type="text"
                maxLength={CONNECT_CITY_MAX_LEN}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="e.g. Salem, Chennai"
                className="w-full min-h-[44px] px-4 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] placeholder:text-[#64747C]"
              />
            </div>
          </div>

          {category === 'other' && (
            <div className="space-y-1.5">
              <label htmlFor="ex-custom-cat" className="block text-xs font-semibold text-[#526068]">
                Enter your category *
              </label>
              <input
                id="ex-custom-cat"
                type="text"
                maxLength={CONNECT_CUSTOM_CATEGORY_MAX_LEN}
                value={customCategory}
                onChange={(e) => setCustomCategory(e.target.value)}
                placeholder="e.g. Textile Consultant"
                className="w-full min-h-[44px] px-4 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] placeholder:text-[#64747C]"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="ex-headline" className="block text-xs font-semibold text-[#526068]">
              Headline *
            </label>
            <input
              id="ex-headline"
              type="text"
              maxLength={CONNECT_HEADLINE_MAX_LEN}
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              placeholder="e.g. Food & Hotel Business Consultant"
              className="w-full min-h-[44px] px-4 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] placeholder:text-[#64747C]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="ex-skills" className="block text-xs font-semibold text-[#526068]">
              Skills (comma-separated) *
            </label>
            <input
              id="ex-skills"
              type="text"
              value={skills}
              onChange={(e) => setSkills(e.target.value)}
              placeholder="Hotel Setup, FSSAI Licensing, Menu Pricing, Staff Hiring"
              className="w-full min-h-[44px] px-4 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] placeholder:text-[#64747C]"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="ex-exp" className="block text-xs font-semibold text-[#526068]">
                Exp (yrs)
              </label>
              <input
                id="ex-exp"
                type="number"
                min={0}
                max={70}
                value={experienceYears}
                onChange={(e) => setExperienceYears(Number(e.target.value) || 0)}
                className="w-full min-h-[44px] px-3.5 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none font-mono tabular-nums text-sm text-[#0E1C21]"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="ex-currency" className="block text-xs font-semibold text-[#526068]">
                Currency
              </label>
              <select
                id="ex-currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value as ConnectCurrency)}
                className="w-full min-h-[44px] px-3 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21]"
              >
                <option value="INR">INR (₹)</option>
                <option value="USD">USD ($)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="ex-rate" className="block text-xs font-semibold text-[#526068]">
                1-Hr Fee *
              </label>
              <input
                id="ex-rate"
                type="number"
                min={0}
                max={CONNECT_MAX_HOURLY_RATE}
                value={hourlyRate}
                onChange={(e) => setHourlyRate(Number(e.target.value) || 0)}
                className="w-full min-h-[44px] px-3.5 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none font-mono tabular-nums text-sm text-[#0E1C21]"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="ex-paynote" className="block text-xs font-semibold text-[#526068]">
              Payment instructions / UPI note (optional)
            </label>
            <input
              id="ex-paynote"
              type="text"
              maxLength={CONNECT_PAYMENT_NOTE_MAX_LEN}
              value={paymentNote}
              onChange={(e) => setPaymentNote(e.target.value)}
              placeholder="e.g. Pay directly via UPI after confirming slot"
              className="w-full min-h-[44px] px-4 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] placeholder:text-[#64747C]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="ex-bio" className="block text-xs font-semibold text-[#526068]">
              About your consulting
            </label>
            <textarea
              id="ex-bio"
              rows={3}
              maxLength={CONNECT_BIO_MAX_LEN}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Share what clients will achieve in a 1-hour session with you."
              className="w-full px-4 py-3 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] placeholder:text-[#64747C] resize-none"
            />
          </div>

          {errorMsg && (
            <p
              role="alert"
              className="text-xs text-[#B23B1E] bg-[#FDF1EE] border border-[#F3CBC1] rounded-2xl px-3.5 py-2.5"
            >
              {errorMsg}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="min-h-[44px] px-5 rounded-full border border-[#E4E8EB] text-sm font-semibold text-[#526068] hover:text-[#0E1C21] hover:bg-[#F4F6F7] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-6 rounded-full bg-[#C94626] hover:bg-[#B23B1E] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              {existingExpert ? 'Update Profile' : 'Publish Profile'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
