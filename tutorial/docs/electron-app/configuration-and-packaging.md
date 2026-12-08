# Configuration and packaging

Electron apps commonly have configuration in more than one place. This
repository uses `package.json` for the application and `tutorial/mkdocs.yml`
for the separate documentation website.

## `package.json`: app identity and commands

The key top-level fields identify the project and tell Electron where to
start:

| Field | Current value | Meaning |
|---|---|---|
| `name` | `condominium-app` | npm package name. |
| `version` | `0.1.0` | App/package version. |
| `description` | Research prototype description | Human-readable project summary. |
| `main` | `src/main/main.js` | Electron main-process entry point. |
| `license` | `MIT` | Declared project license. |

The scripts are:

| Command | Script | Purpose |
|---|---|---|
| `npm start` | `electron .` | Run the app from the repository. |
| `npm test` | Currently an intentional placeholder that exits with an error. | No automated test suite is configured by this script. |
| `npm run package` | `electron-builder` | Create distributable app packages. |

## Dependencies

| Dependency group | Packages | Why it is there |
|---|---|---|
| `devDependencies` | `electron` | Provides the Electron runtime used while developing and packaging. |
| `devDependencies` | `electron-builder` | Builds distributable desktop packages. |
| `dependencies` | `sanitize-html` | Used by the utility process to filter formatted HTML. |
| `dependencies` | `worker-threads` | Declared as an application runtime dependency. |

The lockfile, when present, records the resolved dependency versions. The
version ranges in `package.json` specify the permitted package versions.

## `build`: electron-builder settings

The `build` object in `package.json` currently configures:

| Setting | Current value | Effect |
|---|---|---|
| `appId` | `com.thesis.condominium-app` | Stable application identifier used by packaging and the operating system. |
| `productName` | `CondoApp` | Display name of the packaged application. |
| `protocols` | `condo` | Registers the app's custom URL scheme. |
| `asar` | `true` | Packages application files into an ASAR archive. |
| `linux.target` | `AppImage` | Linux package format. |
| `win.target` | `nsis` | Windows installer target. |
| `mac.target` | `dir` | macOS directory output. |

To package the app, run:

```bash
npm run package
```

Build output and signing requirements depend on the target operating system
and build environment.

## Runtime configuration lives in the main process

Not every Electron setting is in `package.json`. The `BrowserWindow` security
preferences are set in `src/main/windows.js`:

```js
webPreferences: {
  preload: path.join(__dirname, '..', 'preload', 'preload.js'),
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true
}
```

The renderer page's Content Security Policy is in
`src/renderer/index.html`. The custom protocol registration and startup
behavior are in the main process. Treat these runtime settings as part of the
application configuration too.

One notable omission: the current `build` configuration does not define an
`electronFuses` block. The [V6 walkthrough](../vulns/v6-missing-electron-hardening.md)
describes the implications for packaged builds and the recommended
hardening.

## `tutorial/mkdocs.yml`: documentation site

MkDocs settings do not configure Electron. `tutorial/mkdocs.yml` sets the
documentation site's name, theme, Markdown extensions, and navigation. The
pages in `tutorial/docs/electron-app/` are included in that navigation under
“Building the Electron app”.

To build the documentation and check for broken navigation or snippet paths,
run from the `tutorial/` directory:

```bash
python -m mkdocs build --strict
```

This is separate from `npm run package`: one builds the documentation site,
the other packages the desktop application.

## Summary: where each setting belongs

```text
package.json
  ├─ app identity and main entry point
  ├─ npm scripts and dependencies
  └─ electron-builder targets and protocol declaration

src/main/main.js
  └─ app lifecycle and module registration

src/main/windows.js
  └─ BrowserWindow webPreferences

src/main/{auth,chat,contextMenu,documents,paths,polls,protocol,state,windows}.js
  └─ feature-specific handlers and runtime behavior

src/renderer/index.html
  └─ renderer Content Security Policy

tutorial/mkdocs.yml
  └─ documentation theme, Markdown extensions, and page navigation
```
