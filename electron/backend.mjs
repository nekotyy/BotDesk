import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { app, BrowserWindow, dialog, ipcMain, nativeImage, safeStorage, shell } from 'electron';
import Store from 'electron-store';
import { v4 as uuid } from 'uuid';
import { extractMessageMedia, messageText, refreshChat, removeMessage, repairHistory, saveMessage, sendRequest } from './messages.mjs';
import { chatTitle, knownMembers, normalizeChat, trackMemberUpdate } from './members.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MAX_BOTS = 15;
const API_TIMEOUT_MS = 20_000;
const LONG_POLL_TIMEOUT_SECONDS = 25;
const LONG_POLL_REQUEST_TIMEOUT_MS = LONG_POLL_TIMEOUT_SECONDS * 1000 + 15_000;
const GET_UPDATES_LIMIT = 100;
const MAX_DRAIN_PAGES = 50;
const RETRY_DELAY_MS = 2_000;
let mainWindow;
const syncInFlight = new Set();
const pollingWorkers = new Map();
const MEDIA_MIME_BY_EXT = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  mp4: 'video/mp4',
  webm: 'video/webm',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  tgs: 'application/x-tgsticker',
};

const store = new Store({
  name: 'botdesk-state',
  defaults: {
    bots: [],
    selectedBotId: null,
    chatsByBot: {},
    messagesByBot: {},
    updateOffsets: {},
  },
});

function publicState() {
  const bots = store.get('bots', []).map(({ tokenSecret: _secret, token: _legacy, ...bot }) => bot);
  return {
    bots,
    selectedBotId: store.get('selectedBotId', null),
    chatsByBot: store.get('chatsByBot', {}),
    messagesByBot: store.get('messagesByBot', {}),
  };
}

function encryptToken(token) {
  if (safeStorage.isEncryptionAvailable()) {
    return `safe:${safeStorage.encryptString(token).toString('base64')}`;
  }
  return `plain:${Buffer.from(token, 'utf8').toString('base64')}`;
}

function decryptToken(bot) {
  if (bot.tokenSecret?.startsWith('safe:')) {
    return safeStorage.decryptString(Buffer.from(bot.tokenSecret.slice(5), 'base64'));
  }
  if (bot.tokenSecret?.startsWith('plain:')) {
    return Buffer.from(bot.tokenSecret.slice(6), 'base64').toString('utf8');
  }
  if (bot.token) return bot.token;
  throw new Error('Токен бота не найден. Добавьте бота заново.');
}

function getBot(botId) {
  const bot = store.get('bots', []).find((item) => item.id === botId);
  if (!bot) throw new Error('Бот не найден');
  return bot;
}

function setBot(botId, patch) {
  const bots = store.get('bots', []);
  store.set('bots', bots.map((bot) => (bot.id === botId ? { ...bot, ...patch } : bot)));
}

