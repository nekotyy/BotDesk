import { useEffect, useRef, useState } from 'react';
import { Check, FileText, Image, LoaderCircle, Paperclip, Pencil, Reply, SendHorizontal, Sticker, X } from 'lucide-react';
import { fileSize, mediaLabel } from './MessageMediaView';
import { menuKeyDown } from './Dialog';
import type { Chat, Message, Upload } from './types';
import './Composer.css';

type ComposerProps = {
  botId: string;
  chat: Chat;
  mode?: 'reply' | 'edit';
  target?: Message;
  onCancel: () => void;
  onStickers: () => void;
  onSend: (text: string, photo?: Uint8Array, upload?: Upload) => Promise<void>;
};

const photoTypes = ['image/jpeg', 'image/png', 'image/webp'];
const formats = { media: '.jpg,.jpeg,.png,.webp,.mp4', document: '', sticker: '.webp,.tgs,.webm' };
const stickerLimits = new Map([['webp', 512], ['tgs', 64], ['webm', 256]]);
type Attachment = { file: File; kind: 'photo' | Upload['kind']; url?: string };

function AttachmentPicker({ disabled, attach }: { disabled: boolean; attach: (files: FileList, source: keyof typeof formats) => void }) {
  const menu = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const source = useRef<keyof typeof formats>('media');

  function choose(kind: keyof typeof formats) {
    menu.current?.hidePopover();
    source.current = kind;
    picker.current!.accept = formats[kind];
    picker.current!.click();
  }

  return <>
    <button type="button" disabled={disabled} aria-label="Прикрепить" title="Прикрепить"
      popoverTarget="attachment-picker" aria-haspopup="menu" onKeyDown={(event) => {
        if (event.key !== 'ArrowDown') return;
        event.preventDefault();
        if (!menu.current?.matches(':popover-open')) event.currentTarget.click();
      }}><Paperclip /></button>
    <div id="attachment-picker" popover="auto" ref={menu} className="message-menu" role="menu" aria-label="Прикрепить"
      onToggle={(event) => { if (event.newState === 'open') event.currentTarget.querySelector('button')?.focus(); }}
      onKeyDown={menuKeyDown}>
      <button type="button" role="menuitem" onClick={() => choose('media')}><Image />Фото или видео</button>
      <button type="button" role="menuitem" onClick={() => choose('document')}><FileText />Файл</button>
      <button type="button" role="menuitem" onClick={() => choose('sticker')}><Sticker />Стикер из файла</button>
    </div>
    <input ref={picker} type="file" hidden onChange={(event) => {
      if (event.target.files) attach(event.target.files, source.current);
      event.target.value = '';
    }} />
  </>;
}

