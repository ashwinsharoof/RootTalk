import React, { useRef, useState } from 'react';
import {
  BookOpen,
  FileText,
  Film,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import {
  createCourse,
  type PendingCourseLesson,
} from '../services/connectService';
import type {
  ConnectCategory,
  ConnectCurrency,
  UserProfile,
} from '../types/chat';
import {
  CONNECT_CATEGORIES,
  CONNECT_CITY_MAX_LEN,
  CONNECT_CUSTOM_CATEGORY_MAX_LEN,
  COURSE_DESC_MAX_LEN,
  COURSE_LESSON_TITLE_MAX_LEN,
  COURSE_MAX_LESSONS,
  COURSE_MAX_PRICE,
  COURSE_TITLE_MAX_LEN,
  formatConnectPrice,
  getConnectCategoryLabel,
} from '../utils/connect';
import {
  formatBytesCompact,
  formatDurationCompact,
  prepareDocumentFile,
  prepareVideoFile,
} from '../utils/media';
import type { ShareableContent } from '../utils/shareCard';

interface ConnectCourseModalProps {
  isOpen: boolean;
  myProfile: UserProfile;
  onClose: () => void;
  onCourseCreated: (courseId: string, createdCourse: ShareableContent) => void;
}

export const ConnectCourseModal: React.FC<ConnectCourseModalProps> = ({
  isOpen,
  myProfile,
  onClose,
  onCourseCreated,
}) => {
  const [title, setTitle] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [category, setCategory] = useState<ConnectCategory>('food-hospitality');
  const [customCategory, setCustomCategory] = useState<string>('');
  const [city, setCity] = useState<string>('');
  const [currency, setCurrency] = useState<ConnectCurrency>('INR');
  const [price, setPrice] = useState<number>(499);
  const [lessonTitleDraft, setLessonTitleDraft] = useState<string>('');
  const [pendingLessons, setPendingLessons] = useState<PendingCourseLesson[]>([]);
  const [preparing, setPreparing] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [progressText, setProgressText] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');

  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const handleAttachLesson = async (
    mediaType: 'pdf' | 'video',
    files: FileList | null,
  ) => {
    const file = files?.[0];
    if (!file) return;
    if (pendingLessons.length >= COURSE_MAX_LESSONS) {
      setErrorMsg(`You can add up to ${COURSE_MAX_LESSONS} lessons.`);
      return;
    }
    if (mediaType === 'pdf' && file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setErrorMsg('Please choose a PDF document.');
      return;
    }

    setErrorMsg('');
    setPreparing(true);
    try {
      const prepared =
        mediaType === 'pdf'
          ? await prepareDocumentFile(file)
          : await prepareVideoFile(file);
      const cleanTitle =
        lessonTitleDraft.trim().slice(0, COURSE_LESSON_TITLE_MAX_LEN) ||
        file.name.replace(/\.[^/.]+$/, '').slice(0, COURSE_LESSON_TITLE_MAX_LEN);
      setPendingLessons((prev) => [
        ...prev,
        { title: cleanTitle, mediaType, prepared },
      ]);
      setLessonTitleDraft('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not attach lesson file.',
      );
    } finally {
      setPreparing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    setProgressText('');
    try {
      const id = await createCourse(myProfile, {
        title,
        description,
        category,
        customCategory: category === 'other' ? customCategory : undefined,
        city: city || undefined,
        currency,
        price,
        pendingLessons,
        onProgress: (txt) => setProgressText(txt),
      });
      const pdfCount = pendingLessons.filter((l) => l.mediaType === 'pdf').length;
      const videoCount = pendingLessons.filter((l) => l.mediaType === 'video').length;
      const parts: string[] = [];
      if (pdfCount > 0) parts.push(`${pdfCount} PDF${pdfCount === 1 ? '' : 's'}`);
      if (videoCount > 0) parts.push(`${videoCount} video${videoCount === 1 ? '' : 's'}`);
      const createdCourseShare: ShareableContent = {
        kind: 'course',
        id,
        title: title.trim(),
        creatorName: myProfile.displayName,
        categoryLabel: getConnectCategoryLabel(
          category,
          category === 'other' ? customCategory.trim() || undefined : undefined,
        ),
        city: city.trim() || undefined,
        priceLabel: formatConnectPrice(price, currency),
        lessonSummary: parts.length > 0 ? parts.join(' · ') : 'New course',
        description: description.trim() || undefined,
      };
      setTitle('');
      setDescription('');
      setCity('');
      setPrice(499);
      setPendingLessons([]);
      setLessonTitleDraft('');
      onCourseCreated(id, createdCourseShare);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not publish course.',
      );
    } finally {
      setSubmitting(false);
      setProgressText('');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="connect-course-title"
    >
      <div className="w-full sm:max-w-lg max-h-[92dvh] rounded-t-3xl sm:rounded-3xl bg-white border border-[#E4E8EB] shadow-2xl flex flex-col overflow-hidden">
        <div className="w-10 h-1 rounded-full bg-[#E4E8EB] mx-auto mt-3 sm:hidden shrink-0" />

        <div className="px-6 py-4 border-b border-[#E4E8EB] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-2xl bg-[#0B1A1F] text-[#EC6A4A] flex items-center justify-center">
              <BookOpen className="w-4 h-4" />
            </span>
            <div>
              <h2
                id="connect-course-title"
                className="font-display text-lg font-bold text-[#0E1C21]"
              >
                Create a Course
              </h2>
              <p className="text-[11px] text-[#64747C]">
                Sell PDFs & video lessons to learners
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close course modal"
            className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-full text-[#64747C] hover:text-[#0E1C21] hover:bg-[#F4F6F7] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex-1 overflow-y-auto p-6 space-y-4"
        >
          <input
            ref={pdfInputRef}
            type="file"
            accept=".pdf,application/pdf"
            className="hidden"
            onChange={(e) => {
              void handleAttachLesson('pdf', e.target.files);
              e.target.value = '';
            }}
          />
          <input
            ref={videoInputRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime"
            className="hidden"
            onChange={(e) => {
              void handleAttachLesson('video', e.target.files);
              e.target.value = '';
            }}
          />

          <div className="space-y-1.5">
            <label htmlFor="cr-title" className="block text-xs font-semibold text-[#526068]">
              Course Title *
            </label>
            <input
              id="cr-title"
              type="text"
              maxLength={COURSE_TITLE_MAX_LEN}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Complete Guide to Starting a Hotel Business"
              className="w-full min-h-[44px] px-4 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] placeholder:text-[#64747C]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="cr-cat" className="block text-xs font-semibold text-[#526068]">
                Category *
              </label>
              <select
                id="cr-cat"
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
              <label htmlFor="cr-city" className="block text-xs font-semibold text-[#526068]">
                City (optional)
              </label>
              <input
                id="cr-city"
                type="text"
                maxLength={CONNECT_CITY_MAX_LEN}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="e.g. Salem or Global"
                className="w-full min-h-[44px] px-4 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] placeholder:text-[#64747C]"
              />
            </div>
          </div>

          {category === 'other' && (
            <div className="space-y-1.5">
              <label htmlFor="cr-custom-cat" className="block text-xs font-semibold text-[#526068]">
                Enter your category *
              </label>
              <input
                id="cr-custom-cat"
                type="text"
                maxLength={CONNECT_CUSTOM_CATEGORY_MAX_LEN}
                value={customCategory}
                onChange={(e) => setCustomCategory(e.target.value)}
                placeholder="e.g. Agriculture Business"
                className="w-full min-h-[44px] px-4 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21]"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="cr-curr" className="block text-xs font-semibold text-[#526068]">
                Currency
              </label>
              <select
                id="cr-curr"
                value={currency}
                onChange={(e) => setCurrency(e.target.value as ConnectCurrency)}
                className="w-full min-h-[44px] px-3.5 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21]"
              >
                <option value="INR">INR (₹)</option>
                <option value="USD">USD ($)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="cr-price" className="block text-xs font-semibold text-[#526068]">
                Price (0 = Free)
              </label>
              <input
                id="cr-price"
                type="number"
                min={0}
                max={COURSE_MAX_PRICE}
                value={price}
                onChange={(e) => setPrice(Number(e.target.value) || 0)}
                className="w-full min-h-[44px] px-3.5 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none font-mono tabular-nums text-sm text-[#0E1C21]"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="cr-desc" className="block text-xs font-semibold text-[#526068]">
              Description
            </label>
            <textarea
              id="cr-desc"
              rows={2}
              maxLength={COURSE_DESC_MAX_LEN}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What students will learn from your PDFs & video modules."
              className="w-full px-4 py-3 rounded-2xl bg-[#F4F6F7] border border-transparent focus:bg-white focus:border-[#C94626] focus:outline-none text-sm text-[#0E1C21] placeholder:text-[#64747C] resize-none"
            />
          </div>

          <div className="rounded-2xl bg-[#F4F6F7] border border-[#E4E8EB] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#0E1C21]">
                Lessons (PDF & Video)
              </span>
              <span className="text-[11px] font-mono tabular-nums text-[#64747C]">
                {pendingLessons.length}/{COURSE_MAX_LESSONS}
              </span>
            </div>

            <input
              type="text"
              maxLength={COURSE_LESSON_TITLE_MAX_LEN}
              value={lessonTitleDraft}
              onChange={(e) => setLessonTitleDraft(e.target.value)}
              placeholder="Optional lesson title before attaching file"
              className="w-full min-h-[40px] px-3.5 rounded-xl bg-white border border-[#E4E8EB] focus:border-[#C94626] focus:outline-none text-xs text-[#0E1C21] placeholder:text-[#64747C]"
            />

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={preparing || pendingLessons.length >= COURSE_MAX_LESSONS}
                onClick={() => pdfInputRef.current?.click()}
                className="min-h-[38px] rounded-full bg-white border border-[#E4E8EB] hover:border-[#C94626]/50 text-[#0E1C21] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45"
              >
                {preparing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C94626]" />
                ) : (
                  <FileText className="w-3.5 h-3.5 text-[#C94626]" />
                )}
                Add PDF (≤4 MB)
              </button>
              <button
                type="button"
                disabled={preparing || pendingLessons.length >= COURSE_MAX_LESSONS}
                onClick={() => videoInputRef.current?.click()}
                className="min-h-[38px] rounded-full bg-white border border-[#E4E8EB] hover:border-[#C94626]/50 text-[#0E1C21] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45"
              >
                {preparing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C94626]" />
                ) : (
                  <Film className="w-3.5 h-3.5 text-[#C94626]" />
                )}
                Add Video (≤4 MB)
              </button>
            </div>

            {pendingLessons.length > 0 && (
              <div className="space-y-1.5 pt-1">
                {pendingLessons.map((lesson, idx) => (
                  <div
                    key={`${lesson.prepared.fileName}-${idx}`}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white border border-[#E4E8EB] text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {lesson.mediaType === 'pdf' ? (
                        <FileText className="w-3.5 h-3.5 text-[#C94626] shrink-0" />
                      ) : (
                        <Film className="w-3.5 h-3.5 text-[#C94626] shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="font-semibold text-[#0E1C21] truncate">
                          {lesson.title}
                        </div>
                        <div className="text-[10px] font-mono tabular-nums text-[#64747C]">
                          {lesson.mediaType.toUpperCase()} ·{' '}
                          {formatBytesCompact(lesson.prepared.totalBytes)}
                          {lesson.prepared.durationSec
                            ? ` · ${formatDurationCompact(lesson.prepared.durationSec)}`
                            : ''}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingLessons((prev) =>
                          prev.filter((_, i) => i !== idx),
                        )
                      }
                      aria-label={`Remove ${lesson.title}`}
                      className="w-7 h-7 rounded-full flex items-center justify-center text-[#64747C] hover:text-[#B23B1E] hover:bg-[#FDF1EE] cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {progressText && (
            <p className="text-xs font-medium text-[#C94626] flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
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

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="min-h-[44px] px-5 rounded-full border border-[#E4E8EB] text-sm font-semibold text-[#526068] hover:text-[#0E1C21] hover:bg-[#F4F6F7] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || preparing}
              className="min-h-[44px] px-6 rounded-full bg-[#C94626] hover:bg-[#B23B1E] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              Publish Course
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
