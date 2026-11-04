# Condominium App — test target for vulnerability detection in Electron

> ⚠️ **Warning.** This application was intentionally built with
> vulnerabilities, to serve as a ground-truth test target for a static
> analysis tool (Joern/CodeQL) within the scope of a thesis on RCE/XSS
> detection in Electron apps. **Do not install in production, do not expose
> to untrusted networks, and do not reuse any of these patterns in another
> project.**

## Theme

Condominium management app: chat between administration and residents, upload
of minutes/receipts/regulations/fault photos, simple polls and a document
archive.

## Architecture

```
condominium-app/
  package.json
  data/documents/             # "disk" where the building's documents are stored
  src/
    main/
      main.js                 # main process — window, IPC handlers, data
      preload.js              # contextBridge — the only main <-> renderer bridge
    utility/
      faultProcessor.js       # Utility Process — formats fault markdown
    renderer/
      index.html
      styles.css
      renderer.js
```

- **main.js**: creates the `BrowserWindow` with `contextIsolation: true`,
  `nodeIntegration: false`, `sandbox: true` (the "by the book"
  configuration), and registers all `ipcMain.handle(...)` handlers.
- **preload.js**: exposes `window.condoAPI` via `contextBridge`. It includes
  fixed-channel wrappers and **a generic passthrough (`invoke`)**, left in on
  purpose as a test case.
- **faultProcessor.js**: runs in a separate `utilityProcess.fork()`,
  communicates through `process.parentPort` — processes the markdown
  description of a fault and returns HTML to the main process, which forwards
  it to the renderer.
- **renderer.js**: only uses `window.condoAPI`; it never uses `require` or
  `window.electron` directly (it has no access — it is isolated).

## How to run

```bash
npm install
npm start
```

There are 3 demo profiles on the login screen (no real password — it is just a
way to switch "account" inside the app to test the different roles):

| Profile | `role` |
|---|---|
| Administration | `administrator` |
| Resident | `resident` |
| Test / Debug Account | `attacker` |

To open DevTools (needed for some PoCs below):
`Ctrl+Shift+I` (Windows/Linux) or `Cmd+Option+I` (macOS).

## Embedded vulnerabilities (mapped to the FA/C/M catalog)

All of them are marked in the code with `// VULN:` comments.

| # | Vulnerability | File / handler | Catalog | How to reproduce |
|---|---|---|---|---|
| 1 | Directory traversal when reading files | `main.js` → `docs:read` | FA-AUTOLOAD-1 (conditional) + arbitrary read sink | Login as any profile → Documents → "Document tools" → "Filename" field = `../../../../etc/passwd` → "Read content" |
| 2 | Directory traversal + `shell.openPath` | `main.js` → `docs:open` | "External Open Service" sink | Same field, value = a path outside `data/documents`, "Open in system" button |
| 3 | File write outside the destination folder | `main.js` → `docs:upload` | "File System Write" sink | Requires temporarily changing `file.name` in DevTools before upload (a normal `<input type="file">` does not allow `../` in the name) |
| 4 | Command injection via `exec()` with string concatenation | `main.js` → `docs:convertToText` | "Command Execution" sink | "Filename" field = `a.txt"; touch /tmp/pwned; echo "` → "Convert to text" |
| 5 | DOM-based XSS in the chat | `renderer.js` → `addMessageToDOM` | C1d (root-source) → `element.innerHTML=T` sink | Login → Chat → write `<img src=x onerror="alert(document.title)">` → Send |
| 6 | DOM-based XSS in the fault preview | `renderer.js` (preview) + `faultProcessor.js` | C1d → Utility Process → `innerHTML` sink | Faults → write `<img src=x onerror=alert(1)>` in the text → "Preview" |
| 7 | DOM-based XSS in the poll title/options | `renderer.js` → `renderPoll` | `innerHTML` sink | Login as Administration → Polls → title with an HTML payload |
| 8 | Generic IPC exposure in the preload ("Raw API Object") | `preload.js` → `invoke` | Pattern 1, Table 3 of the Xrce paper | DevTools → `window.condoAPI.invoke('chat:history')` works without a dedicated wrapper |
| 9 | Privilege escalation via IPC (broken trust boundary) | `main.js` → `auth:login` + vuln. #8 | combination M (raw IPC) + absence of real authentication | Login as "Test / Debug Account" → open DevTools → `await window.condoAPI.invoke('auth:login', 'administrator')` → return to the app: now an administrator, including the ability to create polls |
| 10 | Forgeable voter identity | `main.js` → `poll:cast-vote` | identity based on a forgeable session (follows from #9) | Repeat login/vote with different profiles to vote more than once |

### Note on what is **not** intentionally vulnerable

The `BrowserWindow` configuration (`contextIsolation`, `nodeIntegration`,
`sandbox`) and the use of `contentSecurityPolicy` in `index.html` follow
Electron's official recommendations. The vulnerabilities are all in the IPC
handlers, the preload and the renderer — not in the window configuration — so
that the FA/C/M catalog can be tested in isolation from the "classic"
misconfigurations already covered by other tools.
