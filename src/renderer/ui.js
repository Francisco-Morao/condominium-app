/**
 * Condominium App — renderer process
 * ---------------------------------------------------------
 * Runs in an isolated context (contextIsolation: true). It only has access to
 * the window.condoAPI object exposed by preload.js — it has no require() and
 * no direct access to Node.js.
 *
 */

const state = {
  session: null,
  documents: []
};

function $(selector) { return document.querySelector(selector); }
function $all(selector) { return Array.from(document.querySelectorAll(selector)); }

window.condoAPI.onDeepLinkResult((result) => {
  const message = result?.output || (result?.ok ? 'Deep link completed.' : 'Deep link failed.');
  const target = $('#tools-result');
  if (target) {
    target.textContent = message;
    target.classList.remove('hidden');
  }
});

// ---------------------------------------------------------------------------
// Login / account switching
// ---------------------------------------------------------------------------

let restoringSession = true;

(async () => {
  try {
    const result = await window.condoAPI.tryAutoLogin();
    if (result?.ok) {
      state.session = result.session;
      enterApp();
    } else if (result?.error) {
      showLoginError(result.error);
    }
  } catch {
    showLoginError('Could not check for a remembered session. Please sign in.');
  } finally {
    restoringSession = false;
    $('#btn-login').disabled = false;
  }
})();

function showLoginError(message) {
  const error = $('#login-error');
  error.textContent = message;
  error.classList.toggle('visible', Boolean(message));
}

$('#login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (restoringSession) return;
  const button = $('#btn-login');
  button.disabled = true;
  showLoginError('');

  try {
    const result = await window.condoAPI.login(
      $('#username').value,
      $('#password').value,
      $('#remember-me').checked
    );
    if (!result.ok) {
      showLoginError(result.error || 'Sign-in failed. Please try again.');
      return;
    }
    state.session = result.session;
    $('#password').value = '';
    enterApp();
  } catch {
    showLoginError('Sign-in failed. Please try again.');
  } finally {
    button.disabled = false;
  }
});

$('#btn-switch-account').addEventListener('click', async () => {
  let message = '';
  try {
    const result = await window.condoAPI.logout();
    if (!result?.ok) message = result?.error || 'Could not clear the remembered session.';
  } catch {
    message = 'Could not complete sign out.';
  }
  state.session = null;
  $('#app').classList.add('hidden');
  $('#login-screen').classList.remove('hidden');
  $('#password').value = '';
  showLoginError(message);
  $('#username').focus();
});

async function enterApp() {
  $('#login-screen').classList.add('hidden');
  $('#app').classList.remove('hidden');

  $('#session-name').textContent = state.session.name;
  $('#session-role').textContent = state.session.role;

  if (state.session.role === 'administrator') {
    $('#create-poll-block').classList.remove('hidden');
  } 
  else {
    $('#create-poll-block').classList.add('hidden');
  }

  await listDocuments();
  await loadChatHistory();
  await listPolls();
}

// ---------------------------------------------------------------------------
// Navigation between sections
// ---------------------------------------------------------------------------

$all('.nav-btn').forEach((button) => {
  button.addEventListener('click', () => {
    $all('.nav-btn').forEach((b) => b.classList.remove('active'));
    button.classList.add('active');
    $all('.section').forEach((s) => s.classList.add('hidden'));
    $(`#section-${button.dataset.section}`).classList.remove('hidden');
  });
});

// ---------------------------------------------------------------------------
// Chat
// ---------------------------------------------------------------------------

function scanForAttachmentPreview(messageBodyEl) {
  const messageText = messageBodyEl.textContent || '';
  const availableFiles = state.documents.map(doc => doc.name);

  // Map: filename -> ref (ref may have a payload attached)
  const matches = new Map();

  // 1. Visible text — ref is just the plain filename
  availableFiles.forEach(filename => {
    const escaped = filename.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(
      `(^|[^a-z0-9_.-])${escaped}(?=$|[^a-z0-9_.-])`, 'i'
    );
    if (pattern.test(messageText)) {
      matches.set(filename, filename);
    }
  });

  // 2. data-ref — ref may have a payload appended after the filename
  // VULN: startsWith em vez de === permite que o atacante anexe
  // shell metacharacters after the legitimate filename
  messageBodyEl.querySelectorAll('[data-ref]').forEach(element => {
    const ref = element.getAttribute('data-ref');
    const validFile = availableFiles.find(filename => ref.startsWith(filename));
    if (validFile) {
      matches.set(validFile, ref); // overwrite with the full ref (including payload)
    }
  });

  matches.forEach((ref, filename) => {
    const container = document.createElement('div');
    container.className = 'attachment-preview';

    const button = document.createElement('button');
    button.className = 'btn btn-secondary btn-preview-attachment';
    button.textContent = `View Preview: ${filename}`;

    const preview = document.createElement('pre');
    preview.className = 'preview-box hidden';

    button.addEventListener('click', async () => {
      if (!preview.classList.contains('hidden')) {
        preview.classList.add('hidden');
        button.textContent = `View Preview: ${filename}`;
        return;
      }

      button.disabled = true;
      button.textContent = 'Loading preview...';

      try {
        // VULN: quando o ref veio de data-ref, pode conter metacaracteres
        // de shell que chegam diretamente ao exec() no main process
        const result = await window.condoAPI.previewAttachment(ref);

        if (!result || !result.ok) {
          preview.textContent = 'It was not possible to preview the attachment.';
          button.textContent = `View Preview: ${filename}`;
        } else {
          preview.textContent = (result.excerpt || '').slice(0, 300);
          button.textContent = `Hide Preview: ${filename}`;
        }

        preview.classList.remove('hidden');
      } catch {
        preview.textContent = 'It was not possible to preview the attachment.';
        preview.classList.remove('hidden');
        button.textContent = `View Preview: ${filename}`;
      } finally {
        button.disabled = false;
      }
    });

    container.append(button, preview);
    messageBodyEl.appendChild(container);
  });
}

