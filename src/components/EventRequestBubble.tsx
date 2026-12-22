import React from 'react';
import { Calendar, Check, Loader2, X } from 'lucide-react';
import type { EventJoinRequestStatus } from '../types/chat';

interface EventRequestBubbleProps {
  eventTitle?: string;
  text: string;
  status: EventJoinRequestStatus;
  isMine: boolean;
  busy?: boolean;
  error?: string;
  onAccept?: () => void;
  onDecline?: () => void;
}

export const EventRequestBubble: React.FC<EventRequestBubbleProps> = ({
  eventTitle,
  text,
  status,
  isMine,
  busy = false,
  error,
  onAccept,
  onDecline,
}) => {
  const showActions = !isMine && status === 'pending' && onAccept && onDecline;

  return (
    <div
      className={`min-w-[230px] max-w-[300px] rounded-2xl border overflow-hidden ${
        isMine
          ? 'bg-white/10 border-white/20 text-white'
          : 'bg-white border-[#E4E8EB] text-[#0E1C21] shadow-xs'
      }`}
    >
      <div
        className={`px-3 py-2 flex items-center justify-between gap-2 border-b ${
          isMine
            ? 'bg-white/10 border-white/15'
            : 'bg-[#FDF1EE] border-[#F3CBC1]/70'
        }`}
      >
        <span
          className={`inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider ${
            isMine ? 'text-white/90' : 'text-[#C94626]'
          }`}
        >
          <Calendar className="w-3 h-3 shrink-0" />
          Event Request
        </span>

        {status === 'accepted' && (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 inline-flex items-center gap-1">
            <Check className="w-2.5 h-2.5" />
            Accepted
          </span>
        )}
        {status === 'declined' && (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 inline-flex items-center gap-1">
            <X className="w-2.5 h-2.5" />
            Declined
          </span>
        )}
        {status === 'pending' && (
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
              isMine
                ? 'bg-white/20 text-white'
                : 'bg-amber-100 text-amber-800'
            }`}
          >
            Pending
          </span>
        )}
      </div>

      <div className="p-3 space-y-2">
        {eventTitle && (
          <div
            className={`text-sm font-bold leading-snug ${
              isMine ? 'text-white' : 'text-[#0E1C21]'
            }`}
          >
            {eventTitle}
          </div>
        )}
        <p
          className={`text-xs leading-relaxed whitespace-pre-wrap break-words ${
            isMine ? 'text-white/90' : 'text-[#526068]'
          }`}
        >
          {text}
        </p>

        {error && (
          <p
            role="alert"
            className="text-[11px] font-medium text-[#B23B1E] bg-[#FDF1EE] border border-[#F3CBC1] rounded-xl px-2.5 py-1.5"
          >
            {error}
          </p>
        )}

        {showActions ? (
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={onAccept}
              className="min-h-[36px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              {busy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Check className="w-3.5 h-3.5" />
              )}
              Accept
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onDecline}
              className="min-h-[36px] px-3 rounded-xl bg-[#F4F6F7] hover:bg-rose-50 border border-[#E4E8EB] hover:border-rose-200 disabled:opacity-50 text-[#526068] hover:text-rose-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <X className="w-3.5 h-3.5" />
              Decline
            </button>
          </div>
        ) : isMine && status === 'pending' ? (
          <div className="text-[11px] text-white/75 pt-0.5">
            Waiting for the host to accept or decline.
          </div>
        ) : null}
      </div>
    </div>
  );
};
