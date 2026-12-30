import { FormEvent, useEffect, useState } from 'react';
import { AlertTriangle, Check, CircleHelp, Eye, EyeOff, LoaderCircle, Menu, Plus, RefreshCw, Search, SquarePen, Trash2, Users, Megaphone, X } from 'lucide-react';
import type { AppState, Bot, Chat, Message } from './types';
import { Avatar } from './Profile';
import { Conversation } from './Conversation';
import { Dialog, errorText } from './Dialog';
import './App.css';

const emptyState: AppState = { bots: [], selectedBotId: null, chatsByBot: {}, messagesByBot: {} };
const demoBot: Bot = { id: 'demo-bot', name: 'Support Bot', username: 'support_demo_bot', telegramId: 100001, createdAt: new Date().toISOString(), lastSyncAt: new Date().toISOString(), status: 'online' };
const demoChat: Chat = { id: 'demo-chat', telegramId: 6605474392, type: 'private', title: 'Анна Волкова', firstName: 'Анна', lastName: 'Волкова', username: 'anna_volkova', lastMessage: 'Да, теперь всё работает. Спасибо!', lastMessageAt: new Date().toISOString(), unreadCount: 0 };
const demoState: AppState = {
  bots: [demoBot], selectedBotId: demoBot.id,
  chatsByBot: { [demoBot.id]: [demoChat] },
  messagesByBot: { [demoBot.id]: { [demoChat.id]: [
    { id: 'demo-1', chatId: demoChat.id, text: 'Здравствуйте! Подскажите, как подключить уведомления?', direction: 'incoming', senderName: 'Анна Волкова', sentAt: new Date(Date.now() - 180_000).toISOString(), status: 'sent' },
    { id: 'demo-2', chatId: demoChat.id, text: 'Откройте настройки бота и включите пункт «Новые сообщения».', direction: 'outgoing', senderName: demoBot.name, sentAt: new Date(Date.now() - 120_000).toISOString(), status: 'sent' },
    { id: 'demo-3', chatId: demoChat.id, text: 'Да, теперь всё работает. Спасибо!', direction: 'incoming', senderName: 'Анна Волкова', sentAt: new Date().toISOString(), status: 'sent' },
  ] } },
};


function timeLabel(iso?: string) {
  if (!iso) return '';
  const date = new Date(iso); const today = new Date();
  if (date.toDateString() === today.toDateString()) return new Intl.DateTimeFormat('ru', { hour: '2-digit', minute: '2-digit' }).format(date);
  return new Intl.DateTimeFormat('ru', { day: '2-digit', month: 'short' }).format(date);
}


function AddBotForm({ onboarding = false, onDone, onCancel }: { onboarding?: boolean; onDone: (state: AppState) => void; onCancel?: () => void }) {
  const [name, setName] = useState(''); const [token, setToken] = useState(''); const [showToken, setShowToken] = useState(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setError(''); setBusy(true);
    try {
      if (!window.tgManager) throw new Error('Откройте BotDesk как desktop-приложение, а не как страницу в браузере.');
      onDone(await window.tgManager.addBot({ name, token }));
    }
    catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  };
  return (
    <form className={`add-form ${onboarding ? 'add-form--onboarding' : ''}`} onSubmit={submit}>
      <div className="field">
        <label htmlFor="bot-name">Название в BotDesk</label>
        <input id="bot-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Например, Бот поддержки" maxLength={40} autoFocus />
      </div>
      <div className="field">
        <label htmlFor="bot-token">Токен BotFather</label>
        <div className="input-with-action">
          <input id="bot-token" type={showToken ? 'text' : 'password'} value={token} onChange={(e) => setToken(e.target.value)} placeholder="Токен от BotFather" autoComplete="off" spellCheck={false} />
          <button type="button" className="icon-button icon-button--inside" onClick={() => setShowToken((v) => !v)} aria-label={showToken ? 'Скрыть токен' : 'Показать токен'}>{showToken ? <EyeOff /> : <Eye />}</button>
        </div>
        <small>Токен хранится на этом компьютере. Подключение отключит webhook этого бота.</small>
      </div>
      {error && <div className="form-error" role="alert">{error}</div>}
      <div className="form-actions">
        {onCancel && <button type="button" className="button button--quiet" onClick={onCancel}>Отмена</button>}
        <button className="button button--primary" disabled={busy || !name.trim() || !token.trim()}>{busy ? <><LoaderCircle className="spin" /> Проверяю...</> : 'Подключить бота'}</button>
      </div>
    </form>
  );
}

