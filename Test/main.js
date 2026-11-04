const { app, BrowserWindow, ipcMain, dialog, Menu} = require('electron')
const path = require('node:path')
const fs = require('node:fs/promises')

async function handleFileOpen () {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    properties: ['openFile']
  })
  if (canceled || filePaths.length === 0) return null

  const filePath = filePaths[0]
  const content = await fs.readFile(filePath, 'utf8')
  return { filePath, content }
}

function handleSetTitle(event, title) {
    const webContents = event.sender
    const win = BrowserWindow.fromWebContents(webContents)
    win.setTitle(title)
}

function createWindow() {
    const mainWindow = new BrowserWindow({
        width: 800,
        height: 600,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true
        }
    })
    
    const menu = Menu.buildFromTemplate([{
        label: app.name,
        submenu: [
            { click: () => mainWindow.webContents.send('update-counter', 1), label: 'Increment' },
            { click: () => mainWindow.webContents.send('update-counter', -1), label: 'Decrement' }
        ]
    }])

    Menu.setApplicationMenu(menu)
    mainWindow.loadFile('index.html')

    // Open the DevTools.
    mainWindow.webContents.openDevTools()

}

app.whenReady().then(() => {
    ipcMain.handle('ping', () => 'pong')
    ipcMain.on('set-title', handleSetTitle)
    ipcMain.handle('dialog:openFile', handleFileOpen)
    ipcMain.on('counter-value', (_event, value) => {
        console.log(value) // will print value to Node console
    })
    createWindow()
    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) 
            createWindow()
    })
    
})

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin'){ 
        console.log('All windows closed, quitting app.')
        app.quit()
    }
})