const { app, BrowserWindow, nativeTheme } = require('electron');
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

async function checkInterface(width, height, theme) {
  async function waitFor(check, error) {
    const deadline = performance.now() + 4000;
    do {
      const item = check();
      if (item) return item;
      await new Promise(resolve => setTimeout(resolve, 16));
    } while (performance.now() < deadline);
    throw new Error(error);
  }

  function visible(selector, text = '') {
    return waitFor(() => [...document.querySelectorAll(selector)].find(el => el.checkVisibility() && (!text || el.innerText.includes(text))),
      `Элемент не найден: ${selector} ${text}`);
  }

  function checkBottom(stage) {
    const list = document.querySelector('.messages');
    if (list.scrollHeight <= list.clientHeight) throw new Error('Для проверки прокрутки нужна длинная история');
    return waitFor(() => {
      const view = list.getBoundingClientRect();
      const last = [...list.querySelectorAll('article')].at(-1).getBoundingClientRect();
      return last.height > 0 && last.top >= view.top && last.bottom <= view.bottom + 1;
    }, `Последнее сообщение видно не полностью: ${stage}`);
  }

  function checkLayout() {
    if (innerWidth !== width || innerHeight !== height || !matchMedia(`(prefers-color-scheme: ${theme})`).matches) {
      throw new Error(`Неверный размер окна или тема: ${innerWidth}x${innerHeight}, ${theme}`);
    }
    for (const el of document.querySelectorAll('html, .workspace, .messages, .profile, .composer')) {
      if (el.scrollWidth > el.clientWidth + 1) throw new Error(`Горизонтальная прокрутка: ${el.className || el.tagName}`);
    }
  }

  async function photo(selector, width) {
    const img = await visible(selector);
    await img.decode();
    if (img.naturalWidth !== width) throw new Error(`Неверное фото: ${selector}, ${img.naturalWidth}px`);
    return img;
  }

  await visible('#message-23.outgoing .origin', 'Вы');
  await visible('#message-24.outgoing .origin', 'Бот');
  await visible('.pinned', 'Правила группы');
  const days = [...document.querySelectorAll('.day')].map(el => el.innerText);
  if (days.join(' ') !== 'Вчера Сегодня') throw new Error('Неверные разделители дат ' + days.join(' '));
  await checkBottom('появление закрепа');
  await photo('.thread-header .chat-avatar img', 32);
  await photo('#message-22 .author img', 48);
  checkLayout();
  (await visible('.thread-header .chat-avatar')).click();
  const original = await photo('dialog[open] img', 256);
  const size = original.clientWidth;
  (await visible('[aria-label="Приблизить"]')).click();
  await visible('[aria-label="Сбросить масштаб"]', '125%');
  if (original.clientWidth <= size) throw new Error('Фото не увеличилось');
  (await visible('[aria-label="Закрыть фото"]')).click();

  (await visible('.chat-title', 'Группа')).click();
  const member = await visible('.roster li button', 'Ольга');
  checkLayout();
  member.click();
  await visible('.profile__identity', 'Администратор');
  (await visible('[aria-label="Назад к группе"]')).click();
  await visible('.roster li button', 'Ольга');
  (await visible('[aria-label="Закрыть профиль"]')).click();
  (await visible('.pinned', 'Правила группы')).click();
  const pin = await visible('dialog[open]', 'Правила группы');
  pin.querySelector('[aria-label="Закрыть"]').click();

  (await visible('#message-22 .message-trigger')).click();
  (await visible('[role="menuitem"]', 'Ответить')).click();
  await visible('.composer__context', 'Какой график?');
  await checkBottom('открытие ответа');
  const field = await visible('.composer textarea');
  function type(value) {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, value);
    field.dispatchEvent(new InputEvent('input', { bubbles: true }));
  }
  type(' ');
  type('');
  if (window.typingCalls().length) throw new Error('Пустой текст вызвал статус набора');
  for (const text of ['Д', 'Да', 'Да!', '']) type(text);
  const calls = window.typingCalls();
  if (calls.length !== 1 || calls[0].botId !== 'test' || calls[0].chatId !== '-10' || calls[0].replyTo !== 22) {
    throw new Error('Быстрый набор должен вызвать один статус в выбранной ветке');
  }

  (await visible('[aria-label="Стикеры"]')).click();
  (await visible('.sticker-search input')).value = 'TestPack';
  (await visible('.sticker-search button', 'Открыть')).click();
  await photo('.sticker-picker img', 128);
  (await visible('.sticker-picker button:enabled')).click();
  await visible('.outgoing .quote', 'Какой график?');
  await photo('.outgoing .attachment--sticker img', 128);
  await checkBottom('отправка стикера');

  (await visible('button[aria-label="Прикрепить"]')).click();
  const picker = document.querySelector('.composer input[type=file]');
  picker.addEventListener('click', event => {
    event.preventDefault();
    const transfer = new DataTransfer();
    transfer.items.add(new File(['test'], 'график.txt', { type: 'text/plain' }));
    picker.files = transfer.files;
    picker.dispatchEvent(new Event('change', { bubbles: true }));
  }, { once: true });
  (await visible('#attachment-picker button', 'Файл')).click();
  await visible('.composer__context', 'график.txt');
  (await visible('button[aria-label="Отправить файл"]')).click();
  (await visible('button[aria-label="Скачать график.txt"]')).click();
  await visible('.message-file [role="status"]', 'Сохранено');
  await checkBottom('отправка документа');
  checkLayout();
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, frame: false, enableLargerThanScreen: true,
    webPreferences: { preload: path.join(__dirname, 'interface-preload.cjs'), partition: 'ui-test', backgroundThrottling: false },
  });
  const page = win.webContents;
  page.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (_, callback) => callback({ cancel: true }));
  for (const [width, height, theme] of [[900, 620, 'dark'], [1360, 850, 'light']]) {
    nativeTheme.themeSource = theme;
    win.setContentSize(width, height);
    await win.loadFile(path.join(__dirname, '../dist/index.html'));
    await page.executeJavaScript(`(${checkInterface})(${width}, ${height}, "${theme}")`);
    console.log(`Интерфейс ${width}x${height}, ${theme}: проверка прошла`);
  }
  app.quit();
}).catch(error => {
  console.error(error);
  app.exit(1);
});

setTimeout(() => app.exit(2), 30000).unref();
