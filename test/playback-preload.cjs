const { contextBridge } = require('electron');

const sentAt = new Date().toISOString();
const bot = { id: 'test', telegramId: 7, name: 'Бот', status: 'online', createdAt: sentAt };
const chat = { id: '10', telegramId: 10, title: 'Проверка', type: 'private', unreadCount: 0 };
const messages = ['video_note', 'voice', 'sticker'].map((type, i) => ({
  id: String(i + 1), telegramId: i + 1, chatId: chat.id, direction: 'incoming', status: 'sent',
  senderId: 10, senderName: chat.title, text: '', sentAt,
  media: { type, fileId: type, width: 128, height: 128, duration: 2, isVideo: type === 'sticker' },
}));
const state = {
  bots: [bot], selectedBotId: bot.id, chatsByBot: { test: [chat] },
  messagesByBot: { test: { [chat.id]: messages } },
};

function media(kind, mimeType, bytes) {
  return { kind, mimeType, dataUrl: `data:${mimeType};base64,${Buffer.from(bytes).toString('base64')}` };
}

function silence() {
  // Две секунды тишины PCM 8 бит, 8 кГц, один канал.
  const wav = Buffer.alloc(16044, 128);
  wav.write('RIFF');
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.set([16, 0, 0, 0, 1, 0, 1, 0, 64, 31, 0, 0, 64, 31, 0, 0, 1, 0, 8, 0], 16);
  wav.write('data', 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  return media('audio', 'audio/wav', wav);
}

async function videos() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  // Скрытое окно не гарантирует отрисовку кадров для canvas.captureStream().
  const track = new MediaStreamTrackGenerator({ kind: 'video' });
  const writer = track.writable.getWriter();
  const stream = new MediaStream([track]);
  const recorders = ['video/mp4;codecs=avc1.42E01E', 'video/webm;codecs=vp8'].map(mimeType =>
    new MediaRecorder(stream, { mimeType }));
  const files = Promise.all(recorders.map(recorder => new Promise((resolve, reject) => {
    recorder.ondataavailable = ({ data }) => data.arrayBuffer().then(bytes =>
      resolve(media('video', data.type.split(';')[0], bytes)), reject);
    recorder.onerror = event => reject(event.error);
    recorder.start();
  })));
  for (let i = 0; i < 20; i++) {
    ctx.fillStyle = i % 2 ? 'blue' : 'black';
    ctx.fillRect(0, 0, 128, 128);
    await writer.write(new VideoFrame(canvas, { timestamp: i * 100000, duration: 100000 }));
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  for (const recorder of recorders) recorder.stop();
  track.stop();
  const [video_note, sticker] = await files;
  return { video_note, sticker, voice: silence() };
}

let samples;
contextBridge.exposeInMainWorld('tgManager', {
  getState: async () => { samples = await videos(); return state; },
  refreshChat: async () => state,
  onStateChanged: () => () => {},
  onSyncError: () => () => {},
  getPeerAvatar: async () => null,
  getMedia: async (_, id) => samples[id],
});
