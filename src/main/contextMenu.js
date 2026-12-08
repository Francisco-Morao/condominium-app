const { BrowserWindow, Menu, ipcMain } = require('electron');

function registerContextMenuHandlers() {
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
}

module.exports = { registerContextMenuHandlers };
