# Vulnerabilities by example

The Condominium App is an academic prototype with intentional vulnerabilities
for static-analysis and vulnerability-detection research. The main window
runs with Electron's secure defaults (`nodeIntegration: false`,
`contextIsolation: true`, `sandbox: true`) — every vulnerability below lives
in the IPC handlers, the preload bridge, the deep-link handling, or packaging
instead.

Each vulnerability's code comments (`// VULN (...)`) carry the full technical
explanation — the pages here only summarize and point at them, so start
there if a step feels thin. A benign, step-by-step proof of concept for each
lives in [`exploits/`](https://github.com/Francisco-Morao/condominium-app/tree/main/exploits).

| ID | Vulnerability | Code |
|---|---|---|
| V1 | Remote content in a privileged window | `main.js#L380`, `main.js#L425`, `main.js#L485`, `preload.js#L44` |
| V2 | CSS content injection | `faultProcessor.js#L26`, `faultProcessor.js#L28` |
| V3 | Data-to-sink / command injection | `main.js#L546` (V3-A), `main.js#L402` (V3-B) |
| V4 | Custom-protocol / deep-link injection | `main.js#L216` |
| V5 | Supply-chain compromise | Intentionally omitted |
| V6 | Missing Electron runtime hardening | `package.json#L21` |
| V7 | Local state access (unprotected local data) | `main.js#L24` (V7-A), `main.js#L32` (V7-B) |

## Re-verifying after code changes

Line numbers move easily. Re-locate the sinks with:

```bash
grep -rn "VULN (V" src --include="*.js"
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
