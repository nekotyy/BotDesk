import { useCallback, useEffect, useRef, useState } from 'react';
import type { AnimationItem } from 'lottie-web';
import { LoaderCircle, Pause, Play, RotateCw, X } from 'lucide-react';
import type { MediaPayload, Message, MessageMedia } from './types';
import './MessageMediaView.css';

const labels = {
  photo: 'Фото', sticker: 'Стикер', video: 'Видео', video_note: 'Кружок',
  voice: 'Голосовое сообщение', audio: 'Аудио', animation: 'Анимация',
};

export function mediaLabel(type: MessageMedia['type']) {
  return labels[type] || 'Медиа';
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

function Preview({ media, payload, onError }: { media: MessageMedia; payload: MediaPayload; onError: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const sticker = useRef<HTMLVideoElement>(null);
  const label = mediaLabel(media.type);
  if (payload.kind === 'lottie') return <LottieSticker data={payload.json} onError={onError} />;
  const src = payload.dataUrl;
  const dimensions = { width: media.width || 320, height: media.height || 240 };
  if (media.type === 'photo') return <>
    <button className="media-content media-photo" type="button" onClick={() => dialog.current?.showModal()} aria-label="Увеличить фото">
      <img src={src} alt={label} {...dimensions} onError={onError} />
    </button>
    <dialog ref={dialog} className="photo-viewer" closedby="any" aria-label="Просмотр фото">
      <img src={src} alt={label} {...dimensions} />
      <form method="dialog"><button aria-label="Закрыть фото"><X aria-hidden="true" /></button></form>
    </dialog>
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

export function MessageMediaView({ botId, message }: { botId: string; message: Message }) {
  if (!message.media) return null;
  return <Attachment key={`${botId}:${message.media.fileId}`} botId={botId} media={message.media} />;
}
