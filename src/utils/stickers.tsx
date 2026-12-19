import React from 'react';

export type StickerPackId = 'reactions' | 'plans' | 'vibes';

export interface StickerDef {
  id: string;
  label: string;
  pack: StickerPackId;
  accent: string;
  bg: string;
  caption: string;
  glyph: 'thumb' | 'clap' | 'heart' | 'spark' | 'check' | 'wave' | 'shuttle' | 'clock' | 'coffee' | 'pin' | 'trophy' | 'rocket' | 'bolt' | 'smile' | 'laugh' | 'star' | 'fire' | 'peace';
}

export const STICKER_PACKS: { id: StickerPackId; label: string }[] = [
  { id: 'reactions', label: 'Reactions' },
  { id: 'plans', label: 'Play & Plans' },
  { id: 'vibes', label: 'Vibes' },
];

export const STICKERS: StickerDef[] = [
  // Reactions
  { id: 'thumbs-up', label: 'Thumbs Up', pack: 'reactions', accent: '#38BDF8', bg: '#0C2233', caption: 'NICE!', glyph: 'thumb' },
  { id: 'high-five', label: 'High Five', pack: 'reactions', accent: '#FBBF24', bg: '#2B210B', caption: 'HIGH 5', glyph: 'clap' },
  { id: 'love-it', label: 'Love It', pack: 'reactions', accent: '#FB7185', bg: '#2F111A', caption: 'LOVE IT', glyph: 'heart' },
  { id: 'haha-lol', label: 'Haha', pack: 'reactions', accent: '#FDE047', bg: '#2B270A', caption: 'HAHA!', glyph: 'laugh' },
  { id: 'all-good', label: 'All Good', pack: 'reactions', accent: '#38BDF8', bg: '#0C2233', caption: 'OKAY', glyph: 'check' },
  { id: 'brilliant', label: 'Brilliant', pack: 'reactions', accent: '#A78BFA', bg: '#1E1535', caption: 'GENIUS', glyph: 'spark' },

  // Play & Plans
  { id: 'lets-play', label: "Let's Play", pack: 'plans', accent: '#38BDF8', bg: '#0C2233', caption: "LET'S PLAY", glyph: 'shuttle' },
  { id: 'on-my-way', label: 'On My Way', pack: 'plans', accent: '#2DD4BF', bg: '#0B2926', caption: 'ON MY WAY', glyph: 'rocket' },
  { id: 'wait-up', label: 'Wait Up', pack: 'plans', accent: '#FBBF24', bg: '#2B210B', caption: '5 MINS', glyph: 'clock' },
  { id: 'coffee-break', label: 'Coffee?', pack: 'plans', accent: '#FDBA74', bg: '#2C1C0E', caption: 'COFFEE?', glyph: 'coffee' },
  { id: 'send-loc', label: 'Here Now', pack: 'plans', accent: '#FB7185', bg: '#2F111A', caption: 'HERE NOW', glyph: 'pin' },
  { id: 'gg-win', label: 'Good Game', pack: 'plans', accent: '#FDE047', bg: '#2B270A', caption: 'GG!', glyph: 'trophy' },

  // Vibes
  { id: 'hello-wave', label: 'Hey!', pack: 'vibes', accent: '#38BDF8', bg: '#0C2233', caption: 'HEY THERE', glyph: 'wave' },
  { id: 'on-fire', label: 'On Fire', pack: 'vibes', accent: '#FB923C', bg: '#2E1709', caption: 'ON FIRE', glyph: 'fire' },
  { id: 'hype-bolt', label: 'Hype', pack: 'vibes', accent: '#FACC15', bg: '#2A2409', caption: 'LETS GO', glyph: 'bolt' },
  { id: 'super-star', label: 'Star', pack: 'vibes', accent: '#A78BFA', bg: '#1E1535', caption: 'LEGEND', glyph: 'star' },
  { id: 'chill-smile', label: 'Chill', pack: 'vibes', accent: '#2DD4BF', bg: '#0B2926', caption: 'CHILL', glyph: 'smile' },
  { id: 'see-you', label: 'See You', pack: 'vibes', accent: '#38BDF8', bg: '#0C2233', caption: 'SEE YA', glyph: 'peace' },
];

