import test from 'node:test';
import assert from 'node:assert/strict';
import { refreshChat, removeMessage, repairHistory, saveMessage, sendRequest } from '../electron/messages.mjs';

const bot = { id: 'bot', telegramId: 7, name: 'Поддержка' };
const chat = { type: 'supergroup', id: -10, title: 'Клуб' };
const message = {
  chat, message_id: 3, date: 100, from: { id: 8, first_name: 'Ольга', username: 'olga' },
  photo: [{ file_id: 'small' }, { file_id: 'large' }], caption: 'Фото',
  is_topic_message: true, message_thread_id: 2,
  reply_to_message: { message_id: 2, from: { id: 9, first_name: 'Иван' }, text: 'Как дела?' },
};

test('Группа сохраняет автора, исходное сообщение и фотографию с подписью', () => {
  const state = { chatsByBot: {}, messagesByBot: {} };
  saveMessage(state, bot, message);
  const [saved] = state.messagesByBot.bot[chat.id];
  assert.equal(saved.senderId, 8);
  assert.equal(saved.senderUsername, 'olga');
  assert.equal(saved.threadId, 2);
  assert.equal(saved.media.fileId, 'large');
  assert.equal(saved.caption, 'Фото');
  assert.deepEqual(saved.replyTo, { telegramId: 2, senderName: 'Иван', text: 'Как дела?' });
  assert.equal(state.chatsByBot.bot[0].unreadCount, 1);
});

test('Старая история и сообщения из кнопок упорядочены по дате, затем по ID', () => {
  const history = [
    { telegramId: 5, text: 'Сегодня', sentAt: '2026-12-30T12:00:00.000Z' },
    { telegramId: 8, text: '21 декабря', sentAt: '2026-12-21T11:00:00.000Z' },
    { telegramId: 6, text: 'Последнее', sentAt: '2026-12-30T12:00:00.000Z' },
  ];
  const group = { id: '-10', unreadCount: 2 };
  const state = { chatsByBot: { bot: [group] }, messagesByBot: { bot: { '-10': history } } };
  assert.ok(repairHistory(state));
  assert.deepEqual(history.map(m => m.telegramId), [8, 5, 6]);
  assert.equal(repairHistory(state), false);
  saveMessage(state, bot, { chat, from: { id: bot.telegramId, is_bot: true }, message_id: 25, date: 100, text: 'Старая кнопка' });
  assert.deepEqual(history.map(m => m.telegramId), [25, 8, 5, 6]);
  assert.equal(state.chatsByBot.bot[0].lastMessage, 'Последнее');
  assert.equal(state.chatsByBot.bot[0].unreadCount, 2);
});

test('Обновление группы получает обе версии фото и полный закреп без изменения истории', () => {
  const group = { id: '-10', telegramId: -10, unreadCount: 2, lastMessage: 'Последнее' };
  const history = [{ telegramId: 3, direction: 'incoming', senderName: 'Ольга' }];
  const pinned = { ...message, caption: 'А'.repeat(240) };
  refreshChat(group, history, { ...chat, photo: { small_file_id: 'small', big_file_id: 'big' }, pinned_message: pinned });
  assert.equal(group.avatarFileId, 'small');
  assert.equal(group.avatarBigFileId, 'big');
  assert.equal(group.pinned.text.length, 240);
  assert.equal(group.pinned.media.fileId, 'large');
  assert.equal(history[0].senderId, 8);
  assert.equal(group.unreadCount, 2);
  assert.equal(group.lastMessage, 'Последнее');
  refreshChat(group, history, chat);
  assert.equal(group.avatarFileId, undefined);
  assert.equal(group.avatarBigFileId, undefined);
  assert.equal(group.pinned, undefined);
});

test('Служебное событие показывает содержание закрепа и не становится самим закрепом', () => {
  const state = { chatsByBot: {}, messagesByBot: {} };
  saveMessage(state, bot, { chat, from: message.from, message_id: 5, date: 101, pinned_message: message });
  const [event] = state.messagesByBot.bot[chat.id];
  assert.equal(event.pinEvent.telegramId, 3);
  assert.equal(event.pinEvent.text, 'Фото');
  assert.equal(state.chatsByBot.bot[0].pinned.telegramId, 3);
  saveMessage(state, bot, { chat, message_id: 6, date: 102, pinned_message: { chat, date: 0, message_id: 2 } });
  assert.equal(state.chatsByBot.bot[0].pinned.text, 'Сообщение недоступно');
});

test('Ответ возвращает автора старому сообщению только по точному ID оригинала в той же группе', () => {
  const history = [1, 2].map(telegramId => ({ telegramId, direction: 'incoming', senderName: 'Иван' }));
  const state = { chatsByBot: {}, messagesByBot: { bot: { '-10': history } } };
  saveMessage(state, bot, message);
  assert.equal(history[0].senderId, undefined);
  assert.equal(history[1].senderId, 9);
  saveMessage(state, bot, { ...message, message_id: 4, reply_to_message: { ...message.reply_to_message, message_id: 1, chat: {id: -123} } });
  assert.equal(history[0].senderId, undefined);
});

