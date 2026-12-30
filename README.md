<p align="center">
  <img src="media/banner.png" alt="BotDesk banner" width="100%" />
</p>

<h1 align="center">BotDesk</h1>

<p align="center">
  Open-source desktop-приложение для управления Telegram-ботами, входящими диалогами и ответами из одного интерфейса.
</p>

<p align="center">
  <a href="https://github.com/nekotyy/BotDesk/actions">
    <img alt="CI/CD" src="https://img.shields.io/badge/CI%2FCD-GitHub%20Actions-2088ff?style=for-the-badge" />
  </a>
  <a href="https://github.com/nekotyy/BotDesk/releases">
    <img alt="Windows builds" src="https://img.shields.io/badge/builds-portable%20%2B%20installer-0b8cff?style=for-the-badge" />
  </a>
  <a href="LICENSE">
    <img alt="MIT License" src="https://img.shields.io/badge/license-MIT-blue?style=for-the-badge" />
  </a>
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows-2b3440?style=for-the-badge" />
</p>

## О проекте

BotDesk нужен для простой работы с сообщениями Telegram-ботов без отдельной админки, backend-сервера и сторонних панелей. Приложение запускается на компьютере, принимает входящие через Telegram Bot API, сохраняет полученную историю локально и позволяет отвечать пользователям от имени выбранного бота.

Основная идея: все боты, диалоги и ответы находятся в одном desktop-интерфейсе. Можно подключить несколько токенов BotFather, быстро переключаться между ботами, искать нужный чат и отвечать без Telegram-клиента администратора.

## Что умеет

- Подключать до 15 Telegram-ботов по токенам BotFather.
- Получать входящие сообщения в фоне через `getUpdates`.
- Дочитывать накопившуюся очередь updates пачками, чтобы не терять сообщения при большом потоке.
- Сохранять локальную историю входящих и исходящих сообщений.
- Открывать фото на весь экран, проигрывать видео, кружки, голосовые сообщения, музыку и анимации. Поддерживаются стикеры WebP, TGS и WebM.
- Кэшировать медиафайлы локально после первой загрузки.
- Отправлять текст, фото с подписью и недавние стикеры из переписки выбранного бота.
- Отвечать с цитатой, в том числе в теме группы, редактировать свои сообщения и подписи к фото, пересылать, закреплять и удалять сообщения.
- Показывать аватары чатов и авторов, описание группы, число участников, администраторов и права бота, если Telegram предоставляет эти сведения.
- Искать по локальной истории чата и переходить к исходному сообщению по цитате.
- Искать диалоги по имени, username и Telegram ID.
- Открывать доступный чат по user ID, если пользователь уже писал боту.
- Хранить токены локально и шифровать их через Electron `safeStorage`, когда это доступно.
- Собираться в Windows portable и Windows installer.

## Стек

