import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Download,
  FileText,
  Film,
  Loader2,
  Lock,
  MessageSquare,
  Share2,
  X,
} from 'lucide-react';
import {
  addLessonToCourse,
  enrollInCourse,
  fetchCourseLessonBlobUrl,
  getCachedCourseMediaUrl,
} from '../services/connectService';
import type {
  ConnectCourse,
  CourseLesson,
  DirectChatPeer,
  UserProfile,
} from '../types/chat';
import {
  COURSE_LESSON_TITLE_MAX_LEN,
  COURSE_MAX_LESSONS,
  formatConnectPrice,
  getConnectCategoryLabel,
} from '../utils/connect';
import {
  formatBytesCompact,
  formatDurationCompact,
  prepareDocumentFile,
  prepareVideoFile,
} from '../utils/media';

interface ConnectCoursePlayerModalProps {
  course: ConnectCourse | null;
  myProfile: UserProfile;
  isEnrolled: boolean;
  onClose: () => void;
  onStartDirectChat: (peer: DirectChatPeer) => void;
  onShare?: (course: ConnectCourse) => void;
}

export const ConnectCoursePlayerModal: React.FC<ConnectCoursePlayerModalProps> = ({
  course,
  myProfile,
  isEnrolled,
  onClose,
  onStartDirectChat,
  onShare,
}) => {
  const [activeLesson, setActiveLesson] = useState<CourseLesson | null>(null);
  const [lessonUrl, setLessonUrl] = useState<string | null>(null);
  const [loadingLesson, setLoadingLesson] = useState<boolean>(false);
  const [enrolling, setEnrolling] = useState<boolean>(false);
  const [addingLesson, setAddingLesson] = useState<boolean>(false);
  const [newLessonTitle, setNewLessonTitle] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');

  const pdfRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLInputElement | null>(null);

  const isCreator = course?.creatorUid === myProfile.uid;
  const hasAccess = Boolean(course && (isCreator || isEnrolled || course.price === 0));

  useEffect(() => {
    setActiveLesson(null);
    setLessonUrl(null);
    setErrorMsg('');
  }, [course?.id]);

  if (!course) return null;

  const openLesson = async (lesson: CourseLesson) => {
    if (!hasAccess) {
      setErrorMsg('Enroll in this course to unlock PDFs and video lessons.');
      return;
    }
    setErrorMsg('');
    setActiveLesson(lesson);

    const cached = getCachedCourseMediaUrl(course.id, lesson.id);
    if (cached) {
      setLessonUrl(cached);
      setLoadingLesson(false);
      return;
    }

    setLessonUrl(null);
    setLoadingLesson(true);
    try {
      const url = await fetchCourseLessonBlobUrl(
        course.id,
        lesson.id,
        lesson.mimeType,
      );
      setLessonUrl(url);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to load lesson file.',
      );
    } finally {
      setLoadingLesson(false);
    }
  };

  const handleEnroll = async () => {
    setErrorMsg('');
    setEnrolling(true);
    try {
      await enrollInCourse(course, myProfile);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not complete enrollment.',
      );
    } finally {
      setEnrolling(false);
    }
  };

  const handleAddLesson = async (
    mediaType: 'pdf' | 'video',
    files: FileList | null,
  ) => {
    const file = files?.[0];
    if (!file) return;
    setErrorMsg('');
    setAddingLesson(true);
    try {
      const prepared =
        mediaType === 'pdf'
          ? await prepareDocumentFile(file)
          : await prepareVideoFile(file);
      const title =
        newLessonTitle.trim().slice(0, COURSE_LESSON_TITLE_MAX_LEN) ||
        file.name.replace(/\.[^/.]+$/, '').slice(0, COURSE_LESSON_TITLE_MAX_LEN);
      await addLessonToCourse(course, myProfile.uid, {
        title,
        mediaType,
        prepared,
      });
      setNewLessonTitle('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not upload lesson.',
      );
    } finally {
      setAddingLesson(false);
    }
  };

  const priceLabel = formatConnectPrice(course.price, course.currency);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="course-player-title"
    >
      <div className="w-full sm:max-w-2xl max-h-[92dvh] rounded-t-3xl sm:rounded-3xl bg-white border border-[#E4E8EB] shadow-2xl flex flex-col overflow-hidden">
        <div className="w-10 h-1 rounded-full bg-[#E4E8EB] mx-auto mt-3 sm:hidden shrink-0" />

        <div className="px-6 py-4 border-b border-[#E4E8EB] flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold text-[#C94626]">
                {getConnectCategoryLabel(course.category, course.customCategory)}
              </span>
              {course.city && (
                <span className="text-[#64747C]">· {course.city}</span>
              )}
              <span className="font-mono tabular-nums font-bold text-[#0E1C21]">
                · {priceLabel}
              </span>
            </div>
            <h2
              id="course-player-title"
              className="font-display text-lg font-bold text-[#0E1C21]"
            >
              {course.title}
            </h2>
            <p className="text-xs text-[#64747C]">
              By {course.creatorName} · {course.enrolledCount} enrolled ·{' '}
              {course.lessons.length} lesson{course.lessons.length === 1 ? '' : 's'}
            </p>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {onShare && (
              <button
                type="button"
                onClick={() => onShare(course)}
                aria-label="Share course to status or chat"
                title="Share to Status or Chat"
                className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-full text-[#64747C] hover:text-[#C94626] hover:bg-[#FDF1EE] cursor-pointer transition-colors"
              >
                <Share2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close course viewer"
              className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-full text-[#64747C] hover:text-[#0E1C21] hover:bg-[#F4F6F7] cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {course.description && (
            <p className="text-sm text-[#526068] leading-relaxed">
              {course.description}
            </p>
          )}

          {/* Active Lesson Player */}
          {activeLesson && (
            <div className="rounded-2xl border border-[#E4E8EB] overflow-hidden bg-[#0B1A1F]">
              <div className="px-4 py-2.5 flex items-center justify-between gap-2 border-b border-white/10 text-white text-xs">
                <span className="font-semibold truncate inline-flex items-center gap-1.5">
                  {activeLesson.mediaType === 'pdf' ? (
                    <FileText className="w-3.5 h-3.5 text-[#EC6A4A]" />
                  ) : (
                    <Film className="w-3.5 h-3.5 text-[#EC6A4A]" />
                  )}
                  {activeLesson.title}
                </span>
                {lessonUrl && (
                  <a
                    href={lessonUrl}
                    download={activeLesson.fileName}
                    className="inline-flex items-center gap-1 text-[#EC6A4A] hover:underline shrink-0 font-semibold"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download
                  </a>
                )}
              </div>

              {loadingLesson || !lessonUrl ? (
                <div className="h-52 flex flex-col items-center justify-center gap-2 text-white/75 text-xs">
                  <Loader2 className="w-6 h-6 animate-spin text-[#EC6A4A]" />
                  Loading lesson...
                </div>
              ) : activeLesson.mediaType === 'video' ? (
                <video
                  src={lessonUrl}
                  controls
                  playsInline
                  className="w-full max-h-[340px] bg-black block"
                />
              ) : (
                <iframe
                  src={lessonUrl}
                  title={activeLesson.title}
                  className="w-full h-[360px] bg-white"
                />
              )}
            </div>
          )}

          {/* Lesson Syllabus */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-[#0E1C21] inline-flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5 text-[#C94626]" />
                Course Content
              </span>
              {hasAccess ? (
                <span className="text-emerald-700 font-semibold inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {isCreator ? 'Creator Access' : 'Unlocked'}
                </span>
              ) : (
                <span className="text-[#64747C] inline-flex items-center gap-1">
                  <Lock className="w-3.5 h-3.5" />
                  Enroll to unlock
                </span>
              )}
            </div>

            {course.lessons.length === 0 ? (
              <p className="text-xs text-[#64747C] rounded-2xl bg-[#F4F6F7] p-4">
                No lessons uploaded yet.
              </p>
            ) : (
              <div className="divide-y divide-[#E4E8EB] rounded-2xl border border-[#E4E8EB] overflow-hidden bg-white">
                {course.lessons.map((lesson, idx) => {
                  const isActive = activeLesson?.id === lesson.id;
                  return (
                    <button
                      key={lesson.id}
                      type="button"
                      onClick={() => void openLesson(lesson)}
                      className={`w-full px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                        isActive ? 'bg-[#FDF1EE]' : 'hover:bg-[#F4F6F7]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                            hasAccess
                              ? 'bg-[#FDF1EE] text-[#C94626]'
                              : 'bg-[#F4F6F7] text-[#64747C]'
                          }`}
                        >
                          {!hasAccess ? (
                            <Lock className="w-3.5 h-3.5" />
                          ) : lesson.mediaType === 'pdf' ? (
                            <FileText className="w-4 h-4" />
                          ) : (
                            <Film className="w-4 h-4" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#0E1C21] truncate">
                            {idx + 1}. {lesson.title}
                          </div>
                          <div className="text-[10px] font-mono tabular-nums text-[#64747C]">
                            {lesson.mediaType.toUpperCase()} ·{' '}
                            {formatBytesCompact(lesson.sizeBytes)}
                            {lesson.durationSec
                              ? ` · ${formatDurationCompact(lesson.durationSec)}`
                              : ''}
                          </div>
                        </div>
                      </div>
                      <span className="text-[11px] font-semibold text-[#C94626] shrink-0">
                        {hasAccess ? (isActive ? 'Playing' : 'Open') : 'Locked'}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Creator: Append Lesson */}
          {isCreator && course.lessons.length < COURSE_MAX_LESSONS && (
            <div className="rounded-2xl bg-[#F4F6F7] border border-[#E4E8EB] p-4 space-y-2.5">
              <div className="text-xs font-bold text-[#0E1C21]">
                Add another lesson
              </div>
              <input
                ref={pdfRef}
                type="file"
                accept=".pdf,application/pdf"
                className="hidden"
                onChange={(e) => {
                  void handleAddLesson('pdf', e.target.files);
                  e.target.value = '';
                }}
              />
              <input
                ref={videoRef}
                type="file"
                accept="video/mp4,video/webm,video/quicktime"
                className="hidden"
                onChange={(e) => {
                  void handleAddLesson('video', e.target.files);
                  e.target.value = '';
                }}
              />
              <input
                type="text"
                maxLength={COURSE_LESSON_TITLE_MAX_LEN}
                value={newLessonTitle}
                onChange={(e) => setNewLessonTitle(e.target.value)}
                placeholder="Lesson title"
                className="w-full min-h-[40px] px-3.5 rounded-xl bg-white border border-[#E4E8EB] focus:border-[#C94626] focus:outline-none text-xs"
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={addingLesson}
                  onClick={() => pdfRef.current?.click()}
                  className="min-h-[38px] rounded-full bg-white border border-[#E4E8EB] hover:border-[#C94626]/50 text-xs font-semibold text-[#0E1C21] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {addingLesson ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C94626]" />
                  ) : (
                    <FileText className="w-3.5 h-3.5 text-[#C94626]" />
                  )}
                  Upload PDF
                </button>
                <button
                  type="button"
                  disabled={addingLesson}
                  onClick={() => videoRef.current?.click()}
                  className="min-h-[38px] rounded-full bg-white border border-[#E4E8EB] hover:border-[#C94626]/50 text-xs font-semibold text-[#0E1C21] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {addingLesson ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C94626]" />
                  ) : (
                    <Film className="w-3.5 h-3.5 text-[#C94626]" />
                  )}
                  Upload Video
                </button>
              </div>
            </div>
          )}

          {errorMsg && (
            <p
              role="alert"
              className="text-xs text-[#B23B1E] bg-[#FDF1EE] border border-[#F3CBC1] rounded-2xl px-3.5 py-2.5"
            >
              {errorMsg}
            </p>
          )}
        </div>

        <div className="px-6 py-4 border-t border-[#E4E8EB] bg-white flex flex-wrap items-center justify-between gap-3 shrink-0">
          {!isCreator && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onStartDirectChat({
                  uid: course.creatorUid,
                  displayName: course.creatorName,
                  uniqueId: course.creatorUniqueId,
                });
              }}
              className="min-h-[42px] px-4 rounded-full border border-[#E4E8EB] hover:border-[#C94626]/40 text-xs font-semibold text-[#0E1C21] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5 text-[#C94626]" />
              Ask Instructor
            </button>
          )}

          {!hasAccess ? (
            <div className="flex items-center gap-3 ml-auto">
              <div className="text-right">
                <div className="font-mono tabular-nums text-base font-bold text-[#0E1C21]">
                  {priceLabel}
                </div>
                {course.price > 0 && (
                  <div className="text-[10px] text-[#64747C]">
                    Order recorded (no card charged yet)
                  </div>
                )}
              </div>
              <button
                type="button"
                disabled={enrolling}
                onClick={() => void handleEnroll()}
                className="min-h-[44px] px-6 rounded-full bg-[#C94626] hover:bg-[#B23B1E] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {enrolling && <Loader2 className="w-4 h-4 animate-spin" />}
                {course.price === 0 ? 'Enroll Free' : `Unlock · ${priceLabel}`}
              </button>
            </div>
          ) : (
            <span className="text-xs text-[#64747C] ml-auto">
              Tap any lesson above to view or download
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
