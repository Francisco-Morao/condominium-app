# Condominium App — Electron vulnerability-detection test target

> **Warning:** This academic prototype intentionally contains security
> vulnerabilities for static-analysis and vulnerability-detection research.
> Do not use it in production or expose it to untrusted networks.

## Theme

A condominium management application with administration/resident chat,
document upload and archive, drag-and-drop import, and polls.

## Project layout

```text
condominium-app/
├── src/
│   ├── main/
│   │   ├── main.js           # app lifecycle and module registration
│   │   ├── auth.js           # authentication and remembered sessions
│   │   ├── chat.js           # chat IPC handlers
│   │   ├── documents.js      # document and archive IPC handlers
│   │   ├── paths.js          # shared application data paths
│   │   ├── polls.js          # poll IPC handlers and persistence
│   │   ├── protocol.js       # condo:// protocol handling
│   │   ├── state.js          # shared in-memory session state
│   │   ├── windows.js        # BrowserWindow creation
│   │   └── contextMenu.js    # context-menu IPC handler
│   ├── preload/
│   │   └── preload.js        # window.condoAPI via contextBridge
│   ├── utility/
│   │   └── faultProcessor.js # utility process: Markdown-like → HTML, CSS filtering
│   └── renderer/              # plain HTML/CSS/JS UI
│       ├── index.html
│       ├── styles.css
│       └── renderer.js
├── data/documents/            # seeded demo documents
├── toUpload/                  # test fixtures for vulnerability research
├── tutorial/                  # the MkDocs Material vulnerability walkthrough site
├── v1-test.html               # local test page for V1
├── VULNERABILITIES.md         # short index of the tutorial pages
└── package.json
```

- `main.js`: Electron app lifecycle and registration of feature handlers.
- Main-process feature modules: authentication, chat, documents, polls,
  protocol handling, windows, and context-menu behavior are split by
  responsibility under `src/main/`.
- `preload.js`: exposes `window.condoAPI` through `contextBridge`. It includes
  fixed-channel wrappers and an intentionally broad `invoke()` passthrough.
- `faultProcessor.js`: utility process that converts basic Markdown-like
  input into HTML and applies the prototype's HTML/CSS filtering.
- `renderer.js`: user interface logic; it accesses application functionality
  through `window.condoAPI`.

The main window uses `contextIsolation: true`, `nodeIntegration: false`, and
`sandbox: true`. These settings are deliberately retained: the test cases
focus on the IPC handlers, preload bridge, deep-link handling, and packaging.

## Run

```bash
npm install
npm start
```

The login is local-only and intended for demonstration; it is not connected to
a server and must not protect real data. Demo credentials:

| Username | Password | Role |
|---|---|---|
| `admin` | `Admin-demo-2026!` | Administration |
| `resident` | `Resident-demo-2026!` | Resident |

Passwords are checked in the main process against salted `scrypt` hashes.
“Remember me” stores an encrypted, 30-day session using Electron `safeStorage`.
The demo credentials are public and are not suitable for production.

To create a distributable package:

```bash
npm run package
```

The configured targets are AppImage (Linux), NSIS (Windows), and a directory
build (macOS).

## Vulnerability walkthrough

The [`tutorial`](tutorial/) contains the explanations and safe local checks
for the intentional vulnerability test cases (V1–V7). See
[`VULNERABILITIES.md`](./VULNERABILITIES.md) for a short index. Each flaw is
marked in the source with a `// VULN (<ID>)` comment.

```bash
grep -rn "VULN (V" src --include="*.js"   # locate every intentional flaw
```

## The tutorial

The tutorial is a [MkDocs Material](https://squidfunk.github.io/mkdocs-material/)
site under [`tutorial/`](tutorial/). Its vulnerability pages include code
**straight from `src/`** via snippets, so they never drift from the real app.

```bash
cd tutorial
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
mkdocs serve           # local preview at http://127.0.0.1:8000
```

Pushing to `main` builds and deploys the site to GitHub Pages via
[`.github/workflows/tutorial.yml`](.github/workflows/tutorial.yml). One-time setup
in GitHub: **Settings → Pages → Source: GitHub Actions**. Before deploying,
replace the `Francisco-Morao` placeholders in `tutorial/mkdocs.yml` and in
the tutorial pages' links with the repo that actually hosts the site.

## Resetting state

```bash
rm -f ~/.config/condominium-app/auth-debug.log ~/.config/condominium-app/polls.json
```