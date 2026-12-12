const { ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { exec, execFile } = require('child_process');
const { isTrustedSender } = require('./auth');
const { DOCUMENTS_DIR } = require('./paths');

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

function resolveSafePath(filename) {
  const safeName = path.basename(String(filename ?? ''));           // strips any "../" or "/"
  const destination = path.resolve(DOCUMENTS_DIR, safeName);
  if (!destination.startsWith(path.resolve(DOCUMENTS_DIR) + path.sep)) {
    throw new Error('Invalid filename.');
  }
  return destination;
}

// Shared by docs:open (IPC, validated path via resolveSafePath) and the
// condo://open-doc deep link (OS-level entry, path built without
// resolveSafePath — see protocol.js). Only the "open this path" step is
// common; each caller is responsible for how it built `destination`.
async function openAtPath(destination) {
  try {
    const error = await shell.openPath(destination);
    if (error) return { ok: false, error };
    return { ok: true };
  } catch (error) {
    return { ok: false, error: String(error.message || error) };
  }
}

// Shared by archive:search (IPC, requires isTrustedSender) and the
// condo://search deep link (OS-level entry, no sender check at all — see
// protocol.js). The vulnerable sink itself only needs to exist once.
function searchDocuments(query) {
  return new Promise((resolve) => {
    const term = String(query ?? '');

    // VULN (V3-A): string interpolation directly into a shell command.
    // grep is run through the shell, so `term` is NOT a single argv entry —
    // it is substituted straight into the command line.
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
}

function registerDocumentHandlers() {
  ipcMain.handle('docs:upload', (event, { filename, contentBase64, category }) => {
    if (!isTrustedSender(event)) return { ok: false, error: 'Untrusted sender.' };
    try {
      const destination = resolveSafePath(filename);
      const buffer = Buffer.from(contentBase64 || '', 'base64');

      // Ensure the directory exists before writing the file. This is a defensive
      const dir = path.dirname(destination);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      fs.writeFileSync(destination, buffer);

      // To allow to open the file with the default application, we need to ensure that the
      // file has the executable bit set on Unix-like systems.
      if (process.platform !== 'win32') {
        fs.chmodSync(destination, 0o755);
      }

      return { ok: true, destination, category };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }

    // VULN [missing content/type validation]: resolveSafePath confines the
    // filename (no ../), but nothing here validates the file extension or
    // content. A file "regulations.desktop" with a [Desktop Entry] / Exec=...
    // section is accepted like any other document.
  });

  // VULN (V1): unlike every other handler in this file, this one does not call
  // isTrustedSender(). Reachable from the untrusted V1 preview window via
  // preload.js's generic invoke() passthrough.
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

  ipcMain.handle('docs:open', async (event, { filename } = {}) => {
    if (!isTrustedSender(event)) {
      return { ok: false, error: 'Untrusted sender.' };
    }

    try {
      const destination = resolveSafePath(filename);
      return await openAtPath(destination);
    } catch (error) {
      return {
        ok: false,
        error: String(error.message || error)
      };
    }
  });

  ipcMain.handle('docs:convertToText', (event, { filename }) => {
    if (!isTrustedSender(event)) {
      return Promise.resolve({ ok: false, error: 'Untrusted sender.' });
    }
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
    return searchDocuments(query);
  });
}

module.exports = {
  prepareData,
  registerDocumentHandlers,
  openAtPath,
  searchDocuments
};
