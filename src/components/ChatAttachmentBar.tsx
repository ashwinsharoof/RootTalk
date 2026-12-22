import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  FileText,
  ImagePlus,
  MapPin,
  Plus,
  Smile,
  Video,
  X,
} from 'lucide-react';
import { DOCUMENT_ACCEPT_ATTR } from '../utils/media';
import {
  STICKER_PACKS,
  STICKERS,
  StickerArt,
  type StickerPackId,
} from '../utils/stickers';

interface ChatAttachmentBarProps {
  disabled?: boolean;
  onPickPhoto: (file: File) => void;
  onPickVideo: (file: File) => void;
  onPickDocument: (file: File) => void;
  onPickSticker: (stickerId: string) => void;
  onPickEmoji?: (emoji: string) => void;
  onPickLocation?: () => void;
}

type PanelMode = 'closed' | 'menu' | 'stickers';
type PickerTab = 'emoji' | StickerPackId;

const QUICK_EMOJIS = [
  '😀', '😂', '🥰', '😍', '🤩', '😊', '🙂', '😉',
  '😎', '🤔', '🤗', '😴', '🥳', '😭', '😅', '🙏',
  '👍', '👏', '🙌', '🤝', '✌️', '👌', '💪', '❤️',
  '🔥', '✨', '🎉', '💯', '⭐', '☕', '🍕', '📍',
  '✅', '🚀', '💡', '📸', '🎵', '📞', '⏰', '👋',
];

