import { win32 as path } from 'node:path';

const methods = { document: 'sendDocument', video: 'sendVideo', photo: 'sendPhoto', sticker: 'sendSticker' };

function fileName(value) {
  if (typeof value !== 'string') throw new Error('Не указано имя файла.');
  const name = path.basename(value).replace(/[\p{Cc}\p{Cf}<>:"|?*]+/gu, '_').trim().replace(/[. ]+$/, '');
  if (!name || name.length > 255) throw new Error('Задайте имя файла длиной до 255 символов.');
  return name;
}

export function uploadRequest(fields, text, attachment) {
  const { kind, bytes } = attachment ?? {};
  if (typeof kind !== 'string' || !Object.hasOwn(methods, kind)) throw new Error('Неизвестный тип вложения.');
  if (!(bytes instanceof Uint8Array) || !bytes.byteLength) throw new Error('Выберите непустой файл.');
  if (bytes.byteLength > 50 * 1024 * 1024) throw new Error('Выберите файл размером до 50 МБ.');
  let name = kind === 'photo' ? '' : fileName(attachment.name);
  let type = 'application/octet-stream';
  const header = Buffer.from(bytes.subarray(0, 12));
  const hex = header.toString('hex');
  const webp = /^52494646.{8}57454250$/.test(hex);
  if (kind === 'photo') {
    if (bytes.length > 10 * 1024 * 1024) throw new Error('Выберите фото размером до 10 МБ.');
    let format;
    if (hex.startsWith('ffd8ff')) format = 'jpeg';
    else if (hex.startsWith('89504e470d0a1a0a')) format = 'png';
    else if (webp) format = 'webp';
    else throw new Error('Выберите изображение JPEG, PNG или WebP.');
    name = `photo.${format}`;
    type = `image/${format}`;
  } else if (kind === 'video') {
    if (!/\.mp4$/i.test(name) || !/^ftyp(isom|iso[2-9]|mp4[12]|M4V |avc1|dash|MSNV)$/.test(header.toString('latin1', 4))) {
      throw new Error('Выберите видео MP4 или отправьте его как файл.');
    }
    type = 'video/mp4';
  } else if (kind === 'sticker') {
    if (text) throw new Error('Стикер отправляется без подписи.');
    const ext = path.extname(name).toLowerCase();
    let limit;
    if (ext === '.webp' && webp) {
      type = 'image/webp';
      limit = 512;
    } else if (ext === '.tgs' && hex.startsWith('1f8b08')) {
      type = 'application/x-tgsticker';
      limit = 64;
    } else if (ext === '.webm' && hex.startsWith('1a45dfa3') && Buffer.from(bytes.subarray(0, 128)).includes('webm')) {
      type = 'video/webm';
      limit = 256;
    } else throw new Error('Выберите стикер WebP, TGS или WebM.');
    if (bytes.length > limit * 1024) throw new Error(`Выберите стикер размером до ${limit} КБ.`);
  }
  const payload = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    payload.set(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
  }
  if (kind === 'document') payload.set('disable_content_type_detection', 'true');
  if (text) payload.set('caption', text);
  payload.set(kind, new Blob([bytes], { type }), name);
  return { method: methods[kind], payload };
}
