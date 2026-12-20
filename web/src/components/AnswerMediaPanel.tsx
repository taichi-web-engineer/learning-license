import { Camera, Maximize2, PlayCircle, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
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
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-amber-800">
          <PlayCircle className="size-3.5 text-amber-700" />
          インタラクティブ図解（タップ操作OK）
        </span>
        <span className="font-mono-tech text-[10px] font-semibold tracking-[0.16em] text-slate-600 uppercase">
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
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  // Open as a native top-layer modal so parent transforms/backdrop-filter and sticky
  // bars never clip or obscure it, and Tab focus stays trapped inside the dialog.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    if (!dialog.open) dialog.showModal();
    closeButtonRef.current?.focus();
    return () => {
      if (dialog.open) dialog.close();
      previouslyFocused?.focus();
    };
  }, []);

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: キーボードでは閉じるボタンと Escape（onCancel）で閉じる。バックドロップのクリックはマウス向けの補助
    <dialog
      ref={dialogRef}
      aria-label={media.alt || title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="m-auto max-h-[90dvh] w-[min(42rem,calc(100vw-2rem))] overflow-y-auto rounded-3xl border border-slate-300 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-900/65 backdrop:backdrop-blur-sm"
    >
      <div className="animate-card-enter space-y-3 p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="font-mono-tech text-[10px] font-semibold tracking-[0.18em] text-sky-800 uppercase">
              {'FIELD REFERENCE // LIGHTBOX'}
            </div>
            <span className="block truncate text-sm font-bold text-slate-900">
              {title}
            </span>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-slate-500 bg-white text-slate-800 transition hover:border-slate-700 hover:bg-slate-100 hover:text-slate-950"
            aria-label="閉じる"
          >
            <X className="size-4" />
          </button>
        </div>
        <img
          src={imageUrl}
          alt={media.alt || title}
          className="mx-auto max-h-[65dvh] w-full rounded-2xl border border-slate-300 bg-slate-100 object-contain"
        />
        {media.caption && (
          <p className="text-xs leading-relaxed text-slate-700">
            {media.caption}
          </p>
        )}
        {media.credit && (
          <p className="font-mono-tech text-[11px] text-slate-600">
            {media.credit}
          </p>
        )}
      </div>
    </dialog>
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
    <div className="group relative overflow-hidden rounded-xl border border-slate-400 bg-white">
      <button
        type="button"
        onClick={onOpen}
        className="block w-full cursor-zoom-in rounded-xl"
        aria-label="画像を拡大表示"
      >
        <img
          src={imageUrl}
          alt={alt}
          loading="lazy"
          onError={onError}
          className="mx-auto max-h-48 w-full object-cover transition duration-300 ease-out group-hover:scale-[1.03]"
        />
        <span className="absolute right-2.5 bottom-2.5 inline-flex items-center gap-1.5 rounded-xl border border-slate-500 bg-white/95 px-2.5 py-1 text-[11px] font-bold text-slate-900 shadow-sm backdrop-blur-md transition group-hover:border-sky-700">
          <Maximize2 className="size-3 text-sky-700" />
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
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-sky-800">
            <Camera className="size-3.5 text-sky-700" />
            実物イメージ
          </span>
          <span className="font-mono-tech text-[10px] font-semibold tracking-[0.16em] text-slate-600 uppercase">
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
          <p className="text-xs leading-relaxed text-slate-700">
            {media.caption}
          </p>
        )}
        {media.credit && (
          <p className="font-mono-tech text-[10px] text-slate-600">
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
