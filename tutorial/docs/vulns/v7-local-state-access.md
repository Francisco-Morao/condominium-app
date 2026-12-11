# V7 — Local State Access (Unprotected Local Data)

The app protects one piece of local state correctly — the remembered
session uses `safeStorage` plus `chmod 0600` — but leaves two others
unprotected in the same `userData` directory: plain text, default
permissions. No IPC or UI interaction is needed; a Local adversary (any
other process or account able to read the current user's files) just reads
the files.

```js title="src/main/auth.js (file paths + intent)"
const { AUTH_LOG_FILE, SESSION_FILE } = require('./paths');
// VULN (V7): diagnostic log kept for "support purposes", written in plain
// text with the platform's default file permissions (no fs.chmodSync, unlike
// SESSION_FILE below). Any local process/user able to read userData can
// recover every username and password typed into the login form, including
// failed attempts. This is the exact mismatch the thesis flags: the
// developer hardened the remembered session (safeStorage + chmod 0600) but
// left this companion log unprotected.
const scrypt = promisify(crypto.scrypt);
const REMEMBERED_SESSION_TTL = 30 * 24 * 60 * 60 * 1000;
```

## V7-A — plaintext credential log

```js title="src/main/auth.js (logAuthAttempt)"
    if (decrypted.shouldReEncrypt) {
      writeEncryptedSession(await safeStorage.encryptStringAsync(decrypted.result));
    }
    return user;
  } catch (error) {
    console.error('Could not restore remembered session:', error.message);
    clearPersistedSession();
    return null;
  }
}

function logAuthAttempt(username, password, success) {
  try {
    fs.mkdirSync(path.dirname(AUTH_LOG_FILE), { recursive: true });
    const line = `${new Date().toISOString()} user=${JSON.stringify(username)} ` +
```

`fs.appendFileSync()` uses the OS default file mode, so the log — which
includes every username and password typed into the login form, successful
or not — is world-readable on most default single-user setups.

## V7-B — vote-anonymity break via plaintext poll persistence

```js title="src/main/polls.js (persistPolls)"
  try {
    fs.mkdirSync(path.dirname(POLLS_FILE), { recursive: true });
    // VULN (V7-B): plain JSON, no encryption, default file mode — contrast
    // with the remembered session which uses safeStorage + chmod 0600.
    fs.writeFileSync(POLLS_FILE, JSON.stringify(polls, null, 2), 'utf-8');
  } catch (error) {
    console.error('Could not persist polls:', error.message);
  }
}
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
