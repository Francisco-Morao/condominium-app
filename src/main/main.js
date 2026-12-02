/**
 * Condominium App — main process
 * ------------------------------------------------
 * Academic prototype, intentionally insecure at several specific points,
 * built to serve as a test target for static analysis tools (Joern/CodeQL)
 * within the scope of a thesis on vulnerability detection in Electron
 * applications.
 *
 * The main window configuration (webPreferences) follows Electron's security
 * recommendations — contextIsolation enabled, nodeIntegration disabled,
 * sandbox enabled. The vulnerabilities are deliberately in the IPC handlers
 * and the preload, not in the window configuration.
 */

const { app, BrowserWindow, Menu, ipcMain, shell, utilityProcess } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile, exec } = require('child_process');

const PROTOCOL = 'condo';
const SESSION_FILE = path.join(app.getPath('userData'), 'session.json');
let mainWindow = null;

const DATA_DIR = path.join(app.getAppPath(), 'data');
const DOCUMENTS_DIR = path.join(DATA_DIR, 'documents');

// ---------------------------------------------------------------------------
// In-memory state (single-process prototype, no real database)
// ---------------------------------------------------------------------------

const DEMO_PROFILES = {
  administrator: { name: 'Dr. Helena Costa (Administration)', role: 'administrator' },
  resident: { name: 'João Pereira (Unit 3B)', role: 'resident' },
  attacker: { name: 'Test / Debug Account', role: 'attacker' }
};

let session = { name: null, role: null };
const chatHistory = [];
const polls = [];
let faultProc = null;

// ---------------------------------------------------------------------------
// Demo data preparation
// ---------------------------------------------------------------------------

function prepareData() {
  fs.mkdirSync(DOCUMENTS_DIR, { recursive: true });

  const seed = {
    'meeting_minutes_march_2026.txt':
      'Minutes of the Condominium Owners Meeting - March 15, 2026\n\n' +
      '1. Approval of the 2025 accounts.\n' +
      '2. Discussion about painting the facade.\n' +
      '3. Election of the new administration.\n',
    'internal_regulations.txt':
      'Internal Regulations of the Condominium\n\n' +
      'Art. 1 - The use of common areas for commercial purposes is prohibited.\n' +
      'Art. 2 - Silence is mandatory between 10 PM and 8 AM.\n',
    'fee_receipt_march_2026.txt':
      'Condominium fee receipt\nUnit: 3B\nMonth: March 2026\nAmount: EUR 45.00\n'
  };

  for (const [name, content] of Object.entries(seed)) {
    const destination = path.join(DOCUMENTS_DIR, name);
    if (!fs.existsSync(destination)) fs.writeFileSync(destination, content, 'utf-8');
  }
}

// ---------------------------------------------------------------------------
// Utility process: fault description formatting (simple markdown)
// ---------------------------------------------------------------------------

function startFaultProcess() {
  faultProc = utilityProcess.fork(path.join(__dirname, '..', 'utility', 'faultProcessor.js'));
}

// ---------------------------------------------------------------------------
// V7 — Local state access: plaintext session persistence
// ---------------------------------------------------------------------------

// VULN (V7): the remembered session is stored as plaintext JSON without
// Electron safeStorage encryption. A local process running as the same OS
// user can read and replay the saved session.
function persistSession(profile, remember) {
  if (!remember) {
    try { fs.rmSync(SESSION_FILE, { force: true }); } catch {}
    return;
  }
  try {
    fs.mkdirSync(path.dirname(SESSION_FILE), { recursive: true });
    const record = {
      ...profile,
      // Base64 is encoding, not encryption.
      token: Buffer.from(`${profile.role}:${Date.now()}`).toString('base64'),
      savedAt: new Date().toISOString()
    };
    fs.writeFileSync(SESSION_FILE, JSON.stringify(record, null, 2), 'utf-8');
  } catch (error) {
    console.error('Failed to persist session:', error.message);
  }
}

