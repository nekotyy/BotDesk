const { app, BrowserWindow, nativeTheme } = require('electron');
const path = require('node:path');
const { version } = require('../package.json');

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
    for (const el of document.querySelectorAll('html, .workspace, .chat-row, .thread-header, .messages, .profile, .profile__body, .roster li, .composer')) {
      if (el.scrollWidth > el.clientWidth + 1) throw new Error(`Горизонтальная прокрутка: ${el.className || el.tagName}`);
    }
  }

  async function photo(selector, width) {
    const img = await waitFor(() => {
      const el = document.querySelector(selector);
      return el?.checkVisibility() && el.naturalWidth === width && el;
    }, `Не загрузилось фото ${selector} шириной ${width}px`);
    await img.decode();
    return img;
  }

  async function openAvatar(selector, thumb, diameter, large) {
    const button = await visible(selector);
    button.scrollIntoView({ block: 'nearest' });
    const img = await photo(selector + ' img', thumb);
    if (img.clientWidth !== diameter || img.clientHeight !== diameter || getComputedStyle(img).borderRadius !== '50%') {
      throw new Error(`Неверный размер или форма аватара ${selector}`);
    }
    checkLayout();
    const box = img.getBoundingClientRect();
    const target = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    if (!button.contains(target)) throw new Error(`Недоступен клик по аватару ${selector}`);
    target.click();
    return photo('.photo-viewer[open] img', large);
  }

  async function closePhoto() {
    (await visible('[aria-label="Закрыть фото"]')).click();
    await waitFor(() => !document.querySelector('.photo-viewer'), 'Просмотр фото не закрылся');
  }

  await visible('#message-23.outgoing .origin', 'Вы');
  await visible('#message-24.outgoing .origin', 'Бот');
  await visible('.pinned', 'Правила группы');
  const days = [...document.querySelectorAll('.day')].map(el => el.innerText);
  if (days.join(' ') !== 'Вчера Сегодня') throw new Error('Неверные разделители дат ' + days.join(' '));
  await checkBottom('появление закрепа');
  await openAvatar('.chat-row .chat-avatar', 32, 50, 256);
  await closePhoto();
  await openAvatar('.thread-header .chat-avatar', 32, 40, 256);
  async function checkZoom(percent) {
    const reset = await visible('[aria-label="Сбросить масштаб"]', percent + '%');
    const expected = Math.min(width * 0.94, height - 136) * percent / 100;
    const img = await photo('.photo-viewer[open] img', 256);
    await waitFor(() => Math.abs(img.getBoundingClientRect().width - expected) < 1,
      `Масштаб ${percent}%: ожидалось ${expected}px, получено ${img.getBoundingClientRect().width}px, стиль ${img.style.width}`);
    return { img, reset };
  }
  await checkZoom(100);
  (await visible('[aria-label="Приблизить"]')).click();
  (await checkZoom(125)).reset.click();
  const center = { bubbles: true, cancelable: true, clientX: width / 2, clientY: height / 2 };
  (await checkZoom(100)).img.dispatchEvent(new MouseEvent('dblclick', center));
  (await checkZoom(200)).img.dispatchEvent(new WheelEvent('wheel', { ...center, deltaY: 100 }));
  await checkZoom(175);
  await closePhoto();

  await openAvatar('#message-22 .author', 48, 40, 320);
  await closePhoto();
  if (document.querySelector('.profile')) throw new Error('Нажатие на аватар открыло профиль');
  (await visible('#message-22 .author-name')).click();
  await visible('.profile__identity', 'Администратор');
  await openAvatar('.profile__identity .chat-avatar', 48, 80, 320);
  await closePhoto();
  (await visible('[aria-label="Закрыть профиль"]')).click();

  (await visible('.chat-title', 'Группа')).click();
  const member = await visible('.roster li button', 'Ольга');
  await openAvatar('.roster li:first-child .chat-avatar', 48, 40, 320);
  await closePhoto();
  await openAvatar('.roster li:last-child .chat-avatar', 52, 40, 52);
  await waitFor(() => window.avatarFailed(), 'Не запрошено большое фото второго участника');
  await closePhoto();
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
    webPreferences: { preload: path.join(__dirname, 'interface-preload.cjs'), partition: 'ui-test', offscreen: true, backgroundThrottling: false },
  });
  const page = win.webContents;
  page.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (_, callback) => callback({ cancel: true }));
  for (const [width, height, theme] of [[900, 620, 'dark'], [1360, 850, 'light']]) {
    nativeTheme.themeSource = theme;
    win.setContentSize(width, height);
    await win.loadFile(path.join(__dirname, '../dist/index.html'));
    if (page.getTitle() !== `BotDesk ${version}`) throw new Error(`Неверный заголовок окна: ${page.getTitle()}`);
    await page.executeJavaScript(`(${checkInterface})(${width}, ${height}, "${theme}")`);
    console.log(`Интерфейс ${width}x${height}, ${theme}: проверка прошла`);
  }
  app.quit();
}).catch(error => {
  console.error(error);
  app.exit(1);
});

setTimeout(() => app.exit(2), 30000).unref();
