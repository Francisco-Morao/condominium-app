const { app, BrowserWindow, utilityProcess } = require('electron');
const path = require('path');
const { registerAuthHandlers } = require('./auth');
const { registerChatHandlers } = require('./chat');
const { prepareData, registerDocumentHandlers } = require('./documents');
const { registerPollHandlers } = require('./polls');
const { handleDeepLink, registerProtocolHandler, PROTOCOL } = require('./protocol');
const { createMainWindow } = require('./windows');
const { registerContextMenuHandlers } = require('./contextMenu');

let mainWindow = null;
let faultProc = null;

const getMainWindow = () => mainWindow;
const handleIncomingDeepLink = (url) => handleDeepLink(url, getMainWindow);

registerAuthHandlers();
registerChatHandlers({
  getFaultProcess: () => faultProc
});
registerDocumentHandlers();
registerPollHandlers();
registerContextMenuHandlers();

function startFaultProcess() {
  faultProc = utilityProcess.fork(path.join(__dirname, '..', 'utility', 'faultProcessor.js'));
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  // for windows/linux
  app.on('second-instance', (_event, argv) => {
    const link = argv.find((arg) => arg.startsWith(`${PROTOCOL}://`));
    if (link) handleIncomingDeepLink(link);
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  // for macOS
  app.on('open-url', (event, url) => {
    event.preventDefault();
    handleIncomingDeepLink(url);
  });

  app.whenReady().then(() => {
    registerProtocolHandler(); // Register in the OS the custom protocol handler (condo://) for deep links.
    prepareData();
    startFaultProcess(); // Start the utility process that formats chat messages and previews attachments.
    mainWindow = createMainWindow();

    const coldStartLink = process.argv.find((arg) => arg.startsWith(`${PROTOCOL}://`));
    if (coldStartLink) handleIncomingDeepLink(coldStartLink);

    // On macOS, re-create a window in the app when the dock icon is clicked and there are no other windows open.
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        mainWindow = createMainWindow();
      }
    });
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (faultProc) faultProc.kill();
});