| Слой | Технологии |
| --- | --- |
| Desktop runtime | Electron |
| UI | React, TypeScript |
| Сборка фронта | Vite |
| Иконки | lucide-react |
| Локальное состояние | electron-store |
| Безопасное хранение токенов | Electron `safeStorage` |
| Telegram API | [Telegram Bot API](https://core.telegram.org/bots/api) |
| Packaging | electron-builder |
| CI/CD | GitHub Actions |

## Как пользоваться

1. Скачай последний релиз: [GitHub Releases](https://github.com/nekotyy/tg-bot-manager/releases/latest).
2. Выбери один из файлов:

| Файл | Когда использовать |
| --- | --- |
| `BotDesk-Portable-<version>-x64.exe` | Portable для 64-bit Windows |
| `BotDesk-Portable-<version>-ia32.exe` | Portable для 32-bit Windows |
| `BotDesk-Setup-<version>-x64.exe` | Установщик для 64-bit Windows |
| `BotDesk-Setup-<version>-ia32.exe` | Установщик для 32-bit Windows |

3. Запусти BotDesk.
4. Создай нового бота или возьми токен существующего в [@BotFather](https://t.me/BotFather).
5. Введи название и токен. Для переключения и добавления ботов открой меню слева.
6. Нажми на название чата или автора сообщения, чтобы открыть профиль. Поиск по сообщениям открывается через `Ctrl+F`.
7. Для ответа или других действий нажми на сообщение правой кнопкой мыши или выбери кнопку с тремя точками. Удаление после подтверждения действует для всех участников.
8. Прикрепи одно фото JPEG, PNG или WebP через скрепку, вставь из буфера или перетащи в поле ввода. `Enter` отправляет сообщение, `Shift+Enter` добавляет строку.

## Важные ограничения Telegram Bot API

BotDesk работает через официальный Telegram Bot API, поэтому у него есть ограничения самой платформы:

- Бот не может первым написать пользователю. Пользователь должен сначала начать диалог с ботом.
- Bot API не отдаёт полную старую историю сообщений. Приложение сохраняет только то, что получило после подключения и синхронизации.
- При подключении и запуске BotDesk отключает webhook без сброса очереди обновлений. Это прервёт доставку сообщений через webhook в другой сервис.
- [Режим конфиденциальности](https://core.telegram.org/bots/faq#what-messages-will-my-bot-get) ограничивает входящие сообщения в группе. Для получения обычных сообщений участников назначь бота администратором или отключи Group Privacy в BotFather и заново добавь бота в группу.
- В старой истории без ID автора остаются инициалы. Telegram может скрывать фото и сведения о пользователях. Полного списка участников Bot API не предоставляет.
- [Фото](https://core.telegram.org/bots/api#sendphoto) для отправки должно быть не больше 10 МБ, подпись до 1024 символов. [Облачный Bot API](https://core.telegram.org/bots/api#getfile) позволяет скачивать файлы до 20 МБ.
- [Удаление](https://core.telegram.org/bots/api#deletemessage) доступно для сообщений младше 48 часов и зависит от прав бота. Удаление в другом клиенте обычно не отражается в локальной истории.

## Где хранятся данные

Все данные остаются локально на компьютере:

| Данные | Где хранятся |
| --- | --- |
| Состояние приложения | Electron `userData`, файл `botdesk-state.json` |
| Загруженные медиа | Electron `userData/media` |
| Токены ботов | В локальном store, с `safeStorage`-шифрованием при доступности |

BotDesk не отправляет токены и переписку на промежуточные серверы. Desktop-процесс напрямую обращается к Telegram Bot API.

## Разработка

Требования:

- Node.js 20+
- Windows 10/11
- npm

Установка зависимостей:

```powershell
npm install
```

Запуск в dev-режиме:

```powershell
npm run dev
```

Проверки:

```powershell
npm run typecheck
npm run lint
npm test
npm run build:web
```

Полная Windows-сборка:

```powershell
npm run build
```

После сборки файлы появятся в `release/`:

- `BotDesk-Portable-<version>-x64.exe`
- `BotDesk-Portable-<version>-ia32.exe`
- `BotDesk-Setup-<version>-x64.exe`
- `BotDesk-Setup-<version>-ia32.exe`

## CI/CD и релизы

В репозитории настроены два workflow:

| Workflow | Что делает |
| --- | --- |
| `CI` | На `push` в `main` и на pull request запускает `npm ci`, typecheck, lint и web build |
| `Release` | Собирает Windows installer и portable, загружает Actions artifact и публикует GitHub Release |

Автопубликация работает так:

| Событие | Что публикуется |
| --- | --- |
| Push в `dev` | Pre-release `dev-latest` |
| Push в `main` | Release `latest` |
| Push тега `v*` | Версионный release, например `v1.1.0` |
| Ручной запуск `Release` | Версионный release по введённой версии |

В каждом GitHub Release лежит четыре файла:

- `BotDesk-Portable-<version>-x64.exe`
- `BotDesk-Portable-<version>-ia32.exe`
- `BotDesk-Setup-<version>-x64.exe`
- `BotDesk-Setup-<version>-ia32.exe`

То есть не нужно создавать отдельные релизы для portable, installer или архитектур. Это четыре артефакта одного релиза.

### Автоматический релиз через ветку

Для dev-сборки достаточно запушить изменения в `dev`:

```powershell
git push origin dev
```

GitHub Actions сам обновит pre-release `dev-latest`.

Для latest-сборки достаточно запушить изменения в `main`:

```powershell
git push origin main
```

GitHub Actions сам обновит release `latest`.

### Версионный релиз через тег

```powershell
git tag v1.1.0
git push origin v1.1.0
```

После push тега GitHub Actions сам:

1. скачает репозиторий;
2. установит зависимости через `npm ci`;
3. запустит typecheck и lint;
4. выполнит `npm run build`;
5. создаст GitHub Release;
6. прикрепит installer и portable.

### Ручной релиз через GitHub Actions

Можно открыть `Actions` -> `Release` -> `Run workflow`, ввести версию без `v`, например `1.1.0`, и запустить сборку. Workflow сам создаст релиз `v1.1.0` и прикрепит оба `.exe`.

## Структура проекта

```text
electron/              Electron main process и preload bridge
src/                   React-интерфейс
assets/                Иконка и логотип приложения
media/banner.png       Баннер для README
scripts/               Вспомогательные скрипты
.github/workflows/     CI/CD workflows
```

## Лицензия

BotDesk распространяется под лицензией [MIT](LICENSE).