function ChatRow({ chat, botId, origin, active, onClick }: {
  chat: Chat; botId: string; origin?: Message['origin']; active: boolean; onClick: () => void;
}) {
  return <button className="chat-row" onClick={onClick} aria-current={active} aria-label={`Открыть чат ${chat.title}`}>
    <Avatar title={chat.title} botId={botId} fileId={chat.avatarFileId} peerId={chat.telegramId} />
    <span className="chat-summary">
      <span>
        {chat.type === 'channel' ? <Megaphone /> : chat.type !== 'private' && <Users />}
        <b>{chat.title}</b><time>{timeLabel(chat.lastMessageAt)}</time>
      </span>
      <span>
        <span>{origin && <b>{origin === 'bot' ? 'Бот' : 'Вы'} </b>}{chat.lastMessage || (chat.username ? `@${chat.username}` : `ID ${chat.telegramId}`)}</span>
        {chat.unreadCount > 0 && <strong>{chat.unreadCount > 99 ? '99+' : chat.unreadCount}</strong>}
      </span>
    </span>
  </button>;
}

type WorkspaceProps = {
  bot: Bot;
  state: AppState;
  onState: (state: AppState) => void;
  onManage: () => void;
  notify: (message: string) => void;
};

function Workspace({ bot, state, onState, onManage, notify }: WorkspaceProps) {
  const chats = state.chatsByBot[bot.id] || [];
  const [activeId, setActiveId] = useState(chats[0]?.id);
  const [query, setQuery] = useState('');
  const [showId, setShowId] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const active = chats.find((chat) => chat.id === activeId) || chats[0];
  const q = query.trim().toLowerCase().replace(/^@/, '');
  const filtered = q ? chats.filter((chat) => `${chat.title} ${chat.username || ''} ${chat.telegramId}`.toLowerCase().includes(q)) : chats;

  useEffect(() => {
    if (!active || !window.tgManager) return;
    let live = true;
    window.tgManager.refreshChat(bot.id, active.id).then((next) => {
      if (live) onState(next);
    }).catch(() => { /* Оставляем локальную историю при недоступности Telegram. */ });
    return () => { live = false; };
  }, [bot.id, active?.id]);

  useEffect(() => {
    if (!active) return;
    if (active.id !== activeId) setActiveId(active.id);
    if (active.unreadCount && window.tgManager) {
      window.tgManager.markRead(bot.id, active.id).then(onState).catch((e) => notify(errorText(e)));
    }
  }, [bot.id, active?.id, active?.unreadCount]);

  async function find(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const id = String(new FormData(event.currentTarget).get('chatId')).trim();
    setBusy(true);
    setError('');
    try {
      const result = await window.tgManager.findChat(bot.id, id);
      onState(result.state);
      setActiveId(result.chatId);
      setQuery('');
      setShowId(false);
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  }

  async function sync() {
    setBusy(true);
    try {
      onState(await window.tgManager.syncBot(bot.id));
      if (active) onState(await window.tgManager.refreshChat(bot.id, active.id));
    }
    catch (e) { notify(errorText(e)); }
    finally { setBusy(false); }
  }

  return <main className="workspace">
    <aside className="chat-panel" aria-label="Чаты">
      <header className="chat-tools">
        <button className="icon-button" aria-label="Мои боты" title="Мои боты" onClick={onManage}><Menu /></button>
        <div className="search-box">
          <Search />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Поиск" aria-label="Поиск по имени, username или ID"
            onKeyDown={(e) => { if (e.key === 'Escape') setQuery(''); }} />
          {query && <button aria-label="Очистить поиск" onClick={() => setQuery('')}><X /></button>}
        </div>
        <button className="icon-button" aria-label="Открыть по ID" title="Открыть по ID" onClick={() => { setError(''); setShowId(true); }}><SquarePen /></button>
      </header>
      <div className="chat-list">
          {filtered.map((chat) => <ChatRow key={chat.id} chat={chat} botId={bot.id}
            origin={state.messagesByBot[bot.id]?.[chat.id]?.at(-1)?.origin}
            active={chat.id === active?.id} onClick={() => setActiveId(chat.id)} />)}
        {!filtered.length && <div className="empty-list">
          {q ? 'Чаты не найдены' : 'Здесь появятся входящие сообщения.'}
          <button onClick={() => { setError(''); setShowId(true); }}>Открыть чат по ID</button>
        </div>}
      </div>
      {bot.lastError && <div className="sync-error" role="alert"><AlertTriangle />{bot.lastError}</div>}
      <footer className="account">
        <button onClick={onManage} title="Управление ботами">
          <Avatar title={bot.name} botId={bot.id} fileId={bot.avatarFileId} size="sm" online={bot.status === 'online'} />
          <span><b>{bot.name}</b><small>{bot.status === 'offline' ? 'Нет соединения' : bot.status === 'syncing' ? 'Синхронизация...' : `@${bot.username}`}</small></span>
        </button>
        <button className="icon-button" title={`Синхронизировать. Последняя проверка ${timeLabel(bot.lastSyncAt)}`}
          aria-label="Синхронизировать" disabled={busy} onClick={sync}><RefreshCw className={busy && !showId ? 'spin' : ''} /></button>
      </footer>
    </aside>
    {active ? <Conversation key={active.id} chat={active} bot={bot} chats={chats}
      history={state.messagesByBot[bot.id] || {}} onState={onState} notify={notify} />
      : <section className="wallpaper empty-chat"><span>Выберите чат или откройте его по ID</span></section>}
    {showId && <Dialog title="Открыть чат" onClose={() => setShowId(false)}>
      <form onSubmit={find}>
        <div className="field">
          <label htmlFor="chat-id">ID пользователя, группы или канала</label>
          <input id="chat-id" name="chatId" placeholder="Например, -1001234567890" required autoFocus />
          <small>Пользователь должен сначала написать боту. Для группы или канала укажите ID со знаком минус.</small>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="form-actions"><button className="button button--primary" disabled={busy}>{busy ? 'Ищу...' : 'Открыть'}</button></div>
      </form>
    </Dialog>}
  </main>;
}

export default function App() {
  const demo = !window.tgManager && new URLSearchParams(location.search).has('demo');
  const [state, setState] = useState<AppState>(demo ? demoState : emptyState);
  const [loading, setLoading] = useState(!!window.tgManager);
  const [panel, setPanel] = useState<'bots' | 'add' | 'remove'>();
  const [remove, setRemove] = useState<Bot>();
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const selected = state.bots.find((bot) => bot.id === state.selectedBotId) || state.bots[0];

  useEffect(() => {
    if (!window.tgManager) return;
    window.tgManager.getState().then(setState).catch((e) => setToast(errorText(e))).finally(() => setLoading(false));
    const stopState = window.tgManager.onStateChanged(setState);
    const stopErrors = window.tgManager.onSyncError(({ message }) => setToast(message));
    return () => { stopState(); stopErrors(); };
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  function done(next: AppState) {
    setState(next);
    setPanel(undefined);
    setError('');
  }

  function manage() {
    setError('');
    setPanel('bots');
  }

  if (loading) return <main className="loading-screen"><LoaderCircle className="spin" />Открываем BotDesk...</main>;
  return <>
    {selected ? <Workspace key={selected.id} bot={selected} state={state} onState={setState} onManage={manage} notify={setToast} />
      : <main className="onboarding">
        <section>
          <img width="96" height="96" src={new URL('../assets/logo.png', import.meta.url).href} alt="" />
          <h1>BotDesk</h1>
          <p>Подключите Telegram-бота, чтобы читать сообщения и отвечать от его имени.</p>
          <AddBotForm onboarding onDone={done} />
          <a className="help-link" href="https://t.me/BotFather" target="_blank" rel="noreferrer"><CircleHelp /> Получить токен в BotFather</a>
        </section>
      </main>}
    {panel === 'bots' && <Dialog title="Мои боты" onClose={() => setPanel(undefined)}>
      {state.bots.map((bot) => <div key={bot.id} className="account">
        <button onClick={async () => {
          if (selected?.id === bot.id) return setPanel(undefined);
          try { done(await window.tgManager.selectBot(bot.id)); } catch (e) { setError(errorText(e)); }
        }}>
          <Avatar title={bot.name} botId={bot.id} fileId={bot.avatarFileId} online={bot.status === 'online'} />
          <span><b>{bot.name}</b><small>@{bot.username}</small></span>
          {selected?.id === bot.id && <Check aria-label="Выбран" />}
        </button>
        <button className="icon-button danger" aria-label={`Удалить ${bot.name}`} onClick={() => { setError(''); setRemove(bot); setPanel('remove'); }}><Trash2 /></button>
      </div>)}
      {error && <p role="alert" className="form-error">{error}</p>}
      {state.bots.length < 15 && <button className="button" onClick={() => setPanel('add')}><Plus />Добавить бота</button>}
    </Dialog>}
    {panel === 'add' && <Dialog title="Подключить бота" onClose={manage}><AddBotForm onDone={done} onCancel={manage} /></Dialog>}
    {panel === 'remove' && remove && <Dialog title={`Удалить «${remove.name}»?`} onClose={manage}>
      <p>Локальная история этого бота будет удалена. Действие нельзя отменить.</p>
      {error && <p role="alert" className="form-error">{error}</p>}
      <div className="form-actions">
        <button className="button" onClick={manage}>Отмена</button>
        <button className="button danger" onClick={async () => {
          try { done(await window.tgManager.removeBot(remove.id)); } catch (e) { setError(errorText(e)); }
        }}>Удалить бота</button>
      </div>
    </Dialog>}
    {toast && <div className="toast" role="status">{toast}<button aria-label="Закрыть уведомление" onClick={() => setToast('')}><X /></button></div>}
  </>;
}
