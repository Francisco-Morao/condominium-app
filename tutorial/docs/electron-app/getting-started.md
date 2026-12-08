# Getting started

This page shows the practical path from an Electron project to this app.
Examples refer to the current repository and its real entry points.

## 1. Install and run this project

Install the dependencies from the repository root, then start Electron:

```bash
npm install
npm start
```

The `start` script runs `electron .`. Electron reads the `main` field in
`package.json`, which points to `src/main/main.js`. That process creates a
window and loads `src/renderer/index.html`.

Demo accounts are included for research demonstrations only:

| Username | Password | Role |
|---|---|---|
| `admin` | `Admin-demo-2026!` | Administration |
| `resident` | `Resident-demo-2026!` | Resident |

These public demo credentials are not suitable for protecting real accounts
or data.

## 2. Understand the minimum Electron project

A new project needs Electron as a development dependency, a main-process
entry point, and a start command. This is the shape of the relevant
`package.json` fields (the repository's complete configuration is covered in
[Configuration and packaging](configuration-and-packaging.md)):

To scaffold a separate project, run:

```bash
mkdir my-desktop-app
cd my-desktop-app
npm init -y
npm install --save-dev electron
```

Add a main-process file, a preload file, and a renderer page. Install
`electron-builder` as a development dependency when you are ready to create
installers:

```bash
npm install --save-dev electron-builder
```

```json
{
  "name": "my-desktop-app",
  "version": "1.0.0",
  "main": "src/main/main.js",
  "scripts": {
    "start": "electron ."
  },
  "devDependencies": {
    "electron": "..."
  }
}
```

Set `main` to your main-process file and add `"start": "electron ."` under
`scripts`. The main process creates a `BrowserWindow` and loads a local HTML
page. A minimal conceptual version looks like this:

```js
const { app, BrowserWindow } = require('electron');
const path = require('path');

function createWindow() {
  const window = new BrowserWindow({
    width: 1000,
    height: 700,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  window.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

app.whenReady().then(createWindow);
```

This is an explanatory starting point, not a replacement for the app's
`main.js`. The real main process also handles sign-in, document operations,
polls, chat, deep links, and application shutdown.

The Condominium App uses plain JavaScript with no front-end framework or
bundler: Electron loads its renderer HTML and script as local files.

## 3. Follow the real startup path

At startup, `src/main/main.js`:

1. Requests a single-instance lock.
2. Waits for Electron to be ready.
3. Registers the `condo://` protocol handler.
4. Creates the sample document directory and seed files.
5. Starts the text-formatting utility process.
6. Creates the main application window.
7. Handles app activation and shutdown according to the operating system.

The window loads local files; it is not a web server. The renderer is made up
of `index.html`, `styles.css`, and `renderer.js`.

## 4. Add features through IPC

Keep UI code in the renderer and privileged work in the main process. For
example, the document list UI calls `window.condoAPI.listDocuments()`. The
preload maps that function to an IPC channel, and the main process handles
the channel and reads the directory.

Continue with [Renderer, preload and IPC](renderer-preload-ipc.md) for the
complete bridge and feature map, then [Main process](main-process.md) for the
handler responsibilities.

## 5. Preview the documentation site

The tutorial is an independent MkDocs Material site under `tutorial/`.
To preview it, install its Python requirements and run MkDocs from that
directory:

```bash
cd tutorial
python -m pip install -r requirements.txt
python -m mkdocs serve
```

The Electron app itself does not depend on MkDocs. The distinction between
the app's `package.json` settings and `tutorial/mkdocs.yml` is explained in
[Configuration and packaging](configuration-and-packaging.md).
