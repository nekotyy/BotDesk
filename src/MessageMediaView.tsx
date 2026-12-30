import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { AnimationItem } from 'lottie-web';
import { Download, FileText, LoaderCircle, Minus, Pause, Play, Plus, RotateCw, X } from 'lucide-react';
import { errorText } from './Dialog';
import type { MediaPayload, Message, MessageMedia } from './types';
import './MessageMediaView.css';

const labels = {
  photo: 'Фото', sticker: 'Стикер', video: 'Видео', video_note: 'Кружок',
  voice: 'Голосовое сообщение', audio: 'Аудио', animation: 'Анимация', document: 'Файл',
};

export function mediaLabel(type: MessageMedia['type']) {
  return labels[type] || 'Медиа';
}

export function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 ** 2) return `${Math.ceil(bytes / 1024)} КБ`;
  return `${(bytes / 1024 ** 2).toLocaleString('ru', { maximumFractionDigits: 1 })} МБ`;
}

function LottieSticker({ data, onError }: { data: unknown; onError: () => void }) {
  const container = useRef<HTMLButtonElement>(null);
  const animation = useRef<AnimationItem | null>(null);
  useEffect(() => {
    let active = true;
    void import('lottie-web/build/player/lottie_light').then(({ default: lottie }) => {
      if (!active || !container.current) return;
      animation.current = lottie.loadAnimation({
        container: container.current, renderer: 'svg', loop: false,
        autoplay: !matchMedia('(prefers-reduced-motion: reduce)').matches,
        animationData: data,
      });
      animation.current.addEventListener('error', onError);
      animation.current.addEventListener('data_failed', onError);
    }).catch(() => { if (active) onError(); });
    return () => { active = false; animation.current?.destroy(); animation.current = null; };
  }, [data, onError]);
  return <button ref={container} type="button" className="media-content" aria-label="Воспроизвести стикер"
    onClick={() => animation.current?.goToAndPlay(0, true)} />;
}