function cleanTelegramError(description = '') {
  if (/terminated by other getUpdates/i.test(description)) return 'Синхронизация уже запущена в другом приложении.';
  if (/webhook is active/i.test(description)) return 'У бота включён webhook. Отключите его перед синхронизацией через getUpdates.';
  if (/unauthorized/i.test(description)) return 'Telegram отклонил токен. Проверьте его в BotFather.';
  if (/chat not found/i.test(description)) return 'Чат не найден или пользователь ещё не начинал диалог с ботом.';
  if (/bot was blocked/i.test(description)) return 'Пользователь заблокировал бота.';
  if (/message (can't|cannot) be deleted/i.test(description)) return 'Telegram не разрешил удалить сообщение. Проверьте права бота и время отправки.';
  if (/not enough rights|forbidden|CHAT_ADMIN_REQUIRED|need administrator/i.test(description)) return 'У бота нет прав на это действие в чате.';
  if (/message is not modified/i.test(description)) return 'Текст не изменился.';
  if (/message to .* not found|message_id_invalid/i.test(description)) return 'Telegram не нашёл сообщение в этом чате.';
  if (/file is too big/i.test(description)) return 'Telegram не даёт боту скачать файл больше 20 МБ.';
  if (/PHOTO_INVALID_DIMENSIONS|IMAGE_PROCESS_FAILED/i.test(description)) return 'Telegram не принял размеры или формат фото.';
  return description || 'Telegram API вернул ошибку';
}

function isWebhookActiveError(error) {
  const message = error instanceof Error ? error.message : String(error || '');
  return /webhook is active|включён webhook/i.test(message);
}

function isConcurrentGetUpdatesError(error) {
  const message = error instanceof Error ? error.message : String(error || '');
  return /terminated by other getUpdates|уже запущена в другом/i.test(message);
}

async function telegram(token, method, payload = {}, options = {}) {
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : API_TIMEOUT_MS;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const upload = payload instanceof FormData;
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: upload ? undefined : { 'Content-Type': 'application/json' },
      body: upload ? payload : JSON.stringify(payload),
      signal: controller.signal,
    });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(cleanTelegramError(data.description));
    return data.result;
  } catch (error) {
    if (error?.name === 'AbortError') throw new Error('Telegram не ответил вовремя. Проверьте соединение и повторите.');
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function saveHistory(state, botId) {
  state.chatsByBot[botId]?.sort((a, b) => (b.lastMessageAt || '').localeCompare(a.lastMessageAt || ''));
  store.set({ chatsByBot: state.chatsByBot, messagesByBot: state.messagesByBot, updateOffsets: state.updateOffsets });
}

function getChat(state, botId, chatId) {
  const chat = state.chatsByBot[botId]?.find((item) => item.id === chatId);
  if (!chat) throw new Error('Чат не найден.');
  return chat;
}

function getMessage(state, botId, chatId, messageId) {
  getChat(state, botId, chatId);
  const message = state.messagesByBot[botId]?.[chatId]?.find((item) => item.telegramId === messageId);
  if (!Number.isSafeInteger(messageId) || messageId <= 0 || !message) throw new Error('Сообщение не найдено.');
  return message;
}

function memberInfo({ user, status, custom_title, tag }) {
  return { id: user.id, name: chatTitle(user), username: user.username, status, title: custom_title || tag, isBot: user.is_bot };
}

async function chatInfo(botId, chatId, groupId) {
  const bot = getBot(botId);
  const token = decryptToken(bot);
  const params = { chat_id: chatId };
  const [chat, participant] = await Promise.all([
    telegram(token, 'getChat', params).catch((error) => { if (!groupId) throw error; }),
    groupId && telegram(token, 'getChatMember', { chat_id: groupId, user_id: Number(chatId) }).catch(() => undefined),
  ]);
  if (!chat && !participant) throw new Error('Telegram не предоставил сведения об участнике.');
  if (participant) {
    return {
      ...normalizeChat(chat || { ...participant.user, type: 'private' }),
      member: memberInfo(participant), description: chat?.bio,
    };
  }
  const info = {
    ...normalizeChat(chat),
    description: chat.description || chat.bio,
    isForum: chat.is_forum,
  };
  refreshChat(info, [], chat);
  if (chat.type === 'private') return info;
  const [memberCount, member, admins] = await Promise.all([
    telegram(token, 'getChatMemberCount', params).catch(() => undefined),
    telegram(token, 'getChatMember', { ...params, user_id: bot.telegramId }).catch(() => undefined),
    telegram(token, 'getChatAdministrators', { ...params, return_bots: true }).catch(() => undefined),
  ]);
  info.memberCount = memberCount;
  if (member) {
    info.botStatus = member.status;
    info.canDeleteMessages = member.status === 'creator' || (chat.type === 'group' && member.status === 'administrator') || !!member.can_delete_messages;
    info.canPinMessages = member.status === 'creator' || !!(chat.type === 'channel' ? member.can_edit_messages : member.can_pin_messages);
  }
  info.administrators = admins?.map(memberInfo);
  if (chat.type !== 'channel') {
    const state = store.store;
    const local = state.chatsByBot[botId]?.find((item) => item.id === chatId);
    info.members = knownMembers(local, state.messagesByBot[botId]?.[chatId], info.administrators);
  }
  return info;
}

async function profilePhotoFileId(token, userId, large = false) {
  try {
    const photos = await telegram(token, 'getUserProfilePhotos', { user_id: userId, offset: 0, limit: 1 });
    const sizes = photos.photos?.[0]?.filter((size) => size.file_id);
    sizes?.sort((a, b) => a.width * a.height - b.width * b.height);
    return sizes?.at(large ? -1 : 0)?.file_id;
  } catch {
    return undefined;
  }
}

async function downloadFile(token, fileId) {
  const file = await telegram(token, 'getFile', { file_id: fileId });
  if (!file?.file_path) throw new Error('В Telegram нет ссылки на файл.');
  if (file.file_size > 20 * 1024 * 1024) throw new Error(cleanTelegramError('file is too big'));
  const response = await fetch(`https://api.telegram.org/file/bot${token}/${file.file_path}`, { signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error('Не удалось скачать файл.');
  return Buffer.from(await response.arrayBuffer());
}

async function telegramFileData(botId, fileId, mimeType = 'image/jpeg', isAvatar = false) {
  if (!fileId) return null;
  const token = decryptToken(getBot(botId));
  const mediaDir = path.join(app.getPath('userData'), 'media');
  const extension = Object.entries(MEDIA_MIME_BY_EXT).find(([, mime]) => mime === mimeType)?.[0] || 'bin';
  const safeId = `${botId}-${fileId}`.replace(/[^a-z0-9_-]/gi, '_').slice(0, 180);
  const mediaPath = path.join(mediaDir, `${safeId}.${extension}`);
  const toPayload = (buffer) => {
    if (isAvatar && (!buffer.length || nativeImage.createFromBuffer(buffer).isEmpty())) {
      throw new Error('Не удалось открыть фото профиля.');
    }
    if (mimeType === 'application/x-tgsticker') {
      const json = gunzipSync(buffer, { maxOutputLength: 4 * 1024 * 1024 }).toString('utf8');
      return { kind: 'lottie', mimeType: 'application/json', json: JSON.parse(json) };
    }
    return {
      kind: mimeType.startsWith('audio/') ? 'audio' : mimeType.startsWith('video/') ? 'video' : 'image',
      mimeType,
      dataUrl: `data:${mimeType};base64,${buffer.toString('base64')}`,
    };
  };

  try {
    return toPayload(await readFile(mediaPath));
  } catch { /* Повреждённый или отсутствующий файл загрузим заново. */ }

  const buffer = await downloadFile(token, fileId);
  const payload = toPayload(buffer);
  await mkdir(mediaDir, { recursive: true });
  await writeFile(mediaPath, buffer);
  return payload;
}

async function avatar(botId, fileId) {
  const photo = await telegramFileData(botId, fileId, 'image/jpeg', true).catch(() => null);
  return photo?.dataUrl || null;
}

async function disableWebhookIfNeeded(token) {
  const info = await telegram(token, 'getWebhookInfo');
  if (!info?.url) return;
  await telegram(token, 'deleteWebhook', { drop_pending_updates: false });
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractUpdateMessage(update) {
  return update.message
    || update.edited_message
    || update.channel_post
    || update.edited_channel_post
    || update.business_message
    || update.edited_business_message
    || update.callback_query?.message;
}

async function syncBot(botId, options = {}) {
  const longPoll = options.longPoll === true;
  const markSyncing = options.markSyncing !== false;
  if (syncInFlight.has(botId)) return publicState();
  syncInFlight.add(botId);
  try {
    const bot = getBot(botId);
    const token = decryptToken(bot);
    if (!bot.avatarFileId) {
      const avatarFileId = await profilePhotoFileId(token, bot.telegramId);
      if (avatarFileId) setBot(botId, { avatarFileId });
    }
    if (markSyncing) setBot(botId, { status: 'syncing', lastError: undefined });
    const offsets = store.get('updateOffsets', {});
    const allowedUpdates = [
      'message',
      'edited_message',
      'channel_post',
      'edited_channel_post',
      'business_message',
      'edited_business_message',
      'callback_query',
      'chat_member',
      'my_chat_member',
    ];
    const getUpdates = async (offset, timeoutSeconds) => telegram(token, 'getUpdates', {
      offset,
      limit: GET_UPDATES_LIMIT,
      timeout: timeoutSeconds,
      allowed_updates: allowedUpdates,
    }, { timeoutMs: timeoutSeconds ? LONG_POLL_REQUEST_TIMEOUT_MS : API_TIMEOUT_MS });
    let nextOffset = offsets[botId] || 0;
    const drainUpdates = async () => {
      for (let page = 0; page < MAX_DRAIN_PAGES; page++) {
        const batch = await getUpdates(nextOffset, longPoll && page === 0 ? LONG_POLL_TIMEOUT_SECONDS : 0);
        if (!batch.length) return;
        const state = store.store;
        if (!state.bots.some((item) => item.id === botId)) return;
        for (const update of batch) {
          nextOffset = Math.max(nextOffset, update.update_id + 1);
          if (update.chat_member || update.my_chat_member) trackMemberUpdate(state, bot, update);
          const message = extractUpdateMessage(update);
          if (message?.chat && message.date && message.message_id) saveMessage(state, bot, message);
        }
        // Следующий getUpdates подтвердит получение всей страницы.
        state.updateOffsets[botId] = nextOffset;
        saveHistory(state, botId);
        if (batch.length < GET_UPDATES_LIMIT) return;
      }
    };
    try {
      await drainUpdates();
    } catch (error) {
      if (isWebhookActiveError(error)) {
        await disableWebhookIfNeeded(token);
        await drainUpdates();
      } else if (isConcurrentGetUpdatesError(error)) {
        if (longPoll) await delay(RETRY_DELAY_MS);
      } else {
        throw error;
      }
    }
    setBot(botId, { status: 'online', lastSyncAt: new Date().toISOString(), lastError: undefined });
    return publicState();
  } catch (error) {
    setBot(botId, { status: 'offline', lastError: error instanceof Error ? error.message : 'Ошибка синхронизации' });
    throw error;
  } finally {
    syncInFlight.delete(botId);
  }
}

function broadcastState() {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('state:changed', publicState());
}

function notifySyncError(botId, error) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('sync:error', {
      botId,
      message: error instanceof Error ? error.message : 'Ошибка синхронизации',
    });
  }
}

async function startPollingWorker(botId) {
  if (pollingWorkers.has(botId)) return;
  const worker = { stopped: false };
  pollingWorkers.set(botId, worker);

  while (!worker.stopped) {
    try {
      await syncBot(botId, { longPoll: true, markSyncing: false });
      broadcastState();
    } catch (error) {
      notifySyncError(botId, error);
      broadcastState();
      await delay(RETRY_DELAY_MS);
    }
  }

  pollingWorkers.delete(botId);
}

function stopPollingWorker(botId) {
  const worker = pollingWorkers.get(botId);
  if (worker) worker.stopped = true;
}

function syncPollingWorkers() {
  const botIds = new Set(store.get('bots', []).map((bot) => bot.id));
  for (const botId of botIds) void startPollingWorker(botId);
  for (const botId of pollingWorkers.keys()) {
    if (!botIds.has(botId)) stopPollingWorker(botId);
  }
}

async function disableAllWebhooks() {
  const bots = store.get('bots', []);
  await Promise.all(bots.map(async (bot) => {
    try {
      const token = decryptToken(bot);
      await disableWebhookIfNeeded(token);
    } catch { /* best-effort */ }
  }));
}

function startBackgroundPolling() {
  syncPollingWorkers();
}

function stopBackgroundPolling() {
  for (const botId of pollingWorkers.keys()) stopPollingWorker(botId);
}

async function createWindow() {
  const windowIcon = path.join(__dirname, '../assets/logo.png');
  const window = new BrowserWindow({
    width: 1360,
    height: 850,
    minWidth: 900,
    minHeight: 620,
    title: 'BotDesk',
    icon: windowIcon,
    backgroundColor: '#eaf0f7',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  if (process.env.VITE_DEV_SERVER_URL) await window.loadURL(process.env.VITE_DEV_SERVER_URL);
  else await window.loadFile(path.join(__dirname, '../dist/index.html'));
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    const current = window.webContents.getURL();
    if (url !== current) event.preventDefault();
  });
  mainWindow = window;
  window.on('closed', () => { if (mainWindow === window) mainWindow = undefined; });
}

export function registerHandlers() {
  const initial = store.store;
  if (repairHistory(initial)) store.set({ chatsByBot: initial.chatsByBot, messagesByBot: initial.messagesByBot });
  ipcMain.handle('state:get', () => publicState());
  ipcMain.handle('bot:add', async (_event, input) => {
    const name = String(input?.name || '').trim();
    const token = String(input?.token || '').trim();
    if (!name) throw new Error('Укажите название бота.');
    if (!/^\d{6,12}:[A-Za-z0-9_-]{30,}$/.test(token)) throw new Error('Токен выглядит неверно. Скопируйте его целиком из BotFather.');
    const bots = store.get('bots', []);
    if (bots.length >= MAX_BOTS) throw new Error('Можно добавить не больше 15 ботов.');
    if (bots.some((bot) => bot.name.toLowerCase() === name.toLowerCase())) throw new Error('Бот с таким названием уже есть.');
    const me = await telegram(token, 'getMe');
    await disableWebhookIfNeeded(token);
    const avatarFileId = await profilePhotoFileId(token, me.id);
    if (bots.some((bot) => bot.telegramId === me.id)) throw new Error('Этот Telegram-бот уже добавлен.');
    const bot = {
      id: uuid(), name, username: me.username || '', telegramId: me.id,
      avatarFileId, tokenSecret: encryptToken(token), createdAt: new Date().toISOString(), status: 'online',
    };
    store.set('bots', [...bots, bot]);
    store.set('selectedBotId', bot.id);
    syncPollingWorkers();
    return publicState();
  });
  ipcMain.handle('bot:remove', (_event, botId) => {
    getBot(botId);
    const bots = store.get('bots', []).filter((bot) => bot.id !== botId);
    const chatsByBot = { ...store.get('chatsByBot', {}) };
    const messagesByBot = { ...store.get('messagesByBot', {}) };
    const offsets = { ...store.get('updateOffsets', {}) };
    delete chatsByBot[botId]; delete messagesByBot[botId]; delete offsets[botId];
    store.set({ bots, chatsByBot, messagesByBot, updateOffsets: offsets, selectedBotId: bots[0]?.id || null });
    stopPollingWorker(botId);
    return publicState();
  });
  ipcMain.handle('bot:select', (_event, botId) => {
    getBot(botId); store.set('selectedBotId', botId); return publicState();
  });
  ipcMain.handle('bot:sync', (_event, botId) => syncBot(botId));
  ipcMain.handle('chat:find', async (_event, botId, rawUserId) => {
    const userId = String(rawUserId || '').trim();
    if (!/^-?\d+$/.test(userId)) throw new Error('ID должен содержать только цифры.');
    const bot = getBot(botId); const token = decryptToken(bot);
    const chat = await telegram(token, 'getChat', { chat_id: userId });
    const state = store.store;
    const chats = state.chatsByBot[botId] ??= [];
    const index = chats.findIndex((item) => item.id === String(chat.id));
    const normalized = normalizeChat(chat, chats[index]);
    refreshChat(normalized, state.messagesByBot[botId]?.[normalized.id] || [], chat, bot);
    if (index >= 0) chats[index] = normalized;
    else chats.unshift(normalized);
    saveHistory(state, botId);
    return { state: publicState(), chatId: normalized.id };
  });
  ipcMain.handle('chat:info', (_event, botId, chatId, groupId) => chatInfo(botId, chatId, groupId));
  ipcMain.handle('chat:refresh', async (_event, botId, chatId) => {
    const bot = getBot(botId);
    const details = await telegram(decryptToken(bot), 'getChat', { chat_id: chatId });
    const state = store.store;
    const chat = getChat(state, botId, chatId);
    refreshChat(chat, state.messagesByBot[botId]?.[chatId] || [], details, bot);
    saveHistory(state, botId);
    return publicState();
  });

  ipcMain.handle('chat:typing', (_event, botId, chatId, replyId) => {
    const state = store.store;
    if (getChat(state, botId, chatId).type === 'channel') return false;
    const thread = replyId == null ? undefined : getMessage(state, botId, chatId, replyId).threadId;
    return telegram(decryptToken(getBot(botId)), 'sendChatAction', {
      chat_id: chatId, action: 'typing', message_thread_id: thread,
    }, { timeoutMs: 4000 });
  });

  ipcMain.handle('sticker:set', async (_event, botId, input) => {
    const name = String(input).trim().match(/^(?:(?:https?:\/\/)?t\.me\/addstickers\/)?([a-z0-9_]{1,64})\/?$/i)?.[1];
    if (!name) throw new Error('Укажите название набора или ссылку t.me/addstickers/...');
    const set = await telegram(decryptToken(getBot(botId)), 'getStickerSet', { name });
    if (set.sticker_type !== 'regular') throw new Error('Выберите набор обычных стикеров.');
    return { title: set.title, stickers: set.stickers.map((sticker) => extractMessageMedia({ sticker })) };
  });

  async function send(botId, method, payload, reply) {
    const bot = getBot(botId);
    const result = await telegram(decryptToken(bot), method, payload, { timeoutMs: payload instanceof FormData ? 60000 : API_TIMEOUT_MS });
    const state = store.store;
    getChat(state, botId, String(result.chat.id));
    saveMessage(state, bot, result, true, reply && {
      telegramId: reply.telegramId, senderName: reply.senderName, text: reply.text.slice(0, 200),
    });
    saveHistory(state, botId);
    return publicState();
  }

  ipcMain.handle('message:send', (_event, botId, chatId, rawText, replyId, photo, source, upload) => {
    const state = store.store;
    getChat(state, botId, chatId);
    const reply = replyId == null ? undefined : getMessage(state, botId, chatId, replyId);
    const sticker = source?.fileId && typeof source.fileId === 'string' && /^[a-z0-9_-]+$/i.test(source.fileId)
      ? { media: { type: 'sticker', fileId: source.fileId } }
      : source && getMessage(state, botId, source.chatId, source.telegramId);
    const { method, payload } = sendRequest(chatId, rawText, reply, photo, sticker, upload);
    return send(botId, method, payload, reply);
  });
  ipcMain.handle('message:edit', (_event, botId, chatId, messageId, rawText) => {
    const message = getMessage(store.store, botId, chatId, messageId);
    if (message.direction !== 'outgoing' || message.forwardedFrom || (message.media && !['photo', 'video', 'document'].includes(message.media.type))) {
      throw new Error('Можно изменять только свой текст или подпись к вложению.');
    }
    const text = messageText(rawText, !!message.media);
    return send(botId, message.media ? 'editMessageCaption' : 'editMessageText', {
      chat_id: chatId, message_id: messageId, [message.media ? 'caption' : 'text']: text,
    });
  });
  ipcMain.handle('message:forward', (_event, botId, chatId, messageId, destination) => {
    const state = store.store;
    getMessage(state, botId, chatId, messageId);
    getChat(state, botId, destination);
    return send(botId, 'forwardMessage', { chat_id: destination, from_chat_id: chatId, message_id: messageId });
  });
  ipcMain.handle('message:delete', async (_event, botId, chatId, messageId) => {
    getMessage(store.store, botId, chatId, messageId);
    await telegram(decryptToken(getBot(botId)), 'deleteMessage', { chat_id: chatId, message_id: messageId });
    const state = store.store;
    const chat = getChat(state, botId, chatId);
    removeMessage(chat, state.messagesByBot[botId][chatId], messageId);
    saveHistory(state, botId);
    return publicState();
  });
  ipcMain.handle('message:pin', async (_event, botId, chatId, messageId, pin) => {
    if (typeof pin !== 'boolean') throw new Error('Не указано действие.');
    const before = store.store;
    const current = getChat(before, botId, chatId).pinned;
    const message = !pin && current && current.telegramId === messageId
      ? current : getMessage(before, botId, chatId, messageId);
    const bot = getBot(botId);
    const token = decryptToken(bot);
    await telegram(token, pin ? 'pinChatMessage' : 'unpinChatMessage', {
      chat_id: chatId, message_id: messageId, ...(pin && { disable_notification: true }),
    });
    const details = !pin && await telegram(token, 'getChat', { chat_id: chatId }).catch(() => undefined);
    const state = store.store;
    const chat = getChat(state, botId, chatId);
    if (details) refreshChat(chat, state.messagesByBot[botId]?.[chatId] || [], details, bot);
    else if (pin) chat.pinned = { telegramId: messageId, senderName: message.senderName, text: message.text, media: message.media, caption: message.caption };
    else if (chat.pinned?.telegramId === messageId) delete chat.pinned;
    saveHistory(state, botId);
    return publicState();
  });
  ipcMain.handle('chat:read', (_event, botId, chatId) => {
    getBot(botId);
    const all = store.get('chatsByBot', {});
    const chats = (all[botId] || []).map((chat) => chat.id === String(chatId) ? { ...chat, unreadCount: 0 } : chat);
    store.set('chatsByBot', { ...all, [botId]: chats });
    return publicState();
  });
  ipcMain.handle('avatar:get', (_event, botId, fileId) => avatar(botId, fileId));
  ipcMain.handle('avatar:peer', async (_event, botId, peerId, large) => {
    if (!Number.isSafeInteger(peerId) || !peerId) return null;
    const token = decryptToken(getBot(botId));
    if (peerId > 0) {
      const image = await avatar(botId, await profilePhotoFileId(token, peerId, large));
      if (image) return image;
    }
    const chat = await telegram(token, 'getChat', { chat_id: peerId }).catch(() => null);
    const photo = chat?.photo;
    if (!photo) return null;
    return avatar(botId, large ? photo.big_file_id || photo.small_file_id : photo.small_file_id || photo.big_file_id);
  });
  ipcMain.handle('document:save', async (_event, botId, chatId, messageId) => {
    const { media, protected: protectedContent } = getMessage(store.store, botId, chatId, messageId);
    if (media?.type !== 'document' || protectedContent) throw new Error('Этот файл нельзя сохранить.');
    const defaultPath = path.basename(media.fileName || 'document').replace(/[\p{Cc}\p{Cf}<>:"|?*]+/gu, '_');
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, { defaultPath });
    if (canceled || !filePath) return false;
    const bytes = await downloadFile(decryptToken(getBot(botId)), media.fileId);
    await writeFile(filePath, bytes);
    return true;
  });
  ipcMain.handle('media:get', (_event, botId, fileId, mimeType) => telegramFileData(botId, fileId, mimeType));
}

export async function start() {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
  app.on('window-all-closed', () => { stopBackgroundPolling(); if (process.platform !== 'darwin') app.quit(); });

  registerHandlers();
  await createWindow();
  await disableAllWebhooks();
  startBackgroundPolling();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
}
