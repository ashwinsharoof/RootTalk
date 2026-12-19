import React, { useCallback, useEffect, useState } from 'react';
import {
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  ArrowRight,
  Check,
  Code2,
  Copy,
  Fingerprint,
  Lock,
  MessageSquare,
  RefreshCw,
  Smartphone,
} from 'lucide-react';
import { auth } from '../firebase';
import {
  createUserProfileWithUniqueId,
  findAvailableUniqueId,
} from '../services/chatService';
import { DISPLAY_NAME_MAX_LEN } from '../utils/userId';

interface PhoneAuthGateProps {
  firebaseUser: User | null;
  needsProfileSetup: boolean;
  onProfileCompleted: () => Promise<void>;
  onOpenAndroidCode: () => void;
}

export const PhoneAuthGate: React.FC<PhoneAuthGateProps> = ({
  firebaseUser,
  needsProfileSetup,
  onProfileCompleted,
  onOpenAndroidCode,
}) => {
  const [displayName, setDisplayName] = useState<string>(
    firebaseUser?.displayName?.slice(0, DISPLAY_NAME_MAX_LEN) ?? '',
  );
  const [previewId, setPreviewId] = useState<string>('');
  const [idLoading, setIdLoading] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const rollUniqueId = useCallback(async () => {
    setIdLoading(true);
    setErrorMsg('');
    try {
      const candidate = await findAvailableUniqueId();
      setPreviewId(candidate);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not generate a unique ID right now.',
      );
    } finally {
      setIdLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!needsProfileSetup || !firebaseUser) return;
    setDisplayName((prev) =>
      prev.trim()
        ? prev
        : (firebaseUser.displayName?.slice(0, DISPLAY_NAME_MAX_LEN) ?? ''),
    );
    void rollUniqueId();
  }, [needsProfileSetup, firebaseUser, rollUniqueId]);

  const handleCopyPreviewId = async () => {
    if (!previewId) return;
    try {
      await navigator.clipboard.writeText(previewId);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // Clipboard blocked in restricted contexts
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg('');
    setLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user') {
        setErrorMsg('Sign-in popup was closed before completing.');
      } else if (code === 'auth/popup-blocked') {
        setErrorMsg(
          'Popup was blocked by your browser. Please allow popups and try again.',
        );
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : 'Google Sign-In failed.',
        );
      }
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setErrorMsg('');

    const cleanName = displayName.trim();
    if (!cleanName) {
      setErrorMsg('Please enter your display name so contacts recognize you.');
      return;
    }

    setLoading(true);
    try {
      await createUserProfileWithUniqueId(
        firebaseUser.uid,
        cleanName,
        previewId || undefined,
      );
      await onProfileCompleted();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to complete registration.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F6F7] text-[#0E1C21] flex flex-col">
      <header className="w-full rt-topo-surface text-white px-5 sm:px-8 pt-4 pb-10 sm:pb-12">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-6">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <span className="w-9 h-9 rounded-full bg-white text-[#0B1A1F] flex items-center justify-center shadow-sm">
              <MessageSquare className="w-4 h-4" />
            </span>
            <span className="font-display text-lg font-bold tracking-tight text-white">
              RootTalk
            </span>
          </div>

          <button
            type="button"
            onClick={onOpenAndroidCode}
            className="min-h-[40px] px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 text-xs sm:text-sm font-medium text-white inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Code2 className="w-4 h-4 text-[#EC6A4A]" />
            Android Code
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-start sm:items-center justify-center px-4 -mt-8 pb-12">
        <div className="w-full max-w-md">
          <div className="rounded-3xl bg-white shadow-[0_12px_40px_rgba(11,26,31,0.08)] border border-[#E4E8EB] p-6 sm:p-8 space-y-6">
            {needsProfileSetup && firebaseUser ? (
              <form onSubmit={handleCompleteProfile} className="space-y-5">
                <div className="space-y-2">
                  <div className="w-11 h-11 rounded-2xl bg-[#0B1A1F] flex items-center justify-center text-[#EC6A4A]">
                    <Fingerprint className="w-5 h-5" />
                  </div>
                  <h1 className="font-display text-2xl font-bold tracking-tight text-[#0E1C21]">
                    Claim your RootTalk ID
                  </h1>
                  <p className="text-sm text-[#526068] leading-relaxed">
                    Signed in as{' '}
                    <span className="font-medium text-[#0E1C21]">
                      {firebaseUser.email}
                    </span>
                    . Your unique ID lets friends connect and message you
                    without sharing your phone number or email.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="profile-name"
                    className="block text-xs font-semibold text-[#526068]"
                  >
                    Display name
                  </label>
                  <input
                    id="profile-name"
                    type="text"
                    maxLength={DISPLAY_NAME_MAX_LEN}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g. Ashwin"
                    autoFocus
                    className="w-full min-h-[48px] px-4 rounded-2xl bg-[#F4F6F7] border border-transparent focus:border-[#C94626] focus:bg-white focus:outline-none text-[15px] text-[#0E1C21] placeholder:text-[#64747C] transition-colors"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#526068]">
                      Your unique RootTalk ID
                    </span>
                    <span className="text-[11px] text-[#64747C]">
                      Permanent after creation
                    </span>
                  </div>
                  <div className="min-h-[56px] px-4 py-2 rounded-2xl bg-[#0B1A1F] text-white flex items-center justify-between gap-2">
                    <span className="font-mono tabular-nums text-base sm:text-lg font-semibold tracking-wider text-[#EC6A4A]">
                      {idLoading
                        ? 'Generating...'
                        : previewId || 'RT-••••-••••'}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleCopyPreviewId()}
                        disabled={!previewId || idLoading}
                        aria-label="Copy RootTalk ID"
                        title="Copy ID"
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-white/80 hover:text-white hover:bg-white/10 disabled:opacity-40 transition-colors cursor-pointer"
                      >
                        {copiedId ? (
                          <Check className="w-4 h-4 text-[#EC6A4A]" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void rollUniqueId()}
                        disabled={idLoading || loading}
                        aria-label="Generate another ID"
                        title="Roll another ID"
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-white/80 hover:text-white hover:bg-white/10 disabled:opacity-40 transition-colors cursor-pointer"
                      >
                        <RefreshCw
                          className={`w-4 h-4 ${idLoading ? 'animate-spin' : ''}`}
                        />
                      </button>
                    </div>
                  </div>
                </div>

                {errorMsg && (
                  <p
                    role="alert"
                    className="text-sm text-[#B23B1E] bg-[#FDF1EE] border border-[#F3CBC1] rounded-2xl px-4 py-2.5"
                  >
                    {errorMsg}
                  </p>
                )}

                <div className="flex flex-col gap-2">
                  <button
                    type="submit"
                    disabled={loading || idLoading}
                    className="w-full min-h-[48px] px-5 rounded-full bg-[#C94626] hover:bg-[#B23B1E] disabled:opacity-50 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-sm"
                  >
                    {loading ? 'Creating account...' : 'Continue to Chats'}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void signOut(auth)}
                    className="w-full min-h-[44px] px-4 rounded-full text-xs font-medium text-[#526068] hover:text-[#0E1C21] transition-colors cursor-pointer"
                  >
                    Switch Gmail account
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-6">
                <div className="space-y-2">
                  <div className="w-11 h-11 rounded-2xl bg-[#0B1A1F] flex items-center justify-center text-[#EC6A4A]">
                    <MessageSquare className="w-5 h-5" />
                  </div>
                  <h1 className="font-display text-2xl font-bold tracking-tight text-[#0E1C21] text-balance">
                    Sign in with Gmail
                  </h1>
                  <p className="text-sm text-[#526068] leading-relaxed">
                    Create your RootTalk account with Google to get a unique
                    shareable ID. Friends add you using your ID—no phone number
                    required.
                  </p>
                </div>

                {errorMsg && (
                  <p
                    role="alert"
                    className="text-sm text-[#B23B1E] bg-[#FDF1EE] border border-[#F3CBC1] rounded-2xl px-4 py-2.5"
                  >
                    {errorMsg}
                  </p>
                )}

                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void handleGoogleSignIn()}
                  className="w-full min-h-[50px] px-5 rounded-full bg-[#C94626] hover:bg-[#B23B1E] disabled:opacity-50 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-sm"
                >
                  {loading ? 'Signing in...' : 'Continue with Google'}
                  <ArrowRight className="w-4 h-4" />
                </button>

                <div className="pt-4 border-t border-[#E4E8EB] space-y-2.5 text-xs text-[#526068]">
                  <div className="flex items-center gap-2.5">
                    <Fingerprint className="w-4 h-4 text-[#C94626] shrink-0" />
                    <span>
                      Private unique ID (RT-XXXX-XXXX) assigned automatically
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <Lock className="w-4 h-4 text-[#C94626] shrink-0" />
                    <span>
                      Your Gmail stays private and is never shown to contacts
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <Smartphone className="w-4 h-4 text-[#C94626] shrink-0" />
                    <span>
                      Matching Kotlin Android starter code inside Android Code
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};
