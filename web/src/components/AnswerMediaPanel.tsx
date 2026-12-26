import { Maximize2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { resolveMediaUrl } from '../lib/mediaUrl';
import type { AnswerMedia } from '../types';
import { AnswerAnimationCanvas } from './AnswerAnimations';

const MOBILE_BLEED_INSET_CLASS =
  'instrument-inset rounded-2xl p-3.5 max-lg:-mx-5 max-lg:rounded-none max-lg:border-x-0 max-lg:px-0';

export function AnswerAnimationBlock({
  media,
  cardId,
}: {
  media: AnswerMedia;
  cardId: string;
}) {
  if (!media.animation) return null;

  return (
    <div
      data-answer-animation
      className={`${MOBILE_BLEED_INSET_CLASS} max-lg:[&>div>:not(svg):not(:has(canvas))]:mx-5 max-lg:[&>div>div:has(canvas)>:is(canvas,p)]:rounded-none max-lg:[&>div>svg]:rounded-none`}
    >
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
          <span className="min-w-0 truncate text-sm font-bold text-slate-900">
            {title}
          </span>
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
    <div className="group overflow-hidden rounded-xl border border-slate-400 bg-white max-lg:rounded-none max-lg:border-x-0">
      <button
        type="button"
        onClick={onOpen}
        className="block w-full cursor-zoom-in rounded-xl text-left focus-visible:-outline-offset-[3px] max-lg:rounded-none"
      >
        <div className="overflow-hidden bg-slate-50">
          <img
            src={imageUrl}
            alt={alt}
            loading="lazy"
            onError={onError}
            className="mx-auto max-h-80 w-full object-contain transition duration-300 ease-out group-hover:scale-[1.02]"
          />
        </div>
        <span className="flex min-h-[30px] items-center justify-end gap-1.5 border-t border-slate-300 bg-white px-5 py-1 text-xs font-bold text-sky-700 transition group-hover:bg-sky-50 lg:px-3">
          <Maximize2 aria-hidden="true" className="size-3.5 shrink-0" />
          <span>拡大</span>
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
      <div className={`${MOBILE_BLEED_INSET_CLASS} space-y-2.5`}>
        {!imgFailed && (
          <PhotoThumbnail
            imageUrl={imageUrl}
            alt={media.alt || title}
            onOpen={() => setLightboxOpen(true)}
            onError={() => setImgFailed(true)}
          />
        )}

        {media.caption && (
          <p className="text-xs leading-relaxed text-slate-700 max-lg:mx-5">
            {media.caption}
          </p>
        )}
        {media.credit && (
          <p className="font-mono-tech text-[10px] text-slate-600 max-lg:mx-5">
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
