import type {
  BusinessCategory,
  CommunityCategory,
  EventCategory,
} from '../types/chat';

// Blueprint-synchronized volumetric limits
export const GROUP_NAME_MAX_LEN = 60;
export const GROUP_DESC_MAX_LEN = 240;
export const GROUP_MAX_MEMBERS = 50;

export const COMMUNITY_NAME_MAX_LEN = 60;
export const COMMUNITY_DESC_MAX_LEN = 300;
export const COMMUNITY_LOCATION_MAX_LEN = 80;
export const COMMUNITY_MAX_KEYWORDS = 8;
export const COMMUNITY_KEYWORD_MAX_LEN = 24;

export const EVENT_TITLE_MAX_LEN = 80;
export const EVENT_NOTE_MAX_LEN = 400;
export const EVENT_LOCATION_MAX_LEN = 120;
export const EVENT_CITY_MAX_LEN = 60;
export const EVENT_MAP_URL_MAX_LEN = 400;
export const EVENT_REQUEST_NOTE_MAX_LEN = 240;
export const EVENT_RANGE_OPTIONS_KM = [1, 2, 5, 10, 25, 50] as const;
export const EVENT_MIN_PLAYERS = 2;
export const EVENT_MAX_PLAYERS = 100;
export const EVENT_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
export const EVENT_TIME_REGEX = /^\d{2}:\d{2}$/;

export const BUSINESS_NAME_MAX_LEN = 80;
export const BUSINESS_DESC_MAX_LEN = 360;
export const BUSINESS_ADDRESS_MAX_LEN = 180;
export const BUSINESS_HOURS_MAX_LEN = 80;
export const BUSINESS_PHONE_MAX_LEN = 24;
export const BUSINESS_CUSTOM_CATEGORY_MAX_LEN = 40;
export const BUSINESS_WEBSITE_MAX_LEN = 200;
export const BUSINESS_EMAIL_MAX_LEN = 120;
export const BUSINESS_MAX_MEDIA_ITEMS = 6;
export const BUSINESS_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const REVIEW_COMMENT_MAX_LEN = 600;
export const OFFER_TITLE_MAX_LEN = 80;
export const OFFER_CODE_MAX_LEN = 32;

export function mapBusinessToCommunityCategory(
  cat: BusinessCategory,
): CommunityCategory {
  if (cat === 'gym') return 'fitness';
  if (cat === 'cafe' || cat === 'restaurant' || cat === 'bakery' || cat === 'grocery') {
    return 'food';
  }
  if (cat === 'electronics') return 'tech';
  return 'neighborhood';
}

export const COMMUNITY_CATEGORIES: { value: CommunityCategory; label: string }[] = [
  { value: 'neighborhood', label: 'Neighborhood' },
  { value: 'sports', label: 'Sports' },
  { value: 'fitness', label: 'Fitness' },
  { value: 'tech', label: 'Tech' },
  { value: 'food', label: 'Food' },
  { value: 'hobbies', label: 'Hobbies' },
  { value: 'study', label: 'Study' },
  { value: 'music', label: 'Music' },
  { value: 'other', label: 'Other' },
];

export const EVENT_CATEGORIES: { value: EventCategory; label: string }[] = [
  { value: 'trip', label: 'Trip & Travel' },
  { value: 'wedding', label: 'Marriage / Wedding' },
  { value: 'celebration', label: 'Party & Celebration' },
  { value: 'meetup', label: 'Meetup' },
  { value: 'workshop', label: 'Workshop' },
  { value: 'badminton', label: 'Badminton' },
  { value: 'cricket', label: 'Cricket' },
  { value: 'football', label: 'Football' },
  { value: 'tennis', label: 'Tennis' },
  { value: 'running', label: 'Running' },
  { value: 'cycling', label: 'Cycling' },
  { value: 'table-tennis', label: 'Table Tennis' },
  { value: 'chess', label: 'Chess' },
  { value: 'board-games', label: 'Board Games' },
  { value: 'fitness', label: 'Fitness' },
  { value: 'other', label: 'Other' },
];

export const BUSINESS_CATEGORIES: { value: BusinessCategory; label: string }[] = [
  { value: 'salon', label: 'Salon' },
  { value: 'cafe', label: 'Cafe' },
  { value: 'restaurant', label: 'Restaurant' },
  { value: 'gym', label: 'Gym' },
  { value: 'clinic', label: 'Clinic' },
  { value: 'grocery', label: 'Grocery' },
  { value: 'bakery', label: 'Bakery' },
  { value: 'pharmacy', label: 'Pharmacy' },
  { value: 'auto', label: 'Auto' },
  { value: 'electronics', label: 'Electronics' },
  { value: 'other', label: 'Others' },
];

