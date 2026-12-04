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

const { app, BrowserWindow, Menu, ipcMain, shell, utilityProcess, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile, exec } = require('child_process');
const crypto = require('crypto');
const { promisify } = require('util');

const PROTOCOL = 'condo';
const SESSION_FILE = path.join(app.getPath('userData'), 'session.json');
// VULN (V7): diagnostic log kept for "support purposes", written in plain
// text with the platform's default file permissions (no fs.chmodSync, unlike
// SESSION_FILE below). Any local process/user able to read userData can
// recover every username and password typed into the login form, including
// failed attempts. This is the exact mismatch the thesis flags: the
// developer hardened the remembered session (safeStorage + chmod 0600) but
// left this companion log unprotected.
const AUTH_LOG_FILE = path.join(app.getPath('userData'), 'auth-debug.log');
// VULN (V7-B): the poll feature is presented as a vote, which implies
// secrecy, but votes are persisted mapped to the voter's real name, in plain
// text, with default permissions. A local adversary who can read userData
// learns exactly who voted for what, even though nothing in the IPC surface
// or UI was bypassed to get it.
const POLLS_FILE = path.join(app.getPath('userData'), 'polls.json');
const scrypt = promisify(crypto.scrypt);
const REMEMBERED_SESSION_TTL = 30 * 24 * 60 * 60 * 1000;
let mainWindow = null;

const DATA_DIR = path.join(app.getAppPath(), 'data');
const DOCUMENTS_DIR = path.join(DATA_DIR, 'documents');

// ---------------------------------------------------------------------------
// In-memory state (single-process prototype, no real database)
// ---------------------------------------------------------------------------

const DEMO_USERS = new Map([
  ['admin', {
    username: 'admin',
    name: 'Dr. Helena Costa (Administration)',
    role: 'administrator',
    salt: 'ff129138314b2eaf675aec9ce0b2eda0',
    passwordHash: 'c9a3157e876b29c03cfb2cf59af67ba3d6d97d8a96ee6a05dcfbb60d463608af47261d881aae5cf970459d7551141d0c61ff5cc3b6eb39f5ac9655393c616643'
  }],
  ['resident', {
    username: 'resident',
    name: 'João Pereira (Unit 3B)',
    role: 'resident',
    salt: 'd50361278624138073e85a2bda2aee73',
    passwordHash: '5e6f22585aed5d341bc1ea8334154b499f70dcab8313c2c21687690727128bec53b9ba19ce211dfd42c2c5e94d29f8ae0e163faf70c006ec118d4f36a79fefde'
  }]
]);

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
// Remembered sessions use OS-backed encryption; Linux's basic_text backend is
// intentionally rejected because it does not protect the encryption key.
function isSecureStorageAvailable() {
  if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text') {
    return false;
  }
  return safeStorage.isAsyncEncryptionAvailable();
}

function writeEncryptedSession(encrypted) {
  fs.mkdirSync(path.dirname(SESSION_FILE), { recursive: true });
  fs.writeFileSync(
    SESSION_FILE,
    JSON.stringify({ version: 2, encrypted: encrypted.toString('base64') }),
    'utf-8'
  );
  fs.chmodSync(SESSION_FILE, 0o600);
}

async function persistSession(user) {
  if (!await isSecureStorageAvailable()) {
    throw new Error('OS secure storage is unavailable. Uncheck “Remember me” and try again.');
  }

  const encrypted = await safeStorage.encryptStringAsync(JSON.stringify({
    username: user.username,
    expiresAt: Date.now() + REMEMBERED_SESSION_TTL
  }));
  writeEncryptedSession(encrypted);
}

function clearPersistedSession() {
  fs.rmSync(SESSION_FILE, { force: true });
}

async function loadPersistedSession() {
  if (!fs.existsSync(SESSION_FILE)) return null;

  let record;
  try {
    record = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf-8'));
    if (record.version !== 2 || typeof record.encrypted !== 'string') {
      clearPersistedSession();
      return null;
    }
  } catch (error) {
    console.error('Could not read remembered session:', error.message);
    clearPersistedSession();
    return null;
  }

  if (!await isSecureStorageAvailable()) {
    throw new Error('OS secure storage is unavailable; sign in again.');
  }

  try {
    const decrypted = await safeStorage.decryptStringAsync(Buffer.from(record.encrypted, 'base64'));
    const saved = JSON.parse(decrypted.result);
    const user = DEMO_USERS.get(saved.username);
    if (!user || !Number.isFinite(saved.expiresAt) || saved.expiresAt <= Date.now()) {
      clearPersistedSession();
      return null;
    }
    if (decrypted.shouldReEncrypt) {
      writeEncryptedSession(await safeStorage.encryptStringAsync(decrypted.result));
    }
    return user;
  } catch (error) {
    console.error('Could not restore remembered session:', error.message);
    clearPersistedSession();
    return null;
  }
}

// ---------------------------------------------------------------------------
// V7 — Local adversary: unprotected local state (plaintext credential log)
// ---------------------------------------------------------------------------

