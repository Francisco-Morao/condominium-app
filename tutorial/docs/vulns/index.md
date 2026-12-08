# Vulnerabilities by example

The Condominium App is an academic prototype with intentional vulnerabilities
for static-analysis and vulnerability-detection research. The main window
runs with Electron's secure defaults (`nodeIntegration: false`,
`contextIsolation: true`, `sandbox: true`) — every vulnerability below lives
in the IPC handlers, the preload bridge, the deep-link handling, or packaging
instead.

Each page contains the vulnerability explanation, safe local checks, and
recommended mitigation. The repository-level `VULNERABILITIES.md` is a short
index to these walkthroughs.

| ID | Vulnerability | Code |
|---|---|---|
| V1 | Remote content in a privileged window | `chat.js`, `documents.js`, `preload.js` |
| V2 | CSS content injection | `faultProcessor.js#L26`, `faultProcessor.js#L28` |
| V3 | Data-to-sink / command injection | `documents.js` (V3-A), `chat.js` (V3-B) |
| V4 | Custom-protocol / deep-link injection | `protocol.js` |
| V5 | Supply-chain compromise | Intentionally omitted |
| V6 | Missing Electron runtime hardening | `package.json#L21` |
| V7 | Local state access (unprotected local data) | `auth.js` (V7-A), `polls.js` (V7-B) |

## Re-verifying after code changes

Line numbers move easily. Re-locate the sinks with:

```bash
grep -rn "VULN (V" src --include="*.js"
```

Key sinks to confirm still exist: the two sender-check-free handlers
`chat:history`/`docs:list` (V1), the `invoke()` passthrough in
`src/preload/preload.js` (V1), the comment-stripping order in
`sanitizeStyleValue()` (V2), the two `exec(` calls in `chat.js` and
`documents.js` (V3), the unvalidated `destination`/`cmd` in `protocol.js`
(V4), the missing `electronFuses` key in `package.json` (V6), and the two
unprotected writes in `auth.js` and `polls.js` (V7).

## Scope and safety

These vulnerabilities are intentional test cases, not recommended
implementation patterns. Run the application only in a disposable virtual
machine or another isolated test environment. Do not use real personal data,
credentials, or documents.
