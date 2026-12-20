import React from 'react';
import {
  Building2,
  Car,
  Coffee,
  Headphones,
  Laptop,
  MinusCircle,
  Smile,
  Sun,
  Utensils,
  Video,
} from 'lucide-react';
import {
  formatAvailabilityExpiry,
  getAvailabilityPreset,
} from '../services/availabilityService';
import type {
  AvailabilitySticker,
  UserAvailabilityStatus,
} from '../types/chat';

export const StickerIcon: React.FC<{
  sticker: AvailabilitySticker;
  className?: string;
}> = ({ sticker, className = 'w-3 h-3' }) => {
  switch (sticker) {
    case 'office':
      return <Building2 className={className} />;
    case 'busy':
      return <MinusCircle className={className} />;
    case 'lunch':
      return <Utensils className={className} />;
    case 'meeting':
      return <Video className={className} />;
    case 'remote':
      return <Laptop className={className} />;
    case 'focus':
      return <Headphones className={className} />;
    case 'break':
      return <Coffee className={className} />;
    case 'commute':
      return <Car className={className} />;
    case 'vacation':
      return <Sun className={className} />;
    default:
      return <Smile className={className} />;
  }
};

interface AvailabilityBadgeProps {
  status: UserAvailabilityStatus;
  nowMs?: number;
  variant?: 'light' | 'dark';
  compact?: boolean;
  showExpiry?: boolean;
  className?: string;
}

export const AvailabilityBadge: React.FC<AvailabilityBadgeProps> = ({
  status,
  nowMs = Date.now(),
  variant = 'light',
  compact = false,
  showExpiry = true,
  className = '',
}) => {
  const preset = getAvailabilityPreset(status.sticker);
  const expiryLabel = showExpiry
    ? formatAvailabilityExpiry(status.expiresAt, nowMs)
    : '';
  const colorClass =
    variant === 'dark'
      ? `${preset.darkBg} ${preset.darkText}`
      : `${preset.lightBg} ${preset.lightText}`;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border max-w-full min-w-0 ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
      } font-semibold ${colorClass} ${className}`}
      title={expiryLabel ? `${status.text} · clears ${expiryLabel}` : status.text}
    >
      <StickerIcon
        sticker={status.sticker}
        className={compact ? 'w-2.5 h-2.5 shrink-0' : 'w-3 h-3 shrink-0'}
      />
      <span className="truncate">{status.text}</span>
      {expiryLabel && (
        <span className="font-mono tabular-nums opacity-75 shrink-0">
          · {expiryLabel}
        </span>
      )}
    </span>
  );
};
