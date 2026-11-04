/**
 * Preload — the only "bridge" between the main process (Node.js) and the
 * renderer (web world). It runs with contextIsolation: true, so the object
 * exposed here is the only point of contact the renderer has with the rest of
 * the application.
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('condoAPI', {
  // --- "restricted" wrappers (fixed channel, but without validating the argument contents) ---
  login: (profileId) => ipcRenderer.invoke('auth:login', profileId),
  currentSession: () => ipcRenderer.invoke('auth:session'),

  sendMessage: (text) => ipcRenderer.invoke('chat:send', { text }),
  chatHistory: () => ipcRenderer.invoke('chat:history'),
  onNewMessage: (callback) => ipcRenderer.on('chat:new-message', (_e, msg) => callback(msg)),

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

  formatFault: (text) => ipcRenderer.invoke('fault:format', { text }),

  // VULN [Pattern 1 — "Raw API Object", cf. FA/C/M catalog section M and the
  // Xrce paper, Table 3]: direct and generic exposure of ipcRenderer.invoke,
  // without restricting channels or arguments. Any script running in the
  // renderer's main world (including JS injected via one of the chat/fault
  // XSSes) can invoke ANY main-process channel, including 'auth:login' with
  // the 'administrator' profile, completely bypassing the UI.
  invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args)
});
