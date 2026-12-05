/**
 * Preload — the only "bridge" between the main process (Node.js) and the
 * renderer (web world). It runs with contextIsolation: true, so the object
 * exposed here is the only point of contact the renderer has with the rest of
 * the application.
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('condoAPI', {
  // --- "restricted" wrappers (fixed channel, but without validating the argument contents) ---
  login: (username, password, remember) =>
    ipcRenderer.invoke('auth:login', { username, password, remember }),
  tryAutoLogin: () => ipcRenderer.invoke('auth:autologin'),
  currentSession: () => ipcRenderer.invoke('auth:session'),
  logout: () => ipcRenderer.invoke('auth:logout'),

  sendMessage: (text) => ipcRenderer.invoke('chat:send', { text }),
  chatHistory: () => ipcRenderer.invoke('chat:history'),
  formatChatMessage: (text) => ipcRenderer.invoke('chat:format', text),
  onNewMessage: (callback) => ipcRenderer.on('chat:new-message', (_e, msg) => callback(msg)),
  previewAttachment: (ref) => ipcRenderer.invoke('chat:previewAttachment', { ref }),
  openLinkPreview: (url) => ipcRenderer.invoke('chat:openLinkPreview', { url }),

  uploadDocument: (filename, contentBase64, category) =>
    ipcRenderer.invoke('docs:upload', { filename, contentBase64, category }),
  listDocuments: () => ipcRenderer.invoke('docs:list'),
  readDocument: (filename) => ipcRenderer.invoke('docs:read', { filename }),
  openDocument: (filename) => ipcRenderer.invoke('docs:open', { filename }),
  convertDocument: (filename) => ipcRenderer.invoke('docs:convertToText', { filename }),

  createPoll: (title, options) => ipcRenderer.invoke('poll:create', { title, options }),
  castVote: (pollId, option) => ipcRenderer.invoke('poll:cast-vote', { pollId, option }),
  listPolls: () => ipcRenderer.invoke('poll:list'),
  onNewPoll: (callback) => ipcRenderer.on('poll:new-poll', (_e, v) => callback(v)),

  onDeepLinkResult: (callback) => ipcRenderer.on('deeplink:result', (_e, result) => callback(result)),

  showContextMenu: (x, y) => ipcRenderer.invoke('context-menu:show', { x, y }),

  searchArchive: (query) => ipcRenderer.invoke('archive:search', { query }),

  invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args)
  // VULN (V1): unrestricted passthrough - any window holding condoAPI, trusted
  // or not, can call any IPC channel by name, including ones that forgot to
  // check the sender (see chat:history, docs:list in main.js).
});
