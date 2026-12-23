import React, { useCallback, useEffect, useState } from 'react';
import { signOut } from 'firebase/auth';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import {
  Briefcase,
  Calendar,
  Code2,
  LogOut,
  MessageSquare,
  Plus,
  Radio,
  UserPlus,
  Users,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  cleanupIncomingCallInvite,
  declineIncomingCall,
  observeIncomingCalls,
} from '../services/callService';
import type {
  ActiveCallContext,
  AppSection,
  CallType,
  Contact,
  DirectChatPeer,
  IncomingCallInvite,
  UserProfile,
} from '../types/chat';
import { makeCanonicalChatId } from '../utils/userId';
import { getPhonePromptDismissed } from '../utils/phone';
import { CallOverlayModal, IncomingCallBanner } from './CallOverlayModal';
import { ChatWorkspace } from './ChatWorkspace';
import { CommunitiesWorkspace } from './CommunitiesWorkspace';
import { ConnectWorkspace } from './ConnectWorkspace';
import { EventsWorkspace } from './EventsWorkspace';
import { GroupsWorkspace } from './GroupsWorkspace';
import { LinkPhoneModal } from './LinkPhoneModal';

interface AppShellWorkspaceProps {
  myProfile: UserProfile;
  justRegistered?: boolean;
  onConsumeJustRegistered?: () => void;
  onProfileUpdated?: (profile: UserProfile) => void;
  onOpenAndroidCode: () => void;
}

const NAV_ITEMS: {
  id: AppSection;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'chats', label: 'Chats', Icon: MessageSquare },
  { id: 'groups', label: 'Groups', Icon: Users },
  { id: 'connect', label: 'Connect', Icon: Briefcase },
  { id: 'communities', label: 'Local', Icon: Radio },
  { id: 'events', label: 'Events', Icon: Calendar },
];

