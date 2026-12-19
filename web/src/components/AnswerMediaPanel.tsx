import { useEffect, useState } from 'react';
import { Camera, Maximize2, PlayCircle, X } from 'lucide-react';
import { AnswerAnimationCanvas } from './AnswerAnimations';
import type { AnswerMedia } from '../types';

function resolveMediaUrl(relativePath: string): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const normalizedRel = relativePath.replace(/^\/+/, '');
  return `${normalizedBase}${normalizedRel}`;
}

export function AnswerAnimationBlock({
  media,
  cardId,
}: {
  media: AnswerMedia;
  cardId: string;
}) {
  if (!media.animation) return null;

  return (
    <div className="instrument-inset space-y-2.5 rounded-2xl p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-amber-300">
          <PlayCircle className="h-3.5 w-3.5 text-amber-400" />
          インタラクティブ図解（タップ操作OK）
        </span>
        <span className="font-mono-tech text-[9px] tracking-[0.16em] text-slate-500 uppercase">
          LIVE SIM
        </span>
      </div>
      <AnswerAnimationCanvas key={cardId} id={media.animation} cardId={cardId} />
    </div>
  );
}

export function AnswerPhotoBlock({
  media,
  cardId,
  title,
}: {
  media: AnswerMedia;
  cardId: string;
  title: string;
}) {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
    setLightboxOpen(false);
  }, [cardId]);

  // Capture Escape when lightbox is open so StudyView doesn't exit the session
  useEffect(() => {
    if (!lightboxOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setLightboxOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [lightboxOpen]);

  if (!media.image) return null;

  const imageUrl = resolveMediaUrl(media.image);

  return (
    <>
      <div className="instrument-inset space-y-2.5 rounded-2xl p-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-sky-300">
            <Camera className="h-3.5 w-3.5 text-sky-400" />
            実物イメージ
          </span>
          <span className="font-mono-tech text-[9px] tracking-[0.16em] text-slate-500 uppercase">
            REFERENCE
          </span>
        </div>

        {!imgFailed && (
          <div className="group relative overflow-hidden rounded-xl border border-white/[0.08] bg-[#05070b]">
            <button
              type="button"
              onClick={() => setLightboxOpen(true)}
              className="block w-full cursor-zoom-in focus:outline-none"
              aria-label="画像を拡大表示"
            >
              <img
                src={imageUrl}
                alt={media.alt || title}
                loading="lazy"
                onError={() => setImgFailed(true)}
                className="mx-auto max-h-48 w-full object-cover transition duration-300 ease-out group-hover:scale-[1.03]"
              />
              <span className="absolute right-2.5 bottom-2.5 inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#06080c]/85 px-2.5 py-1 text-[10px] font-bold text-slate-100 backdrop-blur-md transition group-hover:border-sky-400/50">
                <Maximize2 className="h-3 w-3 text-sky-300" />
                タップで拡大
              </span>
            </button>
          </div>
        )}

        {media.caption && (
          <p className="text-[11px] leading-relaxed text-slate-300/90">{media.caption}</p>
        )}
        {media.credit && <p className="font-mono-tech text-[10px] text-slate-500">{media.credit}</p>}
      </div>

      {lightboxOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#030508]/92 p-4 backdrop-blur-md"
          onClick={() => setLightboxOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label={media.alt || title}
        >
          <div
            className="instrument-panel animate-card-enter relative max-h-[90vh] w-full max-w-2xl space-y-3 rounded-3xl p-4 sm:p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="font-mono-tech text-[9px] tracking-[0.18em] text-sky-300/80 uppercase">
                  FIELD REFERENCE // LIGHTBOX
                </div>
                <span className="block truncate text-sm font-bold text-white">{title}</span>
              </div>
              <button
                type="button"
                onClick={() => setLightboxOpen(false)}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.06] text-slate-300 transition hover:border-white/20 hover:bg-white/10 hover:text-white"
                aria-label="閉じる"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={imageUrl}
              alt={media.alt || title}
              className="mx-auto max-h-[68vh] w-full rounded-2xl border border-white/[0.06] bg-[#05070b] object-contain"
            />
            {media.caption && (
              <p className="text-xs leading-relaxed text-slate-300">{media.caption}</p>
            )}
            {media.credit && <p className="font-mono-tech text-[11px] text-slate-500">{media.credit}</p>}
          </div>
        </div>
      )}
    </>
  );
}
