'use strict';

const socket = io();
let activeId = null; // sondaggio selezionato nel pannello di dettaglio

// ---- Costruzione del form risposte ----------------------------------------

const optionsEl = document.getElementById('options');

function addOptionInput(value = '') {
  const row = document.createElement('div');
  row.className = 'option-row';
  const input = document.createElement('input');
  input.type = 'text';
  input.placeholder = `Risposta ${optionsEl.children.length + 1}`;
  input.value = value;
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'ghost small';
  remove.textContent = '✕';
  remove.onclick = () => {
    if (optionsEl.children.length > 2) row.remove();
  };
  row.append(input, remove);
  optionsEl.append(row);
}

// Due risposte di partenza.
addOptionInput();
addOptionInput();

document.getElementById('addOption').onclick = () => addOptionInput();

document.getElementById('createBtn').onclick = () => {
  const question = document.getElementById('question').value;
  const options = Array.from(optionsEl.querySelectorAll('input')).map((i) => i.value);
  const errEl = document.getElementById('createError');
  errEl.textContent = '';

  socket.emit('admin:create', { question, options }, (res) => {
    if (res?.error) {
      errEl.textContent = res.error;
      return;
    }
    // Reset del form e selezione del nuovo sondaggio.
    document.getElementById('question').value = '';
    optionsEl.innerHTML = '';
    addOptionInput();
    addOptionInput();
    selectPoll(res.poll);
  });
};

// ---- Pannello di dettaglio --------------------------------------------------

function selectPoll(poll) {
  activeId = poll.id;
  socket.emit('poll:join', { pollId: poll.id });
  renderActive(poll);
  document.getElementById('activeCard').scrollIntoView({ behavior: 'smooth' });
}

function statusLabel(status) {
  return { draft: 'Bozza', open: 'Aperto', closed: 'Chiuso' }[status] || status;
}

async function renderActive(poll) {
  if (!poll || poll.id !== activeId) return;
  document.getElementById('activeCard').style.display = 'block';
  document.getElementById('activeQuestion').textContent = poll.question;

  const badge = document.getElementById('activeStatus');
  badge.textContent = statusLabel(poll.status);
  badge.className = `badge ${poll.status}`;

  document.getElementById('activeMeta').textContent =
    `${poll.options.length} risposte · ${poll.totalVotes} voti totali`;

  // Pulsanti in base allo stato.
  document.getElementById('openBtn').style.display = poll.status === 'draft' ? '' : 'none';
  document.getElementById('closeBtn').style.display = poll.status === 'open' ? '' : 'none';
  document.getElementById('reopenBtn').style.display = poll.status === 'closed' ? '' : 'none';

  // QR visibile quando il sondaggio è aperto.
  const qrSection = document.getElementById('qrSection');
  if (poll.status === 'open') {
    qrSection.style.display = 'block';
    const voteUrl = `${location.origin}/vote/${poll.id}`;
    document.getElementById('voteUrl').textContent = voteUrl;
    await loadQr(voteUrl);
  } else {
    qrSection.style.display = 'none';
  }

  // Risultati: sempre visibili (live durante l'apertura, finali alla chiusura).
  renderResults(poll, document.getElementById('resultsSection'), poll.status === 'closed');
}

let lastQrUrl = null;
async function loadQr(url) {
  if (lastQrUrl === url) return; // evita di rigenerare lo stesso QR
  lastQrUrl = url;
  try {
    const res = await fetch(`/api/qrcode?url=${encodeURIComponent(url)}`);
    const data = await res.json();
    if (data.dataUrl) document.getElementById('qrImg').src = data.dataUrl;
  } catch (_) { /* ignora */ }
}

function renderResults(poll, container, isFinal) {
  const heading = isFinal ? '<h3 style="margin:0 0 6px">Risultati finali</h3>'
                          : '<h3 style="margin:0 0 6px" class="muted">Anteprima voti in tempo reale</h3>';
  const winnerVotes = Math.max(0, ...poll.options.map((o) => o.votes));
  const rows = poll.options.map((o) => {
    const winner = isFinal && o.votes === winnerVotes && winnerVotes > 0;
    return `
      <div class="bar-row">
        <div class="bar-head">
          <span>${escapeHtml(o.text)} ${winner ? '🏆' : ''}</span>
          <span>${o.votes} · ${o.percent}%</span>
        </div>
        <div class="bar-track"><div class="bar-fill" style="width:${o.percent}%"></div></div>
      </div>`;
  }).join('');
  container.innerHTML = heading + `<div>${rows}</div>`;
}

document.getElementById('openBtn').onclick = () =>
  socket.emit('admin:open', { pollId: activeId });
document.getElementById('closeBtn').onclick = () =>
  socket.emit('admin:close', { pollId: activeId });
document.getElementById('reopenBtn').onclick = () =>
  socket.emit('admin:reopen', { pollId: activeId });
document.getElementById('presentBtn').onclick = () =>
  window.open(`/present/${activeId}`, '_blank');

// ---- Elenco sondaggi --------------------------------------------------------

function renderList(list) {
  const el = document.getElementById('pollList');
  if (!list.length) {
    el.innerHTML = '<p class="muted">Nessun sondaggio ancora.</p>';
    return;
  }
  el.innerHTML = '';
  list.forEach((poll) => {
    const item = document.createElement('div');
    item.className = 'poll-item';
    item.innerHTML = `
      <div class="row">
        <span class="q">${escapeHtml(poll.question)}</span>
        <span class="spacer"></span>
        <span class="badge ${poll.status}">${statusLabel(poll.status)}</span>
      </div>
      <div class="meta">${poll.options.length} risposte · ${poll.totalVotes} voti</div>
      <div class="row" style="margin-top:10px">
        <button class="small" data-act="select">Gestisci</button>
        <button class="ghost small" data-act="delete">Elimina</button>
      </div>`;
    item.querySelector('[data-act="select"]').onclick = () => selectPoll(poll);
    item.querySelector('[data-act="delete"]').onclick = () => {
      if (confirm('Eliminare questo sondaggio?')) {
        socket.emit('admin:delete', { pollId: poll.id });
        if (activeId === poll.id) {
          activeId = null;
          document.getElementById('activeCard').style.display = 'none';
        }
      }
    };
    el.append(item);
  });
}

// ---- Eventi socket ----------------------------------------------------------

socket.on('connect', () => socket.emit('admin:hello'));
socket.on('admin:list', renderList);
socket.on('poll:update', (poll) => renderActive(poll));

// ---- Util -------------------------------------------------------------------

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}
