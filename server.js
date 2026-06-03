'use strict';

const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const QRCode = require('qrcode');
const { Server } = require('socket.io');

const PORT = process.env.PORT || 3000;

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

/**
 * Archivio sondaggi in memoria.
 * Per un evento dal vivo i dati sono effimeri: nessun database necessario.
 * Mappa pollId -> poll
 *
 * poll = {
 *   id, question,
 *   options: [{ id, text, votes }],
 *   status: 'draft' | 'open' | 'closed',
 *   createdAt,
 *   voters: Set<voterId>   // best-effort anti doppio voto
 * }
 */
const polls = new Map();

const newId = () => crypto.randomBytes(6).toString('hex');

// ---- Helpers --------------------------------------------------------------

/** Vista pubblica di un sondaggio (senza il Set non serializzabile). */
function publicPoll(poll) {
  if (!poll) return null;
  const total = poll.options.reduce((sum, o) => sum + o.votes, 0);
  return {
    id: poll.id,
    question: poll.question,
    status: poll.status,
    createdAt: poll.createdAt,
    totalVotes: total,
    options: poll.options.map((o) => ({
      id: o.id,
      text: o.text,
      votes: o.votes,
      percent: total > 0 ? Math.round((o.votes / total) * 1000) / 10 : 0,
    })),
  };
}

/** Notifica tutti i client interessati (admin + sala di voto + presentazione). */
function broadcastPoll(poll) {
  const data = publicPoll(poll);
  io.to(`poll:${poll.id}`).emit('poll:update', data);
  io.to('admin').emit('poll:update', data);
}

function broadcastPollList() {
  const list = Array.from(polls.values())
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(publicPoll);
  io.to('admin').emit('admin:list', list);
}

// ---- Pagine ---------------------------------------------------------------

app.get('/', (_req, res) => res.redirect('/admin'));

app.get('/admin', (_req, res) =>
  res.sendFile(path.join(__dirname, 'public', 'admin.html'))
);

app.get('/present/:id', (_req, res) =>
  res.sendFile(path.join(__dirname, 'public', 'present.html'))
);

app.get('/vote/:id', (_req, res) =>
  res.sendFile(path.join(__dirname, 'public', 'vote.html'))
);

// ---- API REST -------------------------------------------------------------

// Stato pubblico di un sondaggio (usato dalle pagine di voto/presentazione).
app.get('/api/polls/:id', (req, res) => {
  const poll = polls.get(req.params.id);
  if (!poll) return res.status(404).json({ error: 'Sondaggio non trovato' });
  res.json(publicPoll(poll));
});

// Genera un QR code (PNG data URL) per un URL arbitrario.
app.get('/api/qrcode', async (req, res) => {
  const text = req.query.url;
  if (!text) return res.status(400).json({ error: 'Parametro "url" mancante' });
  try {
    const dataUrl = await QRCode.toDataURL(String(text), {
      width: 480,
      margin: 2,
      errorCorrectionLevel: 'M',
    });
    res.json({ dataUrl });
  } catch (err) {
    res.status(500).json({ error: 'Generazione QR fallita' });
  }
});

// ---- Realtime (Socket.io) -------------------------------------------------

io.on('connection', (socket) => {
  // --- Lato presentatore (backoffice) ---

  socket.on('admin:hello', () => {
    socket.join('admin');
    broadcastPollList();
  });

  // Crea un nuovo sondaggio in stato bozza.
  socket.on('admin:create', (payload, ack) => {
    const question = (payload?.question || '').trim();
    const options = (payload?.options || [])
      .map((t) => String(t || '').trim())
      .filter(Boolean);

    if (!question) return ack?.({ error: 'La domanda è obbligatoria' });
    if (options.length < 2)
      return ack?.({ error: 'Servono almeno due risposte' });

    const poll = {
      id: newId(),
      question,
      options: options.map((text) => ({ id: newId(), text, votes: 0 })),
      status: 'draft',
      createdAt: Date.now(),
      voters: new Set(),
    };
    polls.set(poll.id, poll);
    ack?.({ poll: publicPoll(poll) });
    broadcastPollList();
  });

  // Apre il sondaggio: la platea può votare.
  socket.on('admin:open', ({ pollId } = {}, ack) => {
    const poll = polls.get(pollId);
    if (!poll) return ack?.({ error: 'Sondaggio non trovato' });
    poll.status = 'open';
    ack?.({ poll: publicPoll(poll) });
    broadcastPoll(poll);
    broadcastPollList();
  });

  // Chiude il sondaggio: si mostrano i risultati.
  socket.on('admin:close', ({ pollId } = {}, ack) => {
    const poll = polls.get(pollId);
    if (!poll) return ack?.({ error: 'Sondaggio non trovato' });
    poll.status = 'closed';
    ack?.({ poll: publicPoll(poll) });
    broadcastPoll(poll);
    broadcastPollList();
  });

  // Riapre un sondaggio chiuso (azzera lo stato di chiusura, mantiene i voti).
  socket.on('admin:reopen', ({ pollId } = {}, ack) => {
    const poll = polls.get(pollId);
    if (!poll) return ack?.({ error: 'Sondaggio non trovato' });
    poll.status = 'open';
    ack?.({ poll: publicPoll(poll) });
    broadcastPoll(poll);
    broadcastPollList();
  });

  // Elimina un sondaggio.
  socket.on('admin:delete', ({ pollId } = {}, ack) => {
    polls.delete(pollId);
    ack?.({ ok: true });
    io.to(`poll:${pollId}`).emit('poll:deleted', { id: pollId });
    broadcastPollList();
  });

  // --- Lato platea / presentazione ---

  // Un client (votante o schermo di presentazione) si iscrive a un sondaggio.
  socket.on('poll:join', ({ pollId } = {}, ack) => {
    const poll = polls.get(pollId);
    if (!poll) return ack?.({ error: 'Sondaggio non trovato' });
    socket.join(`poll:${pollId}`);
    ack?.({ poll: publicPoll(poll) });
  });

  // Registra un voto.
  socket.on('vote:cast', ({ pollId, optionId, voterId } = {}, ack) => {
    const poll = polls.get(pollId);
    if (!poll) return ack?.({ error: 'Sondaggio non trovato' });
    if (poll.status !== 'open')
      return ack?.({ error: 'Il sondaggio non è aperto' });

    const voter = voterId || socket.id;
    if (poll.voters.has(voter))
      return ack?.({ error: 'Hai già votato', alreadyVoted: true });

    const option = poll.options.find((o) => o.id === optionId);
    if (!option) return ack?.({ error: 'Risposta non valida' });

    option.votes += 1;
    poll.voters.add(voter);

    ack?.({ ok: true, poll: publicPoll(poll) });
    broadcastPoll(poll);
    broadcastPollList();
  });
});

server.listen(PORT, () => {
  console.log(`Live Poll in ascolto su http://localhost:${PORT}`);
});
