import React, { useEffect, useId, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { auth } from '../firebase';
import {
  clearRecaptchaVerifier,
  confirmPhoneLinkOtp,
  savePhoneNumberWithoutSms,
  sendPhoneLinkOtp,
  SMS_VERIFICATION_ENABLED,
  syncVerifiedPhoneToProfile,
  type SendOtpOutcome,
} from '../services/phoneService';
import type { UserProfile } from '../types/chat';
import {
  COUNTRY_CODES,
  DEFAULT_COUNTRY_CODE,
  extractCountryCodeFromE164,
  formatPhoneDisplay,
  normalizePhoneToE164,
  setPhonePromptDismissed,
} from '../utils/phone';

interface LinkPhoneModalProps {
  isOpen: boolean;
  profile: UserProfile;
  isPostRegistration?: boolean;
  onClose: () => void;
  onLinked: (updatedProfile: UserProfile) => void;
  onOpenAndroidCode?: () => void;
}

export const LinkPhoneModal: React.FC<LinkPhoneModalProps> = ({
  isOpen,
  profile,
  isPostRegistration = false,
  onClose,
  onLinked,
  onOpenAndroidCode,
}) => {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const recaptchaId = `rt-recaptcha-${reactId}`;

  const [countryCode, setCountryCode] = useState<string>(DEFAULT_COUNTRY_CODE);
  const [phoneInput, setPhoneInput] = useState<string>('');
  const [targetE164, setTargetE164] = useState<string>('');
  const [step, setStep] = useState<'phone' | 'otp' | 'done'>('phone');
  const [otpCode, setOtpCode] = useState<string>('');
  const [sendOutcome, setSendOutcome] = useState<SendOtpOutcome | null>(null);
  const [busy, setBusy] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const authVerifiedPhone =
    SMS_VERIFICATION_ENABLED && isOpen && auth.currentUser?.phoneNumber
      ? auth.currentUser.phoneNumber
      : null;
  const needsSyncFromAuth =
    Boolean(authVerifiedPhone) && authVerifiedPhone !== profile.phoneNumber;

  useEffect(() => {
    if (!isOpen) {
      clearRecaptchaVerifier();
      return;
    }
    const cc = extractCountryCodeFromE164(profile.phoneNumber);
    setCountryCode(cc);
    if (profile.phoneNumber && profile.phoneNumber.startsWith(cc)) {
      setPhoneInput(profile.phoneNumber.slice(cc.length));
    } else {
      setPhoneInput('');
    }
    setTargetE164('');
    setStep('phone');
    setOtpCode('');
    setSendOutcome(null);
    setErrorMsg('');
    setBusy(false);

    return () => {
      clearRecaptchaVerifier();
    };
  }, [isOpen, profile.phoneNumber]);

  if (!isOpen) return null;

  const handleDismiss = () => {
    if (isPostRegistration) {
      setPhonePromptDismissed(profile.uid);
    }
    clearRecaptchaVerifier();
    onClose();
  };

  const handleSyncExistingAuthPhone = async () => {
    if (!authVerifiedPhone) return;
    setErrorMsg('');
    setBusy(true);
    try {
      const updated = await syncVerifiedPhoneToProfile(profile, authVerifiedPhone);
      setPhonePromptDismissed(profile.uid);
      setTargetE164(authVerifiedPhone);
      setStep('done');
      onLinked(updated);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not link verified number.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const normalized = normalizePhoneToE164(phoneInput, countryCode);
    if (!normalized) {
      setErrorMsg('Enter a valid mobile number (e.g. 9876543210).');
      return;
    }

    setBusy(true);
    try {
      if (!SMS_VERIFICATION_ENABLED) {
        const updated = await savePhoneNumberWithoutSms(
          profile,
          phoneInput,
          countryCode,
        );
        setPhonePromptDismissed(profile.uid);
        setTargetE164(updated.phoneNumber ?? normalized);
        setStep('done');
        onLinked(updated);
        return;
      }

      const outcome = await sendPhoneLinkOtp(normalized, recaptchaId);
      setTargetE164(normalized);
      if (outcome.alreadyVerifiedOnAuth) {
        const updated = await syncVerifiedPhoneToProfile(profile, normalized);
        setPhonePromptDismissed(profile.uid);
        setStep('done');
        onLinked(updated);
        return;
      }
      setSendOutcome(outcome);
      setStep('otp');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : SMS_VERIFICATION_ENABLED
            ? 'Could not send verification SMS.'
            : 'Could not save phone number.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sendOutcome || !targetE164) return;
    setErrorMsg('');
    setBusy(true);
    try {
      const updated = await confirmPhoneLinkOtp(
        profile,
        targetE164,
        otpCode,
        sendOutcome,
      );
      setPhonePromptDismissed(profile.uid);
      setStep('done');
      onLinked(updated);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Invalid verification code.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="link-phone-title"
    >
      <div className="w-full sm:max-w-md max-h-[92dvh] rounded-t-3xl sm:rounded-3xl bg-white border border-[#E4E8EB] shadow-2xl flex flex-col overflow-hidden">
        <div className="w-10 h-1 rounded-full bg-[#E4E8EB] mx-auto mt-3 sm:hidden shrink-0" />

        <div className="px-6 py-4 border-b border-[#E4E8EB] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-2xl bg-[#0B1A1F] text-[#EC6A4A] flex items-center justify-center shrink-0">
              <Smartphone className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2
                id="link-phone-title"
                className="font-display text-base font-bold text-[#0E1C21] truncate"
              >
                {isPostRegistration
                  ? 'Add your phone number'
                  : profile.phoneNumber
                    ? SMS_VERIFICATION_ENABLED
                      ? 'Update verified phone'
                      : 'Update phone number'
                    : SMS_VERIFICATION_ENABLED
                      ? 'Verify phone number'
                      : 'Add phone number'}
              </h2>
              <p className="text-[11px] text-[#64747C] truncate">
                {step === 'done'
                  ? 'You are now discoverable by phone'
                  : 'Optional — you can also connect by ID'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={handleDismiss}
            aria-label={
              SMS_VERIFICATION_ENABLED
                ? 'Close phone verification modal'
                : 'Close phone number modal'
            }
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-[#64747C] hover:text-[#0E1C21] hover:bg-[#F4F6F7] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4 overflow-y-auto">
          {step === 'done' ? (
            <div className="text-center space-y-4 py-2">
              <div className="w-14 h-14 rounded-full bg-[#E8F4EF] text-[#1E7A50] flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <div className="space-y-1.5">
                <h3 className="font-display text-lg font-bold text-[#0E1C21]">
                  {SMS_VERIFICATION_ENABLED
                    ? 'Phone number verified'
                    : 'Phone number saved'}
                </h3>
                <p className="font-mono tabular-nums text-sm font-semibold text-[#C94626]">
                  {formatPhoneDisplay(targetE164 || profile.phoneNumber)}
                </p>
                <p className="text-xs text-[#526068] leading-relaxed">
                  Anyone who has saved your number and installed RootTalk can now find you automatically in Contacts.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-full min-h-[46px] rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white text-sm font-semibold cursor-pointer transition-colors"
              >
                Done
              </button>
            </div>
          ) : step === 'phone' ? (
            <form onSubmit={(e) => void handleSendOtp(e)} className="space-y-4">
              <p className="text-xs text-[#526068] leading-relaxed">
                {SMS_VERIFICATION_ENABLED
                  ? 'Verify your phone number so anyone who saved your number and installed RootTalk can see you automatically.'
                  : 'Add your phone number so anyone who saved your number and installed RootTalk can see you automatically.'}{' '}
                Otherwise, friends can always connect using your RootTalk ID:{' '}
                <span className="font-mono tabular-nums font-bold text-[#0E1C21]">
                  {profile.uniqueId}
                </span>
                .
              </p>

              {needsSyncFromAuth && authVerifiedPhone && (
                <div className="rounded-2xl bg-[#E8F4EF] border border-[#B8DEC9] p-3.5 space-y-2">
                  <p className="text-xs text-[#0E1C21]">
                    Already verified on this account:{' '}
                    <strong className="font-mono tabular-nums">
                      {formatPhoneDisplay(authVerifiedPhone)}
                    </strong>
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSyncExistingAuthPhone()}
                    className="min-h-[36px] px-4 rounded-full bg-[#1E7A50] hover:bg-[#17613F] text-white text-xs font-semibold cursor-pointer transition-colors"
                  >
                    Use This Verified Number
                  </button>
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="rt-link-phone-input"
                  className="block text-xs font-semibold text-[#526068]"
                >
                  Mobile number
                </label>
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Country code"
                    value={countryCode}
                    onChange={(e) => setCountryCode(e.target.value)}
                    disabled={busy}
                    className="min-h-[46px] px-3 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-xs font-semibold text-[#0E1C21] shrink-0"
                  >
                    {COUNTRY_CODES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code}
                      </option>
                    ))}
                  </select>
                  <input
                    id="rt-link-phone-input"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel-national"
                    maxLength={18}
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    placeholder="98765 43210"
                    disabled={busy}
                    autoFocus
                    className="flex-1 min-w-0 min-h-[46px] px-4 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none font-mono tabular-nums text-[15px] text-[#0E1C21] placeholder:text-[#64747C] transition-colors"
                  />
                </div>
              </div>

              <div className="rounded-2xl bg-[#F4F6F7] border border-[#E4E8EB] p-3 flex items-start gap-2.5 text-[11px] text-[#526068] leading-relaxed">
                {SMS_VERIFICATION_ENABLED ? (
                  <ShieldCheck className="w-4 h-4 text-[#C94626] shrink-0 mt-0.5" />
                ) : (
                  <Smartphone className="w-4 h-4 text-[#C94626] shrink-0 mt-0.5" />
                )}
                <div>
                  {SMS_VERIFICATION_ENABLED ? (
                    <>
                      <span className="font-semibold text-[#0E1C21]">
                        SIM &amp; number verification:
                      </span>{' '}
                      On web, Firebase sends a 6-digit SMS code to prove ownership. On the Android app, carrier SIM verification checks that this number&apos;s SIM is physically present on your phone.
                      {onOpenAndroidCode && (
                        <>
                          {' '}
                          <button
                            type="button"
                            onClick={onOpenAndroidCode}
                            className="font-semibold text-[#C94626] hover:underline cursor-pointer"
                          >
                            View Android SIM code
                          </button>
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      SMS verification is currently turned off. Your phone number is saved directly so friends who have your number can find you in Contacts—you can always connect using your RootTalk ID too.
                    </>
                  )}
                </div>
              </div>

              {SMS_VERIFICATION_ENABLED && (
                <div
                  id={recaptchaId}
                  className="flex justify-center min-h-[1px]"
                />
              )}

              {errorMsg && (
                <p
                  role="alert"
                  className="text-xs text-[#B23B1E] bg-[#FDF1EE] border border-[#F3CBC1] rounded-2xl px-3.5 py-2.5 leading-relaxed"
                >
                  {errorMsg}
                </p>
              )}

              <div className="space-y-2 pt-1">
                <button
                  type="submit"
                  disabled={busy || !phoneInput.trim()}
                  className="w-full min-h-[46px] px-5 rounded-full bg-[#C94626] hover:bg-[#B23B1E] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                  {SMS_VERIFICATION_ENABLED
                    ? busy
                      ? 'Sending code...'
                      : 'Send Verification Code'
                    : busy
                      ? 'Saving...'
                      : 'Save Phone Number'}
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={handleDismiss}
                  className="w-full min-h-[42px] px-4 rounded-full text-xs font-semibold text-[#526068] hover:text-[#0E1C21] hover:bg-[#F4F6F7] cursor-pointer transition-colors"
                >
                  {isPostRegistration
                    ? `Skip for now — Connect using ID (${profile.uniqueId})`
                    : 'Cancel'}
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={(e) => void handleVerifyOtp(e)} className="space-y-4">
              <p className="text-xs text-[#526068] leading-relaxed">
                Enter the 6-digit SMS code sent to{' '}
                <strong className="font-mono tabular-nums text-[#0E1C21]">
                  {formatPhoneDisplay(targetE164)}
                </strong>
                .
              </p>

              <div className="space-y-1.5">
                <label
                  htmlFor="rt-otp-input"
                  className="block text-xs font-semibold text-[#526068]"
                >
                  6-digit verification code
                </label>
                <input
                  id="rt-otp-input"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) =>
                    setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                  }
                  placeholder="123456"
                  disabled={busy}
                  autoFocus
                  className="w-full min-h-[50px] px-4 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none font-mono tabular-nums tracking-[0.3em] text-center text-lg font-bold text-[#0E1C21] placeholder:text-[#98A6AD]"
                />
              </div>

              {errorMsg && (
                <p
                  role="alert"
                  className="text-xs text-[#B23B1E] bg-[#FDF1EE] border border-[#F3CBC1] rounded-2xl px-3.5 py-2.5 leading-relaxed"
                >
                  {errorMsg}
                </p>
              )}

              <div className="space-y-2 pt-1">
                <button
                  type="submit"
                  disabled={busy || otpCode.length !== 6}
                  className="w-full min-h-[46px] px-5 rounded-full bg-[#C94626] hover:bg-[#B23B1E] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                  {busy ? 'Verifying...' : 'Verify & Link Number'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    clearRecaptchaVerifier();
                    setStep('phone');
                    setOtpCode('');
                    setErrorMsg('');
                  }}
                  className="w-full min-h-[40px] px-4 rounded-full text-xs font-semibold text-[#526068] hover:text-[#0E1C21] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Change number
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
