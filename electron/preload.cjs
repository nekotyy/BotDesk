const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tgManager', {
  getState: () => ipcRenderer.invoke('state:get'),
  addBot: (input) => ipcRenderer.invoke('bot:add', input),
  removeBot: (botId) => ipcRenderer.invoke('bot:remove', botId),
  selectBot: (botId) => ipcRenderer.invoke('bot:select', botId),
  syncBot: (botId) => ipcRenderer.invoke('bot:sync', botId),
  findChat: (botId, userId) => ipcRenderer.invoke('chat:find', botId, userId),
  getChatInfo: (botId, chatId, groupId) => ipcRenderer.invoke('chat:info', botId, chatId, groupId),
  refreshChat: (botId, chatId) => ipcRenderer.invoke('chat:refresh', botId, chatId),
  sendTyping: (botId, chatId, replyTo) => ipcRenderer.invoke('chat:typing', botId, chatId, replyTo),
  getPeerAvatar: (botId, peerId, large) => ipcRenderer.invoke('avatar:peer', botId, peerId, large),
  sendMessage: (botId, chatId, text, replyTo, photo, upload) => ipcRenderer.invoke('message:send', botId, chatId, text, replyTo, photo, undefined, upload),
  getStickerSet: (botId, name) => ipcRenderer.invoke('sticker:set', botId, name),
  saveDocument: (botId, chatId, messageId) => ipcRenderer.invoke('document:save', botId, chatId, messageId),
  sendSticker: (botId, chatId, source, replyTo) => ipcRenderer.invoke('message:send', botId, chatId, '', replyTo, undefined, source),
  editMessage: (botId, chatId, messageId, text) => ipcRenderer.invoke('message:edit', botId, chatId, messageId, text),
  deleteMessage: (botId, chatId, messageId) => ipcRenderer.invoke('message:delete', botId, chatId, messageId),
  forwardMessage: (botId, chatId, messageId, destination) => ipcRenderer.invoke('message:forward', botId, chatId, messageId, destination),
  pinMessage: (botId, chatId, messageId, pin) => ipcRenderer.invoke('message:pin', botId, chatId, messageId, pin),
  markRead: (botId, chatId) => ipcRenderer.invoke('chat:read', botId, chatId),
  getAvatar: (botId, fileId) => ipcRenderer.invoke('avatar:get', botId, fileId),
  getMedia: (botId, fileId, mimeType) => ipcRenderer.invoke('media:get', botId, fileId, mimeType),
  onStateChanged: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('state:changed', listener);
    return () => ipcRenderer.removeListener('state:changed', listener);
  },
  onSyncError: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('sync:error', listener);
    return () => ipcRenderer.removeListener('sync:error', listener);
  },
});