export const AppShellWorkspace: React.FC<AppShellWorkspaceProps> = ({
  myProfile,
  justRegistered = false,
  onConsumeJustRegistered,
  onProfileUpdated,
  onOpenAndroidCode,
}) => {
  const [section, setSection] = useState<AppSection>('chats');
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [contactsLoaded, setContactsLoaded] = useState<boolean>(false);
  const [totalUnreadCount, setTotalUnreadCount] = useState<number>(0);
  const [isAddContactOpen, setIsAddContactOpen] = useState<boolean>(false);
  const [isLinkPhoneOpen, setIsLinkPhoneOpen] = useState<boolean>(false);
  const [isPostRegPrompt, setIsPostRegPrompt] = useState<boolean>(false);
  const [groupCreateSignal, setGroupCreateSignal] = useState<number>(0);
  const [connectCreateSignal, setConnectCreateSignal] = useState<number>(0);
  const [communityCreateSignal, setCommunityCreateSignal] = useState<number>(0);
  const [eventCreateSignal, setEventCreateSignal] = useState<number>(0);
  const [pendingPeer, setPendingPeer] = useState<DirectChatPeer | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState<boolean>(false);
  const [incomingInvites, setIncomingInvites] = useState<IncomingCallInvite[]>(
    [],
  );
  const [activeCall, setActiveCall] = useState<ActiveCallContext | null>(null);

  const uid = myProfile.uid;

  useEffect(() => {
    if (myProfile.phoneNumber) return;
    if (justRegistered) {
      setIsPostRegPrompt(true);
      setIsLinkPhoneOpen(true);
      onConsumeJustRegistered?.();
    } else if (!getPhonePromptDismissed(uid)) {
      setIsPostRegPrompt(true);
      setIsLinkPhoneOpen(true);
    }
  }, [uid, myProfile.phoneNumber, justRegistered, onConsumeJustRegistered]);

  const handleOpenLinkPhone = useCallback(() => {
    setIsPostRegPrompt(false);
    setIsLinkPhoneOpen(true);
  }, []);

  useEffect(() => {
    const q = query(
      collection(db, 'users', uid, 'contacts'),
      orderBy('nickname', 'asc'),
      limit(100),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setContacts(snap.docs.map((d) => d.data() as Contact));
        setContactsLoaded(true);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, `users/${uid}/contacts`);
      },
    );
    return unsub;
  }, [uid]);

  useEffect(() => {
    document.title =
      totalUnreadCount > 0
        ? `(${totalUnreadCount}) RootTalk — Chats, Groups, Local & Events`
        : 'RootTalk — Chats, Groups, Local & Events';
    return () => {
      document.title = 'RootTalk — Chats, Groups, Local & Events';
    };
  }, [totalUnreadCount]);

  useEffect(() => {
    const unsub = observeIncomingCalls(uid, (invites) => {
      const now = Date.now();
      const fresh: IncomingCallInvite[] = [];
      for (const inv of invites) {
        const createdMs = inv.createdAt?.toMillis();
        if (typeof createdMs === 'number' && now - createdMs > 120000) {
          void cleanupIncomingCallInvite(uid, inv.callId);
          continue;
        }
        fresh.push(inv);
      }
      setIncomingInvites(fresh);
    });
    return unsub;
  }, [uid]);

  const handleStartDirectChat = useCallback((peer: DirectChatPeer) => {
    setPendingPeer(peer);
    setSection('chats');
  }, []);

  const handlePendingPeerConsumed = useCallback(() => {
    setPendingPeer(null);
  }, []);

  const handleStartCall = useCallback(
    (peer: DirectChatPeer, callType: CallType) => {
      setActiveCall((current) => {
        if (current) return current;
        return {
          role: 'caller',
          chatId: makeCanonicalChatId(uid, peer.uid),
          callType,
          peer,
        };
      });
    },
    [uid],
  );

  const handleAcceptIncomingCall = useCallback((invite: IncomingCallInvite) => {
    setIncomingInvites((prev) => prev.filter((i) => i.callId !== invite.callId));
    setActiveCall({
      role: 'callee',
      chatId: invite.chatId,
      callId: invite.callId,
      callType: invite.callType,
      peer: {
        uid: invite.callerId,
        displayName: invite.callerName,
        uniqueId: invite.callerUniqueId,
      },
    });
  }, []);

  const handleDeclineIncomingCall = useCallback(
    (invite: IncomingCallInvite) => {
      setIncomingInvites((prev) =>
        prev.filter((i) => i.callId !== invite.callId),
      );
      void declineIncomingCall(invite.chatId, invite.callId, uid);
    },
    [uid],
  );

  const nextIncomingInvite = !activeCall ? (incomingInvites[0] ?? null) : null;

  const handleSwitchSection = (next: AppSection) => {
    setSection(next);
    setMobileDetailOpen(false);
  };

  const handleQuickCreate = () => {
    if (section === 'chats') {
      setIsAddContactOpen(true);
    } else if (section === 'groups') {
      setGroupCreateSignal((n) => n + 1);
    } else if (section === 'connect') {
      setConnectCreateSignal((n) => n + 1);
    } else if (section === 'communities') {
      setCommunityCreateSignal((n) => n + 1);
    } else {
      setEventCreateSignal((n) => n + 1);
    }
  };

  const quickCreateLabel =
    section === 'chats'
      ? 'Add Contact'
      : section === 'groups'
        ? 'New Group'
        : section === 'connect'
          ? 'Add Skills / Course'
          : section === 'communities'
            ? 'Add Local Place'
            : 'Host Event';

  const renderMobileTab = ({
    id,
    label,
    Icon,
  }: (typeof NAV_ITEMS)[number]) => {
    const active = section === id;
    const showBadge = id === 'chats' && totalUnreadCount > 0;
    return (
      <button
        key={id}
        type="button"
        onClick={() => handleSwitchSection(id)}
        className={`relative h-full min-h-[44px] flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
          active ? 'text-[#EC6A4A]' : 'text-white/65 hover:text-white'
        }`}
      >
        <span className="relative inline-flex">
          <Icon className="w-5 h-5" />
          {showBadge && (
            <span className="absolute -top-1.5 -right-2.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[#C94626] text-white font-mono tabular-nums text-[9px] font-bold inline-flex items-center justify-center ring-2 ring-[#141B1E]">
              {totalUnreadCount > 99 ? '99+' : totalUnreadCount}
            </span>
          )}
        </span>
        <span className="text-[10px] font-medium whitespace-nowrap">
          {label}
        </span>
      </button>
    );
  };

  return (
    <div className="h-dvh bg-[#F4F6F7] text-[#0E1C21] flex flex-col overflow-hidden">
      <header className="h-[54px] shrink-0 rt-topo-surface border-b border-white/[0.08] px-4 sm:px-5 flex items-center justify-between gap-4 text-white">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <span className="w-8 h-8 rounded-full bg-white text-[#0B1A1F] flex items-center justify-center shadow-sm">
            <MessageSquare className="w-4 h-4" />
          </span>
          <span className="font-display text-base sm:text-lg font-bold tracking-tight text-white">
            RootTalk
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenAndroidCode}
            className="min-h-[38px] px-3.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-medium text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <Code2 className="w-4 h-4 text-[#EC6A4A]" />
            <span className="hidden sm:inline">Android Code</span>
          </button>

          {section === 'chats' && (
            <button
              type="button"
              onClick={() => setIsAddContactOpen(true)}
              className="hidden sm:inline-flex min-h-[38px] px-4 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white text-xs font-semibold items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <UserPlus className="w-4 h-4" />
              Add Contact
            </button>
          )}

          <button
            type="button"
            onClick={() => void signOut(auth)}
            aria-label="Sign out"
            title="Sign out"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-white/85 hover:text-white cursor-pointer transition-colors shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      <div className="flex-1 flex min-h-0">
        <nav
          aria-label="Primary navigation"
          className="hidden lg:flex w-[80px] shrink-0 bg-[#0B1A1F] flex-col items-center py-4 gap-2"
        >
          {NAV_ITEMS.map(({ id, label, Icon }) => {
            const active = section === id;
            const showBadge = id === 'chats' && totalUnreadCount > 0;
            return (
              <button
                key={id}
                type="button"
                onClick={() => handleSwitchSection(id)}
                className={`relative w-14 min-h-[56px] rounded-2xl flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#C94626] text-white shadow-sm'
                    : 'text-white/65 hover:text-white hover:bg-white/10'
                }`}
              >
                <Icon className="w-[18px] h-[18px]" />
                <span className="text-[10px] font-semibold whitespace-nowrap">
                  {label}
                </span>
                {showBadge && (
                  <span
                    className={`absolute top-1 right-1 min-w-[18px] h-[18px] px-1 rounded-full font-mono tabular-nums text-[10px] font-bold inline-flex items-center justify-center ${
                      active
                        ? 'bg-white text-[#C94626]'
                        : 'bg-[#C94626] text-white'
                    }`}
                  >
                    {totalUnreadCount > 99 ? '99+' : totalUnreadCount}
                  </span>
                )}
              </button>
            );
          })}

          {section !== 'communities' && (
            <div className="mt-auto pt-2">
              <button
                type="button"
                onClick={handleQuickCreate}
                aria-label={quickCreateLabel}
                title={quickCreateLabel}
                className="w-12 h-12 rounded-full bg-white text-[#0B1A1F] hover:bg-[#EC6A4A] hover:text-white flex items-center justify-center shadow-md transition-colors cursor-pointer"
              >
                <Plus className="w-5 h-5" />
              </button>
            </div>
          )}
        </nav>

        <main className="flex-1 flex min-h-0 min-w-0 bg-white">
          {section === 'chats' && (
            <ChatWorkspace
              myProfile={myProfile}
              onProfileUpdated={onProfileUpdated}
              contacts={contacts}
              contactsLoaded={contactsLoaded}
              isAddContactOpen={isAddContactOpen}
              onSetAddContactOpen={setIsAddContactOpen}
              pendingPeer={pendingPeer}
              onPendingPeerConsumed={handlePendingPeerConsumed}
              onTotalUnreadChange={setTotalUnreadCount}
              onMobileThreadOpenChange={setMobileDetailOpen}
              onStartCall={handleStartCall}
              onOpenLinkPhone={handleOpenLinkPhone}
            />
          )}
          {section === 'groups' && (
            <GroupsWorkspace
              myProfile={myProfile}
              contacts={contacts}
              createSignal={groupCreateSignal}
              onMobileThreadOpenChange={setMobileDetailOpen}
            />
          )}
          {section === 'connect' && (
            <ConnectWorkspace
              myProfile={myProfile}
              createSignal={connectCreateSignal}
              onStartDirectChat={handleStartDirectChat}
            />
          )}
          {section === 'communities' && (
            <CommunitiesWorkspace
              myProfile={myProfile}
              createSignal={communityCreateSignal}
              onMobileDetailOpenChange={setMobileDetailOpen}
              onStartDirectChat={handleStartDirectChat}
            />
          )}
          {section === 'events' && (
            <EventsWorkspace
              myProfile={myProfile}
              createSignal={eventCreateSignal}
              onStartDirectChat={handleStartDirectChat}
            />
          )}
        </main>
      </div>

      {!mobileDetailOpen &&
        section !== 'connect' &&
        section !== 'communities' && (
          <button
            type="button"
            onClick={handleQuickCreate}
            aria-label={quickCreateLabel}
            className="lg:hidden fixed bottom-[76px] right-4 z-30 w-12 h-12 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white flex items-center justify-center shadow-[0_8px_20px_rgba(201,70,38,0.45)] ring-2 ring-[#F4F6F7] active:scale-95 transition-transform cursor-pointer"
          >
            <Plus className="w-6 h-6" />
          </button>
        )}

      {!mobileDetailOpen && (
        <nav
          aria-label="Mobile navigation"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-[62px] bg-[#141B1E] rounded-t-[26px] shadow-[0_-8px_28px_rgba(11,26,31,0.18)] grid grid-cols-5 items-center px-1"
        >
          {NAV_ITEMS.map(renderMobileTab)}
        </nav>
      )}

      {nextIncomingInvite && (
        <IncomingCallBanner
          invite={nextIncomingInvite}
          onAccept={handleAcceptIncomingCall}
          onDecline={handleDeclineIncomingCall}
        />
      )}

      {activeCall && (
        <CallOverlayModal
          myProfile={myProfile}
          callContext={activeCall}
          onClose={() => setActiveCall(null)}
        />
      )}

      <LinkPhoneModal
        isOpen={isLinkPhoneOpen}
        profile={myProfile}
        isPostRegistration={isPostRegPrompt}
        onClose={() => {
          setIsLinkPhoneOpen(false);
          setIsPostRegPrompt(false);
        }}
        onLinked={(updated) => {
          onProfileUpdated?.(updated);
        }}
        onOpenAndroidCode={() => {
          setIsLinkPhoneOpen(false);
          onOpenAndroidCode();
        }}
      />
    </div>
  );
};
