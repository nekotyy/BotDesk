const assert = require('node:assert/strict');
const { existsSync, readFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { gzipSync } = require('node:zlib');
const { app, BrowserWindow, dialog, nativeImage } = require('electron');

const profile = process.env.BOTDESK_TEST_PROFILE;
if (!profile || !path.isAbsolute(profile)) {
  console.error('Для изолированной проверки запустите npm run test:electron');
  process.exit(1);
}
app.setPath('userData', profile);
app.setPath('sessionData', profile);
app.commandLine.appendSwitch('disable-background-networking');
app.disableHardwareAcceleration();

const bot = { id: 'test', name: 'Тест', telegramId: 7, token: 'fixture', avatarFileId: 'bot' };
const from = { id: 7, first_name: 'Тест', is_bot: true };
const user = { id: 8, first_name: 'Иван', username: 'ivan' };
const chat = { id: -10, type: 'supergroup', title: 'Клуб', is_forum: true };
const peer = { id: 9, type: 'private', first_name: 'Ольга' };
const incoming = { message_id: 1, chat, date: 100, from: user, text: 'Вопрос', is_topic_message: true, message_thread_id: 33 };
const automatic = { message_id: 2, chat, date: 101, from, text: 'Автоответ' };
const sticker = { file_id: 'pack-file', set_name: 'TestPack', is_video: true };
const updates = [
  { update_id: 11, message: incoming },
  { update_id: 12, callback_query: { from: user, message: automatic } },
  { update_id: 13, message: { chat, date: 102, from: user, message_id: 3, sticker: { file_id: 'saved' } } },
];
const photo = { file_id: 'photo' };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const groupPhoto = { small_file_id: 'small', big_file_id: 'large' };
const avatarSizes = { small: 160, large: 640, 'user-small': 80, 'user-large': 320 };
let pinned = incoming;
let denyDelete = true;
let lastId = 3;
let stickerDownloads = 0;
const documentBytes = Buffer.from([0, 127, 128, 255]);
let documentDownloads = 0;

async function telegram(url, options) {
  const file = 'https://api.telegram.org/file/botfixture/';
  if (url === file + 'doc') {
    documentDownloads++;
    return new Response(documentBytes);
  }
  if (url === file + 'animated') {
    stickerDownloads++;
    return new Response(gzipSync('{"layers":[]}'));
  }
  if (url === file + 'broken') return new Response('Invalid image');
  if (url.startsWith(file)) {
    const size = avatarSizes[url.slice(file.length)];
    return new Response(size ? nativeImage.createFromBuffer(png).resize({ width: size, height: size }).toJPEG(90) : png);
  }
  assert.ok(url.startsWith('https://api.telegram.org/botfixture/'));
  const method = url.split('/').at(-1);
  const ok = result => Response.json({ ok: true, result });
  const sent = fields => ok({ chat, from, date: 110, message_id: ++lastId, ...fields });
  if (method === 'sendPhoto' || method === 'sendDocument') {
    const body = await new Request(url, options).formData();
    assert.equal(body.get('chat_id'), '-10');
    assert.equal(body.get('message_thread_id'), '33');
    assert.deepEqual(JSON.parse(body.get('reply_parameters')), { message_id: 1 });
    const caption = body.get('caption');
    if (method === 'sendPhoto') {
      assert.equal(body.get('photo').type, 'image/png');
      assert.deepEqual(Buffer.from(await body.get('photo').arrayBuffer()), png);
      return sent({ caption, photo: [photo] });
    }
    const document = body.get('document');
    assert.deepEqual(Buffer.from(await document.arrayBuffer()), documentBytes);
    return sent({ caption, document: { file_id: 'doc', file_name: document.name } });
  }
  const p = JSON.parse(options.body);
  switch (method) {
    case 'getUpdates':
      if (p.offset === 115 && updates.length) {
        updates.length = 0;
        throw new Error('Сбой второй страницы');
      }
      return ok(updates.filter(update => update.update_id >= p.offset));
    case 'getChat': return ok(+p.chat_id === chat.id ? { ...chat, photo: groupPhoto, pinned_message: pinned }
      : { ...peer, id: +p.chat_id, photo: groupPhoto });
    case 'getChatMemberCount': return ok(11);
    case 'getChatMember': return ok({ user: from, status: 'administrator', can_delete_messages: true });
    case 'getChatAdministrators': return ok([{ user, status: 'creator' }]);
    case 'getUserProfilePhotos':
      if (p.user_id === peer.id) return ok({ photos: [[{ file_id: 'broken', width: 640, height: 640 }]] });
      if (p.user_id === 10) return ok({ photos: [[{ file_id: 'expired', width: 640, height: 640 }]] });
      return ok({ photos: [[{ file_id: 'user-large', width: 320, height: 320 }, { file_id: 'user-small', width: 80, height: 80 }]] });
    case 'getFile':
      if (p.file_id === 'expired') throw new Error('Недоступный файл ' + profile);
      return ok({ file_path: p.file_id });
    case 'getStickerSet':
      assert.equal(p.name, 'TestPack');
      return ok({ title: 'Набор', sticker_type: 'regular', stickers: [sticker] });
    case 'sendChatAction':
      assert.deepEqual(p, { chat_id: '-10', message_thread_id: 33, action: 'typing' });
      return ok(true);
    case 'sendSticker': return sent({ sticker: { file_id: p.sticker } });
    case 'sendMessage':
      assert.deepEqual(p.reply_parameters, { message_id: 1 });
      assert.equal(p.message_thread_id, 33);
      return sent({ text: p.text });
    case 'editMessageText': return ok({ chat, from, date: 110, message_id: p.message_id, text: p.text, edit_date: 112 });
    case 'editMessageCaption': return ok({ chat, from, message_id: p.message_id, date: 110, photo: [photo], caption: p.caption, edit_date: 113 });
    case 'pinChatMessage': case 'unpinChatMessage':
      assert.equal(p.message_id, pinned?.message_id || 5);
      if (method === 'unpinChatMessage') pinned = undefined;
      return ok(true);
    case 'forwardMessage':
      assert.equal(+p.from_chat_id, chat.id);
      assert.equal(+p.chat_id, peer.id);
      assert.equal(p.message_id, incoming.message_id);
      return sent({ chat: peer, text: incoming.text, forward_origin: { sender_user: user } });
    case 'deleteMessage':
      assert.equal(p.message_id, 5);
      if (denyDelete) return Response.json({ ok: false, description: "Bad Request: message can't be deleted" }, { status: 400 });
      return ok(true);
    default: throw new Error('Неожиданный метод Telegram ' + method);
  }
}

async function run() {
  globalThis.fetch = telegram;
  writeFileSync(path.join(profile, 'botdesk-state.json'), JSON.stringify({ bots: [bot], selectedBotId: bot.id }), { flag: 'wx' });
  await app.whenReady();
  const filePath = path.join(profile, 'saved.bin');
  const dialogs = [];
  dialog.showSaveDialog = async (...args) => {
    dialogs.push(args.at(-1).defaultPath);
    return { canceled: dialogs.length === 1, filePath };
  };
  const { registerHandlers } = await import('../electron/backend.mjs');
  registerHandlers();
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '../electron/preload.cjs'),
      sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'test',
    },
  });
  win.webContents.session.webRequest.onBeforeRequest(({ url }, done) => done({ cancel: !/^(file|data|blob):/.test(url) }));
  await win.loadFile(path.join(__dirname, '../dist/index.html'));
  const execute = (fn, ...args) => win.webContents.executeJavaScript(`(${fn})(...${JSON.stringify(args)})`);
  const call = (method, ...args) => execute((key, params) => window.tgManager[key](...params), method, [bot.id, ...args]);
  const history = state => state.messagesByBot.test['-10'];
  const group = state => state.chatsByBot.test.find(item => item.id === '-10');
  const initial = await call('syncBot');
  assert.ok(!JSON.stringify(initial).includes('fixture'));
  assert.equal(history(initial)[1].origin, 'bot');
  assert.equal(group(initial).unreadCount, 2);
  assert.equal(group(await call('markRead', '-10')).unreadCount, 0);
  assert.equal(history(await call('syncBot')).length, 3);

  const info = await call('getChatInfo', '-10');
  assert.equal(info.memberCount, 11);
  assert.equal(info.canDeleteMessages, true);
  assert.equal(info.canPinMessages, false);
  assert.equal(info.members[0].name, 'Иван');
  assert.equal(info.administrators[0].status, 'creator');
  assert.equal(info.avatarBigFileId, 'large');
  assert.equal(group(await call('refreshChat', '-10')).pinned.text, 'Вопрос');
  pinned = { ...incoming, message_id: 999, text: 'Вне локальной истории' };
  assert.equal(group(await call('refreshChat', '-10')).pinned.telegramId, 999);
  assert.equal(group(await call('pinMessage', '-10', 999, false)).pinned, undefined);
  assert.equal(pinned, undefined);
  assert.equal(group(await call('refreshChat', '-10')).pinned, undefined);
  for (const [id, large, file] of [[-10, false, 'small'], [-10, true, 'large'], [8, false, 'user-small'], [8, true, 'user-large']]) {
    const image = await call('getPeerAvatar', id, large);
    assert.equal(nativeImage.createFromDataURL(image).getSize().width, avatarSizes[file]);
    assert.equal(await call('getAvatar', file), image);
  }
  const cachedAvatar = path.join(profile, 'media', 'test-large.jpg');
  const validAvatar = readFileSync(cachedAvatar);
  writeFileSync(cachedAvatar, 'Invalid image');
  assert.equal(await call('getAvatar', 'large'), 'data:image/jpeg;base64,' + validAvatar.toString('base64'));
  assert.deepEqual(readFileSync(cachedAvatar), validAvatar);
  assert.equal(await call('getAvatar', 'expired'), null);
  for (const id of [peer.id, 10]) {
    assert.equal(await call('getPeerAvatar', id, true), await call('getAvatar', 'large'));
  }
  assert.equal(existsSync(path.join(profile, 'media', 'test-broken.jpg')), false);
  const animation = await call('getMedia', 'animated', 'application/x-tgsticker');
  assert.equal(animation.kind, 'lottie');
  assert.deepEqual(animation.json, { layers: [] });
  assert.deepEqual(await call('getMedia', 'animated', 'application/x-tgsticker'), animation);
  assert.equal(stickerDownloads, 1);

  assert.equal(await call('sendTyping', '-10', 1), true);
  assert.deepEqual(history(await execute(() => window.tgManager.getState())), history(initial));
  const text = history(await call('sendMessage', '-10', 'Ответ', 1)).at(-1);
  assert.equal(text.origin, 'operator');
  assert.equal(text.replyTo.senderName, 'Иван');
  const edited = history(await call('editMessage', '-10', text.telegramId, 'Правка')).at(-1);
  assert.equal(edited.text, 'Правка');
  assert.equal(edited.origin, 'operator');
  assert.equal(edited.replyTo.telegramId, 1);
  const photoState = await execute(bytes => window.tgManager.sendMessage('test', '-10', 'Фото', 1, new Uint8Array(bytes)), [...png]);
  const image = history(photoState).at(-1);
  assert.equal(image.media.type, 'photo');
  assert.equal(image.caption, 'Фото');
  const revised = await call('editMessage', '-10', image.telegramId, 'Подпись');
  assert.equal(history(revised).at(-1).caption, 'Подпись');
  assert.equal(group(await call('pinMessage', '-10', image.telegramId, true)).pinned.media.type, 'photo');
  assert.equal(group(await call('pinMessage', '-10', image.telegramId, false)).pinned, undefined);
  console.log('Проверяем ожидаемый отказ Telegram при удалении сообщения');
  await assert.rejects(call('deleteMessage', '-10', image.telegramId), /Telegram не разрешил удалить/);
  assert.deepEqual(history(await execute(() => window.tgManager.getState())), history(revised));
  denyDelete = false;
  const deleted = await call('deleteMessage', '-10', image.telegramId);
  assert.equal(history(deleted).length, 4);
  assert.equal(group(deleted).lastMessage, 'Правка');

  const doc = await execute(bytes => window.tgManager.sendMessage('test', '-10', 'Файл', 1, undefined, {
    kind: 'document', bytes: new Uint8Array(bytes), name: 'Отчёт.bin',
  }), [...documentBytes]);
  const file = history(doc).at(-1);
  assert.equal(file.media.fileName, 'Отчёт.bin');
  assert.equal(await call('saveDocument', '-10', file.telegramId), false);
  assert.equal(existsSync(filePath), false);
  assert.equal(documentDownloads, 0);
  assert.equal(await call('saveDocument', '-10', file.telegramId), true);
  assert.deepEqual(readFileSync(filePath), documentBytes);
  const protectedId = ++lastId;
  updates.push({ update_id: 14, message: {
    chat, from: user, message_id: protectedId, date: 110, has_protected_content: true,
    document: { file_id: 'doc', file_name: 'Защищённый.bin' },
  } });
  await call('syncBot');
  console.log('Проверяем запрет сохранения защищённого документа');
  await assert.rejects(call('saveDocument', '-10', protectedId), /нельзя сохранить/);
  assert.deepEqual(dialogs, ['Отчёт.bin', 'Отчёт.bin']);
  assert.equal(documentDownloads, 1);
  const pack = await call('getStickerSet', 'https://t.me/addstickers/TestPack');
  assert.equal(pack.stickers[0].mimeType, 'video/webm');
  const sent = await call('sendSticker', '-10', { fileId: pack.stickers[0].fileId });
  assert.equal(history(sent).at(-1).media.fileId, 'pack-file');
  const repeated = await call('sendSticker', '-10', { chatId: '-10', telegramId: 3 });
  assert.equal(history(repeated).at(-1).media.fileId, 'saved');
  await call('findChat', '9');
  const forwarded = await call('forwardMessage', '-10', 1, '9');
  assert.equal(forwarded.messagesByBot.test['9'][0].forwardedFrom, 'Иван');
  for (let i = 0; i < 100; i++) {
    updates.push({ update_id: 15 + i, message: { ...incoming, message_id: ++lastId, date: 120 + i } });
  }
  console.log('Проверяем сохранение первой страницы при обрыве связи на второй');
  await assert.rejects(call('syncBot'), /Сбой второй страницы/);
  const recovered = history(await call('syncBot'));
  assert.equal(recovered.length, history(forwarded).length + 100);
  assert.equal(recovered.at(-1).telegramId, lastId);
  console.log('Проверки Electron IPC пройдены');
}

setTimeout(() => app.exit(2), 30000).unref();
run().then(() => app.exit(0), error => {
  console.error(error);
  app.exit(1);
});
