import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  Briefcase,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  Film,
  Loader2,
  MapPin,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Share2,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import {
  observeBookingsAsClient,
  observeBookingsAsExpert,
  observeCourses,
  observeExperts,
  observeMyEnrolledCourseIds,
  updateBookingStatus,
} from '../services/connectService';
import {
  getPrimaryPhotoUrl,
  observeAllUserPhotos,
} from '../services/profilePhotoService';
import type {
  ConnectBooking,
  ConnectBookingStatus,
  ConnectCategory,
  ConnectCourse,
  ConnectExpert,
  DirectChatPeer,
  UserPhotoSet,
  UserProfile,
} from '../types/chat';
import {
  CONNECT_CATEGORIES,
  formatBookingDateTime,
  formatConnectPrice,
  getConnectCategoryLabel,
} from '../utils/connect';
import {
  connectCourseToShareable,
  connectExpertToShareable,
  type ShareableContent,
} from '../utils/shareCard';
import { normalizeCityKey } from '../utils/social';
import { getInitials } from '../utils/userId';
import { ConnectBookingModal } from './ConnectBookingModal';
import { ConnectCourseModal } from './ConnectCourseModal';
import { ConnectCoursePlayerModal } from './ConnectCoursePlayerModal';
import { ConnectExpertModal } from './ConnectExpertModal';
import { ConnectProofsModal } from './ConnectProofsModal';
import { ProfilePhotosModal } from './ProfilePhotosModal';
import { ShareContentModal } from './ShareContentModal';
import { UserAvatar } from './UserAvatar';

type ConnectTab = 'experts' | 'courses' | 'bookings' | 'studio';

interface ConnectWorkspaceProps {
  myProfile: UserProfile;
  onStartDirectChat: (peer: DirectChatPeer) => void;
  createSignal?: number;
}

const BOOKING_STATUS_META: Record<
  ConnectBookingStatus,
  { label: string; className: string }
