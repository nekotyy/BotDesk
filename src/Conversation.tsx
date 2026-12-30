import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Copy, Ellipsis, Forward, PanelRight, Pencil, Pin, PinOff, Reply, Search, Trash2, X } from 'lucide-react';
import type { AppState, Bot, Chat, Message } from './types';
import { Composer } from './Composer';
import { Dialog, errorText } from './Dialog';
import { mediaLabel, MessageMediaView } from './MessageMediaView';
import { Avatar, Profile } from './Profile';
import './Conversation.css';

const time = new Intl.DateTimeFormat('ru', { hour: '2-digit', minute: '2-digit' });
const date = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', year: 'numeric' });
const chatType = { private: 'Личный чат', group: 'Группа', supergroup: 'Группа', channel: 'Канал' };

function dayLabel(day: string) {
  const today = new Date();
  if (date.format(today) === day) return 'Сегодня';
  today.setDate(today.getDate() - 1);
  return date.format(today) === day ? 'Вчера' : day;
}

type Action = 'reply' | 'edit' | 'delete' | 'forward' | 'pin' | 'copy';

type BubbleProps = {
  botId: string;
  chat: Chat;
  message: Message;
  grouped: boolean;
  onProfile: (chat: Chat) => void;
  onJump: (id: number) => void;
  onAction: (action: Action, message: Message) => void;
};

function Bubble({ botId, chat, message, grouped, onProfile, onJump, onAction }: BubbleProps) {
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const outgoing = message.direction === 'outgoing';
  const group = !outgoing && chat.type !== 'private';
  const { senderId, senderName, replyTo, media, telegramId } = message;
  const text = message.caption ?? (media && message.text === mediaLabel(media.type) ? '' : message.text);
  const floating = media?.type === 'sticker' || media?.type === 'video_note';
  const pinned = !!telegramId && chat.pinned?.telegramId === telegramId;
  const sent = new Date(message.sentAt);

  function showAuthor() {
    if (!senderId || senderId === chat.telegramId) return onProfile(chat);
    onProfile({
      id: String(senderId), telegramId: senderId, type: senderId > 0 ? 'private' : 'channel',
      title: senderName, username: message.senderUsername, unreadCount: 0,
    });
  }

  function showMenu(event: React.MouseEvent) {
    event.preventDefault();
    const popup = menu.current!;
    const anchor = trigger.current!;
    if (popup.matches(':popover-open')) return popup.hidePopover();
    const bounds = anchor.getBoundingClientRect();
    const cursor = event.type === 'contextmenu' && event.clientX !== 0;
    anchor.focus({ preventScroll: true });
    popup.showPopover();
    popup.style.left = `${Math.max(4, Math.min(cursor ? event.clientX : bounds.left, innerWidth - popup.offsetWidth - 8))}px`;
    popup.style.top = `${Math.max(4, Math.min(cursor ? event.clientY : bounds.bottom, innerHeight - popup.offsetHeight - 8))}px`;
    popup.querySelector('button')?.focus({ preventScroll: true });
  }

  function act(action: Action) {
    menu.current?.hidePopover();
    onAction(action, message);
  }

  return <article id={`message-${telegramId}`} className={`message-line ${outgoing ? 'outgoing' : 'incoming'} ${grouped ? 'grouped' : ''}`}>
    {group && (grouped ? <span className="author-space" /> :
      <button className="author" onClick={showAuthor} disabled={!senderId} title={senderName}>
        <Avatar title={senderName} botId={botId} peerId={senderId} size="sm" />
      </button>)}
    <div className={`bubble ${floating ? 'floating' : ''}`} onContextMenu={showMenu}
      onDoubleClick={(e) => {
        if (telegramId && !(e.target as Element).closest('button, video, audio') && !window.getSelection()?.toString()) act('reply');
      }}>
      {group && !grouped && <button className="author-name" onClick={showAuthor} disabled={!senderId}>{senderName}</button>}
      {message.forwardedFrom && <div className="forwarded">Переслано от {message.forwardedFrom}</div>}
      {replyTo && <button className="quote" onClick={() => onJump(replyTo.telegramId)}>
        {replyTo.senderName && <b>{replyTo.senderName}</b>}<span>{replyTo.text}</span>
      </button>}
      <MessageMediaView botId={botId} message={message} />
      <div className="message-text">{text && <span>{text}</span>}<time title={sent.toLocaleString('ru')} dateTime={message.sentAt}>
        {message.editedAt && 'изм. '}{time.format(sent)}{outgoing && <Check aria-label="Отправлено" />}
      </time></div>
    </div>
    <button className="message-trigger" ref={trigger} title="Действия с сообщением" aria-label="Действия с сообщением"
      aria-haspopup="menu" onClick={showMenu}><Ellipsis /></button>
    <div ref={menu} className="message-menu" role="menu" aria-label="Действия с сообщением" popover="auto"
      onKeyDown={(e) => {
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Tab'].includes(e.key)) return;
        if (e.key === 'Tab') return menu.current?.hidePopover();
        e.preventDefault();
        const buttons = Array.from(e.currentTarget.querySelectorAll('button'));
        const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : i + (e.key === 'ArrowDown' ? 1 : -1);
        buttons[(next + buttons.length) % buttons.length]?.focus();
      }}>
      {!!telegramId && <button role="menuitem" onClick={() => act('reply')}><Reply />Ответить</button>}
      {!!telegramId && outgoing && !message.forwardedFrom && (!media || media.type === 'photo') &&
        <button role="menuitem" onClick={() => act('edit')}><Pencil />Изменить</button>}
      {text && <button role="menuitem" onClick={() => act('copy')}><Copy />Копировать текст</button>}
      {!!telegramId && !message.protected && <button role="menuitem" onClick={() => act('forward')}><Forward />Переслать</button>}
      {!!telegramId && <button role="menuitem" onClick={() => act('pin')}>
        {pinned ? <><PinOff />Открепить</> : <><Pin />Закрепить</>}
      </button>}
      {!!telegramId && <button className="danger" role="menuitem" onClick={() => act('delete')}><Trash2 />Удалить</button>}
    </div>
  </article>;
}