function VideoNote({ src, duration, onError }: { src: string; duration?: number; onError: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const toggle = () => {
    const video = ref.current;
    if (!video) return;
    if (video.paused) void video.play().catch((error) => { if (error.name !== 'AbortError') onError(); });
    else video.pause();
  };
  const seconds = duration ? Math.ceil(Math.max(0, duration - elapsed)) : Math.floor(elapsed);
  return <button className="media-content video-note" type="button" onClick={toggle} data-playing={playing}
    onKeyDown={(e) => {
      if (!ref.current || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
      e.preventDefault();
      ref.current.currentTime += e.key === 'ArrowLeft' ? -5 : 5;
    }}
    aria-label={playing ? 'Приостановить кружок' : 'Воспроизвести кружок'}>
    <video src={src} ref={ref} width={220} height={220} preload="metadata" playsInline onError={onError}
      onTimeUpdate={(e) => setElapsed(e.currentTarget.ended ? 0 : e.currentTarget.currentTime)}
      onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
    {!!duration && <span className="video-note__progress" aria-hidden="true"
      style={{ background: `conic-gradient(var(--blue) ${elapsed / duration}turn, transparent 0)` }} />}
    <span className="video-note__control" aria-hidden="true">{playing ? <Pause /> : <Play />}</span>
    <span className="video-note__duration">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>
  </button>;
}

export function PhotoViewer({ src, title, onClose }: { src: string; title: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const anchor = useRef<{ x: number; y: number; left: number; top: number }>(null);
  const drag = useRef({ x: 0, y: 0 });
  const [fitWidth, setFitWidth] = useState<number>();
  const [zoom, setZoom] = useState(100);

  function fitPhoto() {
    const img = image.current;
    if (!img?.naturalWidth || !img.naturalHeight) return;
    setFitWidth(Math.min(innerWidth * 0.94, (innerHeight - 136) * img.naturalWidth / img.naturalHeight));
  }

  const adjust = useCallback((step: number, cursor?: { clientX: number; clientY: number }) => {
    const box = image.current!.getBoundingClientRect();
    const left = cursor?.clientX ?? innerWidth / 2;
    const top = cursor?.clientY ?? innerHeight / 2;
    anchor.current = { left, top, x: (left - box.left) / box.width, y: (top - box.top) / box.height };
    setZoom((current) => step ? Math.max(50, Math.min(500, current + step)) : 100);
  }, []);

  useLayoutEffect(() => {
    const point = anchor.current;
    if (!point) return;
    const box = image.current!.getBoundingClientRect();
    pane.current!.scrollBy(box.left + point.x * box.width - point.left, box.top + point.y * box.height - point.top);
  }, [zoom]);

  useEffect(() => {
    const popup = dialog.current!;
    const area = pane.current!;
    function wheel(event: WheelEvent) {
      if (!event.deltaY || event.shiftKey) return;
      event.preventDefault();
      adjust(event.deltaY < 0 ? 25 : -25, event);
    }
    if (!popup.open) popup.showModal();
    window.addEventListener('resize', fitPhoto);
    area.addEventListener('wheel', wheel, { passive: false });
    return () => {
      window.removeEventListener('resize', fitPhoto);
      area.removeEventListener('wheel', wheel);
    };
  }, [adjust]);

  return createPortal(<dialog ref={dialog} className="photo-viewer" aria-label={title} closedby="any"
    onClose={onClose}
    onClick={(e) => { e.stopPropagation(); if (!(e.target as Element).closest('img, button')) e.currentTarget.close(); }}
    onContextMenu={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}
    onKeyDown={(e) => {
      e.stopPropagation();
      if (['+', '=', '-', '0'].includes(e.key)) {
        e.preventDefault();
        adjust(e.key === '0' ? 0 : e.key === '-' ? -25 : 25);
      } else if (e.key.startsWith('Arrow')) {
        e.preventDefault();
        pane.current?.scrollBy(e.key === 'ArrowLeft' ? -60 : e.key === 'ArrowRight' ? 60 : 0,
          e.key === 'ArrowUp' ? -60 : e.key === 'ArrowDown' ? 60 : 0);
      }
    }}>
    <header>
      <span>{title}</span>
      <button type="button" aria-label="Закрыть фото" onClick={() => dialog.current?.close()}><X aria-hidden /></button>
    </header>
    <div ref={pane} className="photo-viewer__pane" tabIndex={0} role="region" aria-label="Прокрутка фото">
      <img ref={image} src={src} alt={title} draggable={false} onLoad={fitPhoto}
        style={{ width: fitWidth && fitWidth * zoom / 100 }}
        onDoubleClick={(e) => adjust(zoom === 100 ? 100 : 0, e)}
        onPointerDown={(e) => {
          if (e.button !== 0 || !pane.current) return;
          drag.current = { x: pane.current.scrollLeft + e.clientX, y: pane.current.scrollTop + e.clientY };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) pane.current?.scrollTo(drag.current.x - e.clientX, drag.current.y - e.clientY);
        }} />
    </div>
    <footer>
      <button type="button" aria-label="Отдалить" disabled={zoom === 50} onClick={() => adjust(-25)}><Minus aria-hidden /></button>
      <button type="button" aria-label="Сбросить масштаб" title="Сбросить масштаб" onClick={() => adjust(0)}>{zoom}%</button>
      <button type="button" aria-label="Приблизить" disabled={zoom === 500} onClick={() => adjust(25)}><Plus aria-hidden /></button>
    </footer>
  </dialog>, document.body);
}

function Preview({ media, payload, onError }: { media: MessageMedia; payload: MediaPayload; onError: () => void }) {
  const [viewing, setViewing] = useState(false);
  const sticker = useRef<HTMLVideoElement>(null);
  const label = mediaLabel(media.type);
  if (payload.kind === 'lottie') return <LottieSticker data={payload.json} onError={onError} />;
  const src = payload.dataUrl;
  const dimensions = { width: media.width || 320, height: media.height || 240 };
  if (media.type === 'photo') return <>
    <button className="media-content media-photo" type="button" onClick={() => setViewing(true)} aria-label="Увеличить фото">
      <img src={src} alt={label} {...dimensions} onError={onError} />
    </button>
    {viewing && <PhotoViewer src={src} title="Просмотр фото" onClose={() => setViewing(false)} />}
  </>;
  if (payload.kind === 'image') return <img className="media-content" src={src} alt={label} {...dimensions} onError={onError} />;
  if (payload.kind === 'audio') return <audio controls src={src} preload="metadata" aria-label={media.fileName || label} onError={onError} />;
  if (media.type === 'video_note') return <VideoNote src={src} duration={media.duration} onError={onError} />;
  const autoplay = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (media.type === 'sticker') return <button className="media-content" type="button" aria-label="Воспроизвести стикер"
    onClick={() => {
      if (!sticker.current) return;
      sticker.current.currentTime = 0;
      void sticker.current.play().catch(onError);
    }}>
    <video src={src} ref={sticker} {...dimensions} autoPlay={autoplay} muted playsInline onError={onError} />
  </button>;
  const animated = media.type === 'animation';
  return <video className="media-content" controls src={src} {...dimensions} aria-label={label} onError={onError}
    autoPlay={animated && autoplay} loop={animated} muted={animated} playsInline preload="metadata" />;
}

function Attachment({ botId, media }: { botId: string; media: MessageMedia }) {
  const container = useRef<HTMLDivElement>(null);
  const [payload, setPayload] = useState<MediaPayload | null>();
  const [attempt, setAttempt] = useState(0);
  const fail = useCallback(() => setPayload(null), []);
  const { fileId, mimeType, type } = media;
  useEffect(() => {
    if (!container.current) return;
    let active = true;
    const observer = new IntersectionObserver(([entry]) => {
      if (!active || !entry.isIntersecting) return;
      observer.disconnect();
      if (!window.tgManager) { fail(); return; }
      window.tgManager.getMedia(botId, fileId, mimeType).then((result) => {
        if (active) setPayload(result);
      }).catch(() => { if (active) fail(); });
    }, { root: container.current.closest('.messages'), rootMargin: '200px 0px' });
    observer.observe(container.current);
    return () => { active = false; observer.disconnect(); };
  }, [botId, fileId, mimeType, attempt, fail]);
  const ratio = media.width && media.height ? media.width / media.height : 4 / 3;
  const size = type === 'photo' || type === 'video' || type === 'animation'
    ? { width: Math.min(360, Math.max(150, 400 * ratio)), aspectRatio: ratio } : undefined;
  return <div ref={container} className={`attachment attachment--${type}`} style={size}>
    {payload === undefined ? <div className="media-state"><LoaderCircle className="spin" aria-hidden="true" />{mediaLabel(type)}</div>
      : payload === null ? <div className="media-state">
        <span>Не удалось открыть файл</span>
        <button type="button" onClick={() => { setPayload(undefined); setAttempt(attempt + 1); }}><RotateCw aria-hidden="true" /> Повторить</button>
      </div>
      : <Preview media={media} payload={payload} onError={fail} />}
  </div>;
}

function DocumentView({ media, save }: { media: MessageMedia; save?: () => Promise<boolean> }) {
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');
  const name = media.fileName?.replace(/[\p{Cc}\p{Cf}]/gu, '_') || mediaLabel(media.type);
  const bytes = media.fileSize;
  const size = bytes == null ? '' : fileSize(bytes);

  async function download() {
    if (!save || saving) return;
    setSaving(true);
    try { setStatus(await save() ? 'Сохранено' : ''); }
    catch (error) { setStatus(errorText(error)); }
    finally { setSaving(false); }
  }

  return <div className="message-file">
    {save ? <button type="button" disabled={saving} onClick={download} aria-label={`Скачать ${name}`} title="Скачать файл">
      {saving ? <LoaderCircle className="spin" aria-hidden /> : <Download aria-hidden />}
    </button> : <FileText aria-hidden />}
    <div><bdi>{name}</bdi><small role="status">{saving ? 'Сохранение...' : status || size}</small></div>
  </div>;
}

type MediaMessage = Pick<Message, 'media'> & Partial<Pick<Message, 'chatId' | 'telegramId' | 'protected'>>;

export function MessageMediaView({ botId, message }: { botId: string; message: MediaMessage }) {
  const { media, chatId, telegramId } = message;
  if (!media) return null;
  if (media.fileSize && media.fileSize > 20 * 1024 ** 2) {
    return <div className="media-state">{media.fileName || mediaLabel(media.type)} ({fileSize(media.fileSize)}). Бот может скачать до 20 МБ.</div>;
  }
  const key = `${botId}:${media.fileId}`;
  if (media.type === 'document') {
    const save = chatId && telegramId && !message.protected && window.tgManager
      ? () => window.tgManager.saveDocument(botId, chatId, telegramId) : undefined;
    return <DocumentView key={key} media={media} save={save} />;
  }
  return <Attachment key={key} botId={botId} media={media} />;
}