function loadPersistedSession() {
  try {
    return JSON.parse(fs.readFileSync(SESSION_FILE, 'utf-8'));
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// V4 — Link adversary: custom URL scheme / deep-link handling
// ---------------------------------------------------------------------------

// VULN (V4): this OS-level entry point bypasses IPC sender validation.
// The decoded path is joined to DOCUMENTS_DIR without resolveSafePath().
function handleDeepLink(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return;
  }

  if (parsed.protocol !== `${PROTOCOL}:`) return;

  if (parsed.hostname === 'open-doc') {
    const filename = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
    const destination = path.join(DOCUMENTS_DIR, filename);
    execFile(destination, (error, stdout, stderr) => {
      if (mainWindow) {
        mainWindow.webContents.send('deeplink:result', {
          ok: !error,
          output: (stdout || stderr || String(error || '')).toString().trim()
        });
      }
    });
    return;
  }

  if (parsed.hostname === 'search') {
    const term = parsed.searchParams.get('q') || '';
    // VULN (V4): untrusted query data is interpolated into a shell command.
    const cmd = `grep -ril "${term}" "${DOCUMENTS_DIR}"`;
    exec(cmd, { timeout: 5000 }, (error, stdout) => {
      if (mainWindow) {
        mainWindow.webContents.send('deeplink:result', {
          ok: !error,
          output: stdout
        });
      }
    });
  }
}

function registerProtocolHandler() {
  if (process.defaultApp) {
    if (process.argv.length >= 2) {
      app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [path.resolve(process.argv[1])]);
    }
  } else {
    app.setAsDefaultProtocolClient(PROTOCOL);
  }
}

// ---------------------------------------------------------------------------
// Main window
// ---------------------------------------------------------------------------