export function getCommunityCategoryLabel(cat: CommunityCategory): string {
  return COMMUNITY_CATEGORIES.find((c) => c.value === cat)?.label ?? 'Community';
}

export function getEventCategoryLabel(cat: EventCategory): string {
  return EVENT_CATEGORIES.find((c) => c.value === cat)?.label ?? 'Event';
}

export function getBusinessCategoryLabel(cat: BusinessCategory): string {
  return BUSINESS_CATEGORIES.find((c) => c.value === cat)?.label ?? 'Local Business';
}

export function getBusinessCategoryDisplayLabel(
  cat: BusinessCategory,
  customCategory?: string,
): string {
  if (cat === 'other') {
    const clean = customCategory?.trim();
    if (clean) return clean;
  }
  return getBusinessCategoryLabel(cat);
}

export function normalizeAndValidateWebsite(raw?: string): string | undefined {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed) return undefined;
  const candidate = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  if (candidate.length > BUSINESS_WEBSITE_MAX_LEN) {
    throw new Error(
      `Website URL must be ${BUSINESS_WEBSITE_MAX_LEN} characters or fewer.`,
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('Enter a valid website URL (e.g. https://example.com).');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Website URL must start with http:// or https://.');
  }
  if (!parsed.hostname.includes('.')) {
    throw new Error('Enter a valid website domain (e.g. example.com).');
  }
  return parsed.toString();
}

export function normalizeAndValidateEmail(raw?: string): string | undefined {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed) return undefined;
  if (trimmed.length > BUSINESS_EMAIL_MAX_LEN) {
    throw new Error(
      `Email address must be ${BUSINESS_EMAIL_MAX_LEN} characters or fewer.`,
    );
  }
  if (!BUSINESS_EMAIL_REGEX.test(trimmed)) {
    throw new Error('Enter a valid email address (e.g. hello@business.com).');
  }
  return trimmed.toLowerCase();
}

export function normalizeAndValidateMapUrl(raw?: string): string | undefined {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed) return undefined;
  const candidate = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  if (candidate.length > EVENT_MAP_URL_MAX_LEN) {
    throw new Error(
      `Map URL must be ${EVENT_MAP_URL_MAX_LEN} characters or fewer.`,
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error(
      'Enter a valid Google Maps or map URL (e.g. https://maps.google.com/...).',
    );
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Map URL must start with http:// or https://.');
  }
  if (!parsed.hostname.includes('.')) {
    throw new Error('Enter a valid map URL domain.');
  }
  return parsed.toString();
}

export function isSafeHttpUrl(raw?: string): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function normalizeCityKey(raw?: string): string {
  return (raw ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function parseKeywordsInput(
  rawKeywords: string,
  fallbackSources: string[] = [],
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  const pushToken = (token: string) => {
    const clean = token
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .trim()
      .slice(0, COMMUNITY_KEYWORD_MAX_LEN);
    if (!clean || seen.has(clean)) return;
    if (result.length >= COMMUNITY_MAX_KEYWORDS) return;
    seen.add(clean);
    result.push(clean);
  };

  for (const part of rawKeywords.split(/[,\n]+/)) {
    pushToken(part);
  }

  for (const src of fallbackSources) {
    for (const word of src.split(/\s+/)) {
      if (word.length >= 3) {
        pushToken(word);
      }
    }
  }

  return result;
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatEventSchedule(eventDate: string, eventTime: string): string {
  if (!EVENT_DATE_REGEX.test(eventDate)) return `${eventDate} · ${eventTime}`;
  const today = getTodayIsoDate();

  const tomorrowDate = new Date();
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrow = `${tomorrowDate.getFullYear()}-${String(tomorrowDate.getMonth() + 1).padStart(2, '0')}-${String(tomorrowDate.getDate()).padStart(2, '0')}`;

  let dayLabel = eventDate;
  if (eventDate === today) {
    dayLabel = 'Today';
  } else if (eventDate === tomorrow) {
    dayLabel = 'Tomorrow';
  } else {
    const [y, m, d] = eventDate.split('-').map(Number);
    const parsed = new Date(y, m - 1, d);
    dayLabel = parsed.toLocaleDateString([], {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
  }

  let timeLabel = eventTime;
  if (EVENT_TIME_REGEX.test(eventTime)) {
    const [hh, mm] = eventTime.split(':').map(Number);
    const t = new Date();
    t.setHours(hh, mm, 0, 0);
    timeLabel = t.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  return `${dayLabel} · ${timeLabel}`;
}
