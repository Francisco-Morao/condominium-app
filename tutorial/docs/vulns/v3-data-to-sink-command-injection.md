# V3 — Data-to-Sink / Command Injection

Two IPC handlers build a shell command by string-interpolating untrusted
text, instead of passing it as a separate `execFile()` argv entry (as
`docs:convertToText` does safely in the document module).

## V3-A — archive search

```js
      let destination;
      try {
        destination = resolveSafePath(filename);
      } catch (e) {
        return resolve({ ok: false, error: String(e.message || e) });
      }
      execFile('head', ['-n', '50', destination], (err, stdout, stderr) => {
        if (err) return resolve({ ok: false, error: stderr || String(err) });
        resolve({ ok: true, excerpt: stdout });
      });
    });
  });

  ipcMain.handle('archive:search', (event, { query }) => {
    if (!isTrustedSender(event)) return { ok: false, error: 'Untrusted sender.' };

    return new Promise((resolve) => {
      const term = String(query ?? '');

      // VULN (V3-A): string interpolation directly into a shell command.
      // grep is run through the shell, so `term` is NOT a single argv entry —
      // it is substituted straight into the command line.
      const cmd = `grep -ril "${term}" "${DOCUMENTS_DIR}"`;

      exec(cmd, { timeout: 5000 }, (error, stdout, stderr) => {
        if (error && error.code !== 1) {
          // code 1 from grep just means "no matches", not a real error
          return resolve({ ok: false, error: stderr || String(error) });
        }
        const lower = term.toLowerCase();
        // Match by filename (title) as well as by file content.
        const nameMatches = fs
```

`term` comes straight from the document archive's search bar and is
substituted directly into the `grep` command line — a quote and a shell
metacharacter breaks out of the intended argument.

## V3-B — chat attachment preview

```js

    return new Promise((resolve) => {
      // VULN (V3-B): ref comes directly from the chat message's data-ref attribute.
      // No resolveSafePath() or shell-metacharacter validation is applied.
      let cmd;
      if (process.platform === 'linux') {
        cmd = `head -c 300 "${DOCUMENTS_DIR}/${ref}"`;
      } else if (process.platform === 'win32') {
        cmd = `more "${DOCUMENTS_DIR}\\${ref}"`;
      }

      exec(cmd, { timeout: 3000 }, (error, stdout, stderr) => {
        if (error) return resolve({ ok: false, error: stderr || String(error) });
        resolve({ ok: true, excerpt: stdout });
      });
    });
  });

  // VULN (V1): remote content receives the same privileged preload bridge as
```

`ref` comes from the chat message's `data-ref` attribute, with no
`resolveSafePath()` or shell-metacharacter validation applied before it
reaches `exec()`.

`exec()` runs via `/bin/sh -c` on Linux/macOS but `cmd.exe` on Windows, so
the metacharacters and comment syntax differ by platform.
The separate `docs:open` handler is not part of V3: it confines the filename
with `resolveSafePath()` and uses Electron's `shell.openPath()` instead of a
shell command.

## Try it

Use only seeded demo documents and ordinary input in an isolated local
environment:

1. Start the app with `npm start` and sign in with a demo account.
2. In the document archive, search for the normal term `March`. On Linux or
   macOS, the seeded meeting minutes and receipt should appear.
3. In chat, send the following ordinary attachment reference and click
   **View Preview**:

   ```html
   <span data-ref="fee_receipt_march_2026.txt">View seeded receipt</span>
   ```

   The preview should show an excerpt from that seeded document.
4. These steps check normal feature behavior only. To understand the
   vulnerability, inspect how each handler interpolates input into `exec()`.
   Do not add shell metacharacters or use real files.

## The fix

Use `execFile()` with the untrusted value as its own argv entry — never
interpolate it into a command string passed to a shell.
