const { app } = require('electron');
const path = require('path');
const { execFile, exec } = require('child_process');
const { DOCUMENTS_DIR } = require('./paths');

const PROTOCOL = 'condo';

// VULN (V4): this OS-level entry point bypasses IPC sender validation.
// The decoded path is joined to DOCUMENTS_DIR without resolveSafePath().
function handleDeepLink(rawUrl, getMainWindow) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return;
  }

  if (parsed.protocol !== `${PROTOCOL}:`) return;

  if (parsed.hostname === 'open-doc') {
    const filename = decodeURIComponent(
      parsed.pathname.replace(/^\/+/, '')
    );

    const destination = path.join(DOCUMENTS_DIR, filename);

    try {
      const error = shell.openPath(destination);

      const mainWindow = getMainWindow();

      if (mainWindow) {
        mainWindow.webContents.send('deeplink:result', {
          ok: !error,
          output: error || 'File opened successfully.'
        });
      }
    } catch (error) {
      const mainWindow = getMainWindow();

      if (mainWindow) {
        mainWindow.webContents.send('deeplink:result', {
          ok: false,
          output: String(error.message || error)
        });
      }
    }

    return;
  }

  if (parsed.hostname === 'search') {
    const term = parsed.searchParams.get('q') || '';
    // VULN (V4): untrusted query data is interpolated into a shell command.
    const cmd = `grep -ril "${term}" "${DOCUMENTS_DIR}"`;
    exec(cmd, { timeout: 5000 }, (error, stdout) => {
      const mainWindow = getMainWindow();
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

module.exports = { handleDeepLink, registerProtocolHandler, PROTOCOL };
