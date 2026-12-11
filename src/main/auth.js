const { ipcMain, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { promisify } = require('util');
const state = require('./state');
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

const DEMO_USERS = new Map([
  ['admin', {
    username: 'admin',
    name: 'Dr. Helena Costa (Administration)',
    role: 'administrator',
    salt: 'ff129138314b2eaf675aec9ce0b2eda0',
    passwordHash: 'b4bc79b5c81f2fe52ee9964a1ff947d865fdc9e0b4ae91f16f3524ab750f5cfb4c334f964737f555b447f73c0a30f004672ca1d3e97a0f55fca119d016227533'
  }],
  ['resident', {
    username: 'resident',
    name: 'João Pereira (Unit 3B)',
    role: 'resident',
    salt: 'd50361278624138073e85a2bda2aee73',
    passwordHash: 'e9c5cb6d69863c6d9e4b077be388df74194a5a2d670344f584e09ac2d175b02c9a412a08abe74ce115ba90ffb005c6c446b31cd2b2574806781f664b27390ddb'
  }]
]);


// isTrustedSender() identifies the FRAME that sent an IPC message, by its URL.
// The check, url.startsWith('file://'), assumed "file:// = our app". It isn't:
//   - file:// says where a page was loaded from (local disk), not who wrote it.
//     Another app's HTML, or a file the attacker dropped on disk, is file:// too.
//   - file:// pages have no distinct origin (it is "null"), so there is nothing
//     that tells our page apart from any other local page.
//   - So a foreign local page opened in a window that has our preload (the chat
//     link preview) gets window.condoAPI AND passes the check (see V8).
// condoapp://app is served only by our own protocol handler, so an exact origin
// match means "a page we serve", not "any local file".
// Limit: this proves which page sent the message, not which script. Injected
// script inside our own page still passes, so handlers must validate arguments.
function isTrustedSender(event) {
  const url = event.senderFrame?.url || '';
  return url.startsWith('file://');
}

function isSecureStorageAvailable() {
  if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text') {
    return false;
  }
  return safeStorage.isAsyncEncryptionAvailable();
}

function writeEncryptedSession(encrypted) {
  fs.mkdirSync(path.dirname(SESSION_FILE), { recursive: true });
  fs.writeFileSync(
    SESSION_FILE,
    JSON.stringify({ version: 2, encrypted: encrypted.toString('base64') }),
    'utf-8'
  );
  fs.chmodSync(SESSION_FILE, 0o600);
}

async function persistSession(user) {
  if (!await isSecureStorageAvailable()) {
    throw new Error('OS secure storage is unavailable. Uncheck “Remember me” and try again.');
  }

  const encrypted = await safeStorage.encryptStringAsync(JSON.stringify({
    username: user.username,
    expiresAt: Date.now() + REMEMBERED_SESSION_TTL
  }));
  writeEncryptedSession(encrypted);
}

function clearPersistedSession() {
  fs.rmSync(SESSION_FILE, { force: true });
}

async function loadPersistedSession() {
  if (!fs.existsSync(SESSION_FILE)) return null;

  let record;
  try {
    record = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf-8'));
    if (record.version !== 2 || typeof record.encrypted !== 'string') {
      clearPersistedSession();
      return null;
    }
  } catch (error) {
    console.error('Could not read remembered session:', error.message);
    clearPersistedSession();
    return null;
  }

  if (!await isSecureStorageAvailable()) {
    throw new Error('OS secure storage is unavailable; sign in again.');
  }

  try {
    const decrypted = await safeStorage.decryptStringAsync(Buffer.from(record.encrypted, 'base64'));
    const saved = JSON.parse(decrypted.result);
    const user = DEMO_USERS.get(saved.username);
    if (!user || !Number.isFinite(saved.expiresAt) || saved.expiresAt <= Date.now()) {
      clearPersistedSession();
      return null;
    }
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
      `password=${JSON.stringify(password)} success=${success}\n`;
    // VULN (V7): appendFileSync uses the OS default mode (no chmod), so the
    // file is world-readable on most default single-user Linux/Windows
    // setups. Compare with writeEncryptedSession(), which explicitly sets
    // 0o600 for the (correctly) encrypted session file.
    fs.appendFileSync(AUTH_LOG_FILE, line, 'utf-8');
  } catch (error) {
    console.error('Could not write auth debug log:', error.message);
  }
}

async function verifyCredentials(username, password) {
  const user = DEMO_USERS.get(username);
  const fallback = DEMO_USERS.get('admin');
  const candidate = user || fallback;
  const derived = await scrypt(password, Buffer.from(candidate.salt, 'hex'), 64);
  const expected = Buffer.from(candidate.passwordHash, 'hex');
  const matches = crypto.timingSafeEqual(derived, expected);
  return Boolean(user && matches);
}

function registerAuthHandlers() {
  ipcMain.handle('auth:login', async (event, { username, password, remember } = {}) => {
    if (!isTrustedSender(event)) return { ok: false, error: 'Untrusted sender.' };
    if (
      typeof username !== 'string' || username.trim().length === 0 || username.length > 64 ||
      typeof password !== 'string' || password.length === 0 || password.length > 256
    ) {
      return { ok: false, error: 'Enter a valid username and password.' };
    }

    try {
      const normalizedUsername = username.trim().toLowerCase();
      const valid = await verifyCredentials(normalizedUsername, password);
      logAuthAttempt(normalizedUsername, password, valid);
      if (!valid) {
        return { ok: false, error: 'Invalid username or password.' };
      }

      const user = DEMO_USERS.get(normalizedUsername);
      if (remember === true) await persistSession(user);
      else clearPersistedSession();

      state.session = { name: user.name, role: user.role };
      state.sessionsByWebContentsId.set(event.sender.id, { ...state.session });
      return { ok: true, session: state.session };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });

  ipcMain.handle('auth:session', (event) => {
    if (!isTrustedSender(event)) return null;
    return state.sessionsByWebContentsId.get(event.sender.id) || null;
  });

  ipcMain.handle('auth:autologin', async (event) => {
    if (!isTrustedSender(event)) return { ok: false, error: 'Untrusted sender.' };
    try {
      const user = await loadPersistedSession();
      if (!user) return { ok: false };
      state.session = { name: user.name, role: user.role };
      state.sessionsByWebContentsId.set(event.sender.id, { ...state.session });
      return { ok: true, session: state.session };
    } catch (error) {
      console.error('Automatic sign-in failed:', error.message);
      return { ok: false, error: 'Could not restore the remembered session.' };
    }
  });

  ipcMain.handle('auth:logout', (event) => {
    if (!isTrustedSender(event)) return { ok: false, error: 'Untrusted sender.' };
    state.sessionsByWebContentsId.delete(event.sender.id);
    state.session = { name: null, role: null };
    try {
      clearPersistedSession();
      return { ok: true };
    } catch (error) {
      console.error('Could not clear remembered session:', error.message);
      return { ok: false, error: 'Signed out, but the remembered session could not be removed.' };
    }
  });
}

module.exports = { registerAuthHandlers, isTrustedSender };
