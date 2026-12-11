const { BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const { exec } = require('child_process');
const state = require('./state');
const { isTrustedSender } = require('./auth');
const { DOCUMENTS_DIR } = require('./paths');
const chatHistory = [];

function formatViaUtilityProcess(getFaultProcess, text, kind) {
  const faultProc = getFaultProcess();
  return new Promise((resolve) => {
    const onMessage = (msg) => {
      faultProc.off('message', onMessage);
      resolve(msg);
    };
    faultProc.on('message', onMessage);
    faultProc.postMessage({ text, kind });
  });
}

function registerChatHandlers({ getFaultProcess }) {
  ipcMain.handle('chat:send', (_event, { text }) => {
    if (!isTrustedSender(_event)) return { ok: false, error: 'Untrusted sender.' };
    const message = {
      id: chatHistory.length + 1,
      author: state.session.name || 'Unknown',
      role: state.session.role || 'unknown',
      text: String(text ?? ''),
      time: new Date().toLocaleTimeString('en-US')
    };
    chatHistory.push(message);
    for (const w of BrowserWindow.getAllWindows()) {
      w.webContents.send('chat:new-message', message);
    }
    return { ok: true };
  });

  // VULN (V1): unlike every other handler in this file, this one does not call
  // isTrustedSender(). Reachable from the untrusted V1 preview window via
  // preload.js's generic invoke() passthrough.
  ipcMain.handle('chat:history', () => chatHistory);

  ipcMain.handle('chat:format', async (event, text) => {
    if (!isTrustedSender(event)) return { html: '' };
    return formatViaUtilityProcess(getFaultProcess, String(text ?? ''), 'chat');
  });

  ipcMain.handle('chat:previewAttachment', (event, { ref }) => {
    if (!isTrustedSender(event)) return { ok: false };

    return new Promise((resolve) => {
      // VULN (V3-B): ref comes directly from the chat message's data-ref attribute.
      // No resolveSafePath() or shell-metacharacter validation is applied.
      let cmd;
      if (process.platform === 'linux') {
        cmd = `head -c 300 "${DOCUMENTS_DIR}/${ref}"`;
      } else if (process.platform === 'win32') {
        cmd = `more "${DOCUMENTS_DIR}\\${ref}"`;
      }

      exec(cmd, { timeout: 3000 }, (error, stdout, stderr) => {
        if (error) return resolve({ ok: false, error: stderr || String(error) });
        resolve({ ok: true, excerpt: stdout });
      });
    });
  });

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
    // VULN (V8): accepting the file: scheme here lets this privileged preview
    // window load ANY local page, including benign pages that belong to OTHER
    // applications installed on the machine. That foreign page runs in a window
    // that shares preload.js, so it receives window.condoAPI. See the XGuard
    // paper (CCS 2022) Sec. 2.3 and exploits/v8-foreign-app-script-injection.md.
    if (!['http:', 'https:', 'file:'].includes(parsed.protocol)) {
      return { ok: false, error: 'Unsupported scheme.' };
    }

    const preview = new BrowserWindow({
      width: 900,
      height: 640,
      webPreferences: {
        preload: path.join(__dirname, '..', 'preload', 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    });

    preview.loadURL(parsed.toString());
    return { ok: true };
  });
}

module.exports = { registerChatHandlers };
