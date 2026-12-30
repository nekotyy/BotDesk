export function chatTitle(chat) {
  return chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(' ') || chat.username || `ID ${chat.id}`;
}

export function normalizeChat(chat, previous = {}) {
  return {
    ...previous,
    id: String(chat.id),
    telegramId: chat.id,
    type: chat.type,
    title: chatTitle(chat),
    firstName: chat.first_name,
    lastName: chat.last_name,
    username: chat.username,
    avatarFileId: chat.photo?.small_file_id || previous.avatarFileId,
    unreadCount: previous.unreadCount || 0,
  };
}

const mediaTypes = {
  photo: ['Фото', 'image/jpeg'],
  sticker: ['Стикер', 'image/webp'],
  video: ['Видео', 'video/mp4'],
  video_note: ['Кружок', 'video/mp4'],
  voice: ['Голосовое сообщение', 'audio/ogg'],
  animation: ['Анимация', 'video/mp4'],
  audio: ['Аудио', 'audio/mpeg'],
};

function extractMessageMedia(message) {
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
  if (media) return mediaTypes[media.type][0];
  return message.document?.file_name || message.poll?.question || message.contact?.first_name ||
    (message.location && 'Геопозиция') || (message.pinned_message && 'Закреплено сообщение') ||
    (message.new_chat_members && 'Новые участники') || (message.left_chat_member && 'Участник вышел') ||
    (message.new_chat_photo && 'Новое фото группы') || 'Служебное сообщение';
}

export function quote(message) {
  if (!message?.message_id) return;
  return {
    telegramId: message.message_id,
    senderName: chatTitle(message.sender_chat || message.from || message.chat),
    text: preview(message, extractMessageMedia(message)).slice(0, 200),
  };
}

function updatePreview(chat, messages) {
  const last = messages.at(-1);
  chat.lastMessage = last?.text;
  chat.lastMessageAt = last?.sentAt;
}

export function removeMessage(chat, messages, messageId) {
  const index = messages.findIndex((item) => item.telegramId === messageId);
  if (index < 0) return;
  if (messages[index].direction === 'incoming' && chat.unreadCount) {
    const later = messages.slice(index + 1).filter((item) => item.direction === 'incoming');
    if (later.length < chat.unreadCount) chat.unreadCount--;
  }
  messages.splice(index, 1);
  for (const item of messages) {
    if (item.replyTo?.telegramId === messageId) item.replyTo = { telegramId: messageId, senderName: '', text: 'Сообщение удалено' };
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

export function sendRequest(chatId, rawText, reply, photo, sticker) {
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
  const text = messageText(rawText, photo != null);
  if (photo == null) return { method: 'sendMessage', payload: { ...fields, text } };
  if (!(photo instanceof Uint8Array) || !photo.length || photo.length > 10 * 1024 * 1024) {
    throw new Error('Выберите фото размером до 10 МБ.');
  }
  const header = Buffer.from(photo.subarray(0, 12)).toString('hex');
  let format;
  if (header.startsWith('ffd8ff')) format = 'jpeg';
  else if (header.startsWith('89504e470d0a1a0a')) format = 'png';
  else if (/^52494646.{8}57454250$/.test(header)) format = 'webp';
  else throw new Error('Выберите изображение JPEG, PNG или WebP.');
  const payload = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    payload.set(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
  }
  if (text) payload.set('caption', text);
  payload.set('photo', new Blob([photo], { type: `image/${format}` }), `photo.${format}`);
  return { method: 'sendPhoto', payload };
}

export function saveMessage(state, bot, message, outgoing = false, replyTo) {
  const chatId = String(message.chat.id);
  const chats = state.chatsByBot[bot.id] ??= [];
  const byChat = state.messagesByBot[bot.id] ??= {};
  const messages = byChat[chatId] ??= [];
  const index = messages.findIndex((item) => item.telegramId === message.message_id);
  const previous = messages[index];
  if (previous && !message.edit_date) return;

  const sender = message.sender_chat || message.from || message.chat;
  const fromBot = outgoing || previous?.direction === 'outgoing' || sender.id === bot.telegramId;
  const media = extractMessageMedia(message);
  const origin = message.forward_origin;
  const source = origin?.sender_user || origin?.sender_chat || origin?.chat;
  const saved = {
    id: `${chatId}:${message.message_id}`,
    telegramId: message.message_id,
    chatId,
    text: preview(message, media),
    caption: media ? message.caption || '' : undefined,
    media,
    direction: fromBot ? 'outgoing' : 'incoming',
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
    if (messages.length > 1 && messages.at(-2).telegramId > saved.telegramId) {
      messages.sort((a, b) => a.telegramId - b.telegramId);
    }
  }

  const chatIndex = chats.findIndex((chat) => chat.id === chatId);
  const chat = normalizeChat(message.chat, chats[chatIndex]);
  if (!previous && !fromBot && !message.edit_date) chat.unreadCount++;
  if (message.new_chat_photo) chat.avatarFileId = message.new_chat_photo[0]?.file_id;
  if (message.delete_chat_photo) delete chat.avatarFileId;
  if (message.pinned_message) chat.pinned = quote(message.pinned_message);
  if (chat.pinned?.telegramId === saved.telegramId) chat.pinned = quote(message);
  updatePreview(chat, messages);
  if (chatIndex === -1) chats.push(chat);
  else chats[chatIndex] = chat;
}
