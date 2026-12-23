import { useCallback, useEffect, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { AndroidStarterDrawer } from './components/AndroidStarterDrawer';
import { AppShellWorkspace } from './components/AppShellWorkspace';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PhoneAuthGate } from './components/PhoneAuthGate';
import { auth } from './firebase';
import { fetchUserProfile } from './services/chatService';
import type { UserProfile } from './types/chat';

const GOOGLE_MAPS_API_KEY = (
  import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined
)?.trim();

function MapsQuotaBanner() {
  const [quotaExceeded, setQuotaExceeded] = useState<boolean>(false);

  useEffect(() => {
    const handleQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuota);
  }, []);

  if (!quotaExceeded) return null;

  return (
    <div
      role="alert"
      className="sticky top-0 z-[100] w-full bg-amber-50 border-b border-amber-300 text-amber-950 px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2"
    >
      <span className="leading-snug">
        The Google Maps API key has reached its demo quota or encountered an
        authentication error. Interactive maps inside chat may be temporarily
        unavailable.{' '}
        <a
          href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold underline underline-offset-2 text-amber-900 hover:text-amber-700"
        >
          Learn how to resolve quota limits
        </a>
        .
      </span>
      <button
        type="button"
        onClick={() => setQuotaExceeded(false)}
        className="px-2.5 py-1 rounded-full bg-amber-200/80 hover:bg-amber-300/80 text-amber-950 font-semibold cursor-pointer shrink-0 transition-colors"
      >
        Dismiss
      </button>
    </div>
  );
}

function AppShell() {
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [myProfile, setMyProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState<boolean>(false);
  const [justRegistered, setJustRegistered] = useState<boolean>(false);
  const [isAndroidCodeOpen, setIsAndroidCodeOpen] = useState<boolean>(false);

  const loadProfile = useCallback(async (user: User | null) => {
    if (!user) {
      setMyProfile(null);
      setJustRegistered(false);
      setProfileLoading(false);
      return;
    }
    setProfileLoading(true);
    try {
      const profile = await fetchUserProfile(user.uid);
      setMyProfile(profile);
    } finally {
      setProfileLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      void loadProfile(user);
    });
    return unsubscribe;
  }, [loadProfile]);

  const handleProfileCompleted = useCallback(async () => {
    setJustRegistered(true);
    await loadProfile(auth.currentUser);
  }, [loadProfile]);

  if (!authReady || (firebaseUser && profileLoading && !myProfile)) {
    return (
      <div className="min-h-screen bg-[#F4F6F7] text-[#526068] flex flex-col items-center justify-center gap-3 text-sm font-medium">
        <div className="w-11 h-11 rounded-2xl rt-topo-surface flex items-center justify-center shadow-sm">
          <span className="w-3 h-3 rounded-full bg-[#EC6A4A]" />
        </div>
        <span>Connecting to RootTalk...</span>
      </div>
    );
  }

  return (
    <>
      {firebaseUser && myProfile ? (
        <AppShellWorkspace
          myProfile={myProfile}
          justRegistered={justRegistered}
          onConsumeJustRegistered={() => setJustRegistered(false)}
          onProfileUpdated={setMyProfile}
          onOpenAndroidCode={() => setIsAndroidCodeOpen(true)}
        />
      ) : (
        <PhoneAuthGate
          firebaseUser={firebaseUser}
          needsProfileSetup={Boolean(firebaseUser && !myProfile)}
          onProfileCompleted={handleProfileCompleted}
          onOpenAndroidCode={() => setIsAndroidCodeOpen(true)}
        />
      )}

      <AndroidStarterDrawer
        isOpen={isAndroidCodeOpen}
        onClose={() => setIsAndroidCodeOpen(false)}
      />
    </>
  );
}

export default function App() {
  const content = (
    <ErrorBoundary>
      <MapsQuotaBanner />
      <AppShell />
    </ErrorBoundary>
  );

  if (GOOGLE_MAPS_API_KEY) {
    return (
      <APIProvider apiKey={GOOGLE_MAPS_API_KEY} libraries={['marker']}>
        {content}
      </APIProvider>
    );
  }

  return content;
}