export const STICKER_MAP = new Map<string, StickerDef>(
  STICKERS.map((s) => [s.id, s]),
);

export function getStickerById(id?: string): StickerDef | undefined {
  if (!id) return undefined;
  return STICKER_MAP.get(id);
}

const StickerGlyph: React.FC<{ glyph: StickerDef['glyph']; accent: string }> = ({
  glyph,
  accent,
}) => {
  switch (glyph) {
    case 'thumb':
      return (
        <path
          d="M28 52h-6a4 4 0 0 1-4-4V34a4 4 0 0 1 4-4h6m0 22h17a5 5 0 0 0 4.9-4l2.1-11a5 5 0 0 0-4.9-6H40l1.6-7.6a3.5 3.5 0 0 0-6.7-1.9L28 30v22Z"
          stroke={accent}
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill={`${accent}22`}
        />
      );
    case 'clap':
      return (
        <g stroke={accent} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M24 44l10-16a3 3 0 0 1 5.1 3.1L34 40" fill={`${accent}22`} />
          <path d="M31 48l12-18a3 3 0 0 1 5 3.3L39 49" fill={`${accent}22`} />
          <path d="M21 23l3-4M31 15l1-5M43 17l3-4" />
        </g>
      );
    case 'heart':
      return (
        <path
          d="M36 52S16 40.5 16 26.8C16 20.8 20.8 16 26.5 16c3.8 0 7.1 2 9.5 5.2C38.4 18 41.7 16 45.5 16 51.2 16 56 20.8 56 26.8 56 40.5 36 52 36 52Z"
          stroke={accent}
          strokeWidth="3.5"
          strokeLinejoin="round"
          fill={`${accent}33`}
        />
      );
    case 'laugh':
      return (
        <g stroke={accent} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <circle cx="36" cy="34" r="18" fill={`${accent}22`} />
          <path d="M25 28l4 3-4 3M47 28l-4 3 4 3" />
          <path d="M26 39c2.5 5.5 17.5 5.5 20 0H26Z" fill={`${accent}44`} />
        </g>
      );
    case 'check':
      return (
        <g stroke={accent} strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <circle cx="36" cy="34" r="18" fill={`${accent}22`} />
          <path d="M27 34.5l6.5 6.5L46 28" />
        </g>
      );
    case 'spark':
      return (
        <path
          d="M36 14l4.8 13.5L54 32l-13.2 4.8L36 50l-4.8-13.2L18 32l13.2-4.5L36 14Z"
          stroke={accent}
          strokeWidth="3.2"
          strokeLinejoin="round"
          fill={`${accent}2A`}
        />
      );
    case 'shuttle':
      return (
        <g stroke={accent} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M23 45a5 5 0 0 0 7 7l3-3-7-7-3 3Z" fill={`${accent}55`} />
          <path d="M26 42L42 18l8 8L30 46" fill={`${accent}22`} />
          <path d="M35 28l8 8M44 16l6 6M19 30l4 2M46 44l3 4" />
        </g>
      );
    case 'rocket':
      return (
        <g stroke={accent} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M36 15c8 6 11 16 10 27H26c-1-11 2-21 10-27Z" fill={`${accent}25`} />
          <circle cx="36" cy="31" r="4" fill={`${accent}44`} />
          <path d="M26 36l-6 7 7 1M46 36l6 7-7 1M32 45l4 8 4-8" />
        </g>
      );
    case 'clock':
      return (
        <g stroke={accent} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <circle cx="36" cy="34" r="18" fill={`${accent}22`} />
          <path d="M36 24v10l7 5" />
          <path d="M28 13h16" />
        </g>
      );
    case 'coffee':
      return (
        <g stroke={accent} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M20 30h24v13a9 9 0 0 1-9 9h-6a9 9 0 0 1-9-9V30Z" fill={`${accent}25`} />
          <path d="M44 33h4a5 5 0 0 1 0 10h-4" />
          <path d="M27 23c0-3 2-4 2-6M36 23c0-3 2-4 2-6" />
        </g>
      );
    case 'pin':
      return (
        <g stroke={accent} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M36 53s15-12 15-22.5a15 15 0 1 0-30 0C21 41 36 53 36 53Z" fill={`${accent}28`} />
          <circle cx="36" cy="30" r="5" fill={accent} />
        </g>
      );
    case 'trophy':
      return (
        <g stroke={accent} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M24 19h24v10a12 12 0 0 1-24 0V19Z" fill={`${accent}28`} />
          <path d="M24 23h-6a5 5 0 0 0 6 8M48 23h6a5 5 0 0 1-6 8" />
          <path d="M36 41v8M28 50h16" />
        </g>
      );
    case 'wave':
      return (
        <g stroke={accent} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M24 38V24a2.8 2.8 0 0 1 5.6 0v9m0-12a2.8 2.8 0 0 1 5.6 0v12m0-10a2.8 2.8 0 0 1 5.6 0v12m0-6a2.8 2.8 0 0 1 5.6 0v8c0 9-6 14-14 14-5.5 0-9.5-3.5-11.5-8l-3.5-7.5a2.8 2.8 0 0 1 5-2.5L24 38" fill={`${accent}22`} />
          <path d="M17 20l3 3M50 16l3 4" />
        </g>
      );
    case 'fire':
      return (
        <path
          d="M36 14c2 8 13 12 13 24a13 13 0 0 1-26 0c0-5 2.5-9.5 6-13 .5 3.5 2.5 5 4.5 5.5-.5-5.5-.5-11 2.5-16.5Z"
          stroke={accent}
          strokeWidth="3.2"
          strokeLinejoin="round"
          fill={`${accent}30`}
        />
      );
    case 'bolt':
      return (
        <path
          d="M40 14L22 36h13l-3 16 18-22H37l3-16Z"
          stroke={accent}
          strokeWidth="3.2"
          strokeLinejoin="round"
          fill={`${accent}30`}
        />
      );
    case 'star':
      return (
        <path
          d="M36 15l6.2 12.6L56 29.6l-10 9.7 2.4 13.7L36 46.5 23.6 53 26 39.3l-10-9.7 13.8-2L36 15Z"
          stroke={accent}
          strokeWidth="3.2"
          strokeLinejoin="round"
          fill={`${accent}2B`}
        />
      );
    case 'smile':
      return (
        <g stroke={accent} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <circle cx="36" cy="34" r="18" fill={`${accent}22`} />
          <circle cx="29.5" cy="30" r="2" fill={accent} />
          <circle cx="42.5" cy="30" r="2" fill={accent} />
          <path d="M27 39c3 5 15 5 18 0" />
        </g>
      );
    case 'peace':
      return (
        <g stroke={accent} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M28 38V18a3 3 0 0 1 6 0v14m2-14a3 3 0 0 1 6 0v16m-14 0a12 12 0 0 0 24 0v-2a3 3 0 0 0-6 0v2" fill={`${accent}22`} />
          <path d="M31 44h10" />
        </g>
      );
  }
};

export const StickerArt: React.FC<{
  sticker: StickerDef;
  size?: number;
}> = ({ sticker, size = 112 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 72 80"
    fill="none"
    role="img"
    aria-label={sticker.label}
    className="select-none drop-shadow-[0_6px_14px_rgba(0,0,0,0.45)]"
  >
    <rect
      x="6"
      y="4"
      width="60"
      height="62"
      rx="20"
      fill={sticker.bg}
      stroke={sticker.accent}
      strokeOpacity="0.45"
      strokeWidth="2.5"
    />
    <StickerGlyph glyph={sticker.glyph} accent={sticker.accent} />
    <rect
      x="11"
      y="56"
      width="50"
      height="19"
      rx="9.5"
      fill="#0B0D11"
      stroke={sticker.accent}
      strokeOpacity="0.7"
      strokeWidth="2"
    />
    <text
      x="36"
      y="68.5"
      textAnchor="middle"
      fill={sticker.accent}
      fontSize="7.8"
      fontWeight="700"
      fontFamily="'Plus Jakarta Sans', system-ui, sans-serif"
      letterSpacing="0.5"
    >
      {sticker.caption}
    </text>
  </svg>
);
