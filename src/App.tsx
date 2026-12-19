import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { AndroidStarterDrawer } from './components/AndroidStarterDrawer';
import { AppShellWorkspace } from './components/AppShellWorkspace';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PhoneAuthGate } from './components/PhoneAuthGate';
import { auth } from './firebase';
import { fetchUserProfile } from './services/chatService';
import type { UserProfile } from './types/chat';

function AppShell() {
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [myProfile, setMyProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState<boolean>(false);
  const [isAndroidCodeOpen, setIsAndroidCodeOpen] = useState<boolean>(false);

  const loadProfile = useCallback(async (user: User | null) => {
    if (!user) {
      setMyProfile(null);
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
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
