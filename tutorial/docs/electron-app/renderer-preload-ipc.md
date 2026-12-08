# Renderer, preload, and IPC

These three pieces form the user-interface boundary of the application:

1. The **renderer** displays the interface and handles browser events.
2. The **preload** exposes selected operations to that page.
3. The **context bridge** transfers those operations into the isolated
   renderer world.

## Renderer: the UI

The UI is ordinary HTML, CSS, and JavaScript:

| File | Role |
|---|---|
| `src/renderer/index.html` | Login form, navigation, chat, documents, and polls markup. |
| `src/renderer/styles.css` | Layout, colors, buttons, and visibility classes. |
| `src/renderer/renderer.js` | Login flow, UI state, event listeners, and calls to `window.condoAPI`. |

The HTML includes a Content Security Policy, local CSS, and the renderer
script. The renderer does not use `require()` to access Node.js. Instead, it
calls the API exposed by preload, for example:

```js
const result = await window.condoAPI.login(username, password, remember);
```

The renderer owns presentation and client-side state. It does not get to
choose arbitrary filesystem paths or call Electron's `shell` module directly.
The main process must still validate requests; a renderer check is not a
security boundary.

## Preload and context bridge

`src/preload/preload.js` imports `contextBridge` and `ipcRenderer`, then exposes
`condoAPI` in the page's main world. A wrapper binds a named UI operation to a
specific channel:

```js
contextBridge.exposeInMainWorld('condoAPI', {
  login: (username, password, remember) =>
    ipcRenderer.invoke('auth:login', { username, password, remember }),
  listDocuments: () => ipcRenderer.invoke('docs:list'),
  onNewMessage: (callback) =>
    ipcRenderer.on('chat:new-message', (_event, message) => callback(message))
});
```

`contextBridge` does not mean that the renderer receives all of Node.js. It
exposes only the object and functions the preload chooses to publish.
`ipcRenderer.invoke()` sends a request and resolves with the main handler's
result. `ipcRenderer.on()` subscribes to an event sent by the main process.

### Functions exposed as `window.condoAPI`

| Area | API functions |
|---|---|
| Authentication | `login`, `tryAutoLogin`, `currentSession`, `logout` |
| Chat | `sendMessage`, `chatHistory`, `formatChatMessage`, `onNewMessage`, `previewAttachment`, `openLinkPreview` |
| Documents | `uploadDocument`, `listDocuments`, `readDocument`, `openDocument`, `convertDocument` |
| Polls | `createPoll`, `castVote`, `listPolls`, `onNewPoll` |
| Other | `onDeepLinkResult`, `showContextMenu`, `searchArchive` |

The actual preload also exposes a generic `invoke(channel, ...args)`
passthrough. That is deliberately unsafe for this research target because it
lets renderer code choose an IPC channel instead of limiting calls to named
operations. A production design should expose only narrow, purpose-built
functions and validate their arguments in the main process.

## Request-response flow

The document list is a representative request:

```text
renderer.js                    preload.js                       main.js
    |                              |                               |
    | listDocuments()              |                               |
    |----------------------------->|                               |
    |                              | invoke("docs:list")            |
    |                              |------------------------------>|
    |                              |                               | read directory
    |                              | result                        |
    |                              |<------------------------------|
    | result                       |                               |
    |<-----------------------------|                               |
    | render document list         |                               |
```

The renderer should not be given raw filesystem access to make this work. The
main process implements the operation, and the preload exposes just the
operation's interface.

## Event flow

Chat updates go in the other direction. The main process sends
`chat:new-message` through `webContents.send()`. The preload's
`onNewMessage()` wrapper receives the IPC event and calls the renderer's
callback. The UI then updates the chat.

The same pattern is used for poll notifications and deep-link results.

## Keep the boundary narrow

For a production application:

- Keep `nodeIntegration` disabled and `contextIsolation` enabled.
- Use a sandboxed window where compatible with the app.
- Expose explicit operations, not a general IPC channel selector.
- Validate the sender, argument types, lengths, and authorization in every
  relevant main-process handler.
- Treat messages and page content as untrusted, even when they originate in
  the local renderer.
- Avoid sharing privileged preload code with remote pages.

This repository intentionally violates some of these principles in marked
locations. The [vulnerability walkthrough](../vulns/index.md) explains the
test cases; this page describes architecture, not a security certification.
