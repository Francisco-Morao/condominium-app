# V7 — Local State Access (Unprotected Local Data)

The app protects one piece of local state correctly — the remembered
session uses `safeStorage` plus `chmod 0600` — but leaves two others
unprotected in the same `userData` directory: plain text, default
permissions. No IPC or UI interaction is needed; a Local adversary (any
other process or account able to read the current user's files) just reads
the files.

```js title="src/main/auth.js (file paths + intent)"
--8<-- "src/main/auth.js:7:17"
```

## V7-A — plaintext credential log

```js title="src/main/auth.js (logAuthAttempt)"
--8<-- "src/main/auth.js:114:128"
```

`fs.appendFileSync()` uses the OS default file mode, so the log — which
includes every username and password typed into the login form, successful
or not — is world-readable on most default single-user setups.

## V7-B — vote-anonymity break via plaintext poll persistence

```js title="src/main/polls.js (persistPolls)"
--8<-- "src/main/polls.js:10:19"
```

Votes are persisted mapped to the voter's real name, in plain JSON, with no
encryption and no `chmod` — even though the poll is presented to residents
as a (implicitly secret) vote.

## Try it

Use a disposable local profile and only synthetic test input. Do not use real
credentials or share the generated files.

For a development run, the default `userData` directory is
`~/.config/condominium-app/` on Linux, `~/Library/Application
Support/condominium-app/` on macOS, and
`%APPDATA%\condominium-app\` on Windows.

### V7-A — synthetic failed-login marker

1. Start the app and submit a failed login using the password
   `V7-LOCAL-TEST-MARKER`. This intentionally fake value is written to the
   debug log by the demo app.
2. Check for the marker without printing the log contents.

   Linux:

   ```bash
   grep -Fq 'password="V7-LOCAL-TEST-MARKER"' ~/.config/condominium-app/auth-debug.log \
     && echo "Synthetic marker found in the local log."
   ```

   Windows PowerShell:

   ```powershell
   if (Select-String -Quiet -SimpleMatch 'password="V7-LOCAL-TEST-MARKER"' `
       "$env:APPDATA\condominium-app\auth-debug.log") {
     "Synthetic marker found in the local log."
   }
   ```

### V7-B — demo poll persistence

1. Sign in with the demo administrator account, create a poll with the option
   `V7-TEST-OPTION`, then vote using the demo resident account.
2. Find `polls.json` in the app's local `userData` directory and confirm the
   test option is present. The file should be inspected only on this machine;
   do not copy or share its contents.

   Linux:

   ```bash
   grep -Fq '"V7-TEST-OPTION"' ~/.config/condominium-app/polls.json \
     && echo "Synthetic vote found in the local poll file."
   ```

   Windows PowerShell:

   ```powershell
   if (Select-String -Quiet -SimpleMatch '"V7-TEST-OPTION"' `
       "$env:APPDATA\condominium-app\polls.json") {
     "Synthetic vote found in the local poll file."
   }
   ```

## The fix

Apply the same treatment already used for the remembered session — encrypt
with `safeStorage` and restrict the file mode to `0600` — to both the auth
log and `polls.json`, or stop storing the voter's name against their vote
at all.
