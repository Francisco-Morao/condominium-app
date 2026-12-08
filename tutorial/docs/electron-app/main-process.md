# The main process

The main process is the desktop application's trusted coordinator. In this
repository it is `src/main/main.js`, selected by the `main` field in
`package.json`. It coordinates application startup and registers feature
modules for windows, IPC handlers, protocol handling, and local operations.

## Application lifecycle

Electron's `app` object controls the lifetime of the process. This app asks
for a single-instance lock, waits for `app.whenReady()`, prepares its local
demo data, starts its utility process, then creates the main window. It also
handles activation, macOS URL-open events, second-instance launches, and
window shutdown.

The single-instance lock matters to deep links: a second launch can deliver a
`condo://` URL to the already-running process.

## Creating a window

`createMainWindow()` creates the primary `BrowserWindow` and loads a local
HTML file:

```js
const win = new BrowserWindow({
  width: 1120,
  height: 760,
  webPreferences: {
    preload: path.join(__dirname, '..', 'preload', 'preload.js'),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true
  }
});

win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
```

The `preload` path is resolved from the main-process directory. The renderer
is a local page rather than remote website content. The combination of
context isolation, disabled Node integration, and sandboxing is the app's
baseline window configuration; see the [security walkthrough](../vulns/index.md)
for the separate issues deliberately built into this research target.

## IPC handlers

The main process registers request handlers with `ipcMain.handle(channel,
handler)`. The paired preload uses `ipcRenderer.invoke(channel, data)`.
Handlers return values (including promises) back to the renderer.

| Feature | Example channel | Main-process work |
|---|---|---|
| Authentication | `auth:login` | Validates input and checks the local demo password hash. |
| Remembered session | `auth:autologin` | Decrypts and checks the remembered session with Electron `safeStorage`. |
| Chat | `chat:send`, `chat:history` | Maintains in-memory chat history and sends new-message events to windows. |
| Chat formatting | `chat:format` | Sends text to the utility process and returns formatted HTML. |
| Documents | `docs:list`, `docs:read`, `docs:upload`, `docs:open` | Reads and writes files in the documents directory or asks the OS to open one. |
| Archive | `archive:search` | Searches document names and contents. |
| Polls | `poll:create`, `poll:cast-vote`, `poll:list` | Maintains poll state and persists it locally. |
| Context menu | `context-menu:show` | Displays a native menu and can open DevTools inspection. |

This is a prototype, not a general-purpose authorization design. In
particular, the source contains handlers that intentionally omit the sender
check used by other handlers. Do not copy those exceptions into a real app.
The [vulnerability pages](../vulns/index.md) document them in the context of
the research exercise.

## Events back to the renderer

For one-way updates, the main process can send messages using a window's
`webContents.send(channel, data)`. The app uses this for new chat messages,
new polls, and deep-link results. The preload subscribes to those events and
passes the data to renderer callbacks.

`BrowserWindow` represents a desktop window; `webContents` represents the
Chromium page loaded inside it. The main process uses `BrowserWindow` to
create windows and find all open windows, and `webContents` to send renderer
events.

## Utility process

The app starts `src/utility/faultProcessor.js` with Electron's
`utilityProcess.fork()`. The main process sends a formatting request through
the utility process message port and returns its response to the renderer.
This keeps that text-processing task out of the main process.

The utility process is not the renderer and not a server. It is a separate
Electron-managed process with its own code and message channel.

## Files, OS services, and protocol handlers

The main process uses Node's `fs` and `path` modules for local document and
session files. It also uses Electron APIs:

| API | Use in this app |
|---|---|
| `safeStorage` | Encrypts the remembered-session record using OS-backed storage. |
| `shell.openPath()` | Asks the operating system to open a selected document. |
| `app.setAsDefaultProtocolClient()` | Registers the custom `condo://` URL scheme. |
| `utilityProcess` | Starts the separate text formatter. |
| `Menu` | Creates the context menu used for inspection. |

The custom protocol has separate handling for startup URLs, second-instance
URLs, and macOS `open-url` events. Treat every URL component as untrusted
input; the research prototype intentionally demonstrates unsafe cases.

## Where to read the implementation

- Application lifecycle and module registration: `src/main/main.js`
- Window creation: `src/main/windows.js`
- Authentication and session persistence: `src/main/auth.js`
- Chat handlers: `src/main/chat.js`
- Document and archive handlers: `src/main/documents.js`
- Shared application data paths: `src/main/paths.js`
- Poll handlers and persistence: `src/main/polls.js`
- Protocol handling: `src/main/protocol.js`
- Shared in-memory session state: `src/main/state.js`
- Context menu handler: `src/main/contextMenu.js`
- Text formatter: `src/utility/faultProcessor.js`
- Bridge functions visible to the renderer: `src/preload/preload.js`
