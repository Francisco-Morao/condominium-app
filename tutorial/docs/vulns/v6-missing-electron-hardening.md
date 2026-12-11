# V6 — Missing Electron Runtime Hardening

`package.json`'s `build` section configures `electron-builder`, but never
sets an `electronFuses` key:

```json title="package.json"
  "build": {
    "appId": "com.thesis.condominium-app",
    "productName": "CondoApp",
    "protocols": {
      "name": "condo-protocol",
      "schemes": [
        "condo"
      ]
    },
    "asar": true,
    "linux": {
      "target": "AppImage"
    },
    "win": {
      "target": "nsis"
    },
    "mac": {
      "target": "dir"
    }
  }
```

With no fuses set, Electron ships its defaults in the packaged build:
`RunAsNode` and `EnableNodeCliInspectArguments` stay **enabled**, and
`OnlyLoadAppFromAsar`/`EnableEmbeddedAsarIntegrityValidation` stay
**disabled**. That means anyone with local code-execution can re-launch the
packaged app as a plain Node process, attach a debugger to its running Node
context, or tamper with its ASAR archive — all undetected.

This is particuarly dangerous because:
 - The app can be run as a plain Node.js process, allowing for arbitrary code execution.
 - A debugger can be attached to the running app, enabling runtime code execution and memory inspection.
 - The ASAR archive can be tampered with without detection, allowing for persistence and backdoor access.

This one can only be assessed against a packaged build (`npm run package`),
not `npm start`.
The missing fuses do not create remote code execution by themselves; they
increase the impact of local code execution or write access already obtained
by other means.

## Try it

This is a configuration check, not a runtime exploit demonstration:

1. From the repository root, build the local package with `npm run package`.
2. Check whether fuse settings are configured.

   Linux/macOS:

   ```bash
   grep -n "electronFuses" package.json || echo "No electronFuses configuration found."
   ```

   Windows PowerShell:

   ```powershell
   if (Select-String -Path .\package.json -Pattern "electronFuses") {
     "electronFuses configuration found."
   } else {
     "No electronFuses configuration found."
   }
   ```

3. In this repository, the expected result is that no `electronFuses`
   configuration is present. Do not launch the packaged app with Node/debug
   flags or modify its archive to perform this check.

## The fix

Add an `electronFuses` block under `build` that disables `runAsNode` and
`enableNodeCliInspectArguments`, and enables `onlyLoadAppFromAsar` and
`enableEmbeddedAsarIntegrityValidation`.

```json
"electronFuses": {
      "runAsNode": false,
      "enableNodeCliInspectArguments": false,
      "onlyLoadAppFromAsar": true,
      "enableEmbeddedAsarIntegrityValidation": true
    }
```
