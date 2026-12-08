# Building the Condominium Electron app

This guide explains how to build an Electron desktop application and how this
repository applies the same pieces to the Condominium App. It follows the
actual source code rather than describing a separate sample project.

> **Research prototype, not a production template.** This application
> deliberately contains security vulnerabilities for academic research. Do
> not deploy it, put real data in it, or open untrusted content with it.
> Security warnings in this guide are intentional: some unsafe behavior is
> part of the test target.

## What Electron adds

An Electron application combines Chromium (to display the user interface)
with Node.js (to access desktop capabilities). Electron runs these in
separate processes:

| Component | Responsibility in this app |
|---|---|
| Main process | Starts the application, creates windows, handles IPC, reads and writes local data, and registers the `condo://` protocol. |
| Renderer process | Displays the HTML/CSS interface and handles user interactions. |
| Preload script | Runs before the renderer page and exposes a limited-looking `window.condoAPI` interface. |
| Context bridge | Transfers the selected preload API into the renderer's isolated JavaScript world. |
| Utility process | Formats chat and fault-description text away from the main process. |
| `package.json` | Identifies the app, selects the main entry file, defines npm commands and configures distributable packages. |
| MkDocs configuration | Builds this tutorial website. It is separate from the Electron app configuration. |

## How the pieces communicate

The renderer should not directly access Node.js or Electron's privileged
modules. It asks the preload API to perform a named task. The preload calls
Electron IPC, and the main process decides what to do.

```text
User
  |
  v
Renderer: index.html + styles.css + renderer.js
  |
  | window.condoAPI.someTask(...)
  v
Preload: fixed API wrappers
  |
  | contextBridge exposes the API
  | ipcRenderer.invoke(...) / ipcRenderer.on(...)
  v
Main: ipcMain.handle(...) / webContents.send(...)
  |                         |
  |                         +--> Utility process (text formatting)
  +--> Local files, OS services, windows and protocol handling
```

In this app, the renderer and preload are under `src/renderer/` and
`src/preload/`. The main-process entry point is `src/main/main.js`, and its
IPC handlers are split across feature modules in `src/main/`. The separate
formatter is `src/utility/faultProcessor.js`.

## Learn in this order

1. [Getting started](getting-started.md) — install, run, and understand the
   smallest Electron window.
2. [Main process](main-process.md) — application lifecycle, windows, IPC
   handlers, local storage, protocol handling, and the utility process.
3. [Renderer, preload and IPC](renderer-preload-ipc.md) — the UI, context
   isolation, the `condoAPI` bridge, and request/event flows.
4. [Configuration and packaging](configuration-and-packaging.md) — every
   relevant `package.json` setting and how the app is packaged.

## Repository map

```text
package.json                 npm scripts, Electron entry point, build settings
src/
  main/
    main.js                  app lifecycle and module registration
    auth.js                  authentication and remembered sessions
    chat.js                  chat handlers
    documents.js             document and archive handlers
    paths.js                 shared application data paths
    polls.js                 poll handlers and persistence
    protocol.js              condo:// URL handling
    state.js                 shared in-memory session state
    windows.js               BrowserWindow creation
    contextMenu.js           context-menu handler
  preload/
    preload.js               contextBridge and renderer-facing API
  renderer/
    index.html               page structure and Content Security Policy
    renderer.js              UI behavior; calls window.condoAPI
    styles.css               presentation
  utility/
    faultProcessor.js        text formatting in an Electron utility process
data/documents/               sample documents used by the app
tutorial/
  mkdocs.yml                  documentation site configuration
  docs/electron-app/           this Electron architecture guide
```

## A security boundary to keep in mind

`contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true` are
enabled for the main window. Those settings are important, but they do not
make every operation safe by themselves. IPC handlers still need to validate
the sender, validate every argument, enforce authorization, and avoid unsafe
system commands. This prototype intentionally has exceptions; see the
[vulnerability walkthrough](../vulns/index.md) for their research context.