> = {
  pending: {
    label: 'Pending',
    className: 'bg-[#FDF1EE] text-[#C94626] border-[#F3CBC1]',
  },
  confirmed: {
    label: 'Confirmed',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  completed: {
    label: 'Completed',
    className: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  cancelled: {
    label: 'Cancelled',
    className: 'bg-rose-50 text-rose-700 border-rose-200',
  },
};

export const ConnectWorkspace: React.FC<ConnectWorkspaceProps> = ({
  myProfile,
  onStartDirectChat,
  createSignal,
}) => {
  const [activeTab, setActiveTab] = useState<ConnectTab>('experts');
  const [experts, setExperts] = useState<ConnectExpert[]>([]);
  const [expertsLoaded, setExpertsLoaded] = useState<boolean>(false);
  const [courses, setCourses] = useState<ConnectCourse[]>([]);
  const [coursesLoaded, setCoursesLoaded] = useState<boolean>(false);
  const [enrolledIds, setEnrolledIds] = useState<Set<string>>(() => new Set());
  const [clientBookings, setClientBookings] = useState<ConnectBooking[]>([]);
  const [expertBookings, setExpertBookings] = useState<ConnectBooking[]>([]);

  const [searchTerm, setSearchTerm] = useState<string>('');
  const [cityFilter, setCityFilter] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<ConnectCategory | 'all'>('all');

  const [isExpertModalOpen, setIsExpertModalOpen] = useState<boolean>(false);
  const [isCourseModalOpen, setIsCourseModalOpen] = useState<boolean>(false);
  const [bookingExpert, setBookingExpert] = useState<ConnectExpert | null>(null);
  const [activeCourseId, setActiveCourseId] = useState<string | null>(null);

  const [busyBookingId, setBusyBookingId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string>('');
  const [actionError, setActionError] = useState<string>('');
  const [userPhotos, setUserPhotos] = useState<Map<string, UserPhotoSet>>(
    () => new Map(),
  );
  const [viewingExpertPhotos, setViewingExpertPhotos] = useState<{
    uid: string;
    displayName: string;
  } | null>(null);
  const [proofsExpert, setProofsExpert] = useState<ConnectExpert | null>(null);
  const [sharingItem, setSharingItem] = useState<{
    item: ShareableContent;
    heading?: string;
  } | null>(null);

  const uid = myProfile.uid;

  useEffect(() => {
    const unsubExperts = observeExperts((list) => {
      setExperts(list);
      setExpertsLoaded(true);
    });
    const unsubCourses = observeCourses((list) => {
      setCourses(list);
      setCoursesLoaded(true);
    });
    const unsubEnrolled = observeMyEnrolledCourseIds(uid, (ids) => {
      setEnrolledIds(ids);
    });
    const unsubClient = observeBookingsAsClient(uid, (items) => {
      setClientBookings(items);
    });
    const unsubExpert = observeBookingsAsExpert(uid, (items) => {
      setExpertBookings(items);
    });
    const unsubPhotos = observeAllUserPhotos((map) => {
      setUserPhotos(map);
    });

    return () => {
      unsubExperts();
      unsubCourses();
      unsubEnrolled();
      unsubClient();
      unsubExpert();
      unsubPhotos();
    };
  }, [uid]);

  useEffect(() => {
    if (createSignal && createSignal > 0) {
      if (activeTab === 'courses') {
        setIsCourseModalOpen(true);
      } else {
        setIsExpertModalOpen(true);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createSignal]);

  useEffect(() => {
    if (!toastMsg) return;
    const timer = window.setTimeout(() => setToastMsg(''), 3500);
    return () => window.clearTimeout(timer);
  }, [toastMsg]);

  const myExpertProfile = useMemo(
    () => experts.find((e) => e.uid === uid) ?? null,
    [experts, uid],
  );

  const activeCourse = useMemo(
    () => courses.find((c) => c.id === activeCourseId) ?? null,
    [courses, activeCourseId],
  );

  const pendingIncomingCount = useMemo(
    () => expertBookings.filter((b) => b.status === 'pending').length,
    [expertBookings],
  );

  const availableCities = useMemo(() => {
    const seen = new Map<string, string>();
    for (const ex of experts) {
      const k = normalizeCityKey(ex.city);
      if (k && !seen.has(k)) seen.set(k, ex.city.trim());
    }
    for (const c of courses) {
      if (!c.city) continue;
      const k = normalizeCityKey(c.city);
      if (k && !seen.has(k)) seen.set(k, c.city.trim());
    }
    return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
  }, [experts, courses]);

  const filteredExperts = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    const cityKey = normalizeCityKey(cityFilter);
    return experts.filter((ex) => {
      if (categoryFilter !== 'all' && ex.category !== categoryFilter) return false;
      if (cityKey && normalizeCityKey(ex.city) !== cityKey) return false;
      if (!term) return true;
      const catLabel = getConnectCategoryLabel(ex.category, ex.customCategory).toLowerCase();
      return (
        ex.displayName.toLowerCase().includes(term) ||
        ex.headline.toLowerCase().includes(term) ||
        ex.bio.toLowerCase().includes(term) ||
        ex.city.toLowerCase().includes(term) ||
        catLabel.includes(term) ||
        ex.skills.some((s) => s.toLowerCase().includes(term))
      );
    });
  }, [experts, searchTerm, cityFilter, categoryFilter]);

  const filteredCourses = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    const cityKey = normalizeCityKey(cityFilter);
    return courses.filter((c) => {
      if (categoryFilter !== 'all' && c.category !== categoryFilter) return false;
      if (cityKey && normalizeCityKey(c.city) !== cityKey) return false;
      if (!term) return true;
      const catLabel = getConnectCategoryLabel(c.category, c.customCategory).toLowerCase();
      return (
        c.title.toLowerCase().includes(term) ||
        c.description.toLowerCase().includes(term) ||
        c.creatorName.toLowerCase().includes(term) ||
        (c.city?.toLowerCase().includes(term) ?? false) ||
        catLabel.includes(term)
      );
    });
  }, [courses, searchTerm, cityFilter, categoryFilter]);

  const myCreatedCourses = useMemo(
    () => courses.filter((c) => c.creatorUid === uid),
    [courses, uid],
  );

  const myEnrolledCourses = useMemo(
    () => courses.filter((c) => c.creatorUid !== uid && enrolledIds.has(c.id)),
    [courses, enrolledIds, uid],
  );

  const handleBookingStatus = async (
    bookingId: string,
    nextStatus: ConnectBookingStatus,
  ) => {
    setActionError('');
    setBusyBookingId(bookingId);
    try {
      await updateBookingStatus(bookingId, nextStatus);
      setToastMsg(`Session marked ${nextStatus}.`);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Could not update booking.',
      );
    } finally {
      setBusyBookingId(null);
    }
  };

  const renderCourseCard = (course: ConnectCourse) => {
    const isCreator = course.creatorUid === uid;
    const isEnrolled = enrolledIds.has(course.id);
    const pdfCount = course.lessons.filter((l) => l.mediaType === 'pdf').length;
    const videoCount = course.lessons.filter((l) => l.mediaType === 'video').length;
    const priceLabel = formatConnectPrice(course.price, course.currency);
    const hasAccess = isCreator || isEnrolled || course.price === 0;

    return (
      <article
        key={course.id}
        className="rounded-2xl bg-white border border-[#E4E8EB] hover:border-[#0B1A1F]/30 shadow-xs hover:shadow-md transition-all flex flex-col overflow-hidden"
      >
        <div className="px-4 py-3 bg-[#0B1A1F] text-white flex items-center justify-between gap-2">
          <div className="min-w-0 flex items-center gap-2">
            <span className="text-[11px] font-semibold text-[#EC6A4A] truncate">
              {getConnectCategoryLabel(course.category, course.customCategory)}
            </span>
            {course.city && (
              <span className="text-[11px] text-white/65 truncate">
                · {course.city}
              </span>
            )}
          </div>
          <span
            className={`shrink-0 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
              course.price === 0
                ? 'bg-emerald-500/20 text-emerald-200'
                : 'bg-white text-[#0B1A1F]'
            }`}
          >
            {priceLabel}
          </span>
        </div>

        <div className="p-4 flex-1 flex flex-col gap-3">
          <div>
            <h3 className="font-display text-sm sm:text-base font-bold text-[#0E1C21] line-clamp-2">
              {course.title}
            </h3>
            <p className="text-xs text-[#64747C] mt-0.5 truncate">
              by {course.creatorName}
              {isCreator ? ' (You)' : ''}
            </p>
          </div>

          {course.description && (
            <p className="text-xs text-[#526068] line-clamp-2 leading-relaxed">
              {course.description}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#64747C] mt-auto pt-1">
            <span className="inline-flex items-center gap-1">
              <FileText className="w-3.5 h-3.5 text-[#C94626]" />
              {pdfCount} PDF{pdfCount === 1 ? '' : 's'}
            </span>
            <span className="inline-flex items-center gap-1">
              <Film className="w-3.5 h-3.5 text-[#C94626]" />
              {videoCount} video{videoCount === 1 ? '' : 's'}
            </span>
            <span className="inline-flex items-center gap-1">
              <Users className="w-3.5 h-3.5" />
              {course.enrolledCount}
            </span>
          </div>

          <div className="pt-2 border-t border-[#E4E8EB] flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveCourseId(course.id)}
              className={`flex-1 min-h-[38px] px-3 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                hasAccess
                  ? 'bg-[#0B1A1F] hover:bg-[#173038] text-white'
                  : 'bg-[#C94626] hover:bg-[#B23B1E] text-white'
              }`}
            >
              {isCreator ? (
                <>
                  <Pencil className="w-3.5 h-3.5" />
                  Manage Lessons
                </>
              ) : isEnrolled ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" />
                  Open Course
                </>
              ) : course.price === 0 ? (
                <>
                  <BookOpen className="w-3.5 h-3.5" />
                  Start Free
                </>
              ) : (
                <>
                  <BookOpen className="w-3.5 h-3.5" />
                  View &amp; Enroll
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() =>
                setSharingItem({ item: connectCourseToShareable(course) })
              }
              aria-label={`Share ${course.title}`}
              title="Share to Status or Chat"
              className="min-h-[38px] min-w-[38px] rounded-xl bg-[#F4F6F7] hover:bg-[#FDF1EE] text-[#526068] hover:text-[#C94626] inline-flex items-center justify-center cursor-pointer transition-colors shrink-0"
            >
              <Share2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </article>
    );
  };

  const renderBookingCard = (booking: ConnectBooking, role: 'client' | 'expert') => {
    const statusMeta = BOOKING_STATUS_META[booking.status];
    const isBusy = busyBookingId === booking.id;
    const peerUid = role === 'expert' ? booking.clientUid : booking.expertUid;
    const peerName = role === 'expert' ? booking.clientName : booking.expertName;
    const peerUniqueId =
      role === 'expert' ? booking.clientUniqueId : booking.expertUniqueId;
    const feeLabel = formatConnectPrice(booking.hourlyRate, booking.currency);

    return (
      <article
        key={booking.id}
        className="rounded-2xl bg-white border border-[#E4E8EB] p-4 space-y-3"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-full bg-[#0B1A1F] text-white text-xs font-bold flex items-center justify-center shrink-0">
              {getInitials(peerName)}
            </span>
            <div className="min-w-0">
              <div className="text-sm font-bold text-[#0E1C21] truncate">
                {peerName}
              </div>
              <div className="text-[11px] text-[#64747C] truncate">
                {getConnectCategoryLabel(booking.category)} · {booking.city}
              </div>
            </div>
          </div>
          <span
            className={`shrink-0 px-2.5 py-0.5 rounded-full border text-[11px] font-semibold ${statusMeta.className}`}
          >
            {statusMeta.label}
          </span>
        </div>

        <p className="text-xs text-[#526068] bg-[#F4F6F7] border border-[#E4E8EB] rounded-xl px-3 py-2 leading-relaxed">
          {booking.topic}
        </p>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#526068]">
          <span className="inline-flex items-center gap-1.5 font-medium text-[#0E1C21]">
            <CalendarClock className="w-3.5 h-3.5 text-[#C94626]" />
            {formatBookingDateTime(booking.bookingDate, booking.startTime)}
          </span>
          <span className="inline-flex items-center gap-1">
            <Clock className="w-3.5 h-3.5 text-[#64747C]" />
            60 min · <strong className="text-[#0E1C21]">{feeLabel}</strong>
          </span>
          <span className="text-[11px] text-[#64747C]">
            {booking.hourlyRate === 0 ? 'Free session' : 'Direct payment pending'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E4E8EB]">
          <button
            type="button"
            onClick={() =>
              onStartDirectChat({
                uid: peerUid,
                displayName: peerName,
                uniqueId: peerUniqueId,
              })
            }
            className="min-h-[36px] px-3 rounded-xl bg-[#F4F6F7] hover:bg-[#E4E8EB] text-[#0E1C21] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            Chat &amp; Call
          </button>

          {role === 'expert' && booking.status === 'pending' && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleBookingStatus(booking.id, 'confirmed')}
              className="min-h-[36px] px-3 rounded-xl bg-[#C94626] hover:bg-[#B23B1E] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              {isBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Check className="w-3.5 h-3.5" />
              )}
              Confirm
            </button>
          )}

          {role === 'expert' && booking.status === 'confirmed' && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleBookingStatus(booking.id, 'completed')}
              className="min-h-[36px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              {isBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5" />
              )}
              Mark Complete
            </button>
          )}

          {(booking.status === 'pending' || booking.status === 'confirmed') && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleBookingStatus(booking.id, 'cancelled')}
              className="min-h-[36px] px-3 rounded-xl border border-rose-200 hover:bg-rose-50 disabled:opacity-50 text-rose-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ml-auto"
            >
              Cancel
            </button>
          )}
        </div>
      </article>
    );
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 min-w-0 bg-[#F4F6F7]">
      {/* Dark topographic header */}
      <div className="rt-topo-surface text-white px-4 sm:px-6 pt-4 pb-3 border-b border-white/[0.08] shrink-0 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-lg sm:text-xl font-bold tracking-tight flex items-center gap-2">
              <Briefcase className="w-5 h-5 text-[#EC6A4A] shrink-0" />
              Connect
            </h1>
            <p className="text-xs text-white/70 mt-0.5">
              Book 1-hour experts by city &amp; skill, or learn from PDF &amp; video courses
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsExpertModalOpen(true)}
              className="min-h-[36px] px-3 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#EC6A4A]" />
              {myExpertProfile ? 'Edit Skills' : 'List Skills'}
            </button>
            <button
              type="button"
              onClick={() => setIsCourseModalOpen(true)}
              className="min-h-[36px] px-3.5 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              New Course
            </button>
          </div>
        </div>

        {/* Sub-tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {(
            [
              { id: 'experts', label: 'Experts', count: experts.length },
              { id: 'courses', label: 'Courses', count: courses.length },
              {
                id: 'bookings',
                label: 'Bookings',
                count: pendingIncomingCount,
                highlight: pendingIncomingCount > 0,
              },
              { id: 'studio', label: 'My Studio' },
            ] as {
              id: ConnectTab;
              label: string;
              count?: number;
              highlight?: boolean;
            }[]
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[36px] px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? 'bg-white text-[#0B1A1F]'
                    : 'bg-white/10 text-white/80 hover:bg-white/20 hover:text-white'
                }`}
              >
                {tab.label}
                {typeof tab.count === 'number' && tab.count > 0 && (
                  <span
                    className={`min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-mono tabular-nums font-bold inline-flex items-center justify-center ${
                      tab.highlight
                        ? 'bg-[#C94626] text-white'
                        : active
                          ? 'bg-[#0B1A1F]/10 text-[#0B1A1F]'
                          : 'bg-white/15 text-white'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Filters on directory tabs */}
        {(activeTab === 'experts' || activeTab === 'courses') && (
          <div className="space-y-2.5 pt-0.5">
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_200px] gap-2">
              <div className="relative">
                <Search className="w-4 h-4 text-white/50 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder={
                    activeTab === 'experts'
                      ? 'Search hotel, food consultant, coding...'
                      : 'Search courses, topics, creators...'
                  }
                  className="w-full h-10 pl-9 pr-8 rounded-xl bg-white/10 border border-white/15 text-xs sm:text-sm text-white placeholder:text-white/50 focus:outline-none focus:bg-white/15 focus:border-[#EC6A4A]"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-white/60 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="relative">
                <MapPin className="w-4 h-4 text-[#EC6A4A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  list="connect-city-options"
                  value={cityFilter}
                  onChange={(e) => setCityFilter(e.target.value)}
                  placeholder="City (e.g. Salem)"
                  className="w-full h-10 pl-9 pr-8 rounded-xl bg-white/10 border border-white/15 text-xs sm:text-sm text-white placeholder:text-white/50 focus:outline-none focus:bg-white/15 focus:border-[#EC6A4A]"
                />
                {cityFilter && (
                  <button
                    type="button"
                    onClick={() => setCityFilter('')}
                    aria-label="Clear city filter"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-white/60 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <datalist id="connect-city-options">
                  {availableCities.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => setCategoryFilter('all')}
                className={`min-h-[30px] px-3 rounded-full text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors border ${
                  categoryFilter === 'all'
                    ? 'bg-[#C94626] border-[#C94626] text-white'
                    : 'bg-transparent border-white/20 text-white/75 hover:border-white/40 hover:text-white'
                }`}
              >
                All Categories
              </button>
              {CONNECT_CATEGORIES.map((cat) => {
                const active = categoryFilter === cat.value;
                return (
                  <button
                    key={cat.value}
                    type="button"
                    onClick={() => setCategoryFilter(cat.value)}
                    className={`min-h-[30px] px-3 rounded-full text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors border ${
                      active
                        ? 'bg-[#C94626] border-[#C94626] text-white'
                        : 'bg-transparent border-white/20 text-white/75 hover:border-white/40 hover:text-white'
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Main scrollable content */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 pb-28 lg:pb-8">
        <div className="max-w-6xl mx-auto space-y-5">
          {toastMsg && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs font-medium text-emerald-800 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                {toastMsg}
              </span>
              <button
                type="button"
                onClick={() => setToastMsg('')}
                className="text-emerald-700 hover:text-emerald-900 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {actionError && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-2.5 text-xs font-medium text-rose-700 flex items-center justify-between gap-2">
              <span>{actionError}</span>
              <button
                type="button"
                onClick={() => setActionError('')}
                className="text-rose-700 hover:text-rose-900 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* EXPERTS TAB */}
          {activeTab === 'experts' && (
            <>
              {availableCities.length > 0 && !cityFilter && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-[#64747C] mr-1">
                    Popular cities:
                  </span>
                  {availableCities.slice(0, 6).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setCityFilter(c)}
                      className="px-2.5 py-1 rounded-full bg-white border border-[#E4E8EB] hover:border-[#C94626] text-[11px] font-medium text-[#0E1C21] inline-flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <MapPin className="w-3 h-3 text-[#C94626]" />
                      {c}
                    </button>
                  ))}
                </div>
              )}

              {!expertsLoaded ? (
                <div className="py-16 flex items-center justify-center text-[#64747C] text-sm gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Loading experts...
                </div>
              ) : filteredExperts.length === 0 ? (
                <div className="rounded-3xl bg-white border border-[#E4E8EB] px-6 py-12 text-center space-y-3">
                  <span className="w-12 h-12 rounded-2xl bg-[#FDF1EE] text-[#C94626] inline-flex items-center justify-center mx-auto">
                    <Briefcase className="w-6 h-6" />
                  </span>
                  <h2 className="font-display text-base font-bold text-[#0E1C21]">
                    {experts.length === 0
                      ? 'No experts listed yet'
                      : 'No matching experts found'}
                  </h2>
                  <p className="text-xs text-[#64747C] max-w-sm mx-auto">
                    {experts.length === 0
                      ? 'List your skills, city, and 1-hour consultation fee so people can book you.'
                      : 'Try clearing your city or category filter, or search with a different keyword.'}
                  </p>
                  <div className="flex items-center justify-center gap-2 pt-1">
                    {(searchTerm || cityFilter || categoryFilter !== 'all') && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchTerm('');
                          setCityFilter('');
                          setCategoryFilter('all');
                        }}
                        className="min-h-[38px] px-4 rounded-full border border-[#E4E8EB] bg-white hover:bg-[#F4F6F7] text-xs font-semibold text-[#0E1C21] cursor-pointer"
                      >
                        Reset Filters
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setIsExpertModalOpen(true)}
                      className="min-h-[38px] px-4 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {myExpertProfile ? 'Edit My Profile' : 'List Your Skills'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {filteredExperts.map((expert) => {
                    const isMe = expert.uid === uid;
                    const rateLabel = formatConnectPrice(
                      expert.hourlyRate,
                      expert.currency,
                    );
                    const visibleSkills = expert.skills.slice(0, 4);
                    const extraSkills = expert.skills.length - visibleSkills.length;

                    return (
                      <article
                        key={expert.uid}
                        className="rounded-2xl bg-white border border-[#E4E8EB] hover:border-[#0B1A1F]/30 shadow-xs hover:shadow-md transition-all p-4 flex flex-col gap-3"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <UserAvatar
                              name={expert.displayName}
                              photoUrl={getPrimaryPhotoUrl(userPhotos.get(expert.uid))}
                              sizeClassName="w-11 h-11"
                              fallbackClassName="bg-[#0B1A1F] text-white"
                              onClick={
                                getPrimaryPhotoUrl(userPhotos.get(expert.uid))
                                  ? () =>
                                      setViewingExpertPhotos({
                                        uid: expert.uid,
                                        displayName: expert.displayName,
                                      })
                                  : undefined
                              }
                              ariaLabel={`View ${expert.displayName}'s profile photos`}
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <h3 className="font-display text-sm font-bold text-[#0E1C21] truncate">
                                  {expert.displayName}
                                </h3>
                                {isMe && (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-[#FDF1EE] text-[#C94626] shrink-0">
                                    You
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] font-medium text-[#C94626] truncate">
                                {getConnectCategoryLabel(
                                  expert.category,
                                  expert.customCategory,
                                )}
                              </p>
                              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[#64747C] mt-0.5">
                                <span className="inline-flex items-center gap-1">
                                  <MapPin className="w-3 h-3 shrink-0" />
                                  {expert.city}
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <Award className="w-3 h-3 shrink-0" />
                                  {expert.experienceYears} yr
                                  {expert.experienceYears === 1 ? '' : 's'}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <div className="text-sm font-extrabold text-[#0E1C21]">
                              {rateLabel}
                            </div>
                            <div className="text-[10px] text-[#64747C]">
                              / 1 hr
                            </div>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <div className="text-xs font-bold text-[#0E1C21] line-clamp-2">
                            {expert.headline}
                          </div>
                          {expert.bio && (
                            <p className="text-xs text-[#526068] line-clamp-2 leading-relaxed">
                              {expert.bio}
                            </p>
                          )}
                        </div>

                        {expert.skills.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {visibleSkills.map((skill) => (
                              <span
                                key={skill}
                                className="px-2 py-0.5 rounded-lg bg-[#F4F6F7] border border-[#E4E8EB] text-[11px] font-medium text-[#526068]"
                              >
                                {skill}
                              </span>
                            ))}
                            {extraSkills > 0 && (
                              <span className="px-2 py-0.5 rounded-lg bg-[#F4F6F7] text-[11px] font-medium text-[#64747C]">
                                +{extraSkills}
                              </span>
                            )}
                          </div>
                        )}

                        {(expert.proofs?.length ?? 0) > 0 && (
                          <div>
                            <button
                              type="button"
                              onClick={() => setProofsExpert(expert)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[11px] font-semibold cursor-pointer transition-colors"
                            >
                              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                              View {expert.proofs!.length} Proof
                              {expert.proofs!.length === 1 ? '' : 's'}
                            </button>
                          </div>
                        )}

                        <div className="mt-auto pt-2.5 border-t border-[#E4E8EB] flex items-center gap-2">
                          {isMe ? (
                            <button
                              type="button"
                              onClick={() => setIsExpertModalOpen(true)}
                              className="flex-1 min-h-[38px] px-3 rounded-xl bg-[#0B1A1F] hover:bg-[#173038] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              Edit Profile
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => setBookingExpert(expert)}
                                className="flex-1 min-h-[38px] px-3 rounded-xl bg-[#C94626] hover:bg-[#B23B1E] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                              >
                                <CalendarClock className="w-3.5 h-3.5" />
                                Book 1 Hr
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onStartDirectChat({
                                    uid: expert.uid,
                                    displayName: expert.displayName,
                                    uniqueId: expert.uniqueId,
                                  })
                                }
                                aria-label={`Chat with ${expert.displayName}`}
                                className="min-h-[38px] px-3 rounded-xl bg-[#F4F6F7] hover:bg-[#E4E8EB] text-[#0E1C21] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                              >
                                <MessageSquare className="w-3.5 h-3.5" />
                                Chat
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setSharingItem({ item: connectExpertToShareable(expert) })
                            }
                            aria-label={`Share ${expert.displayName}'s profile`}
                            title="Share to Status or Chat"
                            className="min-h-[38px] min-w-[38px] rounded-xl bg-[#F4F6F7] hover:bg-[#FDF1EE] text-[#526068] hover:text-[#C94626] inline-flex items-center justify-center cursor-pointer transition-colors shrink-0"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {/* COURSES TAB */}
          {activeTab === 'courses' && (
            <>
              {!coursesLoaded ? (
                <div className="py-16 flex items-center justify-center text-[#64747C] text-sm gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Loading courses...
                </div>
              ) : filteredCourses.length === 0 ? (
                <div className="rounded-3xl bg-white border border-[#E4E8EB] px-6 py-12 text-center space-y-3">
                  <span className="w-12 h-12 rounded-2xl bg-[#FDF1EE] text-[#C94626] inline-flex items-center justify-center mx-auto">
                    <BookOpen className="w-6 h-6" />
                  </span>
                  <h2 className="font-display text-base font-bold text-[#0E1C21]">
                    {courses.length === 0
                      ? 'No courses published yet'
                      : 'No matching courses found'}
                  </h2>
                  <p className="text-xs text-[#64747C] max-w-sm mx-auto">
                    {courses.length === 0
                      ? 'Upload PDF guides and video lessons to share or sell your expertise.'
                      : 'Try clearing your filters or searching with another keyword.'}
                  </p>
                  <div className="flex items-center justify-center gap-2 pt-1">
                    {(searchTerm || cityFilter || categoryFilter !== 'all') && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchTerm('');
                          setCityFilter('');
                          setCategoryFilter('all');
                        }}
                        className="min-h-[38px] px-4 rounded-full border border-[#E4E8EB] bg-white hover:bg-[#F4F6F7] text-xs font-semibold text-[#0E1C21] cursor-pointer"
                      >
                        Reset Filters
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setIsCourseModalOpen(true)}
                      className="min-h-[38px] px-4 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Publish Course
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {filteredCourses.map(renderCourseCard)}
                </div>
              )}
            </>
          )}

          {/* BOOKINGS TAB */}
          {activeTab === 'bookings' && (
            <div className="space-y-6">
              <div className="rounded-2xl bg-[#FDF1EE] border border-[#F3CBC1] px-4 py-3 text-xs text-[#7B2D18]">
                Online card payments are not connected yet. Paid 1-hour bookings are recorded here so you can confirm the slot and coordinate direct payment in Chat.
              </div>

              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-sm sm:text-base font-bold text-[#0E1C21]">
                    Incoming Requests (as Expert)
                  </h2>
                  <span className="text-xs text-[#64747C]">
                    {expertBookings.length} total
                  </span>
                </div>
                {expertBookings.length === 0 ? (
                  <div className="rounded-2xl bg-white border border-[#E4E8EB] p-6 text-center text-xs text-[#64747C]">
                    No client booking requests yet.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    {expertBookings.map((b) => renderBookingCard(b, 'expert'))}
                  </div>
                )}
              </section>

              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-sm sm:text-base font-bold text-[#0E1C21]">
                    My Booked Sessions (as Client)
                  </h2>
                  <span className="text-xs text-[#64747C]">
                    {clientBookings.length} total
                  </span>
                </div>
                {clientBookings.length === 0 ? (
                  <div className="rounded-2xl bg-white border border-[#E4E8EB] p-6 text-center space-y-2">
                    <p className="text-xs text-[#64747C]">
                      You have not booked any 1-hour expert sessions yet.
                    </p>
                    <button
                      type="button"
                      onClick={() => setActiveTab('experts')}
                      className="min-h-[34px] px-3.5 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white text-xs font-semibold cursor-pointer"
                    >
                      Browse Experts
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    {clientBookings.map((b) => renderBookingCard(b, 'client'))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* MY STUDIO TAB */}
          {activeTab === 'studio' && (
            <div className="space-y-6">
              <section className="rounded-2xl bg-white border border-[#E4E8EB] p-5">
                {myExpertProfile ? (
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="space-y-1.5 min-w-0">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-[#C94626]">
                        Your Expert Listing
                      </div>
                      <h2 className="font-display text-base sm:text-lg font-bold text-[#0E1C21]">
                        {myExpertProfile.headline}
                      </h2>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#526068]">
                        <span>
                          {getConnectCategoryLabel(
                            myExpertProfile.category,
                            myExpertProfile.customCategory,
                          )}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-[#C94626]" />
                          {myExpertProfile.city}
                        </span>
                        <span className="font-semibold text-[#0E1C21]">
                          {formatConnectPrice(
                            myExpertProfile.hourlyRate,
                            myExpertProfile.currency,
                          )}{' '}
                          / hr
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {myExpertProfile.skills.map((s) => (
                          <span
                            key={s}
                            className="px-2 py-0.5 rounded-lg bg-[#F4F6F7] border border-[#E4E8EB] text-[11px] text-[#526068]"
                          >
                            {s}
                          </span>
                        ))}
                      </div>
                      <div className="pt-1">
                        {(myExpertProfile.proofs?.length ?? 0) > 0 ? (
                          <button
                            type="button"
                            onClick={() => setProofsExpert(myExpertProfile)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[11px] font-semibold cursor-pointer transition-colors"
                          >
                            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                            {myExpertProfile.proofs!.length} Proof
                            {myExpertProfile.proofs!.length === 1 ? '' : 's'} Attached
                          </button>
                        ) : (
                          <span className="text-[11px] font-medium text-[#C94626]">
                            Add at least 1 proof when updating your profile.
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setSharingItem({
                            item: connectExpertToShareable(myExpertProfile),
                          })
                        }
                        className="min-h-[38px] px-3.5 rounded-xl bg-[#FDF1EE] hover:bg-[#F9DFD8] text-[#C94626] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        Share
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsExpertModalOpen(true)}
                        className="min-h-[38px] px-4 rounded-xl bg-[#0B1A1F] hover:bg-[#173038] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Edit Expert Profile
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1">
                      <h2 className="font-display text-base font-bold text-[#0E1C21]">
                        Offer 1-Hour Consultations
                      </h2>
                      <p className="text-xs text-[#64747C]">
                        Share your skills, city, and hourly fee so clients looking for guidance can find and book you.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsExpertModalOpen(true)}
                      className="min-h-[38px] px-4 rounded-xl bg-[#C94626] hover:bg-[#B23B1E] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      List Your Skills
                    </button>
                  </div>
                )}
              </section>

              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-sm sm:text-base font-bold text-[#0E1C21]">
                    Courses You Created
                  </h2>
                  <button
                    type="button"
                    onClick={() => setIsCourseModalOpen(true)}
                    className="min-h-[34px] px-3 rounded-full bg-[#C94626] hover:bg-[#B23B1E] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    New Course
                  </button>
                </div>
                {myCreatedCourses.length === 0 ? (
                  <div className="rounded-2xl bg-white border border-[#E4E8EB] p-6 text-center text-xs text-[#64747C]">
                    You haven&apos;t published any PDF or video courses yet.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {myCreatedCourses.map(renderCourseCard)}
                  </div>
                )}
              </section>

              <section className="space-y-3">
                <h2 className="font-display text-sm sm:text-base font-bold text-[#0E1C21]">
                  Courses You Enrolled In
                </h2>
                {myEnrolledCourses.length === 0 ? (
                  <div className="rounded-2xl bg-white border border-[#E4E8EB] p-6 text-center space-y-2">
                    <p className="text-xs text-[#64747C]">
                      Courses you enroll in appear here for easy reading and watching.
                    </p>
                    <button
                      type="button"
                      onClick={() => setActiveTab('courses')}
                      className="min-h-[34px] px-3.5 rounded-full bg-[#0B1A1F] hover:bg-[#173038] text-white text-xs font-semibold cursor-pointer"
                    >
                      Explore Courses
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {myEnrolledCourses.map(renderCourseCard)}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      </div>

      {/* Modals */}
      <ConnectExpertModal
        isOpen={isExpertModalOpen}
        myProfile={myProfile}
        existingExpert={myExpertProfile}
        onClose={() => setIsExpertModalOpen(false)}
        onSaved={(savedExpert) => {
          setToastMsg('Expert profile saved.');
          setSharingItem({
            item: savedExpert,
            heading: 'Expert Profile Saved — Share It!',
          });
        }}
      />

      <ConnectBookingModal
        expert={bookingExpert}
        myProfile={myProfile}
        onClose={() => setBookingExpert(null)}
        onBooked={() => {
          setToastMsg('1-hour session request sent.');
          setActiveTab('bookings');
        }}
      />

      <ConnectCourseModal
        isOpen={isCourseModalOpen}
        myProfile={myProfile}
        onClose={() => setIsCourseModalOpen(false)}
        onCourseCreated={(_courseId, createdCourse) => {
          setToastMsg('Course published.');
          setActiveTab('courses');
          setSharingItem({
            item: createdCourse,
            heading: 'Course Published — Share It!',
          });
        }}
      />

      <ConnectCoursePlayerModal
        course={activeCourse}
        myProfile={myProfile}
        isEnrolled={activeCourse ? enrolledIds.has(activeCourse.id) : false}
        onClose={() => setActiveCourseId(null)}
        onStartDirectChat={(peer) => {
          setActiveCourseId(null);
          onStartDirectChat(peer);
        }}
        onShare={(course) =>
          setSharingItem({ item: connectCourseToShareable(course) })
        }
      />

      <ProfilePhotosModal
        isOpen={Boolean(viewingExpertPhotos)}
        mode="view"
        uid={viewingExpertPhotos?.uid ?? ''}
        displayName={viewingExpertPhotos?.displayName ?? ''}
        photoSet={
          viewingExpertPhotos
            ? (userPhotos.get(viewingExpertPhotos.uid) ?? null)
            : null
        }
        onClose={() => setViewingExpertPhotos(null)}
      />

      <ConnectProofsModal
        expert={proofsExpert}
        onClose={() => setProofsExpert(null)}
      />

      <ShareContentModal
        item={sharingItem?.item ?? null}
        heading={sharingItem?.heading}
        myProfile={myProfile}
        onClose={() => setSharingItem(null)}
        onOpenDirectChat={onStartDirectChat}
      />
    </div>
  );
};
