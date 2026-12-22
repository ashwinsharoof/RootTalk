import React, { useEffect, useRef, useState } from 'react';
import {
  Briefcase,
  FileText,
  Image as ImageIcon,
  Link2,
  Loader2,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  upsertExpertProfile,
  type PendingExpertFileProof,
} from '../services/connectService';
import type {
  ConnectCategory,
  ConnectCurrency,
  ConnectExpert,
  ExpertProofItem,
  UserProfile,
} from '../types/chat';
import {
  CONNECT_BIO_MAX_LEN,
  CONNECT_CATEGORIES,
  CONNECT_CITY_MAX_LEN,
  CONNECT_CUSTOM_CATEGORY_MAX_LEN,
  CONNECT_HEADLINE_MAX_LEN,
  CONNECT_MAX_HOURLY_RATE,
  CONNECT_MAX_PROOFS,
  CONNECT_PAYMENT_NOTE_MAX_LEN,
  CONNECT_PROOF_TITLE_MAX_LEN,
  CONNECT_PROOF_URL_MAX_LEN,
  formatConnectPrice,
  getConnectCategoryLabel,
  parseConnectSkills,
} from '../utils/connect';
import {
  formatBytesCompact,
  prepareDocumentFile,
  preparePhotoFile,
} from '../utils/media';
import type { ShareableContent } from '../utils/shareCard';
import { isSafeHttpUrl } from '../utils/social';

interface ConnectExpertModalProps {
  isOpen: boolean;
  myProfile: UserProfile;
  existingExpert: ConnectExpert | null;
  onClose: () => void;
  onSaved: (savedExpert: ShareableContent) => void;
}

const ALLOWED_PROOF_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

