/**
 * Condominium App — renderer process
 * ---------------------------------------------------------
 * Runs in an isolated context (contextIsolation: true). It only has access to
 * the window.condoAPI object exposed by preload.js — it has no require() and
 * no direct access to Node.js.
 *
 * Several places in this file use innerHTML with content coming from other
 * users (chat messages, fault preview, poll titles). This is intentional — see
 * the "// VULN:" comments — to serve as the terminal sink for DOM-based XSS
 * tests in Electron.
 */

const state = {
  session: null,
  reportedFaults: []
};

function $(selector) { return document.querySelector(selector); }
function $all(selector) { return Array.from(document.querySelectorAll(selector)); }

// ---------------------------------------------------------------------------
// Login / account switching
// ---------------------------------------------------------------------------

$all('.login-card').forEach((button) => {
  button.addEventListener('click', async () => {
    const profileId = button.dataset.profile;
    const result = await window.condoAPI.login(profileId);
    if (!result.ok) return;
    state.session = result.session;
    enterApp();
  });
});

$('#btn-switch-account').addEventListener('click', () => {
  state.session = null;
  $('#app').classList.add('hidden');
  $('#login-screen').classList.remove('hidden');
});

async function enterApp() {
  $('#login-screen').classList.add('hidden');
  $('#app').classList.remove('hidden');

  $('#session-name').textContent = state.session.name;
  $('#session-role').textContent = state.session.role;

  if (state.session.role === 'administrator') {
    $('#create-poll-block').classList.remove('hidden');
  } else {
    $('#create-poll-block').classList.add('hidden');
  }

  await loadChatHistory();
  await listDocuments();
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

function authorClass(role) {
  if (role === 'administrator') return 'author-admin';
  if (role === 'attacker') return 'author-attacker';
  return 'author-resident';
}

function addMessageToDOM(msg) {
  const div = document.createElement('div');
  div.className = 'msg';
  // VULN [DOM-based Script Exec. sink, cf. catalog "element.innerHTML=T"]:
  // msg.text is content written by another user (source C1d in the main
  // process) and is inserted via innerHTML without any sanitization (e.g.
  // DOMPurify) or use of textContent.
  // PoC: write in the chat  <img src=x onerror="alert(document.title)">
  div.innerHTML =
    `<span class="${authorClass(msg.role)}"><strong>${msg.author}</strong> (${msg.time}):</span> ` +
    msg.text;
  $('#chat-messages').appendChild(div);
  $('#chat-messages').scrollTop = $('#chat-messages').scrollHeight;
}

async function loadChatHistory() {
  $('#chat-messages').innerHTML = '';
  const history = await window.condoAPI.chatHistory();
  history.forEach(addMessageToDOM);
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
// Documents
// ---------------------------------------------------------------------------

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

$('#btn-upload').addEventListener('click', async () => {
  const input = $('#file-upload');
  const file = input.files[0];
  if (!file) return;
  const category = $('#category-upload').value;
  const base64 = await fileToBase64(file);
  await window.condoAPI.uploadDocument(file.name, base64, category);
  input.value = '';
  await listDocuments();
});

async function listDocuments() {
  const list = await window.condoAPI.listDocuments();
  const ul = $('#documents-list');
  ul.innerHTML = '';
  list.forEach((doc) => {
    const li = document.createElement('li');
    const kb = (doc.sizeBytes / 1024).toFixed(1);
    li.textContent = `${doc.name} — ${kb} KB`;
    ul.appendChild(li);
  });
}

$('#btn-list-docs').addEventListener('click', listDocuments);

$('#btn-read-doc').addEventListener('click', async () => {
  const name = $('#manual-filename').value.trim();
  if (!name) return;
  const result = await window.condoAPI.readDocument(name);
  $('#tools-result').textContent = result.ok
    ? result.content
    : `Error: ${result.error}`;
});

$('#btn-open-doc').addEventListener('click', async () => {
  const name = $('#manual-filename').value.trim();
  if (!name) return;
  await window.condoAPI.openDocument(name);
});

$('#btn-convert-doc').addEventListener('click', async () => {
  const name = $('#manual-filename').value.trim();
  if (!name) return;
  const result = await window.condoAPI.convertDocument(name);
  $('#tools-result').textContent = result.ok
    ? result.excerpt
    : `Error: ${result.error}`;
});

// ---------------------------------------------------------------------------
// Faults
// ---------------------------------------------------------------------------

$('#btn-preview-fault').addEventListener('click', async () => {
  const text = $('#fault-text').value;
  const result = await window.condoAPI.formatFault(text);
  // VULN [DOM-based Script Exec. sink]: the HTML returned by the utility
  // process (faultProcessor.js) is not sanitized — it comes from a permissive
  // markdown->HTML converter that does not remove tags already present in the
  // user's original text. See src/utility/faultProcessor.js.
  $('#fault-preview').innerHTML = result.html;
});

$('#btn-submit-fault').addEventListener('click', () => {
  const text = $('#fault-text').value.trim();
  if (!text) return;
  state.reportedFaults.push({
    text,
    author: state.session.name,
    time: new Date().toLocaleString('en-US')
  });
  renderFaultsList();
  $('#fault-text').value = '';
  $('#fault-preview').innerHTML = '';
});

function renderFaultsList() {
  const ul = $('#faults-list');
  ul.innerHTML = '';
  state.reportedFaults.forEach((fault) => {
    const li = document.createElement('li');
    li.textContent = `${fault.author} — ${fault.time}`;
    ul.appendChild(li);
  });
}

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

  const optionButtons = poll.options
    .map((o) => `<button class="btn btn-primary btn-vote" data-poll-id="${poll.id}" data-option="${o}">${o} (${counts[o]})</button>`)
    .join(' ');

  // VULN [DOM-based Script Exec. sink]: poll.title and the options come from
  // 'poll:create', filled in by a user with the 'administrator' role —
  // including an attacker who has escalated privileges via the preload IPC
  // passthrough (see preload.js). They are inserted here without sanitization.
  div.innerHTML = `<h4>${poll.title}</h4><p class="note">${totalVotes} vote(s) recorded</p><div>${optionButtons}</div>`;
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
