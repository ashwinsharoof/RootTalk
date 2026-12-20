import React from 'react';
import {
  Camera,
  Clock,
  Film,
  ImagePlus,
  Plus,
  Video,
} from 'lucide-react';
import {
  formatStatusTimeAgo,
  formatStatusTimeRemaining,
} from '../services/statusService';
import type { StatusMediaType } from '../types/chat';
import {
  STATUS_LIFETIME_HOURS,
  STATUS_MAX_DAILY_COUNT,
} from '../utils/media';
import { getInitials } from '../utils/userId';
import type { StatusUserGroup } from './StatusViewerModal';

interface StatusSidebarPanelProps {
  myDisplayName: string;
  myGroup: StatusUserGroup | null;
  otherGroups: StatusUserGroup[];
  statusesLoaded: boolean;
  todayCount: number;
  nowMs: number;
  searchTerm: string;
  onOpenComposer: (pickType?: StatusMediaType) => void;
  onOpenViewer: (ownerUid: string) => void;
}

export const StatusSidebarPanel: React.FC<StatusSidebarPanelProps> = ({
  myDisplayName,
  myGroup,
  otherGroups,
  statusesLoaded,
  todayCount,
  nowMs,
  searchTerm,
  onOpenComposer,
  onOpenViewer,
}) => {
  const remaining = Math.max(0, STATUS_MAX_DAILY_COUNT - todayCount);
  const limitReached = remaining <= 0;
  const myLatest = myGroup?.items[myGroup.items.length - 1] ?? null;

  const unseenGroups = otherGroups.filter((g) => g.hasUnseen);
  const seenGroups = otherGroups.filter((g) => !g.hasUnseen);

  const renderStatusRow = (group: StatusUserGroup) => {
    const latest = group.items[group.items.length - 1];
    if (!latest) return null;
    const isVideo = latest.mediaType === 'video';
    return (
      <button
        key={group.ownerUid}
        type="button"
        onClick={() => onOpenViewer(group.ownerUid)}
        className="w-full min-h-[70px] px-3 py-2.5 rounded-2xl flex items-center gap-3 text-left hover:bg-[#F4F6F7] transition-colors cursor-pointer"
      >
        <div
          className={`w-12 h-12 rounded-full p-[2.5px] shrink-0 ${
            group.hasUnseen ? 'bg-[#C94626]' : 'bg-[#CBD5E1]'
          }`}
        >
          <div className="w-full h-full rounded-full bg-white p-[2px]">
            <div className="w-full h-full rounded-full bg-[#0B1A1F] text-white flex items-center justify-center text-xs font-bold">
              {getInitials(group.ownerName)}
            </div>
          </div>
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-sm font-semibold text-[#0E1C21] truncate">
              {group.ownerName}
            </span>
            <span className="text-[10px] font-mono tabular-nums text-[#64747C] shrink-0">
              {formatStatusTimeAgo(latest.createdAt, nowMs)}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 mt-0.5 text-[11px] text-[#64747C]">
            <span className="inline-flex items-center gap-1 truncate">
              {isVideo ? (
                <Film className="w-3 h-3 text-[#C94626] shrink-0" />
              ) : (
                <Camera className="w-3 h-3 text-[#C94626] shrink-0" />
              )}
              {group.items.length > 1
                ? `${group.items.length} updates`
                : isVideo
                  ? 'Video'
                  : 'Photo'}
            </span>
            <span className="font-mono tabular-nums text-[10px] text-[#C94626] shrink-0">
              {formatStatusTimeRemaining(latest.expiresAt, nowMs)}
            </span>
          </div>
        </div>
      </button>
    );
  };

  return (
    <div className="space-y-3 pt-1">
      {/* My Status Card */}
      <div className="rounded-2xl bg-[#F4F6F7] border border-[#E4E8EB] p-3 space-y-2.5">
        <div
          role={myGroup ? 'button' : undefined}
          tabIndex={myGroup ? 0 : undefined}
          onClick={() => {
            if (myGroup) {
              onOpenViewer(myGroup.ownerUid);
            } else if (!limitReached) {
              onOpenComposer();
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              if (myGroup) onOpenViewer(myGroup.ownerUid);
              else if (!limitReached) onOpenComposer();
            }
          }}
          className="flex items-center gap-3 cursor-pointer"
        >
          <div className="relative shrink-0">
            <div
              className={`w-12 h-12 rounded-full p-[2.5px] ${
                myGroup ? 'bg-[#C94626]' : 'bg-[#CBD5E1]'
              }`}
            >
              <div className="w-full h-full rounded-full bg-white p-[2px]">
                <div className="w-full h-full rounded-full bg-[#0B1A1F] text-white flex items-center justify-center text-xs font-bold">
                  {getInitials(myDisplayName)}
                </div>
              </div>
            </div>
            {!limitReached && (
              <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-[#C94626] text-white flex items-center justify-center ring-2 ring-[#F4F6F7]">
                <Plus className="w-3 h-3" />
              </span>
            )}
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-[#0E1C21]">
                My Status
              </span>
              <span
                className={`text-[10px] font-mono tabular-nums font-bold px-2 py-0.5 rounded-full ${
                  limitReached
                    ? 'bg-[#FDF1EE] text-[#B23B1E]'
                    : 'bg-white text-[#526068] border border-[#E4E8EB]'
                }`}
              >
                {todayCount}/{STATUS_MAX_DAILY_COUNT} today
              </span>
            </div>

            <div className="text-[11px] text-[#64747C] mt-0.5 flex items-center gap-1 truncate">
              {myLatest ? (
                <>
                  <Clock className="w-3 h-3 text-[#C94626] shrink-0" />
                  <span>
                    {myGroup?.items.length} active ·{' '}
                    {formatStatusTimeRemaining(myLatest.expiresAt, nowMs)}
                  </span>
                </>
              ) : (
                <span>
                  {limitReached
                    ? 'Daily limit reached — resets tomorrow'
                    : `Share photo or 30s video · ${STATUS_LIFETIME_HOURS}h`}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={limitReached}
            onClick={() => onOpenComposer('photo')}
            className="min-h-[36px] rounded-full bg-white border border-[#E4E8EB] hover:border-[#C94626]/50 text-[#0E1C21] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <ImagePlus className="w-3.5 h-3.5 text-[#C94626]" />
            Photo
          </button>
          <button
            type="button"
            disabled={limitReached}
            onClick={() => onOpenComposer('video')}
            className="min-h-[36px] rounded-full bg-white border border-[#E4E8EB] hover:border-[#C94626]/50 text-[#0E1C21] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Video className="w-3.5 h-3.5 text-[#C94626]" />
            Video (≤30s)
          </button>
        </div>

        {limitReached && (
          <p className="text-[11px] text-[#B23B1E] text-center font-medium">
            Daily limit reached ({STATUS_MAX_DAILY_COUNT}/{STATUS_MAX_DAILY_COUNT}).
          </p>
        )}
      </div>

      {/* Contact / Chat Peer Updates */}
      {!statusesLoaded ? (
        <div className="px-3 py-4 text-xs text-[#64747C]">
          Loading status updates...
        </div>
      ) : otherGroups.length === 0 ? (
        <div className="px-4 py-8 text-center space-y-1.5">
          <p className="text-xs font-semibold text-[#526068]">
            {searchTerm
              ? 'No matching status updates.'
              : 'No active updates from your contacts yet'}
          </p>
          {!searchTerm && (
            <p className="text-[11px] text-[#64747C] leading-relaxed">
              Status photos and 30-second videos stay visible for{' '}
              {STATUS_LIFETIME_HOURS} hours.
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {unseenGroups.length > 0 && (
            <div className="space-y-0.5">
              <div className="px-3 text-[10px] font-bold uppercase tracking-wider text-[#64747C]">
                Recent updates
              </div>
              {unseenGroups.map(renderStatusRow)}
            </div>
          )}
          {seenGroups.length > 0 && (
            <div className="space-y-0.5">
              <div className="px-3 text-[10px] font-bold uppercase tracking-wider text-[#64747C]">
                Viewed updates
              </div>
              {seenGroups.map(renderStatusRow)}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
