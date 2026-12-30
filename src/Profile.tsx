import { useEffect, useRef, useState } from 'react';
import { AtSign, Check, Copy, Hash, Info, Pin, Shield, Users, X } from 'lucide-react';
import type { Chat, ChatInfo } from './types';
import './Profile.css';

const colors = ['#3577b7', '#b35735', '#3c7f64', '#805fb0', '#b44c76', '#217d8b'];
const avatarCache = new Map<string, { request: Promise<string | null>; expires: number }>();

type AvatarProps = {
  title: string;
  botId?: string;
  fileId?: string;
  peerId?: number;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  online?: boolean;
};

export function Avatar({ title, botId, fileId, peerId, size = 'md', online = false }: AvatarProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const key = `${botId}:${fileId ? `file:${fileId}` : `peer:${peerId}`}`;
  const [photo, setPhoto] = useState<{ key: string; url: string }>();
  const initials = title.match(/[\p{L}\p{N}]+/gu)?.slice(0, 2).map((part) => [...part][0]).join('').toUpperCase() || 'TG';
  const color = colors[Math.abs(peerId ?? title.codePointAt(0) ?? 0) % colors.length];

  useEffect(() => {
    if (!ref.current || !botId || (!fileId && !peerId) || !window.tgManager) return;
    let active = true;
    const observer = new IntersectionObserver(([entry]) => {
      if (!active || !entry.isIntersecting) return;
      observer.disconnect();
      let cached = avatarCache.get(key);
      if (!cached || cached.expires <= Date.now()) {
        const request = fileId
          ? window.tgManager.getAvatar(botId, fileId)
          : window.tgManager.getPeerAvatar(botId, peerId!);
        cached = { request, expires: Date.now() + 300_000 };
        if (avatarCache.size >= 300) avatarCache.delete(avatarCache.keys().next().value!);
        avatarCache.set(key, cached);
      }
      cached.request.then((url) => {
        if (active && url) setPhoto({ key, url });
      }).catch(() => avatarCache.delete(key));
    });
    observer.observe(ref.current);
    return () => { active = false; observer.disconnect(); };
  }, [botId, fileId, peerId, key]);

  return (
    <span ref={ref} className={`avatar avatar--${size}`} style={{ backgroundColor: color }}
      role="img" aria-label={online ? `${title}, бот на связи` : title}>
      {photo?.key === key ? <img src={photo.url} alt="" onError={() => setPhoto(undefined)} /> : initials}
      {online && <i className="avatar__status" title="Бот на связи" />}
    </span>
  );
}

const botRoles: Record<string, string> = {
  creator: 'Владелец', administrator: 'Администратор', member: 'Участник',
  restricted: 'Права ограничены', left: 'Вышел', kicked: 'Заблокирован',
};

function profileSubtitle(chat: ChatInfo) {
  if (chat.type === 'private') return 'Пользователь Telegram';
  const channel = chat.type === 'channel';
  if (chat.memberCount == null) return channel ? 'Канал' : chat.isForum ? 'Группа с темами' : 'Группа';
  const form = new Intl.PluralRules('ru').select(chat.memberCount);
  const noun = channel ? 'подписчик' : 'участник';
  const count = `${chat.memberCount.toLocaleString('ru')} ${noun}${form === 'one' ? '' : form === 'few' ? 'а' : 'ов'}`;
  return chat.isForum ? `Группа с темами, ${count}` : count;
}

type ProfileProps = { botId: string; chat: Chat; onClose: () => void };

export function Profile({ botId, chat, onClose }: ProfileProps) {
  const [details, setDetails] = useState<ChatInfo | null>();
  const [retry, setRetry] = useState(0);
  const [copied, setCopied] = useState<boolean>();
  const timer = useRef<number>(undefined);
  const info: ChatInfo = details ?? chat;
  const personal = info.type === 'private';
  const heading = personal ? 'Профиль' : info.type === 'channel' ? 'О канале' : 'О группе';

  useEffect(() => {
    let active = true;
    setDetails(undefined);
    if (window.tgManager) {
      window.tgManager.getChatInfo(botId, chat.id).then((result) => {
        if (active) setDetails(result);
      }).catch(() => { if (active) setDetails(null); });
    }
    return () => { active = false; };
  }, [botId, chat.id, retry]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function copyId() {
    try {
      await navigator.clipboard.writeText(String(info.telegramId));
      setCopied(true);
    } catch {
      setCopied(false);
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(undefined), 2200);
  }

  return (
    <aside className="profile" aria-label={heading} onKeyDown={(event) => {
      if (event.key === 'Escape') { event.stopPropagation(); onClose(); }
    }}>
      <header>
        <h2>{heading}</h2>
        <button type="button" onClick={onClose} aria-label="Закрыть профиль" autoFocus><X /></button>
      </header>
      <div className="profile__body">
        <div className="profile__identity">
          <Avatar title={info.title} botId={botId} fileId={info.avatarFileId} peerId={info.telegramId} size="xl" />
          <div><h3>{info.title}</h3><span>{profileSubtitle(info)}</span></div>
        </div>
        <div className="profile__section">
          <div className="profile__row">
            <Hash aria-hidden />
            <div>{info.telegramId}<small role="status">{copied === undefined ? 'Telegram ID' : copied ? 'ID скопирован' : 'Не удалось скопировать ID'}</small></div>
            <button type="button" aria-label="Скопировать ID" title="Скопировать ID" onClick={copyId}>
              {copied ? <Check /> : <Copy />}
            </button>
          </div>
          {info.username && <div className="profile__row">
            <AtSign aria-hidden /><div>@{info.username}<small>{personal ? 'Имя пользователя' : 'Публичное имя'}</small></div>
          </div>}
          {info.description && <div className="profile__row">
            <Info aria-hidden /><div>{info.description}<small>{personal ? 'О себе' : 'Описание'}</small></div>
          </div>}
          {info.pinnedMessage && <div className="profile__row">
            <Pin aria-hidden /><div>{info.pinnedMessage}<small>Закреплённое сообщение</small></div>
          </div>}
        </div>
        {details === undefined && window.tgManager && <p role="status">Загружаем сведения из Telegram...</p>}
        {details === null && <div className="profile__error">
          <p role="alert">Бот не смог получить дополнительные сведения из Telegram.</p>
          <button type="button" onClick={() => setRetry(retry + 1)}>Повторить запрос</button>
        </div>}
        {!personal && info.botStatus && <section className="profile__section">
          <h3><Shield aria-hidden />Права бота</h3>
          <dl>
            <div><dt>Роль</dt><dd>{botRoles[info.botStatus] || info.botStatus}</dd></div>
            {info.canDeleteMessages != null && <div><dt>Удалять чужие сообщения</dt><dd>{info.canDeleteMessages ? 'Да' : 'Нет'}</dd></div>}
            {info.canPinMessages != null && <div><dt>Закреплять сообщения</dt><dd>{info.canPinMessages ? 'Да' : 'Нет'}</dd></div>}
          </dl>
        </section>}
        {!!info.administrators?.length && <section className="profile__section">
          <h3><Users aria-hidden />Администраторы</h3>
          <ul>{info.administrators.map((admin) => (
            <li key={admin.id}>
              <Avatar title={admin.name} botId={botId} peerId={admin.id} size="sm" />
              <div>{admin.name}<small>{admin.status === 'creator' ? 'Владелец' : 'Администратор'}{admin.username && ` @${admin.username}`}</small></div>
            </li>
          ))}</ul>
        </section>}
      </div>
    </aside>
  );
}