function makeProofId(): string {
  return `prf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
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

  const [keptProofs, setKeptProofs] = useState<ExpertProofItem[]>([]);
  const [pendingFileProofs, setPendingFileProofs] = useState<PendingExpertFileProof[]>([]);
  const [proofTitleDraft, setProofTitleDraft] = useState<string>('');
  const [proofUrlDraft, setProofUrlDraft] = useState<string>('');
  const [preparingProof, setPreparingProof] = useState<boolean>(false);
  const [progressText, setProgressText] = useState<string>('');

  const [saving, setSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    setProofTitleDraft('');
    setProofUrlDraft('');
    setPendingFileProofs([]);
    setProgressText('');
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
      setKeptProofs(existingExpert.proofs ? [...existingExpert.proofs] : []);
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
      setKeptProofs([]);
    }
  }, [isOpen, existingExpert]);

  if (!isOpen) return null;

  const totalProofs = keptProofs.length + pendingFileProofs.length;

  const handleAddLinkProof = () => {
    setErrorMsg('');
    if (totalProofs >= CONNECT_MAX_PROOFS) {
      setErrorMsg(`You can add up to ${CONNECT_MAX_PROOFS} proofs.`);
      return;
    }
    const cleanTitle = proofTitleDraft.trim().slice(0, CONNECT_PROOF_TITLE_MAX_LEN);
    const rawUrl = proofUrlDraft.trim().slice(0, CONNECT_PROOF_URL_MAX_LEN);
    if (cleanTitle.length < 2) {
      setErrorMsg('Enter a label for your proof (e.g. FSSAI Certificate, Portfolio).');
      return;
    }
    const normalizedUrl =
      rawUrl.startsWith('http://') || rawUrl.startsWith('https://')
        ? rawUrl
        : `https://${rawUrl}`;
    if (!isSafeHttpUrl(normalizedUrl)) {
      setErrorMsg('Enter a valid proof link (https://...).');
      return;
    }

    setKeptProofs((prev) => [
      ...prev,
      {
        id: makeProofId(),
        type: 'link',
        title: cleanTitle,
        url: normalizedUrl,
      },
    ]);
    setProofTitleDraft('');
    setProofUrlDraft('');
  };

  const handleAttachProofFile = async (
    type: 'pdf' | 'image',
    files: FileList | null,
  ) => {
    const file = files?.[0];
    if (!file) return;
    setErrorMsg('');

    if (totalProofs >= CONNECT_MAX_PROOFS) {
      setErrorMsg(`You can add up to ${CONNECT_MAX_PROOFS} proofs.`);
      return;
    }

    if (
      type === 'pdf' &&
      file.type !== 'application/pdf' &&
      !file.name.toLowerCase().endsWith('.pdf')
    ) {
      setErrorMsg('Please select a PDF certificate or document.');
      return;
    }
    if (type === 'image' && !ALLOWED_PROOF_IMAGE_MIMES.has(file.type)) {
      setErrorMsg('Please select a JPG, PNG, or WebP photo as proof.');
      return;
    }

    setPreparingProof(true);
    try {
      const prepared =
        type === 'pdf'
          ? await prepareDocumentFile(file)
          : await preparePhotoFile(file);
      const fallbackLabel =
        file.name.replace(/\.[^/.]+$/, '').slice(0, CONNECT_PROOF_TITLE_MAX_LEN) ||
        (type === 'pdf' ? 'Certificate PDF' : 'Work Photo');
      const cleanTitle =
        proofTitleDraft.trim().slice(0, CONNECT_PROOF_TITLE_MAX_LEN) || fallbackLabel;

      setPendingFileProofs((prev) => [
        ...prev,
        { title: cleanTitle, type, prepared },
      ]);
      setProofTitleDraft('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not attach proof file.',
      );
    } finally {
      setPreparingProof(false);
      if (pdfInputRef.current) pdfInputRef.current.value = '';
      if (imageInputRef.current) imageInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (totalProofs < 1) {
      setErrorMsg('Add at least 1 proof of your skills (certificate PDF, photo, or link).');
      return;
    }
    setSaving(true);
    setProgressText('');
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
        keptProofs,
        pendingFileProofs,
        onProgress: setProgressText,
      });
      const parsedSkills = parseConnectSkills(skills);
      const savedExpertShare: ShareableContent = {
        kind: 'expert',
        uid: myProfile.uid,
        displayName: myProfile.displayName,
        headline: headline.trim(),
        categoryLabel: getConnectCategoryLabel(
          category,
          category === 'other' ? customCategory.trim() || undefined : undefined,
        ),
        city: city.trim(),
        rateLabel: `${formatConnectPrice(hourlyRate, currency)} / hr`,
        experienceYears,
        skills: parsedSkills.slice(0, 6),
        bio: bio.trim() || undefined,
      };
      onSaved(savedExpertShare);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not save expert profile.',
      );
    } finally {
      setSaving(false);
      setProgressText('');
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
                Offer 1-hour paid consultations &amp; publish courses
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={saving || preparingProof}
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

          {/* Proof of Skills (mandatory) */}
          <div className="rounded-2xl border border-[#E4E8EB] bg-[#F4F6F7]/70 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                <span className="text-xs font-bold text-[#0E1C21]">
                  Proof of Skills *
                </span>
              </div>
              <span className="text-[11px] font-medium text-[#64747C]">
                {totalProofs}/{CONNECT_MAX_PROOFS} added
              </span>
            </div>
            <p className="text-[11px] text-[#64747C] leading-snug">
              Add at least 1 proof so clients can verify your experience — upload a certificate PDF, work photo, or paste a portfolio/LinkedIn link.
            </p>

            <input
              ref={pdfInputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(e) => void handleAttachProofFile('pdf', e.target.files)}
            />
            <input
              ref={imageInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => void handleAttachProofFile('image', e.target.files)}
            />

            {totalProofs < CONNECT_MAX_PROOFS && (
              <div className="space-y-2">
                <input
                  type="text"
                  maxLength={CONNECT_PROOF_TITLE_MAX_LEN}
                  value={proofTitleDraft}
                  onChange={(e) => setProofTitleDraft(e.target.value)}
                  placeholder="Proof title (e.g. FSSAI Certificate or Hotel Portfolio)"
                  className="w-full min-h-[40px] px-3.5 rounded-xl bg-white border border-[#E4E8EB] focus:border-[#C94626] focus:outline-none text-xs text-[#0E1C21] placeholder:text-[#64747C]"
                />

                <div className="flex gap-2">
                  <input
                    type="text"
                    maxLength={CONNECT_PROOF_URL_MAX_LEN}
                    value={proofUrlDraft}
                    onChange={(e) => setProofUrlDraft(e.target.value)}
                    placeholder="https://linkedin.com/in/... or Google Drive link"
                    className="flex-1 min-w-0 min-h-[40px] px-3.5 rounded-xl bg-white border border-[#E4E8EB] focus:border-[#C94626] focus:outline-none text-xs text-[#0E1C21] placeholder:text-[#64747C]"
                  />
                  <button
                    type="button"
                    onClick={handleAddLinkProof}
                    className="shrink-0 min-h-[40px] px-3 rounded-xl bg-[#0B1A1F] hover:bg-[#173038] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Link
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={preparingProof || saving}
                    onClick={() => pdfInputRef.current?.click()}
                    className="min-h-[38px] px-3 rounded-xl bg-white border border-[#E4E8EB] hover:border-[#C94626] text-[#0E1C21] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {preparingProof ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FileText className="w-3.5 h-3.5 text-[#C94626]" />
                    )}
                    Upload PDF
                  </button>
                  <button
                    type="button"
                    disabled={preparingProof || saving}
                    onClick={() => imageInputRef.current?.click()}
                    className="min-h-[38px] px-3 rounded-xl bg-white border border-[#E4E8EB] hover:border-[#C94626] text-[#0E1C21] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {preparingProof ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ImageIcon className="w-3.5 h-3.5 text-[#C94626]" />
                    )}
                    Upload Photo
                  </button>
                </div>
              </div>
            )}

            {(keptProofs.length > 0 || pendingFileProofs.length > 0) && (
              <div className="space-y-1.5 pt-1">
                {keptProofs.map((proof, idx) => {
                  const Icon =
                    proof.type === 'link'
                      ? Link2
                      : proof.type === 'pdf'
                        ? FileText
                        : ImageIcon;
                  return (
                    <div
                      key={proof.id}
                      className="rounded-xl bg-white border border-[#E4E8EB] px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Icon className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#0E1C21] truncate">
                            {proof.title}
                          </div>
                          <div className="text-[10px] text-[#64747C] truncate">
                            {proof.type === 'link'
                              ? proof.url
                              : `${proof.type.toUpperCase()}${proof.sizeBytes ? ` · ${formatBytesCompact(proof.sizeBytes)}` : ''}`}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setKeptProofs((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label={`Remove ${proof.title}`}
                        className="w-7 h-7 rounded-full hover:bg-rose-50 text-[#64747C] hover:text-rose-600 flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}

                {pendingFileProofs.map((pending, idx) => {
                  const Icon = pending.type === 'pdf' ? FileText : ImageIcon;
                  return (
                    <div
                      key={`pending-${idx}`}
                      className="rounded-xl bg-white border border-emerald-200 px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Icon className="w-3.5 h-3.5 text-[#C94626] shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#0E1C21] truncate">
                            {pending.title}
                          </div>
                          <div className="text-[10px] text-emerald-700 truncate">
                            Ready to upload · {pending.type.toUpperCase()} ·{' '}
                            {formatBytesCompact(pending.prepared.totalBytes)}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingFileProofs((prev) =>
                            prev.filter((_, i) => i !== idx),
                          )
                        }
                        aria-label={`Remove ${pending.title}`}
                        className="w-7 h-7 rounded-full hover:bg-rose-50 text-[#64747C] hover:text-rose-600 flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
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

          {progressText && (
            <p className="text-xs text-[#526068] inline-flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C94626]" />
              {progressText}
            </p>
          )}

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
              disabled={saving || preparingProof}
              onClick={onClose}
              className="min-h-[44px] px-5 rounded-full border border-[#E4E8EB] text-sm font-semibold text-[#526068] hover:text-[#0E1C21] hover:bg-[#F4F6F7] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || preparingProof}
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

