# Condominium App — Electron vulnerability-detection test target

> **Warning:** This academic prototype intentionally contains security
> vulnerabilities for static-analysis and vulnerability-detection research.
> Do not use it in production or expose it to untrusted networks.

## Theme

A condominium management application with administration/resident chat,
document upload and archive, drag-and-drop import, and polls.

## Architecture

```text
condominium-app/
  package.json
  data/documents/
  src/
    main/
      main.js
      preload.js
    utility/
      faultProcessor.js
    renderer/
      index.html
      styles.css
      renderer.js
```

- `main.js`: Electron main process, BrowserWindow configuration, IPC handlers,
  custom `condo://` protocol handling, local demo credential checks, and
  encrypted remembered-session persistence.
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

## Vulnerability test cases

See [`VULNERABILITIES.md`](./VULNERABILITIES.md) for the full list of
intentional vulnerability test cases (V1–V7), with step-by-step reproduction
instructions, the payload for each, and a short explanation of the root
cause behind each one.