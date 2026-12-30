export type Bot = {
  id: string;
  name: string;
  username: string;
  telegramId: number;
  avatarUrl?: string;
  avatarFileId?: string;
  createdAt: string;
  lastSyncAt?: string;
  lastError?: string;
  status: 'online' | 'offline' | 'syncing';
};

export type Chat = {
  id: string;
  telegramId: number;
  type: 'private' | 'group' | 'supergroup' | 'channel';
  title: string;
  firstName?: string;
  lastName?: string;
  username?: string;
  avatarUrl?: string;
  avatarFileId?: string;
  avatarBigFileId?: string;
  lastMessage?: string;
  lastMessageAt?: string;
  unreadCount: number;
  pinned?: PinPreview;
};

export type Member = { id: number; name: string; username?: string; status?: string; isBot?: boolean; title?: string };
export type Upload = { kind: 'document' | 'video' | 'sticker'; name: string; bytes: Uint8Array };

export type ChatInfo = Chat & {
  description?: string;
  memberCount?: number;
  botStatus?: string;
  canDeleteMessages?: boolean;
  canPinMessages?: boolean;
  isForum?: boolean;
  administrators?: Member[];
  members?: Member[];
  member?: Member;
};

export type MessageQuote = { telegramId: number; senderName: string; text: string };
export type PinPreview = MessageQuote & { media?: MessageMedia; caption?: string };

export type Message = {
  id: string;
  telegramId?: number;
  chatId: string;
  text: string;
  caption?: string;
  media?: MessageMedia;
  replyTo?: MessageQuote;
  pinEvent?: PinPreview;
  threadId?: number;
  editedAt?: string;
  senderId?: number;
  senderUsername?: string;
  forwardedFrom?: string;
  protected?: boolean;
  direction: 'incoming' | 'outgoing';
  origin?: 'operator' | 'bot';
  senderIsBot?: boolean;
  senderName: string;
  sentAt: string;
  status: 'sending' | 'sent' | 'failed';
};

export type MessageMedia = {
  type: 'photo' | 'sticker' | 'video' | 'video_note' | 'voice' | 'animation' | 'audio' | 'document';
  fileId: string;
  fileUniqueId?: string;
  fileName?: string;
  mimeType?: string;
  width?: number;
  height?: number;
  duration?: number;
  fileSize?: number;
  emoji?: string;
  setName?: string;
  isAnimated?: boolean;
  isVideo?: boolean;
  thumbnailFileId?: string;
};

export type AppState = {
  bots: Bot[];
  selectedBotId: string | null;
  chatsByBot: Record<string, Chat[]>;
  messagesByBot: Record<string, Record<string, Message[]>>;
};

export type AddBotInput = { name: string; token: string };

export type TgManagerApi = {
  getState(): Promise<AppState>;
  addBot(input: AddBotInput): Promise<AppState>;
  removeBot(botId: string): Promise<AppState>;
  selectBot(botId: string): Promise<AppState>;
  syncBot(botId: string): Promise<AppState>;
  findChat(botId: string, userId: string): Promise<{ state: AppState; chatId: string }>;
  getChatInfo(botId: string, chatId: string, groupId?: string): Promise<ChatInfo>;
  refreshChat(botId: string, chatId: string): Promise<AppState>;
  sendTyping(botId: string, chatId: string, replyTo?: number): Promise<boolean>;
  getPeerAvatar(botId: string, peerId: number, large?: boolean): Promise<string | null>;
  sendMessage(botId: string, chatId: string, text: string, replyTo?: number, photo?: Uint8Array, upload?: Upload): Promise<AppState>;
  sendSticker(botId: string, chatId: string, source: { chatId: string; telegramId: number } | { fileId: string }, replyTo?: number): Promise<AppState>;
  getStickerSet(botId: string, name: string): Promise<{ title: string; stickers: MessageMedia[] }>;
  saveDocument(botId: string, chatId: string, messageId: number): Promise<boolean>;
  editMessage(botId: string, chatId: string, messageId: number, text: string): Promise<AppState>;
  deleteMessage(botId: string, chatId: string, messageId: number): Promise<AppState>;
  forwardMessage(botId: string, chatId: string, messageId: number, destination: string): Promise<AppState>;
  pinMessage(botId: string, chatId: string, messageId: number, pin: boolean): Promise<AppState>;
  markRead(botId: string, chatId: string): Promise<AppState>;
  getAvatar(botId: string, fileId: string): Promise<string | null>;
  getMedia(botId: string, fileId: string, mimeType?: string): Promise<MediaPayload | null>;
  onStateChanged(callback: (state: AppState) => void): () => void;
  onSyncError(callback: (payload: { botId: string; message: string }) => void): () => void;
};

export type MediaPayload =
  | { kind: 'image' | 'video' | 'audio'; mimeType: string; dataUrl: string }
  | { kind: 'lottie'; mimeType: 'application/json'; json: unknown };
