import type {
  ConnectCourse,
  ConnectExpert,
  LocalBusiness,
  LocalEvent,
} from '../types/chat';
import {
  formatConnectPrice,
  getConnectCategoryLabel,
} from './connect';
import {
  preparePhotoFile,
  STATUS_CAPTION_MAX_LEN,
  type PreparedMedia,
} from './media';
import {
  formatEventSchedule,
  getBusinessCategoryDisplayLabel,
  getEventCategoryLabel,
} from './social';
import { MESSAGE_MAX_LEN } from './userId';
import { LOCATION_LABEL_MAX_LEN } from '../services/locationService';

export type ShareableContent =
  | {
      kind: 'event';
      id: string;
      title: string;
      categoryLabel: string;
      schedule: string;
      location: string;
      city?: string;
      note?: string;
      mapUrl?: string;
      lat?: number;
      lng?: number;
      spotsText?: string;
      hostName?: string;
    }
  | {
      kind: 'business';
      id?: string;
      name: string;
      categoryLabel?: string;
      address?: string;
      rating?: number;
      ratingCount?: number;
      hours?: string;
      phone?: string;
      description?: string;
      lat: number;
      lng: number;
    }
  | {
      kind: 'expert';
      uid: string;
      displayName: string;
      headline: string;
      categoryLabel: string;
      city: string;
      rateLabel: string;
      experienceYears: number;
      skills: string[];
      bio?: string;
    }
  | {
      kind: 'course';
      id: string;
      title: string;
      creatorName: string;
      categoryLabel: string;
      city?: string;
      priceLabel: string;
      lessonSummary: string;
      description?: string;
    };

export function localEventToShareable(ev: LocalEvent): ShareableContent {
  const spotsLeft = Math.max(0, ev.maxPlayers - ev.participantCount);
  const loc = ev.location.trim();
  const city = ev.city?.trim() ?? '';
  const fullLoc =
    city && !loc.toLowerCase().includes(city.toLowerCase())
      ? `${loc}, ${city}`
      : loc;

  return {
    kind: 'event',
    id: ev.id,
    title: ev.title,
    categoryLabel: getEventCategoryLabel(ev.category),
    schedule: formatEventSchedule(ev.eventDate, ev.eventTime),
    location: fullLoc,
    city: city || undefined,
    note: ev.note?.trim() || undefined,
    mapUrl: ev.mapUrl?.trim() || undefined,
    lat: typeof ev.lat === 'number' && Number.isFinite(ev.lat) ? ev.lat : undefined,
    lng: typeof ev.lng === 'number' && Number.isFinite(ev.lng) ? ev.lng : undefined,
    spotsText: `${ev.participantCount}/${ev.maxPlayers} joined${spotsLeft > 0 ? ` · ${spotsLeft} left` : ' · Full'}`,
    hostName: ev.hostName,
  };
}

export function localBusinessToShareable(
  biz: LocalBusiness,
  avgRating?: number,
): ShareableContent {
  const computedAvg =
    typeof avgRating === 'number'
      ? avgRating
      : biz.reviewCount > 0
        ? biz.ratingSum / biz.reviewCount
        : undefined;
  return {
    kind: 'business',
    id: biz.id,
    name: biz.name,
    categoryLabel: getBusinessCategoryDisplayLabel(
      biz.category,
      biz.customCategory,
    ),
    address: biz.address,
    rating: computedAvg,
    ratingCount: biz.reviewCount,
    hours: biz.hours?.trim() || undefined,
    phone: biz.contactPhone?.trim() || undefined,
    description: biz.description?.trim() || undefined,
    lat: biz.lat,
    lng: biz.lng,
  };
}

export function connectExpertToShareable(
  expert: ConnectExpert,
): ShareableContent {
  return {
    kind: 'expert',
    uid: expert.uid,
    displayName: expert.displayName,
    headline: expert.headline,
    categoryLabel: getConnectCategoryLabel(
      expert.category,
      expert.customCategory,
    ),
    city: expert.city,
    rateLabel: `${formatConnectPrice(expert.hourlyRate, expert.currency)} / hr`,
    experienceYears: expert.experienceYears,
    skills: expert.skills.slice(0, 6),
    bio: expert.bio?.trim() || undefined,
  };
}

