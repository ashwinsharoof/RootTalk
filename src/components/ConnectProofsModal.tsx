import React, { useEffect, useState } from 'react';
import {
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Link2,
  Loader2,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  fetchExpertProofBlobUrl,
  getCachedExpertProofUrl,
} from '../services/connectService';
import type { ConnectExpert, ExpertProofItem } from '../types/chat';
import { formatBytesCompact } from '../utils/media';
import { isSafeHttpUrl } from '../utils/social';

interface ConnectProofsModalProps {
  expert: ConnectExpert | null;
  onClose: () => void;
}

export const ConnectProofsModal: React.FC<ConnectProofsModalProps> = ({
  expert,
  onClose,
}) => {
  const [activeProof, setActiveProof] = useState<ExpertProofItem | null>(null);
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const proofs = expert?.proofs ?? [];

  useEffect(() => {
    setActiveProof(null);
    setMediaUrl(null);
    setLoading(false);
    setErrorMsg('');
  }, [expert?.uid]);

  if (!expert) return null;

  const handleOpenProofFile = async (proof: ExpertProofItem) => {
    if (proof.type === 'link' || !proof.mediaId || !proof.mimeType) return;
    setErrorMsg('');
    setActiveProof(proof);

    const cached = getCachedExpertProofUrl(expert.uid, proof.mediaId);
    if (cached) {
      setMediaUrl(cached);
      setLoading(false);
      return;
    }

    setMediaUrl(null);
    setLoading(true);
    try {
      const url = await fetchExpertProofBlobUrl(
        expert.uid,
        proof.mediaId,
        proof.mimeType,
      );
      setMediaUrl(url);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to load proof file.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="connect-proofs-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-2xl max-h-[92dvh] rounded-t-3xl sm:rounded-3xl bg-white border border-[#E4E8EB] shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 rounded-full bg-[#E4E8EB] mx-auto mt-3 sm:hidden shrink-0" />

        <div className="px-6 py-4 border-b border-[#E4E8EB] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h2
                id="connect-proofs-title"
                className="font-display text-base sm:text-lg font-bold text-[#0E1C21] truncate"
              >
                Skill Proofs · {expert.displayName}
              </h2>
              <p className="text-[11px] text-[#64747C] truncate">
                {proofs.length} proof{proofs.length === 1 ? '' : 's'} submitted by this expert
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close skill proofs"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-[#64747C] hover:text-[#0E1C21] hover:bg-[#F4F6F7] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {proofs.length === 0 ? (
            <div className="rounded-2xl bg-[#F4F6F7] border border-[#E4E8EB] p-6 text-center text-xs text-[#64747C]">
              No proof documents or links added yet.
            </div>
          ) : (
            <div className="space-y-2.5">
              {proofs.map((proof) => {
                const isSelected = activeProof?.id === proof.id;
                if (proof.type === 'link') {
                  const safeUrl =
                    proof.url && isSafeHttpUrl(proof.url) ? proof.url : null;
                  return (
                    <div
                      key={proof.id}
                      className="rounded-2xl border border-[#E4E8EB] bg-[#F4F6F7]/70 px-4 py-3 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-9 h-9 rounded-xl bg-white border border-[#E4E8EB] text-[#C94626] flex items-center justify-center shrink-0">
                          <Link2 className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-bold text-[#0E1C21] truncate">
                            {proof.title}
                          </div>
                          <div className="text-[11px] text-[#64747C] truncate">
                            {proof.url}
                          </div>
                        </div>
                      </div>
                      {safeUrl && (
                        <a
                          href={safeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="shrink-0 min-h-[34px] px-3 rounded-xl bg-[#0B1A1F] hover:bg-[#173038] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          Open
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  );
                }

                const Icon = proof.type === 'pdf' ? FileText : ImageIcon;
                return (
                  <button
                    key={proof.id}
                    type="button"
                    onClick={() => void handleOpenProofFile(proof)}
                    className={`w-full text-left rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                      isSelected
                        ? 'border-[#C94626] bg-[#FDF1EE]'
                        : 'border-[#E4E8EB] bg-white hover:bg-[#F4F6F7]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          isSelected
                            ? 'bg-[#C94626] text-white'
                            : 'bg-[#FDF1EE] text-[#C94626]'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-bold text-[#0E1C21] truncate">
                          {proof.title}
                        </div>
                        <div className="text-[11px] text-[#64747C] truncate">
                          {proof.type.toUpperCase()}
                          {proof.sizeBytes
                            ? ` · ${formatBytesCompact(proof.sizeBytes)}`
                            : ''}
                          {proof.fileName ? ` · ${proof.fileName}` : ''}
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 text-xs font-semibold text-[#C94626]">
                      {isSelected ? 'Viewing' : 'Preview'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {errorMsg && (
            <p className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
              {errorMsg}
            </p>
          )}

          {activeProof && (
            <div className="rounded-2xl border border-[#E4E8EB] bg-[#0B1A1F] overflow-hidden">
              <div className="px-4 py-2.5 flex items-center justify-between gap-2 text-white border-b border-white/10">
                <span className="text-xs font-semibold truncate">
                  {activeProof.title}
                </span>
                {mediaUrl && (
                  <a
                    href={mediaUrl}
                    download={activeProof.fileName || `${activeProof.title}.${activeProof.type === 'pdf' ? 'pdf' : 'jpg'}`}
                    className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-white"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download
                  </a>
                )}
              </div>

              {loading ? (
                <div className="py-16 flex items-center justify-center gap-2 text-white/75 text-xs">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Loading proof file...
                </div>
              ) : mediaUrl ? (
                activeProof.type === 'pdf' ? (
                  <iframe
                    src={mediaUrl}
                    title={activeProof.title}
                    className="w-full h-[380px] bg-white"
                  />
                ) : (
                  <div className="bg-black flex items-center justify-center p-2">
                    <img
                      src={mediaUrl}
                      alt={activeProof.title}
                      className="max-h-[420px] w-auto object-contain rounded-lg"
                    />
                  </div>
                )
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
