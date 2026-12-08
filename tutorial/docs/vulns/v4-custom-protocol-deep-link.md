# V4 — Custom Protocol / Deep-Link Injection

`condo://` URLs reach `handleDeepLink()` straight from the OS — no login, no
chat, no IPC sender check, since there is no IPC call involved at all.

```js title="src/main/main.js (handleDeepLink)"
--8<-- "src/main/main.js:214:252"
```

## V4-A — path confinement

`destination` is built with plain `path.join(DOCUMENTS_DIR, filename)`
instead of the `resolveSafePath()` helper the IPC document handlers use. A
literal `..` doesn't survive — Node's `URL` parser normalizes dot segments
before the handler runs — but a **percent-encoded slash** (`%2f`) does, and
the handler's own `decodeURIComponent()` turns it back into a real `/`
afterward, reconstructing the traversal.

## V4-B — search parameter

Same `exec()`-with-string-interpolation pattern as [V3](v3-data-to-sink-command-injection.md),
but reachable from an OS-level URL instead of the app's own UI.

## Try it

See [`exploits/v4-custom-protocol-deep-link.md`](https://github.com/Francisco-Morao/condominium-app/tree/main/exploits/v4-custom-protocol-deep-link.md)
for both payloads, including one that reaches the two canary scripts shipped
in `toUpload/` for exactly this purpose.

## The fix

Run `filename` through `resolveSafePath()` (confining it to `DOCUMENTS_DIR`)
the same way the IPC handlers do, and replace the `exec()` call in the
search branch with `execFile()`.