function logAuthAttempt(username, password, success) {
  try {
    fs.mkdirSync(path.dirname(AUTH_LOG_FILE), { recursive: true });
    const line = `${new Date().toISOString()} user=${JSON.stringify(username)} ` +
      `password=${JSON.stringify(password)} success=${success}\n`;
    // VULN (V7): appendFileSync uses the OS default mode (no chmod), so the
    // file is world-readable on most default single-user Linux/Windows
    // setups. Compare with writeEncryptedSession(), which explicitly sets
    // 0o600 for the (correctly) encrypted session file.
    fs.appendFileSync(AUTH_LOG_FILE, line, 'utf-8');
  } catch (error) {
    console.error('Could not write auth debug log:', error.message);
  }
}

async function verifyCredentials(username, password) {
  const user = DEMO_USERS.get(username);
  const fallback = DEMO_USERS.get('admin');
  const candidate = user || fallback;
  const derived = await scrypt(password, Buffer.from(candidate.salt, 'hex'), 64);
  const expected = Buffer.from(candidate.passwordHash, 'hex');
  const matches = crypto.timingSafeEqual(derived, expected);
  return Boolean(user && matches);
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

ipcMain.handle('auth:login', async (event, { username, password, remember } = {}) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Untrusted sender.' };
  if (
    typeof username !== 'string' || username.trim().length === 0 || username.length > 64 ||
    typeof password !== 'string' || password.length === 0 || password.length > 256
  ) {
    return { ok: false, error: 'Enter a valid username and password.' };
  }

  try {
    const normalizedUsername = username.trim().toLowerCase();
    const valid = await verifyCredentials(normalizedUsername, password);
    logAuthAttempt(normalizedUsername, password, valid);
    if (!valid) {
      return { ok: false, error: 'Invalid username or password.' };
    }

    const user = DEMO_USERS.get(normalizedUsername);
    if (remember === true) await persistSession(user);
    else clearPersistedSession();

    session = { name: user.name, role: user.role };
    sessionsByWebContentsId.set(event.sender.id, { ...session });
    return { ok: true, session };
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

ipcMain.handle('auth:session', (event) => {
  if (!isTrustedSender(event)) return null;
  return sessionsByWebContentsId.get(event.sender.id) || null;
});

ipcMain.handle('auth:autologin', async (event) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Untrusted sender.' };
  try {
    const user = await loadPersistedSession();
    if (!user) return { ok: false };
    session = { name: user.name, role: user.role };
    sessionsByWebContentsId.set(event.sender.id, { ...session });
    return { ok: true, session };
  } catch (error) {
    console.error('Automatic sign-in failed:', error.message);
    return { ok: false, error: 'Could not restore the remembered session.' };
  }
});

ipcMain.handle('auth:logout', (event) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Untrusted sender.' };
  sessionsByWebContentsId.delete(event.sender.id);
  session = { name: null, role: null };
  try {
    clearPersistedSession();
    return { ok: true };
  } catch (error) {
    console.error('Could not clear remembered session:', error.message);
    return { ok: false, error: 'Signed out, but the remembered session could not be removed.' };
  }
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

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Non-vulnerable viewer used only when execFile() refuses to run the file
// (no exec bit, or not a valid executable/script format). Plain in-app
// rendering avoids depending on whatever the OS has associated with the
// file's extension (e.g. a terminal editor opening with no visible window).
function openInBuiltinViewer(destination) {
  let content;
  try {
    content = fs.readFileSync(destination, 'utf-8');
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }

  const viewer = new BrowserWindow({
    width: 760,
    height: 640,
    title: path.basename(destination),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  const html = `<!doctype html><html><head><meta charset="utf-8">
    <style>body{font:14px/1.5 monospace;margin:0;padding:16px;white-space:pre-wrap;word-break:break-word}</style>
    </head><body>${escapeHtml(content)}</body></html>`;
  viewer.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);

  return { ok: true, openedInViewer: true };
}

ipcMain.handle('docs:open', async (event, { filename }) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Untrusted sender.' };
  try {
    const destination = resolveSafePath(filename);

    return await new Promise((resolve) => {
      // VULN (kept): executes the file directly in the main process.
      // Scripts with a shebang (#!/bin/sh) or ELF binaries run immediately,
      // and this happens regardless of the file's extension: docs:upload
      // writes every uploaded file with mode 0o755, so a ".txt" containing
      // a shebang line is just as executable as a ".sh" would be.
      execFile(destination, (error, stdout, stderr) => {
        if (!error) {
          return resolve({ ok: true, executed: true, output: (stdout || stderr || '').trim() });
        }

        console.error('Execution attempt failed, falling back to viewer:', error.message);

        // Not executable (EACCES) or not a recognized executable/script
        // format (ENOEXEC) -> this is ordinary content, not an attack
        // payload; show it instead of trying to run it again.
        if (error.code === 'EACCES' || error.code === 'ENOEXEC') {
          return resolve(openInBuiltinViewer(destination));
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

function persistPolls() {
  try {
    fs.mkdirSync(path.dirname(POLLS_FILE), { recursive: true });
    // VULN (V7-B): plain JSON, no encryption, default file mode — contrast
    // with writeEncryptedSession() which uses safeStorage + chmod 0600.
    fs.writeFileSync(POLLS_FILE, JSON.stringify(polls, null, 2), 'utf-8');
  } catch (error) {
    console.error('Could not persist polls:', error.message);
  }
}

ipcMain.handle('poll:create', (_event, { title, options }) => {
  // This prototype's demo roles are not a production authorization system.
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
  persistPolls();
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
  poll.votes[current.name] = option; // one entry per authenticated identity, kept in plain text (see persistPolls)
  persistPolls();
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