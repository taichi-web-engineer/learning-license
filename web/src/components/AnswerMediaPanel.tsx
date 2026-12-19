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
    <div className="space-y-2 rounded-2xl bg-sol-base3 p-3 ring-1 ring-sol-border">
      <div className="flex items-center gap-1.5 text-[11px] font-bold text-sol-yellow-ink">
        <PlayCircle className="h-3.5 w-3.5 text-sol-orange" />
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
      <div className="space-y-2.5 rounded-2xl bg-sol-base3 p-3 ring-1 ring-sol-border">
        <div className="flex items-center gap-1.5 text-[11px] font-bold text-sol-blue-ink">
          <Camera className="h-3.5 w-3.5 text-sol-blue" />
          実物イメージ
        </div>

        {!imgFailed && (
          <div className="group relative overflow-hidden rounded-xl bg-sol-base2 ring-1 ring-sol-border">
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
              <span className="absolute right-2.5 bottom-2.5 inline-flex items-center gap-1 rounded-lg bg-sol-base3/90 px-2 py-1 text-[10px] font-bold text-sol-base02 ring-1 ring-sol-border backdrop-blur">
                <Maximize2 className="h-3 w-3 text-sol-blue-ink" />
                タップで拡大
              </span>
            </button>
          </div>
        )}

        {media.caption && (
          <p className="text-[11px] leading-relaxed text-sol-base00">{media.caption}</p>
        )}
        {media.credit && <p className="text-[10px] text-sol-base0">{media.credit}</p>}
      </div>

      {lightboxOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-sol-base03/70 p-4 backdrop-blur-sm"
          onClick={() => setLightboxOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label={media.alt || title}
        >
          <div
            className="relative max-h-[90vh] w-full max-w-2xl space-y-3 rounded-3xl bg-sol-base3 p-4 ring-1 ring-sol-border shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-xs font-bold text-sol-base02">{title}</span>
              <button
                type="button"
                onClick={() => setLightboxOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-sol-base2 text-sol-base01 ring-1 ring-sol-border hover:bg-sol-base2-hover hover:text-sol-base02"
                aria-label="閉じる"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={imageUrl}
              alt={media.alt || title}
              className="mx-auto max-h-[70vh] w-full rounded-2xl bg-sol-base2 object-contain ring-1 ring-sol-border"
            />
            {media.caption && (
              <p className="text-xs leading-relaxed text-sol-base01">{media.caption}</p>
            )}
            {media.credit && <p className="text-[11px] text-sol-base00">{media.credit}</p>}
          </div>
        </div>
      )}
    </>
  );
}
