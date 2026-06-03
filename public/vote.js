'use strict';

const socket = io();
const pollId = location.pathname.split('/').pop();
const content = document.getElementById('content');

// Identità del votante persistente sul dispositivo (best-effort anti doppio voto).
let voterId = localStorage.getItem('voterId');
if (!voterId) {
  voterId = (crypto.randomUUID && crypto.randomUUID()) ||
    String(Date.now()) + Math.random().toString(16).slice(2);
  localStorage.setItem('voterId', voterId);
}

// Tiene traccia dei sondaggi già votati su questo dispositivo.
function votedKey() { return `voted:${pollId}`; }
function hasVotedLocally() { return localStorage.getItem(votedKey()) === '1'; }
function markVotedLocally() { localStorage.setItem(votedKey(), '1'); }

let selectedOption = null;

socket.on('connect', () => {
  socket.emit('poll:join', { pollId }, (res) => {
    if (res?.error) return renderNotice('❌', res.error);
    render(res.poll);
  });
});

socket.on('poll:update', (poll) => render(poll));
socket.on('poll:deleted', () => renderNotice('🚫', 'Il sondaggio è stato rimosso.'));

function render(poll) {
  if (!poll) return;

  if (poll.status === 'draft') {
    return renderNotice('⏳', 'Il sondaggio non è ancora stato aperto. Attendi il presentatore…');
  }

  if (poll.status === 'closed') {
    return renderResults(poll);
  }

  // Aperto: se ho già votato mostro conferma + risultati live.
  if (hasVotedLocally()) {
    return renderVotedConfirmation(poll);
  }

  renderBallot(poll);
}

function renderBallot(poll) {
  content.innerHTML = `<h2>${escapeHtml(poll.question)}</h2><div id="opts"></div>
    <div class="error" id="voteError"></div>
    <button id="submitBtn" disabled style="margin-top:8px">Invia il voto</button>`;

  const opts = content.querySelector('#opts');
  poll.options.forEach((o) => {
    const btn = document.createElement('button');
    btn.className = 'vote-option';
    btn.textContent = o.text;
    btn.onclick = () => {
      selectedOption = o.id;
      opts.querySelectorAll('.vote-option').forEach((b) => b.classList.remove('selected'));
      btn.classList.add('selected');
      content.querySelector('#submitBtn').disabled = false;
    };
    opts.append(btn);
  });

  content.querySelector('#submitBtn').onclick = () => {
    if (!selectedOption) return;
    content.querySelector('#submitBtn').disabled = true;
    socket.emit('vote:cast', { pollId, optionId: selectedOption, voterId }, (res) => {
      if (res?.error) {
        if (res.alreadyVoted) {
          markVotedLocally();
          return renderVotedConfirmation(res.poll || poll);
        }
        content.querySelector('#voteError').textContent = res.error;
        content.querySelector('#submitBtn').disabled = false;
        return;
      }
      markVotedLocally();
      renderVotedConfirmation(res.poll);
    });
  };
}

function renderVotedConfirmation(poll) {
  content.innerHTML = `
    <div class="notice">
      <div class="icon">✅</div>
      <h2>Voto registrato, grazie!</h2>
      <p class="muted">I risultati appariranno qui in tempo reale.</p>
    </div>
    <div class="results" id="liveResults"></div>`;
  renderBars(poll, content.querySelector('#liveResults'), false);
}

function renderResults(poll) {
  content.innerHTML = `<h2>${escapeHtml(poll.question)}</h2>
    <p class="muted">Sondaggio chiuso · ${poll.totalVotes} voti</p>
    <div class="results" id="finalResults"></div>`;
  renderBars(poll, content.querySelector('#finalResults'), true);
}

function renderBars(poll, container, isFinal) {
  const winnerVotes = Math.max(0, ...poll.options.map((o) => o.votes));
  container.innerHTML = poll.options.map((o) => {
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
}

function renderNotice(icon, text) {
  content.innerHTML = `<div class="notice"><div class="icon">${icon}</div><p class="muted">${escapeHtml(text)}</p></div>`;
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}
