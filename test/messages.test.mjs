import test from 'node:test';
import assert from 'node:assert/strict';
import { removeMessage, saveMessage, sendRequest } from '../electron/messages.mjs';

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
