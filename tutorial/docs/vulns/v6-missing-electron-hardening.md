# V6 — Missing Electron Runtime Hardening

`package.json`'s `build` section configures `electron-builder`, but never
sets an `electronFuses` key:

```json title="package.json"
--8<-- "package.json:21:40"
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

## Try it

See [`exploits/v6-missing-electron-hardening.md`](https://github.com/Francisco-Morao/condominium-app/tree/main/exploits/v6-missing-electron-hardening.md)
for commands that read the fuses and prove each of the three issues on a
packaged build.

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
