# Condominium App — Vulnerability Walkthrough

> **Intentionally vulnerable — for academic and research use only.** This
> site documents real, deliberate security flaws in the Condominium App, an
> Electron prototype built as a test target for vulnerability-detection
> research. Do not deploy the app, and run every reproduction step below in a
> disposable VM or another isolated lab environment.

The Condominium App is a condominium-management prototype — administration
and resident chat, document upload and archive, drag-and-drop import, and
polls — used as a static-analysis and vulnerability-detection test target. It
contains one intentional vulnerability per class, each marked in the source
with a `// VULN (...)` comment.

Start with the [vulnerability overview](vulns/index.md) for the full
registry, or jump straight to a specific class in the navigation.

For a guided tour of how the desktop application is put together, see
[Building the Electron app](electron-app/index.md). It covers the main process,
renderer, preload bridge, IPC, configuration, and packaging.

## Running the app

```bash
npm install
npm start
```

Demo credentials:

| Username | Password | Role |
|---|---|---|
| `admin` | `Admin-demo-2026!` | Administration |
| `resident` | `Resident-demo-2026!` | Resident |

See the project [`README`](https://github.com/Francisco-Morao/condominium-app#readme)
for full setup and packaging instructions.