export const ChatAttachmentBar: React.FC<ChatAttachmentBarProps> = ({
  disabled = false,
  onPickPhoto,
  onPickVideo,
  onPickDocument,
  onPickSticker,
  onPickEmoji,
  onPickLocation,
}) => {
  const [panel, setPanel] = useState<PanelMode>('closed');
  const [activeTab, setActiveTab] = useState<PickerTab>(
    onPickEmoji ? 'emoji' : 'reactions',
  );

  const containerRef = useRef<HTMLDivElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const documentInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (panel === 'closed') return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setPanel('closed');
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPanel('closed');
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKey);
    };
  }, [panel]);

  const packStickers =
    activeTab === 'emoji'
      ? []
      : STICKERS.filter((s) => s.pack === activeTab);

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      setPanel('closed');
      onPickPhoto(file);
    }
  };

  const handleVideoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      setPanel('closed');
      onPickVideo(file);
    }
  };

  const handleDocumentChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      setPanel('closed');
      onPickDocument(file);
    }
  };

  const handleSelectSticker = (stickerId: string) => {
    setPanel('closed');
    onPickSticker(stickerId);
  };

  const handleSelectEmoji = (emoji: string) => {
    onPickEmoji?.(emoji);
  };

  const isOpen = panel !== 'closed';

  return (
    <div ref={containerRef} className="relative flex items-center shrink-0">
      <input
        ref={photoInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        onChange={handlePhotoChange}
        className="hidden"
        aria-hidden="true"
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime"
        onChange={handleVideoChange}
        className="hidden"
        aria-hidden="true"
      />
      <input
        ref={documentInputRef}
        type="file"
        accept={DOCUMENT_ACCEPT_ATTR}
        onChange={handleDocumentChange}
        className="hidden"
        aria-hidden="true"
      />

      <button
        type="button"
        disabled={disabled}
        onClick={() => setPanel((curr) => (curr === 'closed' ? 'menu' : 'closed'))}
        aria-label={isOpen ? 'Close attachments menu' : 'Add attachment'}
        aria-expanded={isOpen}
        aria-haspopup="menu"
        title="Attach photo, video, document, emoji, or location"
        className={`h-10 w-10 flex items-center justify-center rounded-full disabled:opacity-40 transition-all cursor-pointer ${
          isOpen
            ? 'bg-[#0B1A1F] text-white'
            : 'text-[#4B565D] hover:text-[#0B1A1F] hover:bg-black/[0.06]'
        }`}
      >
        <Plus
          className={`w-5 h-5 transition-transform duration-150 ${
            isOpen ? 'rotate-45' : 'rotate-0'
          }`}
        />
      </button>

      {panel === 'menu' && (
        <div
          role="menu"
          aria-label="Chat attachments"
          className="absolute bottom-[54px] left-0 z-30 w-[236px] rounded-3xl bg-white border border-[#E4E8EB] shadow-[0_14px_40px_rgba(11,26,31,0.16)] p-2 space-y-1"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setPanel('closed');
              photoInputRef.current?.click();
            }}
            className="w-full min-h-[46px] px-2.5 py-2 rounded-2xl flex items-center gap-3 text-left hover:bg-[#F4F6F7] transition-colors cursor-pointer"
          >
            <span className="w-9 h-9 rounded-xl bg-[#0B1A1F]/8 text-[#0B1A1F] flex items-center justify-center shrink-0">
              <ImagePlus className="w-[18px] h-[18px]" />
            </span>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[#0E1C21] leading-tight">
                Photo
              </div>
              <div className="text-[11px] text-[#64747C] leading-tight mt-0.5">
                JPG, PNG, WebP, GIF
              </div>
            </div>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setPanel('closed');
              videoInputRef.current?.click();
            }}
            className="w-full min-h-[46px] px-2.5 py-2 rounded-2xl flex items-center gap-3 text-left hover:bg-[#F4F6F7] transition-colors cursor-pointer"
          >
            <span className="w-9 h-9 rounded-xl bg-[#4B565D]/12 text-[#4B565D] flex items-center justify-center shrink-0">
              <Video className="w-[18px] h-[18px]" />
            </span>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[#0E1C21] leading-tight">
                Video
              </div>
              <div className="text-[11px] text-[#64747C] leading-tight mt-0.5">
                MP4, WebM, MOV · max 4 MB
              </div>
            </div>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setPanel('closed');
              documentInputRef.current?.click();
            }}
            className="w-full min-h-[46px] px-2.5 py-2 rounded-2xl flex items-center gap-3 text-left hover:bg-[#F4F6F7] transition-colors cursor-pointer"
          >
            <span className="w-9 h-9 rounded-xl bg-[#0B1A1F]/8 text-[#0B1A1F] flex items-center justify-center shrink-0">
              <FileText className="w-[18px] h-[18px]" />
            </span>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[#0E1C21] leading-tight">
                Document
              </div>
              <div className="text-[11px] text-[#64747C] leading-tight mt-0.5">
                PDF, DOC, XLS, ZIP · max 4 MB
              </div>
            </div>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setActiveTab(onPickEmoji ? 'emoji' : 'reactions');
              setPanel('stickers');
            }}
            className="w-full min-h-[46px] px-2.5 py-2 rounded-2xl flex items-center gap-3 text-left hover:bg-[#F4F6F7] transition-colors cursor-pointer"
          >
            <span className="w-9 h-9 rounded-xl bg-[#4B565D]/12 text-[#4B565D] flex items-center justify-center shrink-0">
              <Smile className="w-[18px] h-[18px]" />
            </span>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[#0E1C21] leading-tight">
                Emoji & Stickers
              </div>
              <div className="text-[11px] text-[#64747C] leading-tight mt-0.5">
                Quick emojis & sticker packs
              </div>
            </div>
          </button>

          {onPickLocation && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setPanel('closed');
                onPickLocation();
              }}
              className="w-full min-h-[46px] px-2.5 py-2 rounded-2xl flex items-center gap-3 text-left hover:bg-[#F4F6F7] transition-colors cursor-pointer"
            >
              <span className="w-9 h-9 rounded-xl bg-[#0B1A1F]/8 text-[#0B1A1F] flex items-center justify-center shrink-0">
                <MapPin className="w-[18px] h-[18px]" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#0E1C21] leading-tight">
                  Location
                </div>
                <div className="text-[11px] text-[#64747C] leading-tight mt-0.5">
                  Share current map pin
                </div>
              </div>
            </button>
          )}
        </div>
      )}

      {panel === 'stickers' && (
        <div
          role="dialog"
          aria-label="Emoji and sticker picker"
          className="absolute bottom-[54px] left-0 z-30 w-[min(324px,calc(100vw-2rem))] rounded-3xl bg-white border border-[#E4E8EB] shadow-[0_14px_40px_rgba(11,26,31,0.16)] overflow-hidden"
        >
          <div className="px-2 pt-2.5 pb-2 border-b border-[#E4E8EB] flex items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={() => setPanel('menu')}
              aria-label="Back to attachments"
              className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-full text-[#526068] hover:text-[#0E1C21] hover:bg-[#F4F6F7] cursor-pointer shrink-0"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-1 min-w-0 overflow-x-auto flex-1">
              {onPickEmoji && (
                <button
                  type="button"
                  onClick={() => setActiveTab('emoji')}
                  className={`min-h-[32px] px-2.5 rounded-full text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                    activeTab === 'emoji'
                      ? 'bg-[#0B1A1F] text-white'
                      : 'text-[#526068] hover:text-[#0E1C21] hover:bg-[#F4F6F7]'
                  }`}
                >
                  Emoji
                </button>
              )}
              {STICKER_PACKS.map((pack) => {
                const isActive = pack.id === activeTab;
                return (
                  <button
                    key={pack.id}
                    type="button"
                    onClick={() => setActiveTab(pack.id)}
                    className={`min-h-[32px] px-2.5 rounded-full text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                      isActive
                        ? 'bg-[#0B1A1F] text-white'
                        : 'text-[#526068] hover:text-[#0E1C21] hover:bg-[#F4F6F7]'
                    }`}
                  >
                    {pack.label}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => setPanel('closed')}
              aria-label="Close picker"
              className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-full text-[#64747C] hover:text-[#0E1C21] hover:bg-[#F4F6F7] cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {activeTab === 'emoji' && onPickEmoji ? (
            <div className="p-2.5 grid grid-cols-8 gap-1 max-h-[248px] overflow-y-auto bg-[#F4F6F7]">
              {QUICK_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => handleSelectEmoji(emoji)}
                  aria-label={`Insert ${emoji}`}
                  className="h-9 w-9 rounded-xl hover:bg-white flex items-center justify-center text-xl transition-colors cursor-pointer"
                >
                  {emoji}
                </button>
              ))}
            </div>
          ) : (
            <div className="p-2.5 grid grid-cols-3 gap-2 max-h-[248px] overflow-y-auto bg-[#F4F6F7]">
              {packStickers.map((sticker) => (
                <button
                  key={sticker.id}
                  type="button"
                  onClick={() => handleSelectSticker(sticker.id)}
                  aria-label={`Send ${sticker.label} sticker`}
                  className="p-2 rounded-2xl bg-white hover:bg-[#E9EDEF] border border-transparent hover:border-[#CFD6DA] flex flex-col items-center justify-center transition-colors cursor-pointer shadow-[0_1px_2px_rgba(11,26,31,0.04)]"
                >
                  <StickerArt sticker={sticker} size={74} />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
