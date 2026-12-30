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
    avatarBigFileId: chat.photo?.big_file_id || previous.avatarBigFileId,
    unreadCount: previous.unreadCount || 0,
  };
}

function isGroup(chat) {
  return chat?.type === 'group' || chat?.type === 'supergroup';
}

function remember(members, user, details) {
  if (!Number.isSafeInteger(user?.id) || user.id <= 0) return;
  members[user.id] = {
    ...members[user.id], id: user.id, name: chatTitle(user), username: user.username,
    isBot: user.is_bot, ...details,
  };
}

export function trackMemberUpdate(state, bot, update) {
  const event = update.chat_member || update.my_chat_member;
  const member = event?.new_chat_member;
  if (!isGroup(event?.chat) || !Number.isSafeInteger(member?.user?.id) || member.user.id <= 0) return;
  const chats = state.chatsByBot[bot.id] ??= [];
  let chat = chats.find((item) => item.id === String(event.chat.id));
  if (!chat) {
    chat = normalizeChat(event.chat);
    chats.push(chat);
  }
  const members = chat.memberById ??= {};
  const { status, user } = member;
  if (status === 'left' || status === 'kicked' || (status === 'restricted' && !member.is_member)) {
    members[user.id] = null;
  } else {
    remember(members, user, { status, title: member.custom_title || member.tag });
  }
}

export function trackMessageMembers(chat, message) {
  if (!isGroup(chat)) return;
  const members = chat.memberById ??= {};
  const author = message.from;
  if (!message.sender_chat && author && members[author.id] !== null) {
    remember(members, author, message.sender_tag ? { title: message.sender_tag } : {});
  }
  for (const original of [message.reply_to_message, message.pinned_message]) {
    if (original?.from && !original.sender_chat && !(original.from.id in members)) remember(members, original.from);
  }
  for (const user of message.new_chat_members || []) remember(members, user);
  if (message.left_chat_member) members[message.left_chat_member.id] = null;
}

function rank(member) {
  return member.status === 'creator' ? 0 : member.status === 'administrator' ? 1 : 2;
}

export function knownMembers(chat, messages = [], admins) {
  const members = { ...chat?.memberById };
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    const id = message.senderId;
    if (message.direction !== 'incoming' || !Number.isSafeInteger(id) || id <= 0 || id in members) continue;
    members[id] = { id, name: message.senderName, username: message.senderUsername };
  }
  if (admins) {
    const adminIds = new Set(admins.map((admin) => admin.id));
    for (const member of Object.values(members)) {
      if (member && rank(member) < 2 && !adminIds.has(member.id)) {
        members[member.id] = { ...member, status: 'member', title: undefined };
      }
    }
    for (const admin of admins) members[admin.id] = { ...members[admin.id], ...admin };
  }
  return Object.values(members).filter(Boolean).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'ru'));
}
