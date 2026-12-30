import { chatTitle, normalizeChat, trackMessageMembers } from './members.mjs';
import { uploadRequest } from './upload.mjs';

const mediaTypes = {
  photo: ['Фото', 'image/jpeg'],
  sticker: ['Стикер', 'image/webp'],
  video: ['Видео', 'video/mp4'],
  video_note: ['Кружок', 'video/mp4'],
  voice: ['Голосовое сообщение', 'audio/ogg'],
  animation: ['Анимация', 'video/mp4'],
  audio: ['Аудио', 'audio/mpeg'],
  document: ['Файл', 'application/octet-stream'],
};

export function extractMessageMedia(message) {
  for (const [type, [, mime]] of Object.entries(mediaTypes)) {
    const file = type === 'photo' ? message.photo?.at(-1) : message[type];
    if (!file?.file_id) continue;
    return {
      type,
      fileId: file.file_id,
      fileUniqueId: file.file_unique_id,
      fileName: file.file_name,
      width: file.width || file.length,
      height: file.height || file.length,
      duration: file.duration,
      fileSize: file.file_size,
      emoji: file.emoji,
      setName: file.set_name,
      isAnimated: file.is_animated,
      isVideo: file.is_video,
      thumbnailFileId: file.thumbnail?.file_id,
      mimeType: file.is_video ? 'video/webm' : file.is_animated ? 'application/x-tgsticker' : file.mime_type || mime,
    };
  }
}

function preview(message, media) {
  if (message.text || message.caption) return message.text || message.caption;
  if (media) return media.type === 'document' && media.fileName || mediaTypes[media.type][0];
  return message.poll?.question || message.contact?.first_name ||
    (message.location && 'Геопозиция') || (message.pinned_message && 'Закреплено сообщение') ||
    (message.new_chat_members && 'Новые участники') || (message.left_chat_member && 'Участник вышел') ||
    (message.new_chat_photo && 'Новое фото группы') || 'Служебное сообщение';
}

function quote(message) {
  if (!message?.message_id) return;
  return {
    telegramId: message.message_id,
    senderName: chatTitle(message.sender_chat || message.from || message.chat || {}),
    text: preview(message, extractMessageMedia(message)).slice(0, 200),
  };
}

function clearUnread(chat, messages, index) {
  if (!chat?.unreadCount || messages[index].direction !== 'incoming') return;
  const later = messages.slice(index + 1).filter((item) => item.direction === 'incoming');
  if (later.length < chat.unreadCount) chat.unreadCount--;
}

function restoreSender(messages, chat, original, bot) {
  const sender = original?.sender_chat || original?.from;
  if (!sender || (original.chat && original.chat.id !== chat.telegramId)) return;
  const index = messages.findIndex((m) => m.telegramId === original.message_id);
  const saved = messages[index];
  if (!saved || saved.direction !== 'incoming' || (saved.senderId && saved.senderId !== sender.id)) return;
  saved.senderId = sender.id;
  saved.senderUsername = sender.username;
  saved.senderIsBot = sender.is_bot;
  if (bot && sender.id === bot.telegramId) {
    clearUnread(chat, messages, index);
    saved.direction = 'outgoing';
    saved.origin = 'bot';
    saved.senderName = bot.name;
  }
}

function pinnedMessage(message, messages) {
  if (!message?.message_id) return;
  const telegramId = message.message_id;
  if (message.date === 0) {
    const saved = messages.find((m) => m.telegramId === telegramId);
    return { telegramId, senderName: saved?.senderName || '', text: saved?.text || 'Сообщение недоступно', media: saved?.media };
  }
  const media = extractMessageMedia(message);
  return { ...quote(message), text: preview(message, media), media, caption: message.caption };
}

export function refreshChat(chat, messages, details, bot) {
  chat.avatarFileId = details.photo?.small_file_id;
  chat.avatarBigFileId = details.photo?.big_file_id;
  chat.pinned = pinnedMessage(details.pinned_message, messages);
  restoreSender(messages, chat, details.pinned_message, bot);
  if (details.pinned_message) trackMessageMembers(chat, details);
}

function updatePreview(chat, messages) {
  const last = messages.at(-1);
  chat.lastMessage = last?.text;
  chat.lastMessageAt = last?.sentAt;
}

function chronological(a, b) {
  return (a.sentAt || '').localeCompare(b.sentAt || '') || (a.telegramId || 0) - (b.telegramId || 0);
}

export function repairHistory(state) {
  let changed = false;
  for (const [botId, chats] of Object.entries(state.chatsByBot)) {
    let reordered = false;
    for (const chat of chats) {
      const messages = state.messagesByBot[botId]?.[chat.id];
      if (!messages?.some((m, i) => i > 0 && chronological(messages[i - 1], m) > 0)) continue;
      messages.sort(chronological);
      updatePreview(chat, messages);
      reordered = true;
    }
    if (reordered) {
      chats.sort((a, b) => (b.lastMessageAt || '').localeCompare(a.lastMessageAt || ''));
      changed = true;
    }
  }
  return changed;
}

