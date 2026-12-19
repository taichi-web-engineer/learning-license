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
    <div className="space-y-2 rounded-2xl bg-slate-950/90 p-3 ring-1 ring-slate-800">
      <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-300">
        <PlayCircle className="h-3.5 w-3.5 text-amber-400" />
        図解（タップで操作OK）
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
      <div className="space-y-2.5 rounded-2xl bg-slate-950/90 p-3 ring-1 ring-slate-800">
        <div className="flex items-center gap-1.5 text-[11px] font-bold text-sky-300">
          <Camera className="h-3.5 w-3.5 text-sky-400" />
          実物イメージ
        </div>

        {!imgFailed && (
          <div className="group relative overflow-hidden rounded-xl bg-slate-900 ring-1 ring-slate-800">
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
                className="mx-auto max-h-56 w-full object-cover transition duration-200 group-hover:scale-[1.01]"
              />
              <span className="absolute right-2.5 bottom-2.5 inline-flex items-center gap-1 rounded-lg bg-slate-950/80 px-2 py-1 text-[10px] font-bold text-slate-200 ring-1 ring-slate-700 backdrop-blur">
                <Maximize2 className="h-3 w-3 text-sky-300" />
                タップで拡大
              </span>
            </button>
          </div>
        )}

        {media.caption && (
          <p className="text-[11px] leading-relaxed text-slate-400">{media.caption}</p>
        )}
        {media.credit && <p className="text-[10px] text-slate-500">{media.credit}</p>}
      </div>

      {lightboxOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/92 p-4 backdrop-blur-sm"
          onClick={() => setLightboxOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label={media.alt || title}
        >
          <div
            className="relative max-h-[90vh] w-full max-w-2xl space-y-3 rounded-3xl bg-slate-900 p-4 ring-1 ring-slate-700"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-xs font-bold text-slate-200">{title}</span>
              <button
                type="button"
                onClick={() => setLightboxOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white"
                aria-label="閉じる"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={imageUrl}
              alt={media.alt || title}
              className="mx-auto max-h-[70vh] w-full rounded-2xl bg-slate-950 object-contain"
            />
            {media.caption && (
              <p className="text-xs leading-relaxed text-slate-300">{media.caption}</p>
            )}
            {media.credit && <p className="text-[11px] text-slate-500">{media.credit}</p>}
          </div>
        </div>
      )}
    </>
  );
}
