'use strict';

// Schermo "da proiettore": mostra il QR quando il sondaggio è aperto
// e un grafico a barre con i risultati alla chiusura.

const socket = io();
const pollId = location.pathname.split('/').pop();
const stage = document.getElementById('stage');

const PALETTE = [
  '#6366f1', '#22d3ee', '#f59e0b', '#ef4444', '#22c55e',
  '#ec4899', '#a855f7', '#14b8a6', '#eab308', '#3b82f6',
];

let lastQrUrl = null;

socket.on('connect', () => {
  socket.emit('poll:join', { pollId }, (res) => {
    if (res?.error) return notice('❌', res.error);
    render(res.poll);
  });
});

socket.on('poll:update', (poll) => render(poll));
socket.on('poll:deleted', () => notice('🚫', 'Il sondaggio è stato rimosso.'));

function render(poll) {
  if (!poll) return;
  if (poll.status === 'draft') {
    return notice('⏳', 'In attesa che il presentatore apra il sondaggio…');
  }
  if (poll.status === 'open') {
    return renderQr(poll);
  }
  renderChart(poll);
}

async function renderQr(poll) {
  const voteUrl = `${location.origin}/vote/${poll.id}`;
  stage.innerHTML = `
    <div class="big-q">${escapeHtml(poll.question)}</div>
    <div class="card qr-wrap">
      <img id="qrImg" alt="QR code per votare" />
      <p class="vote-url">${escapeHtml(voteUrl)}</p>
      <p class="muted">📱 Inquadra il QR code per votare · <b id="liveCount">${poll.totalVotes}</b> voti finora</p>
    </div>`;

  if (lastQrUrl !== voteUrl) {
    lastQrUrl = voteUrl;
    try {
      const res = await fetch(`/api/qrcode?url=${encodeURIComponent(voteUrl)}`);
      const data = await res.json();
      if (data.dataUrl) document.getElementById('qrImg').src = data.dataUrl;
    } catch (_) { /* ignora */ }
  }
}

function renderChart(poll) {
  lastQrUrl = null;
  stage.innerHTML = `
    <div class="big-q">${escapeHtml(poll.question)}</div>
    <div class="card">
      <p class="center muted">Risultati finali · ${poll.totalVotes} voti totali</p>
      <canvas id="chart" width="1000" height="520"></canvas>
    </div>`;
  drawBarChart(document.getElementById('chart'), poll);
}

// Disegna un grafico a barre con canvas (nessuna dipendenza esterna).
function drawBarChart(canvas, poll) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const padL = 60, padR = 30, padT = 30, padB = 90;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const n = poll.options.length;
  const maxVotes = Math.max(1, ...poll.options.map((o) => o.votes));

  ctx.clearRect(0, 0, W, H);
  ctx.textBaseline = 'middle';

  // Griglia orizzontale + asse Y.
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.fillStyle = '#94a3b8';
  ctx.font = '14px system-ui, sans-serif';
  ctx.lineWidth = 1;
  const steps = 4;
  for (let i = 0; i <= steps; i++) {
    const val = Math.round((maxVotes / steps) * i);
    const y = padT + plotH - (plotH * i) / steps;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(W - padR, y);
    ctx.stroke();
    ctx.textAlign = 'right';
    ctx.fillText(String(val), padL - 10, y);
  }

  // Barre.
  const slot = plotW / n;
  const barW = Math.min(120, slot * 0.6);
  poll.options.forEach((o, i) => {
    const cx = padL + slot * i + slot / 2;
    const h = (o.votes / maxVotes) * plotH;
    const x = cx - barW / 2;
    const y = padT + plotH - h;

    ctx.fillStyle = PALETTE[i % PALETTE.length];
    roundRect(ctx, x, y, barW, h, 8);
    ctx.fill();

    // Valore sopra la barra.
    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'center';
    ctx.font = 'bold 18px system-ui, sans-serif';
    ctx.fillText(`${o.votes} (${o.percent}%)`, cx, y - 16);

    // Etichetta della risposta (eventualmente troncata).
    ctx.fillStyle = '#94a3b8';
    ctx.font = '14px system-ui, sans-serif';
    const label = o.text.length > 18 ? o.text.slice(0, 17) + '…' : o.text;
    ctx.fillText(label, cx, H - padB + 28);
  });
}

function roundRect(ctx, x, y, w, h, r) {
  if (h <= 0) h = 0;
  const rr = Math.min(r, w / 2, h / 2 || r);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function notice(icon, text) {
  stage.innerHTML = `<div class="notice"><div class="icon">${icon}</div><p class="muted">${escapeHtml(text)}</p></div>`;
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}
