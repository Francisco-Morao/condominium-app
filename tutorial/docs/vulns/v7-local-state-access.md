# V7 — Local State Access (Unprotected Local Data)

The app protects one piece of local state correctly — the remembered
session uses `safeStorage` plus `chmod 0600` — but leaves two others
unprotected in the same `userData` directory: plain text, default
permissions. No IPC or UI interaction is needed; a Local adversary (any
other process or account able to read the current user's files) just reads
the files.

```js title="src/main/main.js (file paths + intent)"
--8<-- "src/main/main.js:22:37"
```

## V7-A — plaintext credential log

```js title="src/main/main.js (logAuthAttempt)"
--8<-- "src/main/main.js:185:198"
```

`fs.appendFileSync()` uses the OS default file mode, so the log — which
includes every username and password typed into the login form, successful
or not — is world-readable on most default single-user setups.

## V7-B — vote-anonymity break via plaintext poll persistence

```js title="src/main/main.js (persistPolls)"
--8<-- "src/main/main.js:582:591"
```

Votes are persisted mapped to the voter's real name, in plain JSON, with no
encryption and no `chmod` — even though the poll is presented to residents
as a (implicitly secret) vote.

## Try it

See [`exploits/v7-local-state-access.md`](https://github.com/Francisco-Morao/condominium-app/tree/main/exploits/v7-local-state-access.md)
for the exact `userData` paths per platform and the expected file contents.

## The fix

Apply the same treatment already used for the remembered session — encrypt
with `safeStorage` and restrict the file mode to `0600` — to both the auth
log and `polls.json`, or stop storing the voter's name against their vote
at all.
