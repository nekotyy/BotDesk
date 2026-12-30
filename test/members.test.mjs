import test from 'node:test';
import assert from 'node:assert/strict';
import { knownMembers, trackMemberUpdate, trackMessageMembers } from '../electron/members.mjs';

const group = { type: 'supergroup', id: -10, title: 'Клуб' };
const user = { id: 8, first_name: 'Ольга', username: 'olga', is_bot: false, language_code: 'ru' };

test('Список объединяет авторов и администраторов по ID без подстановок по имени', () => {
  const history = [
    { direction: 'incoming', senderName: 'Без ID' },
    { direction: 'incoming', senderId: 7, senderName: 'Ольга' },
    { direction: 'incoming', senderId: 8, senderName: 'Прежнее имя' },
    { direction: 'incoming', senderId: -21, senderName: 'Канал' },
  ];
  const chat = { type: group.type };
  trackMessageMembers(chat, { from: user, new_chat_members: [{ id: 10, first_name: 'Иван' }] });
  trackMessageMembers(chat, { from: { id: 30, first_name: 'Скрытый автор' }, sender_chat: group });
  const members = knownMembers(chat, history, [
    { id: 8, name: 'Ольга', status: 'administrator' },
    { id: 9, name: 'Анна', status: 'creator' },
  ]);
  assert.deepEqual(members.map((member) => member.id), [9, 8, 10, 7]);
  assert.equal(members[1].username, 'olga');
  assert.equal(members[1].isBot, false);
  assert.equal('language_code' in members[1], false);
});

test('Статус участника меняется только у своего бота и группы, история не возвращает вышедших', () => {
  const bot = { id: 'one' };
  const state = { chatsByBot: { two: [] } };
  const history = [{ direction: 'incoming', senderId: 8, senderName: 'Ольга' }];
  const change = (status, extra) => trackMemberUpdate(state, bot, {
    chat_member: { chat: group, new_chat_member: { status, user, ...extra } },
  });
  change('administrator', { custom_title: 'Редактор' });
  const [chat] = state.chatsByBot.one;
  assert.equal(knownMembers(chat)[0].title, 'Редактор');
  assert.equal(knownMembers(chat, [], [])[0].status, 'member');
  chat.unreadCount = 4;
  for (const status of ['left', 'kicked', 'restricted']) {
    change(status, { is_member: false });
    trackMessageMembers(chat, { pinned_message: { from: user }, reply_to_message: { from: user } });
    assert.deepEqual(knownMembers(chat, history), []);
    change('restricted', { is_member: true });
    assert.equal(knownMembers(chat)[0].status, 'restricted');
    assert.equal(knownMembers(chat)[0].title, undefined);
  }
  trackMessageMembers(chat, { from: user, left_chat_member: user });
  assert.deepEqual(knownMembers(chat, history), []);
  trackMessageMembers(chat, { new_chat_members: [user] });
  assert.equal(knownMembers(chat)[0].id, user.id);
  assert.equal(chat.unreadCount, 4);
  assert.deepEqual(state.chatsByBot.two, []);
});

test('Бот и автор закрепа появляются в группе, личный чат и анонимный автор исключены', () => {
  const bot = { id: 'one' };
  const state = { chatsByBot: {} };
  const member = { status: 'member', user: { id: 12, first_name: 'Помощник', is_bot: true } };
  trackMemberUpdate(state, bot, { my_chat_member: { chat: { id: 15, type: 'private' }, new_chat_member: member } });
  trackMemberUpdate(state, bot, { my_chat_member: { chat: group, new_chat_member: member } });
  assert.equal(state.chatsByBot.one.length, 1);
  const [chat] = state.chatsByBot.one;
  trackMessageMembers(chat, {
    pinned_message: { from: user },
    reply_to_message: { from: { id: 5, first_name: 'Скрытый автор' }, sender_chat: group },
  });
  const members = knownMembers(chat);
  assert.deepEqual(members.map((item) => item.id), [8, 12]);
  assert.equal(members[1].isBot, true);
});
