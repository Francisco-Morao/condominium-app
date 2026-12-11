# V4 — Custom Protocol / Deep-Link Injection

`condo://` URLs reach `handleDeepLink()` straight from the OS — no login, no
chat, no IPC sender check, since there is no IPC call involved at all.

```js title="src/main/protocol.js (handleDeepLink)"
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
```

## V4-A — path confinement

`destination` is built with plain `path.join(DOCUMENTS_DIR, filename)`
instead of the `resolveSafePath()` helper in `src/main/documents.js`. A
literal `..` doesn't survive — Node's `URL` parser normalizes dot segments
before the handler runs — but a **percent-encoded slash** (`%2f`) does, and
the handler's own `decodeURIComponent()` turns it back into a real `/`
afterward, reconstructing the traversal.

## V4-B — search parameter

Same `exec()`-with-string-interpolation pattern as [V3](v3-data-to-sink-command-injection.md),
but reachable from an OS-level URL instead of the app's own UI.

## Try it

This safe check exercises the registered protocol using a normal search term;
it does not attempt path traversal or command injection.

1. Start the app with `npm start` and keep it open.
2. In a second terminal, send a deep link containing an ordinary search term:

   ```bash
   npx electron . "condo://search?q=March"
   ```

   Run the same command in PowerShell on Windows. The app's second-instance
   handler should forward the URL to the running window.
3. Confirm that the app reports the search result. The search branch uses
   `grep`, so this check requires `grep` to be available on the system.
4. Inspect `handleDeepLink()` above to understand why OS-delivered URL
   components must be validated. Do not use traversal paths or shell syntax
   for this check.

## The fix

Run `filename` through `resolveSafePath()` (confining it to `DOCUMENTS_DIR`)
the same way the IPC handlers do, and replace the `exec()` call in the
search branch with `execFile()`.
