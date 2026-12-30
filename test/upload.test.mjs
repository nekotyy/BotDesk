import test from 'node:test';
import assert from 'node:assert/strict';
import { uploadRequest } from '../electron/upload.mjs';

const fields = { chat_id: '-20', message_thread_id: 7, reply_parameters: { message_id: 56 } };

test('Бот отправляет документ без пути к файлу, с подписью и ответом в теме', async () => {
  const bytes = Uint8Array.of(0, 1, 255);
  const { method, payload } = uploadRequest(fields, 'Смета', {
    kind: 'document', bytes, name: 'C:\\Users\\test\\план\r\n".xlsx',
  });
  assert.equal(method, 'sendDocument');
  assert.equal(payload.get('chat_id'), '-20');
  assert.equal(payload.get('message_thread_id'), '7');
  assert.deepEqual(JSON.parse(payload.get('reply_parameters')), { message_id: 56 });
  assert.equal(payload.get('caption'), 'Смета');
  assert.equal(payload.get('disable_content_type_detection'), 'true');
  const file = payload.get('document');
  assert.equal(file.name, 'план_.xlsx');
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), bytes);
});

test('Загрузка фото и видео проверяет формат файла до запроса в Telegram', () => {
  const photo = uploadRequest(fields, '', { kind: 'photo', bytes: Uint8Array.of(255, 216, 255, 224) });
  assert.equal(photo.method, 'sendPhoto');
  assert.equal(photo.payload.get('photo').type, 'image/jpeg');
  const video = { kind: 'video', bytes: Buffer.from('\0\0\0\x18ftypisom'), name: 'Фильм.MP4' };
  const { method, payload } = uploadRequest(fields, 'Фильм', video);
  assert.equal(method, 'sendVideo');
  assert.equal(payload.get('video').type, 'video/mp4');
  assert.equal(payload.get('caption'), 'Фильм');
  assert.throws(() => uploadRequest(fields, '', { ...video, bytes: Buffer.from('\0\0\0\x18ftypavif') }), /MP4/);
  assert.throws(() => uploadRequest(fields, '', { ...video, kind: 'photo' }), /JPEG/);
  assert.throws(() => uploadRequest(fields, '', { kind: 'photo', bytes: new Uint8Array(10 * 1024 * 1024 + 1) }), /10 МБ/);
});

test('Для каждого вида стикера действует свой лимит, подпись запрещена', () => {
  for (const [ext, mime, header, kb] of [
    ['webp', 'image/webp', '524946460000000057454250', 512],
    ['tgs', 'application/x-tgsticker', '1f8b08', 64],
    ['webm', 'video/webm', '1a45dfa34282847765626d', 256],
  ]) {
    const bytes = new Uint8Array(kb * 1024 + 1);
    bytes.set(Buffer.from(header, 'hex'));
    const sticker = { kind: 'sticker', name: 'test.' + ext, bytes: bytes.subarray(0, -1) };
    const { method, payload } = uploadRequest(fields, '', sticker);
    assert.equal(method, 'sendSticker');
    assert.equal(payload.get('sticker').type, mime);
    assert.equal(payload.has('caption'), false);
    assert.throws(() => uploadRequest(fields, '', { ...sticker, bytes }), /КБ/);
    assert.throws(() => uploadRequest(fields, 'Текст', sticker), /подпис/);
    assert.throws(() => uploadRequest(fields, '', { ...sticker, bytes: Uint8Array.of(1) }), /стикер/);
  }
});

test('Недопустимые поля IPC не становятся вложением', () => {
  const file = { kind: 'document', bytes: Uint8Array.of(1), name: 'report.pdf' };
  for (const changes of [
    { kind: 'constructor' }, { kind: ['document'] }, { name: null }, { name: '..' },
    { bytes: 'file:///path' }, { bytes: new Uint8Array() }, { bytes: new Uint8Array(50 * 1024 * 1024 + 1) },
  ]) assert.throws(() => uploadRequest(fields, '', { ...file, ...changes }));
});
