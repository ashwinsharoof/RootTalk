import type { CommunityCategory, EventCategory } from '../types/chat';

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
export const EVENT_MIN_PLAYERS = 2;
export const EVENT_MAX_PLAYERS = 100;
export const EVENT_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
export const EVENT_TIME_REGEX = /^\d{2}:\d{2}$/;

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

export function getCommunityCategoryLabel(cat: CommunityCategory): string {
  return COMMUNITY_CATEGORIES.find((c) => c.value === cat)?.label ?? 'Community';
}

export function getEventCategoryLabel(cat: EventCategory): string {
  return EVENT_CATEGORIES.find((c) => c.value === cat)?.label ?? 'Activity';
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
