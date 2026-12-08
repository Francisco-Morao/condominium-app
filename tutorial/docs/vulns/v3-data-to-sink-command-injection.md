# V3 — Data-to-Sink / Command Injection

Two IPC handlers build a shell command by string-interpolating untrusted
text, instead of passing it as a separate `execFile()` argv entry (as
`docs:convertToText` does safely elsewhere in the same file).

## V3-A — archive search

```js title="src/main/main.js (archive:search)"
--8<-- "src/main/main.js:545:558"
```

`term` comes straight from the document archive's search bar and is
substituted directly into the `grep` command line — a quote and a shell
metacharacter breaks out of the intended argument.

## V3-B — chat attachment preview

```js title="src/main/main.js (chat:previewAttachment)"
--8<-- "src/main/main.js:402:419"
```

`ref` comes from the chat message's `data-ref` attribute, with no
`resolveSafePath()` or shell-metacharacter validation applied before it
reaches `exec()`.

`exec()` runs via `/bin/sh -c` on Linux/macOS but `cmd.exe` on Windows, so
the metacharacters and comment syntax differ by platform.

## Try it

See [`exploits/v3-data-to-sink-command-injection.md`](https://github.com/Francisco-Morao/condominium-app/tree/main/exploits/v3-data-to-sink-command-injection.md)
for payloads for both sinks, on both platforms.

## The fix

Use `execFile()` with the untrusted value as its own argv entry — never
interpolate it into a command string passed to a shell.
