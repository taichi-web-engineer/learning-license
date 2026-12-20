import { Camera, Maximize2, PlayCircle, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { AnswerMedia } from '../types';
import { AnswerAnimationCanvas } from './AnswerAnimations';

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
          <PlayCircle className="size-3.5 text-amber-400" />
          インタラクティブ図解（タップ操作OK）
        </span>
        <span className="font-mono-tech text-[9px] tracking-[0.16em] text-slate-500 uppercase">
          LIVE SIM
        </span>
      </div>
      <AnswerAnimationCanvas
        key={cardId}
        id={media.animation}
        cardId={cardId}
      />
    </div>
  );
}

function ImageLightbox({
  media,
  imageUrl,
  title,
  onClose,
}: {
  media: AnswerMedia;
  imageUrl: string;
  title: string;
  onClose: () => void;
}) {
  // Capture Escape while the lightbox is open so StudyView doesn't exit the session
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: キーボードでは閉じるボタンと Escape（上の useEffect）で閉じる。背景のクリックはマウス向けの補助
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#030508]/92 p-4 backdrop-blur-md"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={media.alt || title}
    >
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: 背景のクリックで閉じないよう伝播を止めるだけで、操作ではない */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: 同上 */}
      <div
        className="instrument-panel animate-card-enter relative max-h-[90vh] w-full max-w-2xl space-y-3 rounded-3xl p-4 sm:p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="font-mono-tech text-[9px] tracking-[0.18em] text-sky-300/80 uppercase">
              {'FIELD REFERENCE // LIGHTBOX'}
            </div>
            <span className="block truncate text-sm font-bold text-white">
              {title}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.06] text-slate-300 transition hover:border-white/20 hover:bg-white/10 hover:text-white"
            aria-label="閉じる"
          >
            <X className="size-4" />
          </button>
        </div>
        <img
          src={imageUrl}
          alt={media.alt || title}
          className="mx-auto max-h-[68vh] w-full rounded-2xl border border-white/[0.06] bg-[#05070b] object-contain"
        />
        {media.caption && (
          <p className="text-xs leading-relaxed text-slate-300">
            {media.caption}
          </p>
        )}
        {media.credit && (
          <p className="font-mono-tech text-[11px] text-slate-500">
            {media.credit}
          </p>
        )}
      </div>
    </div>
  );
}

function PhotoThumbnail({
  imageUrl,
  alt,
  onOpen,
  onError,
}: {
  imageUrl: string;
  alt: string;
  onOpen: () => void;
  onError: () => void;
}) {
  return (
    <div className="group relative overflow-hidden rounded-xl border border-white/[0.08] bg-[#05070b]">
      <button
        type="button"
        onClick={onOpen}
        className="block w-full cursor-zoom-in focus:outline-none"
        aria-label="画像を拡大表示"
      >
        <img
          src={imageUrl}
          alt={alt}
          loading="lazy"
          onError={onError}
          className="mx-auto max-h-48 w-full object-cover transition duration-300 ease-out group-hover:scale-[1.03]"
        />
        <span className="absolute right-2.5 bottom-2.5 inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#06080c]/85 px-2.5 py-1 text-[10px] font-bold text-slate-100 backdrop-blur-md transition group-hover:border-sky-400/50">
          <Maximize2 className="size-3 text-sky-300" />
          タップで拡大
        </span>
      </button>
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
  const closeLightbox = useCallback(() => setLightboxOpen(false), []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: カードが切り替わったら画像の状態を初期化するため、本体で使わない cardId を依存に置く
  useEffect(() => {
    setImgFailed(false);
    setLightboxOpen(false);
  }, [cardId]);

  if (!media.image) return null;

  const imageUrl = resolveMediaUrl(media.image);

  return (
    <>
      <div className="instrument-inset space-y-2.5 rounded-2xl p-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-sky-300">
            <Camera className="size-3.5 text-sky-400" />
            実物イメージ
          </span>
          <span className="font-mono-tech text-[9px] tracking-[0.16em] text-slate-500 uppercase">
            REFERENCE
          </span>
        </div>

        {!imgFailed && (
          <PhotoThumbnail
            imageUrl={imageUrl}
            alt={media.alt || title}
            onOpen={() => setLightboxOpen(true)}
            onError={() => setImgFailed(true)}
          />
        )}

        {media.caption && (
          <p className="text-[11px] leading-relaxed text-slate-300/90">
            {media.caption}
          </p>
        )}
        {media.credit && (
          <p className="font-mono-tech text-[10px] text-slate-500">
            {media.credit}
          </p>
        )}
      </div>

      {lightboxOpen && (
        <ImageLightbox
          media={media}
          imageUrl={imageUrl}
          title={title}
          onClose={closeLightbox}
        />
      )}
    </>
  );
}