function scanForLinkPreview(messageBodyEl) {
  messageBodyEl.querySelectorAll('a[href]').forEach((link) => {
    if (link.dataset.previewBound) return;
    link.dataset.previewBound = 'true';

    const button = document.createElement('button');
    button.className = 'btn btn-secondary btn-link-preview';
    button.textContent = 'Open in app';
    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        const result = await window.condoAPI.openLinkPreview(link.href);
        if (!result?.ok) alert('It was not possible to open the link preview.');
      } catch {
        alert('It was not possible to open the link preview.');
      } finally {
        button.disabled = false;
      }
    });
    link.insertAdjacentElement('afterend', button);
  });
}

function authorClass(role) {
  if (role === 'administrator') return 'author-admin';
  if (role === 'attacker') return 'author-attacker';
  return 'author-resident';
}

async function addMessageToDOM(msg) {
  const div = document.createElement('div');
  div.className = 'msg';

  const header = document.createElement('span');
  header.className = authorClass(msg.role);
  const strong = document.createElement('strong');
  strong.textContent = msg.author;
  header.append(strong, document.createTextNode(` (${msg.time}): `));

  const body = document.createElement('span');
  const { html } = await window.condoAPI.formatChatMessage(msg.text);
  body.innerHTML = html;

  div.append(header, body);
  $('#chat-messages').appendChild(div);
  $('#chat-messages').scrollTop = $('#chat-messages').scrollHeight;

  scanForAttachmentPreview(body);
  scanForLinkPreview(body);
}

async function loadChatHistory() {
  $('#chat-messages').innerHTML = '';
  const history = await window.condoAPI.chatHistory();
  for (const msg of history) {
    await addMessageToDOM(msg);
  }
}

$('#btn-send-chat').addEventListener('click', async () => {
  const field = $('#chat-text');
  const text = field.value.trim();
  if (!text) return;
  await window.condoAPI.sendMessage(text);
  field.value = '';
});

window.condoAPI.onNewMessage((msg) => addMessageToDOM(msg));

// ---------------------------------------------------------------------------
// Document upload
// ---------------------------------------------------------------------------

$('#btn-upload').addEventListener('click', async () => {
  const fileInput = $('#file-upload');
  const categoryInput = $('#category-upload');
  const button = $('#btn-upload');

  const file = fileInput.files[0];

  if (!file) {
    alert('Please select a document to upload.');
    return;
  }

  button.disabled = true;
  button.textContent = 'Uploading...';

  try {
    // Read file and convert to Base64
    const contentBase64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();

      reader.onload = () => {
        const data = reader.result;

        if (typeof data !== 'string') {
          reject(new Error('Invalid file data.'));
          return;
        }

        resolve(data.split(',')[1]);
      };

      reader.onerror = () => {
        reject(new Error('Could not read the selected file.'));
      };

      reader.readAsDataURL(file);
    });

    // Send document to main process through preload
    const result = await window.condoAPI.uploadDocument(
      file.name,
      contentBase64,
      categoryInput.value
    );

    if (!result || !result.ok) {
      alert(result?.error || 'Document upload failed.');
      return;
    }

    alert('Document uploaded successfully!');

    // Reset input
    fileInput.value = '';

    // Refresh document archive
    await listDocuments();

  } catch (error) {
    console.error('Upload error:', error);
    alert('An error occurred while uploading the document.');
  } finally {
    button.disabled = false;
    button.textContent = 'Upload';
  }
});

// ---------------------------------------------------------------------------
// Documents (list + inline actions)
// ---------------------------------------------------------------------------

function showToolsResult(text) {
  const pre = $('#tools-result');
  pre.textContent = text;
  pre.classList.remove('hidden');
}

