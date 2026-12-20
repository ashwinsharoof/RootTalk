import React, { useEffect, useRef, useState } from 'react';
import { FileText, ImagePlus, MapPin, Smile, Video, X } from 'lucide-react';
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
  onPickLocation?: () => void;
}

export const ChatAttachmentBar: React.FC<ChatAttachmentBarProps> = ({
  disabled = false,
  onPickPhoto,
  onPickVideo,
  onPickDocument,
  onPickSticker,
  onPickLocation,
}) => {
  const [stickerOpen, setStickerOpen] = useState<boolean>(false);
  const [activePack, setActivePack] = useState<StickerPackId>('reactions');

  const containerRef = useRef<HTMLDivElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const documentInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!stickerOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setStickerOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setStickerOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKey);
    };
  }, [stickerOpen]);

  const packStickers = STICKERS.filter((s) => s.pack === activePack);

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      setStickerOpen(false);
      onPickPhoto(file);
    }
  };

  const handleVideoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      setStickerOpen(false);
      onPickVideo(file);
    }
  };

  const handleDocumentChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      setStickerOpen(false);
      onPickDocument(file);
    }
  };

  const handleSelectSticker = (stickerId: string) => {
    setStickerOpen(false);
    onPickSticker(stickerId);
  };

  return (
    <div ref={containerRef} className="relative flex items-center gap-0.5 sm:gap-1 shrink-0">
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
        onClick={() => photoInputRef.current?.click()}
        aria-label="Send photo"
        title="Send photo"
        className="min-h-[40px] min-w-[34px] sm:min-w-[38px] flex items-center justify-center rounded-full text-[#526068] hover:text-[#4B565D] hover:bg-black/[0.06] disabled:opacity-40 transition-colors cursor-pointer"
      >
        <ImagePlus className="w-[18px] h-[18px]" />
      </button>

      <button
        type="button"
        disabled={disabled}
        onClick={() => videoInputRef.current?.click()}
        aria-label="Send video clip (max 4 MB)"
        title="Send video (max 4 MB)"
        className="min-h-[40px] min-w-[34px] sm:min-w-[38px] flex items-center justify-center rounded-full text-[#526068] hover:text-[#4B565D] hover:bg-black/[0.06] disabled:opacity-40 transition-colors cursor-pointer"
      >
        <Video className="w-[18px] h-[18px]" />
      </button>

      <button
        type="button"
        disabled={disabled}
        onClick={() => documentInputRef.current?.click()}
        aria-label="Send document (max 4 MB)"
        title="Send document (max 4 MB)"
        className="min-h-[40px] min-w-[34px] sm:min-w-[38px] flex items-center justify-center rounded-full text-[#526068] hover:text-[#4B565D] hover:bg-black/[0.06] disabled:opacity-40 transition-colors cursor-pointer"
      >
        <FileText className="w-[18px] h-[18px]" />
      </button>

      <button
        type="button"
        disabled={disabled}
        onClick={() => setStickerOpen((v) => !v)}
        aria-label="Open stickers"
        aria-expanded={stickerOpen}
        title="Stickers"
        className={`min-h-[40px] min-w-[34px] sm:min-w-[38px] flex items-center justify-center rounded-full disabled:opacity-40 transition-colors cursor-pointer ${
          stickerOpen
            ? 'bg-[#4B565D] text-white'
            : 'text-[#526068] hover:text-[#4B565D] hover:bg-black/[0.06]'
        }`}
      >
        <Smile className="w-[18px] h-[18px]" />
      </button>

      {onPickLocation && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            setStickerOpen(false);
            onPickLocation();
          }}
          aria-label="Share current location"
          title="Share location"
          className="min-h-[40px] min-w-[34px] sm:min-w-[38px] flex items-center justify-center rounded-full text-[#526068] hover:text-[#4B565D] hover:bg-black/[0.06] disabled:opacity-40 transition-colors cursor-pointer"
        >
          <MapPin className="w-[18px] h-[18px]" />
        </button>
      )}

      {stickerOpen && (
        <div
          role="dialog"
          aria-label="Sticker picker"
          className="absolute bottom-[54px] left-0 z-30 w-[min(324px,calc(100vw-2rem))] rounded-3xl bg-white border border-[#E4E8EB] shadow-[0_14px_40px_rgba(11,26,31,0.16)] overflow-hidden"
        >
          <div className="px-3 pt-2.5 pb-2 border-b border-[#E4E8EB] flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 min-w-0">
              {STICKER_PACKS.map((pack) => {
                const isActive = pack.id === activePack;
                return (
                  <button
                    key={pack.id}
                    type="button"
                    onClick={() => setActivePack(pack.id)}
                    className={`min-h-[32px] px-2.5 rounded-full text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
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
              onClick={() => setStickerOpen(false)}
              aria-label="Close stickers"
              className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-full text-[#64747C] hover:text-[#0E1C21] hover:bg-[#F4F6F7] cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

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
        </div>
      )}
    </div>
  );
};