type ConversationProps = {
  bot: Bot;
  chat: Chat;
  chats: Chat[];
  history: Record<string, Message[]>;
  onState: (state: AppState) => void;
  notify: (message: string) => void;
};

export function Conversation({ bot, chat, chats, history, onState, notify }: ConversationProps) {
  const messages = history[chat.id] || [];
  const [stickers, setStickers] = useState<Message[]>();
  const [profile, setProfile] = useState<Chat>();
  const [context, setContext] = useState<{ mode: 'reply' | 'edit'; target: Message }>();
  const [dialog, setDialog] = useState<{ mode: 'delete' | 'forward'; target: Message }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState<string>();
  const [match, setMatch] = useState(0);
  const [destination, setDestination] = useState('');
  const [away, setAway] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const q = query?.trim().toLowerCase();
  const matches = useMemo(() => q ? messages.filter((m) => m.text.toLowerCase().includes(q)).reverse() : [], [messages, q]);
  const matchId = matches[match]?.telegramId;
  const latest = messages.at(-1);

  function jump(id: number) {
    const item = document.getElementById(`message-${id}`);
    if (!item) return notify('Этого сообщения нет в локальной истории.');
    item.scrollIntoView({ block: 'center' });
    item.animate([{ background: 'rgba(0, 110, 180, .25)' }, { background: 'transparent' }], 1000);
  }

  function bottom() {
    const container = list.current;
    if (container) container.scrollTop = container.scrollHeight;
  }

  useLayoutEffect(() => {
    if (!away || latest?.direction === 'outgoing') bottom();
  }, [latest?.id]);
  useEffect(() => {
    if (matchId) jump(matchId);
  }, [matchId, q]);
  useEffect(() => {
    function shortcuts(event: KeyboardEvent) {
      if (document.querySelector('dialog[open], :popover-open')) return;
      if (event.ctrlKey && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        setQuery((value) => value ?? '');
        search.current?.select();
      }
      if (event.key === 'Escape') {
        if (query !== undefined) setQuery(undefined);
        else setProfile(undefined);
      }
    }
    document.addEventListener('keydown', shortcuts);
    return () => document.removeEventListener('keydown', shortcuts);
  }, [query]);

  async function send(text: string, photo?: Uint8Array) {
    try {
      const result = context?.mode === 'edit'
        ? await window.tgManager.editMessage(bot.id, chat.id, context.target.telegramId!, text)
        : await window.tgManager.sendMessage(bot.id, chat.id, text, context?.target.telegramId, photo);
      onState(result);
      setContext(undefined);
    } catch (e) {
      notify(errorText(e));
      throw e;
    }
  }

  async function act(mode: Action, target: Message) {
    if (mode === 'edit' || mode === 'reply') return setContext({ mode, target });
    if (mode === 'delete' || mode === 'forward') {
      setDestination('');
      setError('');
      return setDialog({ mode, target });
    }
    try {
      if (mode === 'copy') {
        await navigator.clipboard.writeText(target.text);
        notify('Текст скопирован');
      } else {
        const pin = target.telegramId !== chat.pinned?.telegramId;
        onState(await window.tgManager.pinMessage(bot.id, chat.id, target.telegramId!, pin));
      }
    } catch (e) { notify(errorText(e)); }
  }

  async function confirm() {
    if (!dialog || busy) return;
    const id = dialog.target.telegramId!;
    setBusy(true);
    try {
      if (dialog.mode === 'delete') {
        onState(await window.tgManager.deleteMessage(bot.id, chat.id, id));
        if (context?.target.telegramId === id) setContext(undefined);
      } else {
        onState(await window.tgManager.forwardMessage(bot.id, chat.id, id, destination));
        notify('Сообщение переслано');
      }
      setDialog(undefined);
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  }

  function navigate(step: number) {
    if (matches.length) setMatch((match + step + matches.length) % matches.length);
  }

  function showStickers() {
    const recent = new Map<string, Message>();
    for (const list of Object.values(history)) {
      for (const message of list) {
        if (message.media?.type !== 'sticker' || !message.telegramId || message.protected) continue;
        const key = message.media.fileUniqueId || message.media.fileId;
        if ((recent.get(key)?.sentAt || '') < message.sentAt) recent.set(key, message);
      }
    }
    setError('');
    setStickers([...recent.values()].sort((a, b) => b.sentAt.localeCompare(a.sentAt)).slice(0, 40));
  }

  async function sendSticker(sticker: Message) {
    if (busy) return;
    setBusy(true);
    try {
      const source = { chatId: sticker.chatId, telegramId: sticker.telegramId! };
      onState(await window.tgManager.sendSticker(bot.id, chat.id, source, context?.target.telegramId));
      setContext(undefined);
      setStickers(undefined);
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  }

  let previousDay = '';
  return <div className="conversation">
    <section className="thread wallpaper" aria-label={chat.title}>
      <header className="thread-header">
        <button className="chat-title" onClick={() => setProfile(chat)} title="Информация о чате">
          <Avatar title={chat.title} botId={bot.id} fileId={chat.avatarFileId} peerId={chat.telegramId} size="sm" />
          <span><b>{chat.title}</b><small>{chatType[chat.type]}{chat.username ? `  @${chat.username}` : `  ID ${chat.telegramId}`}</small></span>
        </button>
        <button className="icon-button" title="Поиск по сообщениям (Ctrl+F)" aria-label="Поиск по сообщениям"
          aria-pressed={query !== undefined} onClick={() => setQuery(query === undefined ? '' : undefined)}><Search /></button>
        <button className="icon-button" title="Информация о чате" aria-label="Информация о чате"
          aria-pressed={!!profile} onClick={() => setProfile(profile ? undefined : chat)}><PanelRight /></button>
      </header>
      {query !== undefined && <div className="thread-search">
        <input ref={search} autoFocus placeholder="Поиск в этом чате" aria-label="Поиск в этом чате" value={query}
          onChange={(e) => { setMatch(0); setQuery(e.target.value); }} onKeyDown={(e) => { if (e.key === 'Enter') navigate(e.shiftKey ? -1 : 1); }} />
        <small role="status">{q && (matches.length ? `${match + 1} из ${matches.length}` : 'Не найдено')}</small>
        <button className="icon-button" aria-label="Предыдущее совпадение" disabled={!matches.length} onClick={() => navigate(1)}><ChevronUp /></button>
        <button className="icon-button" aria-label="Следующее совпадение" disabled={!matches.length} onClick={() => navigate(-1)}><ChevronDown /></button>
        <button className="icon-button" aria-label="Закрыть поиск" onClick={() => setQuery(undefined)}><X /></button>
      </div>}
      {chat.pinned && <button className="pinned" onClick={() => jump(chat.pinned!.telegramId)}>
        <Pin /><span><b>Закреплённое сообщение</b>{chat.pinned.text}</span>
      </button>}
      <div className="history">
        <div ref={list} className="messages" role="log" aria-label="Сообщения" onScroll={(e) => {
          const el = e.currentTarget;
          setAway(el.scrollHeight - el.scrollTop - el.clientHeight > 90);
        }}>
          {!messages.length && <div className="day"><span>В локальной истории пока нет сообщений</span></div>}
          {messages.map((message, index) => {
            const day = date.format(new Date(message.sentAt));
            const showDay = day !== previousDay;
            previousDay = day;
            const prev = messages[index - 1];
            const grouped = !showDay && !!message.senderId && prev?.senderId === message.senderId &&
              prev.direction === message.direction && Date.parse(message.sentAt) - Date.parse(prev.sentAt) < 300000;
            return <div key={message.id}>
              {showDay && <div className="day"><span>{dayLabel(day)}</span></div>}
              <Bubble botId={bot.id} chat={chat} message={message} grouped={grouped}
                onProfile={setProfile} onJump={jump} onAction={act} />
            </div>;
          })}
        </div>
        {away && <button className="icon-button jump-down" aria-label="К последнему сообщению" onClick={bottom}><ChevronDown /></button>}
      </div>
      <Composer chat={chat} {...context} onCancel={() => setContext(undefined)} onSend={send} onStickers={showStickers} />
    </section>
    {profile && <div className="details">
      <Profile key={profile.id} botId={bot.id} chat={profile} onClose={() => setProfile(undefined)} />
    </div>}
    {stickers && <Dialog title="Недавние стикеры" onClose={() => setStickers(undefined)}>
      {!stickers.length ? <p>Здесь появятся стикеры из переписки этого бота.</p> : <>
        <p>Нажмите на стикер, чтобы отправить его в чат «{chat.title}».</p>
        <div className="sticker-picker">
          {stickers.map((sticker, index) => <div key={sticker.id}>
            <div inert><MessageMediaView botId={bot.id} message={sticker} /></div>
            <button disabled={busy} onClick={() => sendSticker(sticker)}
              aria-label={`Отправить стикер ${index + 1} ${sticker.media?.setName || ''}`} />
          </div>)}
        </div>
      </>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </Dialog>}
    {dialog && <Dialog title={dialog.mode === 'delete' ? 'Удалить сообщение?' : 'Переслать сообщение'} onClose={() => setDialog(undefined)}>
      <blockquote>{dialog.target.text.slice(0, 200)}</blockquote>
      {dialog.mode === 'delete' ? <p>Сообщение исчезнет из чата в Telegram для всех участников. Восстановить его нельзя.</p> :
        <div className="field">
          <label htmlFor="destination">Куда переслать</label>
          <select id="destination" value={destination} onChange={(e) => setDestination(e.target.value)}>
            <option value="">Выберите чат</option>
            {chats.map((item) => <option key={item.id} value={item.id}>{item.title} (ID {item.telegramId})</option>)}
          </select>
        </div>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="form-actions">
        <button className="button" onClick={() => setDialog(undefined)}>Отмена</button>
        <button className={`button ${dialog.mode === 'delete' ? 'danger' : ''}`} disabled={busy || (dialog.mode === 'forward' && !destination)}
          onClick={confirm}>{dialog.mode === 'delete' ? 'Удалить' : 'Переслать'}</button>
      </div>
    </Dialog>}
  </div>;
}
