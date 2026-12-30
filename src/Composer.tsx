import { useEffect, useRef, useState } from 'react';
import { Check, LoaderCircle, Paperclip, Pencil, Reply, SendHorizontal, Sticker, X } from 'lucide-react';
import { mediaLabel } from './MessageMediaView';
import type { Chat, Message } from './types';
import './Composer.css';

type ComposerProps = {
  chat: Chat;
  mode?: 'reply' | 'edit';
  target?: Message;
  onCancel: () => void;
  onStickers: () => void;
  onSend: (text: string, photo?: Uint8Array) => Promise<void>;
};

const photoTypes = ['image/jpeg', 'image/png', 'image/webp'];

export function Composer({ chat, target, mode, onCancel, onStickers, onSend }: ComposerProps) {
  const field = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState('');
  const [edit, setEdit] = useState<string>();
  const [photo, setPhoto] = useState<{ file: File; url: string }>();
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);

  const editing = mode === 'edit';
  const media = target?.media && mediaLabel(target.media.type);
  const original = target?.caption ?? (target?.text === media ? '' : target?.text || '');
  const value = editing ? edit ?? original : draft;
  const caption = editing ? !!media : !!photo;
  const limit = caption ? 1024 : 4096;
  const text = value.trim();
  const tooLong = text.length > limit;
  const canSend = !sending && !error && !tooLong && (caption || !!text) && (!editing || text !== original);
  const sendLabel = editing ? 'Сохранить изменения' : photo ? 'Отправить фото' : 'Отправить сообщение';
  const cancelLabel = editing ? 'Отменить редактирование' : 'Отменить ответ';

  useEffect(() => {
    setEdit(undefined);
    setError('');
    if (mode) field.current?.focus();
  }, [mode, target?.id]);

  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);

  function attach(files: FileList) {
    if (!files.length || sending) return;
    const file = files[0];
    if (editing) return setError('Завершите редактирование, чтобы прикрепить фото.');
    if (files.length > 1) return setError('Выберите одно фото.');
    if (!photoTypes.includes(file.type)) return setError('Выберите фото в формате JPEG, PNG или WebP.');
    if (!file.size) return setError('Файл пуст. Выберите другое фото.');
    if (file.size > 10 * 1024 * 1024) return setError('Выберите фото размером до 10 МБ.');
    setPhoto({ file, url: URL.createObjectURL(file) });
    setError('');
    field.current?.focus();
  }

  function removePhoto() {
    setPhoto(undefined);
    setError('');
    field.current?.focus();
  }

  async function send() {
    if (!canSend) return;
    setSending(true);
    setError('');
    field.current?.focus();
    try {
      const bytes = !editing && photo ? new Uint8Array(await photo.file.arrayBuffer()) : undefined;
      await onSend(text, bytes);
      if (!editing) {
        setDraft('');
        setPhoto(undefined);
      }
    } catch (reason) {
      if (reason instanceof DOMException) setError('Не удалось прочитать фото. Выберите файл заново.');
    } finally {
      setSending(false);
    }
  }

  return <form className="composer" aria-label={`Сообщение для ${chat.title}`} aria-busy={sending}
    onSubmit={(event) => { event.preventDefault(); void send(); }}
    onKeyDown={(event) => {
      if (event.key !== 'Escape' || event.nativeEvent.isComposing || sending || (!mode && !photo && !error)) return;
      event.stopPropagation();
      if (error) setError('');
      else if (mode) onCancel();
      else removePhoto();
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
    {photo && !editing && <div className="composer__context">
      <img width="66" height="66" src={photo.url} alt="Фото для отправки"
        onError={() => { setPhoto(undefined); setError('Не удалось открыть фото. Выберите другой файл.'); }} />
      <div><b>Фото</b><span>{photo.file.name}</span></div>
      <button type="button" disabled={sending} onClick={removePhoto} title="Убрать фото" aria-label="Убрать фото"><X /></button>
    </div>}
    {error && <div className="composer__error" role="alert">{error}
      <button type="button" aria-label="Закрыть ошибку" onClick={() => { setError(''); field.current?.focus(); }}><X /></button>
    </div>}
    {tooLong && <div className="composer__error" role="alert" id="composer-limit">
      Сократите {caption ? 'подпись' : 'сообщение'} до {limit} символов.
    </div>}
    <div className="composer__row">
      {!editing && <>
        <input ref={picker} type="file" accept={photoTypes.join(',')} hidden onChange={(event) => {
          if (event.target.files) attach(event.target.files);
          event.target.value = '';
        }} />
        <button type="button" disabled={sending} aria-label="Прикрепить фото" title="Прикрепить фото"
          onClick={() => picker.current?.click()}><Paperclip /></button>
      </>}
      <textarea ref={field} name="message" rows={1} value={value} readOnly={sending}
        placeholder={caption ? 'Добавьте подпись' : 'Напишите сообщение'}
        aria-label={caption ? 'Подпись' : 'Текст сообщения'} aria-invalid={tooLong}
        aria-describedby={tooLong ? 'composer-limit' : undefined}
        onChange={(event) => { (editing ? setEdit : setDraft)(event.target.value); setError(''); }}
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
      {!editing && !photo && <button type="button" aria-label="Стикеры" title="Стикеры" disabled={sending} onClick={onStickers}><Sticker /></button>}
      <button type="submit" disabled={!canSend} aria-label={sendLabel} title={sendLabel}>
        {sending ? <LoaderCircle className="spin" /> : editing ? <Check /> : <SendHorizontal fill="currentColor" />}
      </button>
    </div>
  </form>;
}