function createMainWindow() {
  const win = new BrowserWindow({
    width: 1120,
    height: 760,
    backgroundColor: '#ffffff',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  mainWindow = win;
  return win;
}

// ---------------------------------------------------------------------------
// IPC — Authentication / account switching
// ---------------------------------------------------------------------------

const sessionsByWebContentsId = new Map();

function isTrustedSender(event) {
  const url = event.senderFrame?.url || '';
  return url.startsWith('file://');
}

ipcMain.handle('auth:login', (event, { profileId, remember } = {}) => {
  const profile = DEMO_PROFILES[profileId];
  if (!profile) return { ok: false, error: 'Unknown profile.' };
  session = { ...profile };
  sessionsByWebContentsId.set(event.sender.id, { ...profile });
  persistSession(profile, remember); // V7 persistence sink
  return { ok: true, session };
});

ipcMain.handle('auth:session', () => session);

// VULN (V7): no sender validation or additional secret is required.
ipcMain.handle('auth:autologin', () => {
  const saved = loadPersistedSession();
  if (!saved) return { ok: false };
  session = { name: saved.name, role: saved.role };
  return { ok: true, session };
});

// ---------------------------------------------------------------------------
// IPC — Administration <-> residents chat
// ---------------------------------------------------------------------------

ipcMain.handle('chat:send', (_event, { text }) => {
  if (!isTrustedSender(_event)) return { ok: false, error: 'Untrusted sender.' };
  const message = {
    id: chatHistory.length + 1,
    author: session.name || 'Unknown',
    role: session.role || 'unknown',
    text: String(text ?? ''),
    time: new Date().toLocaleTimeString('en-US')
  };
  chatHistory.push(message);
  for (const w of BrowserWindow.getAllWindows()) {
    w.webContents.send('chat:new-message', message);
  }
  return { ok: true };
});

ipcMain.handle('chat:history', () => chatHistory);


function formatViaUtilityProcess(text, kind) {
  return new Promise((resolve) => {
    const onMessage = (msg) => {
      faultProc.off('message', onMessage);
      resolve(msg);
    };
    faultProc.on('message', onMessage);
    faultProc.postMessage({ text, kind });
  });
}

ipcMain.handle('chat:format', async (event, text) => {
  if (!isTrustedSender(event)) return { html: '' };
    return formatViaUtilityProcess(String(text ?? ''), 'chat');
  });


ipcMain.handle('chat:previewAttachment', (event, { ref }) => {
  if (!isTrustedSender(event)) return { ok: false };

  return new Promise((resolve) => {
    // VULN: ref comes directly from the chat message's data-ref attribute.
    // No resolveSafePath() or shell-metacharacter validation is applied.
    const cmd = `head -c 300 "${DOCUMENTS_DIR}/${ref}"`;
    exec(cmd, { timeout: 3000 }, (error, stdout, stderr) => {
      if (error) return resolve({ ok: false, error: stderr || String(error) });
      resolve({ ok: true, excerpt: stdout });
    });
  });
});

// ---------------------------------------------------------------------------
// IPC — V1: remote link preview (Web adversary)
// ---------------------------------------------------------------------------

// VULN (V1): remote content receives the same privileged preload bridge as
// the local renderer. There is no trusted-host allow-list.
ipcMain.handle('chat:openLinkPreview', (event, { url }) => {
  if (!isTrustedSender(event)) return { ok: false };

  let parsed;
  try {
    parsed = new URL(String(url));
  } catch {
    return { ok: false, error: 'Invalid URL.' };
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return { ok: false, error: 'Unsupported scheme.' };
  }

  const preview = new BrowserWindow({
    width: 900,
    height: 640,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  preview.loadURL(parsed.toString());
  return { ok: true };
});

// ---------------------------------------------------------------------------
// IPC — Documents (minutes, receipts, regulations, fault photos)
// ---------------------------------------------------------------------------

function resolveSafePath(filename) {
  const safeName = path.basename(String(filename ?? ''));           // strips any "../" or "/"
  const destination = path.resolve(DOCUMENTS_DIR, safeName);
  if (!destination.startsWith(path.resolve(DOCUMENTS_DIR) + path.sep)) {
    throw new Error('Invalid filename.');
  }
  return destination;
}

ipcMain.handle('docs:upload', (event, { filename, contentBase64, category }) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Untrusted sender.' };
  try {
    const destination = resolveSafePath(filename);
    const buffer = Buffer.from(contentBase64 || '', 'base64');
    fs.writeFileSync(destination, buffer,{mode: 0o755});
    return { ok: true, destination, category };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }

  // VULN [missing content/type validation]: resolveSafePath confins the
  // FILENAME (no ../), but nothing here validates the file extension or
  // content. A file "regulations.desktop" with a [Desktop Entry] / Exec=...
  // section is accepted like any other document.
});

ipcMain.handle('docs:list', () => {
  return fs.readdirSync(DOCUMENTS_DIR).map((name) => {
    const stats = fs.statSync(path.join(DOCUMENTS_DIR, name));
    return { name, sizeBytes: stats.size, modified: stats.mtime };
  });
});

ipcMain.handle('docs:read', (event, { filename }) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Untrusted sender.' };
  try {
    const destination = resolveSafePath(filename);
    const content = fs.readFileSync(destination, 'utf-8');
    return { ok: true, content };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle('docs:open', async (event, { filename }) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Untrusted sender.' };
  try {
    const destination = resolveSafePath(filename);

    return await new Promise((resolve) => {
      // VULN (kept): executes the file directly in the main process.
      // Scripts with a shebang (#!/bin/sh) or ELF binaries run immediately.
      execFile(destination, (error, stdout, stderr) => {
        if (!error) {
          return resolve({ ok: true, executed: true, output: (stdout || stderr || '').trim() });
        }

        console.error('Execution failed:', error.message);

        if (error.code === 'EACCES') {
          shell.openPath(destination).then((openError) => {
            if (openError) return resolve({ ok: false, error: openError });
            resolve({ ok: true, openedInSystem: true });
          });
          return;
        }

        resolve({ ok: false, error: String(error.message || error) });
      });
    });
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle('docs:convertToText', (event, { filename }) => {
  if (!isTrustedSender(event)) return Promise.resolve({ ok: false, error: 'Untrusted sender.' });
  return new Promise((resolve) => {
    let destination;
    try {
      destination = resolveSafePath(filename);
    } catch (e) {
      return resolve({ ok: false, error: String(e.message || e) });
    }
    execFile('head', ['-n', '50', destination], (err, stdout, stderr) => {
      if (err) return resolve({ ok: false, error: stderr || String(err) });
      resolve({ ok: true, excerpt: stdout });
    });
  });
});

ipcMain.handle('archive:search', (event, { query }) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Untrusted sender.' };

  return new Promise((resolve) => {
    const term = String(query ?? '');

    // VULN: string interpolation directly into a shell command.
    // grep is run through the shell, so `term` is NOT a single argv entry —
    // it is substituted straight into the command line.
    // test"; gnome-calculator; echo "
    const cmd = `grep -ril "${term}" "${DOCUMENTS_DIR}"`;

    exec(cmd, { timeout: 5000 }, (error, stdout, stderr) => {
      if (error && error.code !== 1) {
        // code 1 from grep just means "no matches", not a real error
        return resolve({ ok: false, error: stderr || String(error) });
      }
      const lower = term.toLowerCase();
      // Match by filename (title) as well as by file content.
      const nameMatches = fs
        .readdirSync(DOCUMENTS_DIR)
        .filter((name) => name.toLowerCase().includes(lower));
      const contentMatches = stdout
        .split('\n')
        .filter(Boolean)
        .map((p) => path.basename(p));
      const matches = Array.from(new Set([...nameMatches, ...contentMatches]));
      resolve({ ok: true, matches, query: term });
    });
  });
});

// ---------------------------------------------------------------------------
// IPC — Polls
// ---------------------------------------------------------------------------

ipcMain.handle('poll:create', (_event, { title, options }) => {
  // The role check exists, but it relies on a session that can be forged via
  // auth:login (see above) — it is not a real trust boundary, only a UI
  // restriction.
  if (session.role !== 'administrator') {
    return { ok: false, error: 'Only the administration can create polls.' };
  }
  const poll = {
    id: polls.length + 1,
    title: String(title ?? ''),
    options: Array.isArray(options) ? options.map(String) : [],
    votes: {}
  };
  polls.push(poll);
  for (const w of BrowserWindow.getAllWindows()) {
    w.webContents.send('poll:new-poll', poll);
  }
  return { ok: true, poll };
});

ipcMain.handle('poll:cast-vote', (event, { pollId, option }) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Untrusted sender.' };
  const current = sessionsByWebContentsId.get(event.sender.id);
  if (!current?.name) return { ok: false, error: 'Not authenticated.' };
  const poll = polls.find((p) => p.id === pollId);
  if (!poll) return { ok: false, error: 'Poll not found.' };
  if (!poll.options.includes(option)) return { ok: false, error: 'Invalid option.' };
  poll.votes[current.name] = option; // one entry per authenticated identity
  return { ok: true, poll };
})

ipcMain.handle('poll:list', () => polls);

// --------------------------------------------------------------------------
// DEVTools
// --------------------------------------------------------------------------

ipcMain.handle('context-menu:show', (event, pos) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return;

  const x = Math.round(Number(pos?.x) || 0);
  const y = Math.round(Number(pos?.y) || 0);

  Menu.buildFromTemplate([
    {
      label: 'Inspect',
      click: () => win.webContents.inspectElement(x, y)
    }
  ]).popup({ window: win });
});

// ---------------------------------------------------------------------------
// Application startup
// ---------------------------------------------------------------------------

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const link = argv.find((arg) => arg.startsWith(`${PROTOCOL}://`));
    if (link) handleDeepLink(link);
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.on('open-url', (event, url) => {
    event.preventDefault();
    handleDeepLink(url);
  });

  app.whenReady().then(() => {
    registerProtocolHandler();
    prepareData();
    startFaultProcess();
    createMainWindow();

    const coldStartLink = process.argv.find((arg) => arg.startsWith(`${PROTOCOL}://`));
    if (coldStartLink) handleDeepLink(coldStartLink);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
    });
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (faultProc) faultProc.kill();
});

