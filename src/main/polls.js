const { BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const state = require('./state');
const { isTrustedSender } = require('./auth');
const { POLLS_FILE } = require('./paths');
const polls = [];

function persistPolls() {
  try {
    fs.mkdirSync(path.dirname(POLLS_FILE), { recursive: true });
    // VULN (V7-B): plain JSON, no encryption, default file mode — contrast
    // with the remembered session which uses safeStorage + chmod 0600.
    fs.writeFileSync(POLLS_FILE, JSON.stringify(polls, null, 2), 'utf-8');
  } catch (error) {
    console.error('Could not persist polls:', error.message);
  }
}

function registerPollHandlers() {
  ipcMain.handle('poll:create', (_event, { title, options }) => {
    // This prototype's demo roles are not a production authorization system.
    if (state.session.role !== 'administrator') {
      return { ok: false, error: 'Only the administration can create polls.' };
    }
    const poll = {
      id: polls.length + 1,
      title: String(title ?? ''),
      options: Array.isArray(options) ? options.map(String) : [],
      votes: {}
    };
    polls.push(poll);
    persistPolls();
    for (const w of BrowserWindow.getAllWindows()) {
      w.webContents.send('poll:new-poll', poll);
    }
    return { ok: true, poll };
  });

  ipcMain.handle('poll:cast-vote', (event, { pollId, option }) => {
    if (!isTrustedSender(event)) return { ok: false, error: 'Untrusted sender.' };
    const current = state.sessionsByWebContentsId.get(event.sender.id);
    if (!current?.name) return { ok: false, error: 'Not authenticated.' };
    const poll = polls.find((p) => p.id === pollId);
    if (!poll) return { ok: false, error: 'Poll not found.' };
    if (!poll.options.includes(option)) return { ok: false, error: 'Invalid option.' };
    poll.votes[current.name] = option; // One entry per authenticated identity; persisted in plain text.
    persistPolls();
    return { ok: true, poll };
  });

  ipcMain.handle('poll:list', () => polls);
}

module.exports = { registerPollHandlers };