export function Composer({ botId, chat, target, mode, onCancel, onStickers, onSend }: ComposerProps) {
  const field = useRef<HTMLTextAreaElement>(null);
  const nextTyping = useRef(0);
  const [draft, setDraft] = useState('');
  const [edit, setEdit] = useState<string>();
  const [attachment, setAttachment] = useState<Attachment>();
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);

  const editing = mode === 'edit';
  const media = target?.media && mediaLabel(target.media.type);
  const original = target?.caption ?? (target?.text === media ? '' : target?.text || '');
  const upload = editing ? undefined : attachment;
  const sticker = upload?.kind === 'sticker';
  const value = editing ? edit ?? original : sticker ? '' : draft;
  const caption = editing ? !!media : !!upload && !sticker;
  const limit = caption ? 1024 : 4096;
  const text = value.trim();
  const tooLong = text.length > limit;
  const canSend = !sending && !error && !tooLong && (sticker || caption || !!text) && (!editing || text !== original);
  const label = upload && mediaLabel(upload.kind);
  const sendLabel = editing ? 'Сохранить изменения' : `Отправить ${label?.toLowerCase() || 'сообщение'}`;
  const cancelLabel = editing ? 'Отменить редактирование' : 'Отменить ответ';

  useEffect(() => {
    nextTyping.current = 0;
    setEdit(undefined);
    setError('');
    if (mode) field.current?.focus();
  }, [mode, target?.id]);

  useEffect(() => () => { if (attachment?.url) URL.revokeObjectURL(attachment.url); }, [attachment]);

  function changeText(value: string) {
    if (editing) setEdit(value);
    else setDraft(value);
    setError('');
    if (editing || !value.trim() || chat.type === 'channel' || !window.tgManager || Date.now() < nextTyping.current) return;
    nextTyping.current = Date.now() + 4000;
    window.tgManager.sendTyping(botId, chat.id, target?.telegramId).catch(() => {
      // Ошибка статуса не должна мешать набору и отправке.
    });
  }

  function attach(files: FileList, source?: keyof typeof formats) {
    if (!files.length || sending) return;
    const file = files[0];
    if (editing) return setError('Завершите редактирование, чтобы прикрепить файл.');
    if (files.length > 1) return setError('Выберите один файл.');
    if (!file.size) return setError('Файл пуст. Выберите другой файл.');
    const photo = photoTypes.includes(file.type) || (!file.type && /\.(jpe?g|png|webp)$/i.test(file.name));
    const kind = source === 'document' || source === 'sticker' ? source :
      photo ? 'photo' : /\.mp4$/i.test(file.name) ? 'video' : 'document';
    if (source === 'media' && kind === 'document') return setError('Выберите фото в формате JPEG, PNG, WebP или видео MP4.');
    if (kind === 'sticker') {
      const ext = /\.([a-z]+)$/i.exec(file.name)?.[1].toLowerCase() || '';
      const max = stickerLimits.get(ext);
      if (!max) return setError('Выберите стикер в формате WebP, TGS или WebM.');
      if (file.size > max * 1024) return setError(`Выберите стикер ${ext.toUpperCase()} размером до ${max} КБ.`);
    } else {
      const max = kind === 'photo' ? 10 : 50;
      if (file.size > max * 1024 * 1024) return setError(`Выберите файл размером до ${max} МБ.`);
    }
    const preview = kind === 'photo' || kind === 'video';
    setAttachment({ file, kind, url: preview ? URL.createObjectURL(file) : undefined });
    setError('');
    field.current?.focus();
  }

  function removeAttachment() {
    setAttachment(undefined);
    setError('');
    field.current?.focus();
  }

  function previewError() {
    setAttachment(undefined);
    setError(`Не удалось открыть ${label?.toLowerCase()}. Выберите другой файл.`);
  }

  async function send() {
    if (!canSend) return;
    setSending(true);
    setError('');
    field.current?.focus();
    try {
      if (upload) {
        const { file, kind } = upload;
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (kind === 'photo') await onSend(text, bytes);
        else await onSend(text, undefined, { kind, name: file.name, bytes });
        setAttachment(undefined);
      } else {
        await onSend(text);
      }
      nextTyping.current = 0;
      if (!editing && !sticker) setDraft('');
    } catch (reason) {
      if (reason instanceof DOMException) setError('Не удалось прочитать файл. Выберите его заново.');
    } finally {
      setSending(false);
    }
  }

  return <form className="composer" aria-label={`Сообщение для ${chat.title}`} aria-busy={sending}
    onSubmit={(event) => { event.preventDefault(); void send(); }}
    onKeyDown={(event) => {
      if (event.key !== 'Escape' || event.nativeEvent.isComposing || sending || (!mode && !upload && !error)) return;
      if (event.currentTarget.querySelector(':popover-open')) return;
      event.stopPropagation();
      if (error) setError('');
      else if (mode) onCancel();
      else removeAttachment();
      field.current?.focus();
    }}
    onDragOver={(event) => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); }}
    onDrop={(event) => {
      if (!event.dataTransfer.files.length) return;
      event.preventDefault();
      attach(event.dataTransfer.files);
    }}>
    {target && <div className="composer__context">
      {editing ? <Pencil aria-hidden="true" /> : <Reply aria-hidden="true" />}
      <div role="status">
        <b>{editing ? 'Редактирование' : target.senderName}</b>
        <span>{original || media}</span>
      </div>
      <button type="button" disabled={sending} title={cancelLabel} aria-label={cancelLabel}
        onClick={() => { onCancel(); field.current?.focus(); }}><X /></button>
    </div>}
    {upload && <div className="composer__context">
      {upload.kind === 'photo' ? <img width="66" height="66" src={upload.url} alt="Фото для отправки" onError={previewError} /> :
        upload.kind === 'video' ? <video width="96" height="66" src={upload.url} muted aria-label="Видео для отправки" onError={previewError} /> :
        sticker ? <Sticker /> : <FileText />}
      <div><b>{label} {fileSize(upload.file.size)}</b>
        <span dir="auto">{upload.file.name.replace(/[\p{Cc}\p{Cf}]/gu, '_')}</span></div>
      <button type="button" disabled={sending} onClick={removeAttachment} aria-label={`Убрать ${label?.toLowerCase()}`}><X /></button>
    </div>}
    {error && <div className="composer__error" role="alert">{error}
      <button type="button" aria-label="Закрыть ошибку" onClick={() => { setError(''); field.current?.focus(); }}><X /></button>
    </div>}
    {tooLong && <div className="composer__error" role="alert" id="composer-limit">
      Сократите {caption ? 'подпись' : 'сообщение'} до {limit} символов.
    </div>}
    <div className="composer__row">
      {!editing && <AttachmentPicker disabled={sending} attach={attach} />}
      <textarea ref={field} name="message" rows={1} value={value} readOnly={sending || sticker}
        placeholder={sticker ? 'Стикер без подписи' : caption ? 'Добавьте подпись' : 'Напишите сообщение'}
        aria-label={sticker ? 'Стикер без подписи' : caption ? 'Подпись' : 'Текст сообщения'} aria-invalid={tooLong}
        aria-describedby={tooLong ? 'composer-limit' : undefined}
        onChange={(event) => changeText(event.target.value)}
        onPaste={(event) => {
          if (!event.clipboardData.files.length) return;
          event.preventDefault();
          attach(event.clipboardData.files);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          if (!event.repeat) event.currentTarget.form?.requestSubmit();
        }} />
      {text.length >= limit - 100 && <span className="composer__count">{text.length}/{limit}</span>}
      {!editing && !upload && <button type="button" aria-label="Стикеры" title="Стикеры" disabled={sending} onClick={onStickers}><Sticker /></button>}
      <button type="submit" disabled={!canSend} aria-label={sendLabel} title={sendLabel}>
        {sending ? <LoaderCircle className="spin" /> : editing ? <Check /> : <SendHorizontal fill="currentColor" />}
      </button>
    </div>
  </form>;
}
