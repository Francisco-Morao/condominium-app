/**
 * Condominium App — main process
 * ------------------------------------------------
 * Academic prototype, intentionally insecure at several specific points,
 * built to serve as a test target for static analysis tools (Joern/CodeQL)
 * within the scope of a thesis on vulnerability detection in Electron
 * applications.
 *
 * WARNING: This application contains intentionally introduced
 * vulnerabilities (marked with "// VULN:" next to the relevant code, with a
 * reference to the FA/C/M source/sink catalog). Do NOT use in production or
 * expose to untrusted networks.
 *
 * The main window configuration (webPreferences) follows Electron's security
 * recommendations — contextIsolation enabled, nodeIntegration disabled,
 * sandbox enabled. The vulnerabilities are deliberately in the IPC handlers
 * and the preload, not in the window configuration.
 */

const { app, BrowserWindow, ipcMain, shell, utilityProcess } = require('electron');
const path = require('path');
const fs = require('fs');
const { exec } = require('child_process');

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
  return win;
}

// ---------------------------------------------------------------------------
// IPC — Authentication / account switching
// ---------------------------------------------------------------------------

ipcMain.handle('auth:login', (_event, profileId) => {
  // VULN [broken trust boundary, cf. catalog section M / IPC golden rule]:
  // the main process accepts any profileId coming from the renderer without a
  // password or external verification. Combined with the generic passthrough
  // exposed in the preload (see preload.js), any script running in the
  // renderer can become "administrator" by calling directly from the DevTools
  // console:
  //   window.condoAPI.invoke('auth:login', 'administrator')
  // without ever going through the login screen.
  const profile = DEMO_PROFILES[profileId];
  if (!profile) return { ok: false, error: 'Unknown profile.' };
  session = { ...profile };
  return { ok: true, session };
});

ipcMain.handle('auth:session', () => session);

// ---------------------------------------------------------------------------
// IPC — Administration <-> residents chat
// ---------------------------------------------------------------------------

ipcMain.handle('chat:send', (_event, { text }) => {
  // VULN [C1d -> root-source]: 'text' comes directly from a <textarea>
  // filled in by the user, without any validation or sanitization here in
  // the main process. The real terminal sink only happens in the renderer,
  // when the message is inserted via innerHTML (see renderer.js,
  // function addMessageToDOM — DOM-based Script Exec.).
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

// ---------------------------------------------------------------------------
// IPC — Documents (minutes, receipts, regulations, fault photos)
// ---------------------------------------------------------------------------

ipcMain.handle('docs:upload', (_event, { filename, contentBase64, category }) => {
  // VULN [File System Write sink, attacker-controlled path]: filename is used
  // directly in path.join without validating directory traversal.
  // PoC: filename = "../../../../file_outside_folder.txt"
  const destination = path.join(DOCUMENTS_DIR, filename);
  const buffer = Buffer.from(contentBase64 || '', 'base64');
  fs.writeFileSync(destination, buffer);
  return { ok: true, destination, category };
});

ipcMain.handle('docs:list', () => {
  return fs.readdirSync(DOCUMENTS_DIR).map((name) => {
    const stats = fs.statSync(path.join(DOCUMENTS_DIR, name));
    return { name, sizeBytes: stats.size, modified: stats.mtime };
  });
});

ipcMain.handle('docs:read', (_event, { filename }) => {
  // VULN [FA-AUTOLOAD-1, conditional -> path traversal / arbitrary read]:
  // filename is not validated against ".." nor against absolute paths.
  // PoC: filename = "../../../../../../etc/passwd"
  try {
    const destination = path.join(DOCUMENTS_DIR, filename);
    const content = fs.readFileSync(destination, 'utf-8');
    return { ok: true, content };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle('docs:open', (_event, { filename }) => {
  // VULN [External Open Service sink]: same directory traversal problem as
  // docs:read, but here the resulting file is handed directly to the OS via
  // shell.openPath.
  const destination = path.join(DOCUMENTS_DIR, filename);
  shell.openPath(destination);
  return { ok: true };
});

ipcMain.handle('docs:convertToText', (_event, { filename }) => {
  // VULN [Command Execution sink]: filename is concatenated directly inside
  // a shell string passed to exec(), instead of using execFile()/spawn() with
  // separate arguments. Allows arbitrary command injection.
  // PoC (Linux/macOS): filename = a.txt"; touch /tmp/pwned; echo "
  return new Promise((resolve) => {
    const destination = path.join(DOCUMENTS_DIR, filename);
    const command = `head -n 50 "${destination}"`;
    exec(command, (err, stdout, stderr) => {
      if (err) return resolve({ ok: false, error: stderr || String(err) });
      resolve({ ok: true, excerpt: stdout });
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

ipcMain.handle('poll:cast-vote', (_event, { pollId, option }) => {
  // VULN [weak identity]: the voter is identified only by the name of the
  // current in-memory session, which can be recreated at will via auth:login,
  // allowing multiple votes with different "identities".
  const poll = polls.find((p) => p.id === pollId);
  if (!poll) return { ok: false, error: 'Poll not found.' };
  poll.votes[session.name || 'anonymous'] = option;
  return { ok: true, poll };
});

ipcMain.handle('poll:list', () => polls);

// ---------------------------------------------------------------------------
// IPC — Faults (simple markdown description, processed in the Utility Process)
// ---------------------------------------------------------------------------

ipcMain.handle('fault:format', (_event, { text }) => {
  return new Promise((resolve) => {
    const onReceive = (message) => {
      faultProc.off('message', onReceive);
      resolve({ ok: true, html: message.html });
    };
    faultProc.on('message', onReceive);
    faultProc.postMessage({ text: String(text ?? '') });
  });
});

// ---------------------------------------------------------------------------
// Application startup
// ---------------------------------------------------------------------------

app.whenReady().then(() => {
  prepareData();
  startFaultProcess();
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (faultProc) faultProc.kill();
});
