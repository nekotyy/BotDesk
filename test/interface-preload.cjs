const { contextBridge } = require('electron');

const sentAt = new Date().toISOString();
const yesterday = new Date(sentAt);
yesterday.setDate(yesterday.getDate() - 1);
const bot = { id: 'test', telegramId: 7, name: 'Поддержка', username: 'test_bot', status: 'online', createdAt: sentAt };
const chat = { id: '-10', telegramId: -10, title: 'Группа', type: 'supergroup', unreadCount: 0 };
const member = { id: 11, name: 'Ольга', status: 'administrator' };
const fallbackMember = { id: 12, name: 'Иван', status: 'member' };
const sticker = { type: 'sticker', fileId: 'sticker', setName: 'TestPack', width: 128, height: 128 };
const messages = [
  ...Array.from({ length: 20 }, (_, i) => ({
    direction: 'outgoing', senderId: 7, senderName: bot.name, origin: 'bot', text: `Уведомление ${i + 1}`,
  })),
  { direction: 'incoming', senderId: 11, senderName: member.name, text: 'Какой график?' },
  { direction: 'outgoing', senderId: 7, senderName: bot.name, origin: 'operator', text: 'Сейчас проверю.' },
  { direction: 'outgoing', senderId: 7, senderName: bot.name, origin: 'bot', text: 'С девяти до шести.' },
].map((item, i) => ({ ...item, id: String(i + 2), telegramId: i + 2, chatId: chat.id,
  sentAt: i < 10 ? yesterday.toISOString() : sentAt, status: 'sent' }));

const state = {
  bots: [bot], selectedBotId: bot.id, chatsByBot: { test: [chat] },
  messagesByBot: { test: { [chat.id]: messages } },
};

function photo(size) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="100%" height="100%" fill="blue"/></svg>`;
  return 'data:image/svg+xml,' + encodeURIComponent(svg);
}

function sent(media, replyTo) {
  const telegramId = messages.at(-1).telegramId + 1;
  messages.push({
    id: String(telegramId), telegramId, chatId: chat.id, direction: 'outgoing', origin: 'operator',
    senderId: bot.telegramId, senderName: bot.name, text: '', sentAt, status: 'sent', media, replyTo,
  });
  return state;
}

const typing = [];
let avatarFailed = false;
contextBridge.exposeInMainWorld('typingCalls', () => typing);
contextBridge.exposeInMainWorld('avatarFailed', () => avatarFailed);
contextBridge.exposeInMainWorld('tgManager', {
  getState: async () => state,
  onStateChanged: () => () => {},
  onSyncError: () => () => {},
  sendTyping: async (botId, chatId, replyTo) => { typing.push({ botId, chatId, replyTo }); },
  refreshChat: async () => {
    chat.avatarFileId = 'small';
    chat.avatarBigFileId = 'large';
    chat.pinned = { telegramId: 1, senderName: member.name, text: 'Правила группы' };
    return state;
  },
  getAvatar: async (_, file) => photo(file === 'large' ? 256 : 32),
  getPeerAvatar: async (_, id, large) => {
    if (id === member.id) return photo(large ? 320 : 48);
    if (id !== fallbackMember.id) return null;
    if (large) {
      avatarFailed = true;
      throw new Error('Временно недоступно');
    }
    return photo(52);
  },
  getStickerSet: async (_, name) => {
    if (name !== sticker.setName) throw new Error('Неверный набор');
    return { title: 'Тестовый набор', stickers: [sticker] };
  },
  getMedia: async (_, id) => id === sticker.fileId
    ? { kind: 'image', dataUrl: photo(128), mimeType: 'image/svg+xml' } : null,
  sendSticker: async (_, id, source, replyTo) => {
    if (id !== chat.id || source.fileId !== sticker.fileId || replyTo !== 22) throw new Error('Неверный ответ стикером');
    return sent(sticker, messages.find(item => item.telegramId === replyTo));
  },
  sendMessage: async (_, id, text, replyTo, photo, upload) => {
    if (id !== chat.id || replyTo || photo || upload.kind !== 'document' || new TextDecoder().decode(upload.bytes) !== 'test') {
      throw new Error('Неверное вложение');
    }
    return sent({ type: 'document', fileId: 'file', fileName: upload.name, fileSize: upload.bytes.byteLength });
  },
  saveDocument: async (_, id, messageId) => id === chat.id && messageId === 26,
  getChatInfo: async (_, id, groupId) => {
    if (id === chat.id) return { ...chat, members: [member, fallbackMember], memberCount: 12 };
    if (id !== String(member.id) || groupId !== chat.id) throw new Error('Неверный ID участника или группы');
    return { id, telegramId: member.id, type: 'private', title: member.name, member, unreadCount: 0 };
  },
});
