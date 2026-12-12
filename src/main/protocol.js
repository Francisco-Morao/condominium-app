const { app } = require('electron');
const path = require('path');
const { DOCUMENTS_DIR } = require('./paths');
const { openAtPath, searchDocuments } = require('./documents');

const PROTOCOL = 'condo';

function sendResult(getMainWindow, result) {
  const mainWindow = getMainWindow();
  if (mainWindow) {
    mainWindow.webContents.send('deeplink:result', result);
  }
}

// VULN (V4): this OS-level entry point bypasses IPC sender validation.
// Both branches below reuse the actual sink from documents.js (openAtPath,
// searchDocuments) instead of duplicating it — but this entry calls them
// directly, with no isTrustedSender() check and, for open-doc, no
// resolveSafePath() on the path it builds.
function handleDeepLink(rawUrl, getMainWindow) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return;
  }

  if (parsed.protocol !== `${PROTOCOL}:`) return; // Not a condo:// URL.

  if (parsed.hostname === 'open-doc') {
    // Remove leading slashes from pathname and decode URI components to get the filename.
    // Example: condo://open-doc/%2E%2E%2Fsecret.txt becomes ../secret.txt.
    const filename = decodeURIComponent(
      parsed.pathname.replace(/^\/+/, '')
    );

    // VULN (V4-A): no resolveSafePath() here, unlike docs:open's IPC path.
    // "filename" can contain "../" and escape DOCUMENTS_DIR.
    const destination = path.join(DOCUMENTS_DIR, filename);

    openAtPath(destination).then((result) => {
      sendResult(getMainWindow, {
        ok: result.ok,
        output: result.ok ? 'File opened successfully.' : result.error
      });
    });

    return;
  }

  if (parsed.hostname === 'search') {
    const term = parsed.searchParams.get('q') || '';

    // VULN (V4-B): same vulnerable sink as archive:search (V3-A), but
    // reached here with no isTrustedSender() check at all.
    searchDocuments(term).then((result) => {
      sendResult(getMainWindow, {
        ok: result.ok,
        output: result.ok ? result.matches.join('\n') : result.error
      });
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