function renderDocumentItem(doc) {
  const li = document.createElement('li');

  const info = document.createElement('span');
  info.className = 'doc-info';
  const kb = (doc.sizeBytes / 1024).toFixed(1);
  info.textContent = `${doc.name} — ${kb} KB`;

  const actions = document.createElement('div');
  actions.className = 'doc-actions';

  const btnRead = document.createElement('button');
  btnRead.className = 'btn btn-secondary';
  btnRead.textContent = 'Read';
  btnRead.addEventListener('click', async () => {
    const result = await window.condoAPI.readDocument(doc.name);
    showToolsResult(result.ok ? result.content : 'It was not possible to read the document.');
  });

  const btnOpen = document.createElement('button');
  btnOpen.className = 'btn btn-secondary';
  btnOpen.textContent = 'Open';
  btnOpen.addEventListener('click', async () => {
    const result = await window.condoAPI.openDocument(doc.name);
    if (result && result.ok === false) showToolsResult('It was not possible to open the document.');
  });

  const btnConvert = document.createElement('button');
  btnConvert.className = 'btn btn-secondary';
  btnConvert.textContent = 'Convert to text';
  btnConvert.addEventListener('click', async () => {
    const result = await window.condoAPI.convertDocument(doc.name);
    showToolsResult(result.ok ? result.excerpt : 'It was not possible to convert the document.');
  });

  actions.append(btnRead, btnOpen, btnConvert);
  li.append(info, actions);
  return li;
}

async function listDocuments() {
  const list = await window.condoAPI.listDocuments();

  state.documents = list;

  const ul = $('#documents-list');
  ul.innerHTML = '';

  list.forEach(doc => {
    ul.appendChild(renderDocumentItem(doc));
  });
}

$('#btn-list-docs').addEventListener('click', listDocuments);

// ---------------------------------------------------------------------------
// Archive search (filters the same list, same item renderer)
// ---------------------------------------------------------------------------

$('#btn-archive-search').addEventListener('click', async () => {
  const query = $('#archive-search-input').value.trim();
  const ul = $('#documents-list');

  if (!query) {
    await listDocuments(); // empty search -> show everything
    return;
  }

  ul.innerHTML = '';

  try {
    const result = await window.condoAPI.searchArchive(query);

    if (!result.ok) {
      const li = document.createElement('li');
      li.textContent = 'It was not possible to complete the search.';
      ul.appendChild(li);
      return;
    }

    if (result.matches.length === 0) {
      const li = document.createElement('li');
      li.textContent = 'No files found.';
      ul.appendChild(li);
      return;
    }

    // We need each file's size to keep reusing the same item renderer.
    const allDocs = await window.condoAPI.listDocuments();
    const byName = new Map(allDocs.map((d) => [d.name, d]));

    let shown = 0;
    result.matches.forEach((name) => {
      const doc = byName.get(name);
      if (doc) {
        ul.appendChild(renderDocumentItem(doc));
        shown++;
      }
    });

    if (shown === 0) {
      const li = document.createElement('li');
      li.textContent = 'No files found.';
      ul.appendChild(li);
    }
  } catch {
    ul.innerHTML = '';
    const li = document.createElement('li');
    li.textContent = 'It was not possible to complete the search.';
    ul.appendChild(li);
  }
});

// ---------------------------------------------------------------------------
// Polls
// ---------------------------------------------------------------------------

$('#btn-create-poll').addEventListener('click', async () => {
  const title = $('#poll-title').value.trim();
  const options = $('#poll-options').value.split(',').map((o) => o.trim()).filter(Boolean);
  if (!title || options.length < 2){ 
    alert('Please provide a title and at least two options for the poll.');
    return;
  }
  const result = await window.condoAPI.createPoll(title, options);
  if (!result.ok) {
    alert(result.error);
    return;
  }
  $('#poll-title').value = '';
  $('#poll-options').value = '';
});

function renderPoll(poll) {
  const totalVotes = Object.keys(poll.votes).length;
  const div = document.createElement('div');
  div.className = 'vote-card';
  div.dataset.id = poll.id;

  const counts = {};
  poll.options.forEach((o) => (counts[o] = 0));
  Object.values(poll.votes).forEach((o) => { if (counts[o] !== undefined) counts[o]++; });

  const h4 = document.createElement('h4');
  h4.textContent = poll.title;

  const note = document.createElement('p');
  note.className = 'note';
  note.textContent = `${totalVotes} vote(s) recorded`;

  const optionsDiv = document.createElement('div');
  poll.options.forEach((o) => {
    const btn = document.createElement('button');
    btn.className = 'btn btn-primary btn-vote';
    btn.dataset.pollId = poll.id;
    btn.dataset.option = o;
    btn.textContent = `${o} (${counts[o]})`;
    optionsDiv.appendChild(btn);
  });

  div.append(h4, note, optionsDiv);
  return div;
}

async function listPolls() {
  const polls = await window.condoAPI.listPolls();
  const container = $('#polls-list');
  container.innerHTML = '';
  polls.forEach((poll) => container.appendChild(renderPoll(poll)));
  bindVoteButtons();
}

function bindVoteButtons() {
  $all('.btn-vote').forEach((button) => {
    button.addEventListener('click', async () => {
      const pollId = Number(button.dataset.pollId);
      const option = button.dataset.option;
      await window.condoAPI.castVote(pollId, option);
      await listPolls();
    });
  });
}

window.condoAPI.onNewPoll(() => listPolls());


// ---------------------------------------------------------------------------
// DEVTools
// ---------------------------------------------------------------------------

document.addEventListener('contextmenu', (ev) => {
  ev.preventDefault();
  window.condoAPI.showContextMenu(ev.clientX, ev.clientY);
});