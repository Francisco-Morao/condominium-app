const { BrowserWindow } = require('electron');
const path = require('path');

function createMainWindow() {
  // Create the window. Electron starts a separate renderer process for it.
  const win = new BrowserWindow({
    width: 1120,
    height: 760,
    backgroundColor: '#ffffff',
    autoHideMenuBar: true, // hide the menu bar (Alt shows it)
    webPreferences: {
      // Script the renderer runs before the page; exposes window.condoAPI.
      // path.join builds the absolute path: src/main -> src/preload/preload.js
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true, // preload and page run in separate JS contexts
      nodeIntegration: false, // page has no access to Node.js (cannot do require)
      sandbox: true           // renderer runs in an OS-level sandbox
    }
  });

  // Load the page as file://.../src/renderer/index.html
  // (runs the preload first, then the HTML, CSP and ui.js).
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  return win;
}

module.exports = { createMainWindow };