export function connectCourseToShareable(
  course: ConnectCourse,
): ShareableContent {
  const pdfCount = course.lessons.filter((l) => l.mediaType === 'pdf').length;
  const videoCount = course.lessons.filter((l) => l.mediaType === 'video').length;
  const parts: string[] = [];
  if (pdfCount > 0) parts.push(`${pdfCount} PDF${pdfCount === 1 ? '' : 's'}`);
  if (videoCount > 0) parts.push(`${videoCount} video${videoCount === 1 ? '' : 's'}`);
  const lessonSummary = parts.length > 0 ? parts.join(' · ') : 'New course';

  return {
    kind: 'course',
    id: course.id,
    title: course.title,
    creatorName: course.creatorName,
    categoryLabel: getConnectCategoryLabel(
      course.category,
      course.customCategory,
    ),
    city: course.city?.trim() || undefined,
    priceLabel: formatConnectPrice(course.price, course.currency),
    lessonSummary,
    description: course.description?.trim() || undefined,
  };
}

export function hasShareableCoords(
  item: ShareableContent,
): item is Extract<ShareableContent, { kind: 'business' | 'event' }> & {
  lat: number;
  lng: number;
} {
  return (
    (item.kind === 'business' || item.kind === 'event') &&
    typeof item.lat === 'number' &&
    typeof item.lng === 'number' &&
    Number.isFinite(item.lat) &&
    Number.isFinite(item.lng)
  );
}

export function buildShareLocationLabel(item: ShareableContent): string {
  if (item.kind === 'business') {
    const parts: string[] = [item.name.trim() || 'Local place'];
    if (typeof item.rating === 'number' && item.rating > 0) {
      parts.push(`${item.rating.toFixed(1)}★`);
    }
    let head = parts.join(' · ');
    const addr = item.address?.trim();
    if (addr) head = `${head} — ${addr}`;
    return head.slice(0, LOCATION_LABEL_MAX_LEN);
  }
  if (item.kind === 'event') {
    const parts = [`Event: ${item.title.trim()}`, item.schedule];
    if (item.location) parts.push(item.location);
    return parts.join(' · ').slice(0, LOCATION_LABEL_MAX_LEN);
  }
  return '';
}

export function buildShareChatMessage(
  item: ShareableContent,
  personalNote?: string,
): string {
  const lines: string[] = [];
  const note = personalNote?.trim();
  if (note) {
    lines.push(note, '');
  }

  if (item.kind === 'event') {
    lines.push(`Event: ${item.title}`);
    lines.push(`${item.categoryLabel} · ${item.schedule}`);
    if (item.location) lines.push(`Venue: ${item.location}`);
    if (item.spotsText) lines.push(`Spots: ${item.spotsText}`);
    if (item.note) lines.push(item.note);
    if (item.mapUrl) lines.push(`Map: ${item.mapUrl}`);
    lines.push('Join on RootTalk Events');
  } else if (item.kind === 'business') {
    const ratingBit =
      typeof item.rating === 'number' && item.rating > 0
        ? ` · ${item.rating.toFixed(1)}★`
        : '';
    lines.push(`${item.name}${ratingBit}`);
    if (item.categoryLabel) lines.push(item.categoryLabel);
    if (item.address) lines.push(`Address: ${item.address}`);
    if (item.hours) lines.push(`Hours: ${item.hours}`);
    if (item.phone) lines.push(`Phone: ${item.phone}`);
    if (item.description) lines.push(item.description);
    lines.push('View on RootTalk Local');
  } else if (item.kind === 'expert') {
    lines.push(`Connect Expert: ${item.displayName}`);
    lines.push(item.headline);
    lines.push(`${item.categoryLabel} · ${item.city} · ${item.rateLabel}`);
    if (item.skills.length > 0) {
      lines.push(`Skills: ${item.skills.join(', ')}`);
    }
    if (item.bio) lines.push(item.bio);
    lines.push('Book 1-hour session on RootTalk Connect');
  } else {
    lines.push(`Connect Course: ${item.title}`);
    lines.push(`By ${item.creatorName} · ${item.priceLabel}`);
    lines.push(
      `${item.categoryLabel}${item.city ? ` · ${item.city}` : ''} · ${item.lessonSummary}`,
    );
    if (item.description) lines.push(item.description);
    lines.push('Open in RootTalk Connect');
  }

  return lines.join('\n').slice(0, MESSAGE_MAX_LEN);
}