export function removeMessage(chat, messages, messageId) {
  const index = messages.findIndex((item) => item.telegramId === messageId);
  if (index < 0) return;
  clearUnread(chat, messages, index);
  messages.splice(index, 1);
  for (const item of messages) {
    if (item.replyTo?.telegramId === messageId) item.replyTo = { telegramId: messageId, senderName: '', text: 'Сообщение удалено' };
    if (item.pinEvent?.telegramId === messageId) {
      item.pinEvent = { telegramId: messageId, senderName: '', text: 'Сообщение удалено' };
      item.text = 'Закреплённое сообщение удалено';
    }
  }
  if (chat.pinned?.telegramId === messageId) delete chat.pinned;
  updatePreview(chat, messages);
}

export function messageText(value, caption = false) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!caption && !text) throw new Error('Сообщение пустое.');
  const limit = caption ? 1024 : 4096;
  if (text.length > limit) throw new Error(`Допустимо до ${limit} символов.`);
  return text;
}

export function sendRequest(chatId, rawText, reply, photo, sticker, attachment) {
  const fields = { chat_id: chatId };
  if (reply) {
    fields.reply_parameters = { message_id: reply.telegramId };
    if (reply.threadId) fields.message_thread_id = reply.threadId;
  }
  if (sticker) {
    if (sticker.protected || sticker.media?.type !== 'sticker' || !sticker.media.fileId) {
      throw new Error('Этот стикер недоступен для отправки.');
    }
    return { method: 'sendSticker', payload: { ...fields, sticker: sticker.media.fileId } };
  }
  const text = messageText(rawText, photo != null || attachment != null);
  if (attachment != null) return uploadRequest(fields, text, attachment);
  if (photo != null) return uploadRequest(fields, text, { kind: 'photo', bytes: photo });
  return { method: 'sendMessage', payload: { ...fields, text } };
}

export function saveMessage(state, bot, message, outgoing = false, replyTo) {
  const chatId = String(message.chat.id);
  const chats = state.chatsByBot[bot.id] ??= [];
  const byChat = state.messagesByBot[bot.id] ??= {};
  const messages = byChat[chatId] ??= [];
  const original = message.reply_to_message;
  if (original?.from?.id === bot.telegramId && !original.sender_chat && original.chat?.id === message.chat.id &&
      original.date && original.message_id < message.message_id && !messages.some((item) => item.telegramId === original.message_id)) {
    saveMessage(state, bot, original);
  }
  const index = messages.findIndex((item) => item.telegramId === message.message_id);
  const previous = messages[index];
  const chatIndex = chats.findIndex((chat) => chat.id === chatId);
  const chat = normalizeChat(message.chat, chats[chatIndex]);
  restoreSender(messages, chat, original, bot);
  restoreSender(messages, chat, message.pinned_message, bot);
  if (previous) restoreSender(messages, chat, message, bot);
  if (previous && !message.edit_date) {
    if (outgoing) previous.origin = 'operator';
    if (chatIndex >= 0) chats[chatIndex] = chat;
    return;
  }

  const sender = message.sender_chat || message.from || message.chat;
  const fromBot = outgoing || previous?.direction === 'outgoing' || sender.id === bot.telegramId;
  const media = extractMessageMedia(message);
  const origin = message.forward_origin;
  const source = origin?.sender_user || origin?.sender_chat || origin?.chat;
  const pinEvent = pinnedMessage(message.pinned_message, messages);
  const saved = {
    id: `${chatId}:${message.message_id}`,
    telegramId: message.message_id,
    chatId,
    text: pinEvent ? `Закреплено: ${pinEvent.text.slice(0, 120)}` : preview(message, media),
    pinEvent,
    caption: media ? message.caption || '' : undefined,
    media,
    direction: fromBot ? 'outgoing' : 'incoming',
    origin: previous ? previous.origin : outgoing ? 'operator' : fromBot ? 'bot' : undefined,
    senderIsBot: sender.is_bot,
    senderName: fromBot ? bot.name : chatTitle(sender),
    senderId: sender.id,
    senderUsername: sender.username,
    replyTo: quote(message.reply_to_message) || replyTo || previous?.replyTo,
    threadId: message.is_topic_message ? message.message_thread_id : undefined,
    editedAt: message.edit_date ? new Date(message.edit_date * 1000).toISOString() : undefined,
    forwardedFrom: source ? chatTitle(source) : origin?.sender_user_name,
    protected: message.has_protected_content,
    sentAt: new Date(message.date * 1000).toISOString(),
    status: 'sent',
  };
  if (previous) messages[index] = saved;
  else {
    messages.push(saved);
    if (messages.length > 1 && chronological(messages.at(-2), saved) > 0) {
      messages.sort(chronological);
    }
  }

  trackMessageMembers(chat, message);
  if (!previous && !fromBot && !message.edit_date) chat.unreadCount++;
  if (message.new_chat_photo || message.delete_chat_photo) {
    chat.avatarFileId = message.new_chat_photo?.[0]?.file_id;
    chat.avatarBigFileId = message.new_chat_photo?.at(-1)?.file_id;
  }
  if (pinEvent) chat.pinned = pinEvent;
  if (chat.pinned?.telegramId === saved.telegramId) chat.pinned = pinnedMessage(message, messages);
  updatePreview(chat, messages);
  if (chatIndex === -1) chats.push(chat);
  else chats[chatIndex] = chat;
}
