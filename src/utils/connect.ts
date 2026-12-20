import type { ConnectCategory, ConnectCurrency } from '../types/chat';

export const CONNECT_HEADLINE_MAX_LEN = 100;
export const CONNECT_BIO_MAX_LEN = 500;
export const CONNECT_CUSTOM_CATEGORY_MAX_LEN = 40;
export const CONNECT_CITY_MAX_LEN = 60;
export const CONNECT_PAYMENT_NOTE_MAX_LEN = 120;
export const CONNECT_MAX_SKILLS = 10;
export const CONNECT_SKILL_MAX_LEN = 28;
export const CONNECT_MAX_HOURLY_RATE = 100000;
export const CONNECT_MAX_PROOFS = 5;
export const CONNECT_PROOF_TITLE_MAX_LEN = 80;
export const CONNECT_PROOF_URL_MAX_LEN = 400;

export const COURSE_TITLE_MAX_LEN = 90;
export const COURSE_DESC_MAX_LEN = 600;
export const COURSE_LESSON_TITLE_MAX_LEN = 80;
export const COURSE_MAX_LESSONS = 12;
export const COURSE_MAX_PRICE = 100000;

export const BOOKING_TOPIC_MAX_LEN = 300;
export const BOOKING_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
export const BOOKING_TIME_REGEX = /^\d{2}:\d{2}$/;

export const CONNECT_CATEGORIES: { value: ConnectCategory; label: string }[] = [
  { value: 'food-hospitality', label: 'Food & Hospitality' },
  { value: 'business', label: 'Business & Startup' },
  { value: 'tech', label: 'Software & Tech' },
  { value: 'marketing', label: 'Marketing & Sales' },
  { value: 'finance-legal', label: 'Finance & Legal' },
  { value: 'design', label: 'Design & Creative' },
  { value: 'career', label: 'Career & Coaching' },
  { value: 'health-fitness', label: 'Health & Fitness' },
  { value: 'education', label: 'Education & Tutoring' },
  { value: 'real-estate', label: 'Real Estate & Property' },
  { value: 'other', label: 'Others' },
];

export function getConnectCategoryLabel(
  cat: ConnectCategory,
  customCategory?: string,
): string {
  if (cat === 'other') {
    const clean = customCategory?.trim();
    if (clean) return clean;
  }
  return (
    CONNECT_CATEGORIES.find((c) => c.value === cat)?.label ?? 'Consultation'
  );
}

export function formatConnectPrice(
  amount: number,
  currency: ConnectCurrency = 'INR',
): string {
  if (!Number.isFinite(amount) || amount <= 0) return 'Free';
  const symbol = currency === 'USD' ? '$' : '₹';
  const rounded = Math.round(amount);
  const formatted =
    currency === 'INR'
      ? rounded.toLocaleString('en-IN')
      : rounded.toLocaleString('en-US');
  return `${symbol}${formatted}`;
}

export function parseConnectSkills(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,\n]+/)) {
    const clean = part.trim().slice(0, CONNECT_SKILL_MAX_LEN);
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) continue;
    if (out.length >= CONNECT_MAX_SKILLS) break;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

export function formatBookingDateTime(
  bookingDate: string,
  startTime: string,
): string {
  if (!BOOKING_DATE_REGEX.test(bookingDate)) {
    return `${bookingDate} · ${startTime}`;
  }
  const [y, m, d] = bookingDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const dateLabel = dt.toLocaleDateString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
  let timeLabel = startTime;
  if (BOOKING_TIME_REGEX.test(startTime)) {
    const [hh, mm] = startTime.split(':').map(Number);
    const t = new Date();
    t.setHours(hh, mm, 0, 0);
    timeLabel = t.toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
    });
  }
  return `${dateLabel} · ${timeLabel}`;
}