export function buildShareStatusCaption(item: ShareableContent): string {
  if (item.kind === 'event') {
    return `${item.title} · ${item.schedule}${item.location ? ` · ${item.location}` : ''} — Join on RootTalk Events`.slice(
      0,
      STATUS_CAPTION_MAX_LEN,
    );
  }
  if (item.kind === 'business') {
    const r =
      typeof item.rating === 'number' && item.rating > 0
        ? ` (${item.rating.toFixed(1)}★)`
        : '';
    return `${item.name}${r}${item.address ? ` · ${item.address}` : ''} — Find it on RootTalk Local`.slice(
      0,
      STATUS_CAPTION_MAX_LEN,
    );
  }
  if (item.kind === 'expert') {
    return `${item.displayName} — ${item.headline} · ${item.city} · ${item.rateLabel} on RootTalk Connect`.slice(
      0,
      STATUS_CAPTION_MAX_LEN,
    );
  }
  return `${item.title} by ${item.creatorName} · ${item.priceLabel} on RootTalk Connect`.slice(
    0,
    STATUS_CAPTION_MAX_LEN,
  );
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i += 1) {
    const test = `${current} ${words[i]}`;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      lines.push(current);
      if (lines.length === maxLines) {
        lines[lines.length - 1] = `${lines[lines.length - 1].replace(/[.,;:!?-]*$/, '')}...`;
        return lines;
      }
      current = words[i];
    }
  }
  lines.push(current);
  if (lines.length > maxLines) {
    const sliced = lines.slice(0, maxLines);
    sliced[maxLines - 1] = `${sliced[maxLines - 1].replace(/[.,;:!?-]*$/, '')}...`;
    return sliced;
  }
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function renderShareCardDataUrl(item: ShareableContent): string {
  const width = 720;
  const height = 1280;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not generate status preview.');
  }

  // Deep RootTalk topo background
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#0B1A1F');
  bg.addColorStop(0.55, '#132830');
  bg.addColorStop(1, '#091418');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle topographic arcs
  ctx.save();
  ctx.strokeStyle = 'rgba(236, 106, 74, 0.14)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 6; i += 1) {
    ctx.beginPath();
    ctx.arc(width + 40, 140, 160 + i * 75, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
  for (let i = 0; i < 5; i += 1) {
    ctx.beginPath();
    ctx.arc(-60, height - 180, 180 + i * 85, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  // Soft warm glow behind main card
  const glow = ctx.createRadialGradient(width / 2, 560, 40, width / 2, 560, 460);
  glow.addColorStop(0, 'rgba(201, 70, 38, 0.22)');
  glow.addColorStop(1, 'rgba(201, 70, 38, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Top brand header
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 32px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('RootTalk', 64, 106);

  const sectionBadge =
    item.kind === 'event'
      ? 'LOCAL EVENT'
      : item.kind === 'business'
        ? 'LOCAL BUSINESS'
        : item.kind === 'expert'
          ? 'CONNECT EXPERT'
          : 'CONNECT COURSE';

  ctx.font = '700 18px "JetBrains Mono", ui-monospace, monospace';
  const badgeW = ctx.measureText(sectionBadge).width + 36;
  drawRoundedRect(ctx, width - 64 - badgeW, 74, badgeW, 44, 22);
  ctx.fillStyle = '#C94626';
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(sectionBadge, width - 64 - badgeW + 18, 103);

  // Center white card
  const cardX = 56;
  const cardY = 230;
  const cardW = width - cardX * 2;
  const cardH = 740;
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 20;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 40);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.restore();

  // Top terracotta accent strip inside card
  ctx.save();
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 40);
  ctx.clip();
  ctx.fillStyle = '#C94626';
  ctx.fillRect(cardX, cardY, cardW, 14);
  ctx.restore();

  const innerX = cardX + 48;
  const innerW = cardW - 96;
  let y = cardY + 78;

  // Category pill
  const catText = (
    item.kind === 'business'
      ? item.categoryLabel || 'Local Place'
      : item.categoryLabel
  ).toUpperCase();
  ctx.font = '700 20px "JetBrains Mono", ui-monospace, monospace';
  const catW = Math.min(innerW, ctx.measureText(catText).width + 36);
  drawRoundedRect(ctx, innerX, y - 30, catW, 44, 14);
  ctx.fillStyle = '#FDF1EE';
  ctx.fill();
  ctx.fillStyle = '#C94626';
  ctx.fillText(catText, innerX + 18, y - 1);
  y += 68;

  // Main title
  const mainTitle =
    item.kind === 'business'
      ? item.name
      : item.kind === 'expert'
        ? item.headline
        : item.title;
  ctx.fillStyle = '#0E1C21';
  ctx.font = '800 48px "Plus Jakarta Sans", system-ui, sans-serif';
  const titleLines = wrapCanvasText(ctx, mainTitle, innerW, 3);
  for (const line of titleLines) {
    ctx.fillText(line, innerX, y);
    y += 58;
  }

  // Highlight metric line (schedule / rating / price / host)
  y += 14;
  ctx.font = '700 26px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = '#C94626';
  let highlight = '';
  if (item.kind === 'event') {
    highlight = item.schedule;
  } else if (item.kind === 'business') {
    highlight =
      typeof item.rating === 'number' && item.rating > 0
        ? `★ ${item.rating.toFixed(1)}${item.ratingCount ? ` (${item.ratingCount} reviews)` : ''}`
        : 'Featured Local Business';
  } else if (item.kind === 'expert') {
    highlight = `${item.displayName} · ${item.rateLabel}`;
  } else {
    highlight = `By ${item.creatorName} · ${item.priceLabel}`;
  }
  const hiLines = wrapCanvasText(ctx, highlight, innerW, 2);
  for (const line of hiLines) {
    ctx.fillText(line, innerX, y);
    y += 36;
  }

  // Divider
  y += 20;
  ctx.strokeStyle = '#E4E8EB';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(innerX, y);
  ctx.lineTo(innerX + innerW, y);
  ctx.stroke();
  y += 42;

  // Detail lines
  const detailRows: { label: string; value: string }[] = [];
  if (item.kind === 'event') {
    if (item.location) detailRows.push({ label: 'VENUE', value: item.location });
    if (item.spotsText) detailRows.push({ label: 'SPOTS', value: item.spotsText });
    if (item.hostName) detailRows.push({ label: 'HOST', value: item.hostName });
  } else if (item.kind === 'business') {
    if (item.address) detailRows.push({ label: 'ADDRESS', value: item.address });
    if (item.hours) detailRows.push({ label: 'HOURS', value: item.hours });
    if (item.phone) detailRows.push({ label: 'PHONE', value: item.phone });
  } else if (item.kind === 'expert') {
    detailRows.push({ label: 'CITY', value: item.city });
    detailRows.push({
      label: 'EXPERIENCE',
      value: `${item.experienceYears} year${item.experienceYears === 1 ? '' : 's'}`,
    });
    if (item.skills.length > 0) {
      detailRows.push({ label: 'SKILLS', value: item.skills.join(', ') });
    }
  } else {
    if (item.city) detailRows.push({ label: 'CITY', value: item.city });
    detailRows.push({ label: 'INCLUDED', value: item.lessonSummary });
  }

  for (const row of detailRows.slice(0, 3)) {
    ctx.font = '700 16px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = '#64747C';
    ctx.fillText(row.label, innerX, y);
    y += 30;
    ctx.font = '600 25px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillStyle = '#0E1C21';
    const valLines = wrapCanvasText(ctx, row.value, innerW, 2);
    for (const vLine of valLines) {
      ctx.fillText(vLine, innerX, y);
      y += 33;
    }
    y += 14;
  }

  // Optional description / note snippet
  const bodyCopy =
    item.kind === 'event'
      ? item.note
      : item.kind === 'expert'
        ? item.bio
        : item.description;
  if (bodyCopy && y < cardY + cardH - 60) {
    ctx.font = '400 22px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillStyle = '#526068';
    const remainingLines = Math.max(
      1,
      Math.min(3, Math.floor((cardY + cardH - 42 - y) / 30)),
    );
    const bodyLines = wrapCanvasText(ctx, bodyCopy, innerW, remainingLines);
    for (const bLine of bodyLines) {
      ctx.fillText(bLine, innerX, y);
      y += 30;
    }
  }

  // Bottom CTA bar
  const ctaText =
    item.kind === 'event'
      ? 'Open RootTalk → Events to join'
      : item.kind === 'business'
        ? 'Open RootTalk → Local to view'
        : 'Open RootTalk → Connect to view';

  drawRoundedRect(ctx, 110, 1056, width - 220, 74, 37);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.font = '700 24px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = '#FFFFFF';
  const ctaW = ctx.measureText(ctaText).width;
  ctx.fillText(ctaText, (width - ctaW) / 2, 1102);

  return canvas.toDataURL('image/jpeg', 0.9);
}

export async function generateShareStatusCardMedia(
  item: ShareableContent,
): Promise<{ prepared: PreparedMedia; previewUrl: string }> {
  const dataUrl = renderShareCardDataUrl(item);
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  const safeName =
    item.kind === 'business'
      ? item.name
      : item.kind === 'expert'
        ? item.displayName
        : item.title;
  const slug = safeName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
  const file = new File([blob], `roottalk-${item.kind}-${slug || 'share'}.jpg`, {
    type: 'image/jpeg',
  });
  const prepared = await preparePhotoFile(file);
  return {
    prepared,
    previewUrl: dataUrl,
  };
}
