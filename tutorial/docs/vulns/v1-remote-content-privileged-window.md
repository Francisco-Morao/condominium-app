# V1 — Remote Content in a Privileged Window

`chat:openLinkPreview` opens an attacker-supplied URL in a new
`BrowserWindow` that shares the same `preload.js` as the main window. That
preload exposes a generic `invoke(channel, ...)` passthrough, so the
untrusted window can call any IPC channel by name:

```js title="src/preload/preload.js"
  onDeepLinkResult: (callback) => ipcRenderer.on('deeplink:result', (_e, result) => callback(result)),

  showContextMenu: (x, y) => ipcRenderer.invoke('context-menu:show', { x, y }),

  searchArchive: (query) => ipcRenderer.invoke('archive:search', { query }),

  invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args)
  // VULN (V1): unrestricted passthrough - any window holding condoAPI, trusted
  // or not, can call any IPC channel by name, including ones that forgot to
  // check the sender (see chat:history in main/chat.js and docs:list in main/documents.js).
});
```

Two data-returning handlers skip the `isTrustedSender()` check every other
handler uses:

```js title="src/main/chat.js (chat:history)"
  // preload.js's generic invoke() passthrough.
  ipcMain.handle('chat:history', () => chatHistory);

  ipcMain.handle('chat:format', async (event, text) => {
```

```js title="src/main/documents.js (docs:list)"
  // VULN (V1): unlike every other handler in this file, this one does not call
  // isTrustedSender(). Reachable from the untrusted V1 preview window via
  // preload.js's generic invoke() passthrough.
  ipcMain.handle('docs:list', () => {
    return fs.readdirSync(DOCUMENTS_DIR).map((name) => {
      const stats = fs.statSync(path.join(DOCUMENTS_DIR, name));
      return { name, sizeBytes: stats.size, modified: stats.mtime };
    });
  });
```

Combined, the untrusted preview window can call both and get real
application data back — chat history and the full document listing — without
ever passing a sender check.

## Try it

Use only seeded demo content in an isolated local environment. The test page
displays the results in its own window and sends only a fixed, non-sensitive
test marker to a listener bound to loopback. It never sends the chat history
or document listing to the listener.

1. From the repository root, start a local static server:

   ```bash
   python -m http.server 8000 --bind 127.0.0.1
   ```

2. In a second terminal, start a loopback-only listener. With Ncat on Linux:

   ```bash
   ncat --listen --verbose --bind 127.0.0.1 --port 9000
   ```

   On Windows PowerShell, use Ncat from Nmap:

   ```powershell
   ncat.exe --listen --verbose --bind 127.0.0.1 --port 9000
   ```

3. In a third terminal, start the app with `npm start` and sign in using the
   demo administrator account listed in the [getting started guide](../electron-app/getting-started.md).

4. Send `http://127.0.0.1:8000/v1-test.html` in a chat message, then open the
   link in the app.

5. The preview window displays the chat history and document listing returned
   by the two IPC handlers. The listener receives only the fixed marker
   `V1 test marker: privileged IPC bridge is reachable.` This confirms that
   the bridge was reached without forwarding application data.

The test page is [`v1-test.html`](https://github.com/Francisco-Morao/condominium-app/blob/main/v1-test.html).

## The fix

Add the same `isTrustedSender()` check used by every other handler to
`chat:history` and `docs:list`, and replace the generic `invoke()`
passthrough with a fixed, explicit set of channel wrappers (as the rest of
`preload.js` already does).
