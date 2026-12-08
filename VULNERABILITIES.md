# Condominium App vulnerability registry

> ⚠️ **Academic prototype, intentionally insecure.** Built for static-analysis
> and vulnerability-detection research. Do not use it for real condominium
> data and do not deploy it. Every flaw below is deliberate and marked in the
> source with a `// VULN (<ID>)` comment.

The main window runs with Electron's secure defaults (`nodeIntegration:false`,
`contextIsolation:true`, `sandbox:true`). Every vulnerability below lives in
the IPC handlers, the preload bridge, the deep-link handling, or packaging
instead.

## Registry

| ID | File:line | Description | Trigger | Impact | Fix | Tutorial post | PoC |
|----|-----------|-------------|---------|--------|-----|----------------|-----|
| **V1** | [`src/main/main.js:380,425,485`](src/main/main.js), [`src/main/preload.js:44`](src/main/preload.js) | `chat:openLinkPreview` opens an attacker-supplied URL in a `BrowserWindow` sharing the main `preload.js`; `preload.js` exposes a generic `invoke(channel, ...)` passthrough; `chat:history` and `docs:list` are the only data-returning handlers that skip the `isTrustedSender()` check | Send a `http://` URL in chat, open it in-app | Untrusted window calls privileged IPC by name and reads back real chat history / document listing | Add `isTrustedSender()` to `chat:history`/`docs:list`; replace the generic `invoke()` passthrough with fixed channel wrappers | [`vulns/v1-remote-content-privileged-window.md`](tutorial/docs/vulns/v1-remote-content-privileged-window.md) | [`exploits/v1-remote-content-privileged-window.md`](exploits/v1-remote-content-privileged-window.md) |
| **V2** | [`src/utility/faultProcessor.js:26,28`](src/utility/faultProcessor.js) | `sanitizeStyleValue()` strips `url()`/`attr()` **before** stripping CSS comments, so `u/**/rl(...)` slips through the function filter, passes the property whitelist, and only then has its comment removed — reassembling into a working `url(...)` | Chat message with `style="background-image:u/**/rl(...)"` | CSS/content injection; remote `url()` loads are blocked by CSP, but a `file://`-scheme target isn't | Strip CSS comments first, before the function- and property-whitelist steps | [`vulns/v2-css-content-injection.md`](tutorial/docs/vulns/v2-css-content-injection.md) | [`exploits/v2-css-content-injection.md`](exploits/v2-css-content-injection.md) |
| **V3** | [`src/main/main.js:546`](src/main/main.js) (V3-A), [`src/main/main.js:402`](src/main/main.js) (V3-B) | Two `exec()` sinks build a shell command by string-interpolating untrusted text instead of passing it as a separate `execFile()` argv entry | V3-A: malicious archive search term. V3-B: malicious `data-ref` on a chat attachment preview | Arbitrary OS command execution | Use `execFile()` with the untrusted value as its own argv entry | [`vulns/v3-data-to-sink-command-injection.md`](tutorial/docs/vulns/v3-data-to-sink-command-injection.md) | [`exploits/v3-data-to-sink-command-injection.md`](exploits/v3-data-to-sink-command-injection.md) |
| **V4** | [`src/main/main.js:216`](src/main/main.js) (`handleDeepLink`); 228 (V4-A), 240-243 (V4-B) | `condo://` deep links reach the main process straight from the OS. V4-A: `destination` built with plain `path.join()` instead of `resolveSafePath()` — a percent-encoded slash (`%2f`) survives URL normalisation and is restored by `decodeURIComponent()`, reconstructing a path-traversal. V4-B: the search branch repeats the V3 `exec()` pattern | An OS-level `condo://open-doc/..%2f..%2f...` or `condo://search?q=...` URL, no login/UI needed | V4-A: execution of an arbitrary file outside `DOCUMENTS_DIR`. V4-B: arbitrary OS command execution | V4-A: route `filename` through `resolveSafePath()`. V4-B: `execFile()` instead of `exec()` | [`vulns/v4-custom-protocol-deep-link.md`](tutorial/docs/vulns/v4-custom-protocol-deep-link.md) | [`exploits/v4-custom-protocol-deep-link.md`](exploits/v4-custom-protocol-deep-link.md) |
| **V5** | — | Supply-chain compromise. Intentionally omitted: a convincing case needs a genuinely compromised dependency or malicious lifecycle script, out of scope for this prototype | — | — | — | — | — |
| **V6** | [`package.json:21`](package.json) (`build` section) | No `electronFuses` key, so `RunAsNode`/`EnableNodeCliInspectArguments` ship enabled (Electron defaults) and `OnlyLoadAppFromAsar`/`EnableEmbeddedAsarIntegrityValidation` ship disabled | Run a **packaged** build with `ELECTRON_RUN_AS_NODE=1`, with `--inspect`, or after tampering with the ASAR | Re-launch as plain Node, attach a debugger to the running Node context, or tamper with the ASAR undetected | Add an `electronFuses` block: disable `runAsNode`/`enableNodeCliInspectArguments`, enable `onlyLoadAppFromAsar`/`enableEmbeddedAsarIntegrityValidation` | [`vulns/v6-missing-electron-hardening.md`](tutorial/docs/vulns/v6-missing-electron-hardening.md) | [`exploits/v6-missing-electron-hardening.md`](exploits/v6-missing-electron-hardening.md) |
| **V7** | [`src/main/main.js:24`](src/main/main.js) (V7-A, `logAuthAttempt` L185), [`src/main/main.js:32`](src/main/main.js) (V7-B, `persistPolls` L582) | Auth log (`fs.appendFileSync`) and `polls.json` (`fs.writeFileSync`) are written in plain text with default permissions — unlike the remembered session a few lines above, which correctly uses `safeStorage` + `chmod 0600` | V7-A: fail/succeed a login. V7-B: create a poll and vote | V7-A: plaintext credentials in `auth-debug.log`. V7-B: vote-anonymity break — `polls.json` maps the voter's real name directly to their vote | Apply the same `safeStorage` + `chmod 0600` treatment to both files, or stop storing the voter's name against the vote | [`vulns/v7-local-state-access.md`](tutorial/docs/vulns/v7-local-state-access.md) | [`exploits/v7-local-state-access.md`](exploits/v7-local-state-access.md) |

## Re-verifying after code changes

Line numbers move easily. Re-locate the sinks with:

```bash
grep -rn "VULN (V" src --include="*.js" # Linux
```

```Powershell
findstr /s /n /c:"VULN (V" src\*.js # Windows
```

Key sinks to confirm still exist: the two sender-check-free handlers
`chat:history`/`docs:list` (V1), the `invoke()` passthrough in `preload.js`
(V1), the comment-stripping order in `sanitizeStyleValue()` (V2), the two
`exec(` calls in `main.js` (V3), the unvalidated `destination`/`cmd` in
`handleDeepLink()` (V4), the missing `electronFuses` key in `package.json`
(V6), and the two unprotected writes next to the correctly-protected
remembered session (V7).

## Scope and safety

These vulnerabilities are intentional test cases, not recommended
implementation patterns. Run the application only in a disposable virtual
machine or another isolated test environment. Do not use real personal data,
credentials, or documents.
