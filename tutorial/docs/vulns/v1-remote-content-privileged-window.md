# V1 — Remote Content in a Privileged Window

`chat:openLinkPreview` opens an attacker-supplied URL in a new
`BrowserWindow` that shares the same `preload.js` as the main window. That
preload exposes a generic `invoke(channel, ...)` passthrough, so the
untrusted window can call any IPC channel by name:

```js title="src/main/preload.js"
--8<-- "src/main/preload.js:36:46"
```

Two data-returning handlers skip the `isTrustedSender()` check every other
handler uses:

```js title="src/main/main.js (chat:history)"
--8<-- "src/main/main.js:380:383"
```

```js title="src/main/main.js (docs:list)"
--8<-- "src/main/main.js:484:491"
```

Combined, the untrusted preview window can call both and get real
application data back — chat history and the full document listing — without
ever passing a sender check.

## Try it

See [`exploits/v1-remote-content-privileged-window.md`](https://github.com/Francisco-Morao/condominium-app/tree/main/exploits/v1-remote-content-privileged-window.md)
for the full reproduction steps, using the test page shipped at
[`v1-test.html`](https://github.com/Francisco-Morao/condominium-app/tree/main/v1-test.html).

## The fix

Add the same `isTrustedSender()` check used by every other handler to
`chat:history` and `docs:list`, and replace the generic `invoke()`
passthrough with a fixed, explicit set of channel wrappers (as the rest of
`preload.js` already does).
