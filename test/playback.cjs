const { app, BrowserWindow } = require('electron');
const path = require('node:path');

const profile = process.env.BOTDESK_TEST_PROFILE;
if (!profile || !path.isAbsolute(profile)) {
  console.error('Для изолированной проверки запустите npm run test:electron');
  process.exit(1);
}
app.setPath('userData', profile);
app.setPath('sessionData', profile);
app.commandLine.appendSwitch('disable-background-networking');
app.disableHardwareAcceleration();

async function checkPlayback() {
  async function waitFor(check, error) {
    const deadline = performance.now() + 8000;
    do {
      const failure = document.querySelector('.toast, .media-state:has(button)');
      if (failure) throw new Error(failure.innerText);
      if (check()) return;
      await new Promise(resolve => setTimeout(resolve, 25));
    } while (performance.now() < deadline);
    throw new Error(error);
  }

  const selectors = ['.video-note video', '.attachment--voice audio', '.attachment--sticker video'];
  await waitFor(() => selectors.every(selector => document.querySelector(selector)?.readyState >= 1),
    'Не загрузились кружок, голосовое сообщение или видеостикер');
  const [note, voice, sticker] = selectors.map(selector => document.querySelector(selector));
  const button = note.closest('button');
  button.click();
  await waitFor(() => note.currentTime > 0.1 && !note.paused && note.videoWidth === 128, 'Кружок не запустился');
  button.click();
  if (!note.paused) throw new Error('Кружок не остановился');
  button.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
  await waitFor(() => !note.seeking && note.currentTime < 0.05, 'Не работает перемотка кружка');

  await voice.play();
  await waitFor(() => voice.currentTime > 0.1 && !voice.paused, 'Голосовое сообщение не запустилось');
  voice.pause();
  if (!voice.paused || !voice.controls) throw new Error('Не работают элементы управления голосовым сообщением');
  voice.currentTime = 1;
  await waitFor(() => !voice.seeking && Math.abs(voice.currentTime - 1) < 0.05, 'Не работает перемотка голосового сообщения');

  sticker.pause();
  sticker.closest('button').click();
  await waitFor(() => !sticker.paused && sticker.currentTime > 0.1 && sticker.videoWidth === 128, 'Видеостикер не воспроизводится');
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 1000, height: 900, enableLargerThanScreen: true,
    webPreferences: { preload: path.join(__dirname, 'playback-preload.cjs'), partition: 'playback-test', backgroundThrottling: false },
  });
  const page = win.webContents;
  page.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (_, callback) => callback({ cancel: true }));
  await win.loadFile(path.join(__dirname, '../dist/index.html'));
  await page.executeJavaScript(`(${checkPlayback})()`, true);
  console.log('Кружок, голосовое сообщение и видеостикер воспроизводятся');
  app.quit();
}).catch(error => {
  console.error(error);
  app.exit(1);
});

setTimeout(() => app.exit(2), 30000).unref();