test('Цитата, закреп и повторное событие уточняют источник старого автоответа', () => {
  const auto = { chat, from: { id: bot.telegramId, is_bot: true }, message_id: 1, date: 99, text: 'Привет' };
  for (const event of ['reply', 'pin', 'callback', 'edit']) {
    const history = [{ telegramId: 1, direction: 'incoming', senderName: 'Бот', text: auto.text }];
    const group = { id: '-10', telegramId: -10, unreadCount: 1 };
    const state = { chatsByBot: { bot: [group] }, messagesByBot: { bot: { '-10': history } } };
    if (event === 'reply') saveMessage(state, bot, { ...message, reply_to_message: auto });
    if (event === 'pin') refreshChat(group, history, { ...chat, pinned_message: auto }, bot);
    if (event === 'callback') saveMessage(state, bot, auto);
    if (event === 'edit') saveMessage(state, bot, { ...auto, edit_date: 100 });
    assert.equal(history[0].origin, 'bot', event);
    assert.equal(history[0].direction, 'outgoing', event);
    assert.equal(state.chatsByBot.bot[0].unreadCount, event === 'reply' ? 1 : 0, event);
  }
});

test('Правка, повтор обновления и удаление сохраняют порядок сообщений и счётчик', () => {
  const state = { chatsByBot: {}, messagesByBot: {} };
  saveMessage(state, bot, message);
  saveMessage(state, bot, message);
  saveMessage(state, bot, { chat, date: 101, message_id: 4, text: 'Принято' }, true);
  saveMessage(state, bot, { ...message, caption: 'Изменено', edit_date: 102 });
  const [group] = state.chatsByBot.bot;
  const history = state.messagesByBot.bot[chat.id];
  assert.equal(history.length, 2);
  assert.equal(group.unreadCount, 1);
  assert.equal(group.lastMessage, 'Принято');
  removeMessage(group, history, 4);
  assert.equal(group.lastMessage, 'Изменено');
  removeMessage(group, history, 3);
  assert.equal(group.lastMessage, undefined);
  assert.equal(group.unreadCount, 0);
});

test('Бот может ответить стикером из своей истории, кроме защищённого', () => {
  const sticker = { media: { type: 'sticker', fileId: 'sticker-file' } };
  const reply = { telegramId: 7, threadId: 2 };
  assert.deepEqual(sendRequest('-10', '', reply, undefined, sticker), {
    method: 'sendSticker',
    payload: { chat_id: '-10', sticker: 'sticker-file', reply_parameters: { message_id: 7 }, message_thread_id: 2 },
  });
  assert.throws(() => sendRequest('-10', '', reply, undefined, { ...sticker, protected: true }));
});

test('У сообщения от имени канала нет аватара фиктивного пользователя Telegram', () => {
  const state = { chatsByBot: {}, messagesByBot: {} };
  saveMessage(state, bot, { ...message, sender_chat: { id: -20, title: 'Новости' } });
  const [saved] = state.messagesByBot.bot[chat.id];
  assert.equal(saved.senderId, -20);
  assert.equal(saved.senderName, 'Новости');
});

test('Отправка из BotDesk отличается от сообщения самого бота, в том числе после правки', () => {
  const state = { chatsByBot: {}, messagesByBot: {} };
  const automatic = { chat, from: { id: bot.telegramId, is_bot: true }, message_id: 1, date: 99, text: 'Привет' };
  saveMessage(state, bot, automatic);
  saveMessage(state, bot, { ...automatic, message_id: 2 }, true);
  saveMessage(state, bot, { ...automatic, text: 'Правка', edit_date: 100 }, true);
  saveMessage(state, bot, { ...automatic, message_id: 2, edit_date: 100 });
  assert.deepEqual(state.messagesByBot.bot[chat.id].map(m => m.origin), ['bot', 'operator']);
  assert.equal(state.chatsByBot.bot[0].unreadCount, 0);
});

test('Ответ на ранее неизвестное сообщение бота восстанавливает его один раз', () => {
  const state = { chatsByBot: {}, messagesByBot: {} };
  const original = { chat, from: { id: bot.telegramId, is_bot: true }, message_id: 1, date: 99, text: 'Привет' };
  saveMessage(state, bot, { ...message, reply_to_message: original });
  saveMessage(state, bot, { ...message, message_id: 4, reply_to_message: original });
  const messages = state.messagesByBot.bot[chat.id];
  assert.equal(messages.length, 3);
  assert.equal(messages[0].origin, 'bot');
  assert.equal(state.chatsByBot.bot[0].unreadCount, 2);
});

test('Текст и загрузка фото отвечают на сообщение в его теме', () => {
  const reply = { telegramId: 3, threadId: 2 };
  const text = sendRequest('-10', 'Привет', reply);
  assert.equal(text.method, 'sendMessage');
  assert.deepEqual(text.payload.reply_parameters, { message_id: 3 });
  assert.equal(text.payload.message_thread_id, 2);
  const bytes = Uint8Array.of(255, 216, 255, 224);
  const photo = sendRequest('-10', '  ', reply, bytes);
  assert.equal(photo.method, 'sendPhoto');
  assert.equal(photo.payload.get('photo').type, 'image/jpeg');
  assert.equal(photo.payload.get('message_thread_id'), '2');
  assert.deepEqual(JSON.parse(photo.payload.get('reply_parameters')), { message_id: 3 });
  assert.throws(() => sendRequest('-10', ' ', reply));
  assert.throws(() => sendRequest('-10', 'x'.repeat(1025), reply, bytes));
  assert.throws(() => sendRequest('-10', '', reply, Uint8Array.of(1, 2)));
  assert.throws(() => sendRequest('-10', '', reply, 'file:///local'));
});
