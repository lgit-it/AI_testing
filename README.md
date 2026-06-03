# 📊 Sondaggi Live

Applicazione per raccogliere **sondaggi dal vivo** durante un evento. Il
presentatore crea le domande dal backoffice, apre il sondaggio mostrando un
**QR code** alla platea; il pubblico vota dal proprio smartphone e, alla
chiusura, i risultati vengono mostrati con un **grafico**.

Tutto avviene in **tempo reale** grazie a WebSocket (Socket.io).

## Funzionalità

- **Backoffice presentatore** (`/admin`): crea domanda e risposte multiple,
  apre/chiude il sondaggio, gestisce più sondaggi.
- **Apertura sondaggio** → compare un **QR code** da mostrare alla platea.
- **Schermo di presentazione** (`/present/:id`): da proiettare in sala, mostra
  il QR mentre il sondaggio è aperto e il **grafico a barre** dei risultati alla
  chiusura.
- **Pagina di voto** (`/vote/:id`, destinazione del QR): la platea sceglie la
  risposta dal telefono. Protezione best-effort contro il doppio voto.
- **Risultati in tempo reale**: barre aggiornate live mentre arrivano i voti,
  grafico finale alla chiusura.

## Avvio

```bash
npm install
npm start
```

Il server parte su <http://localhost:3000> (variabile `PORT` per cambiare porta).

> **Nota sul QR in rete locale:** il QR punta all'URL da cui apri il
> backoffice. Per far votare gli smartphone della sala, apri il backoffice
> usando l'indirizzo IP della macchina nella rete (es. `http://192.168.1.10:3000/admin`)
> invece di `localhost`, così il QR conterrà un URL raggiungibile dai telefoni.

## Flusso d'uso

1. Apri `/admin`, scrivi la domanda e le risposte, premi **Crea sondaggio**.
2. (Opzionale) Apri lo **schermo di presentazione** per proiettarlo in sala.
3. Premi **Apri sondaggio**: appare il **QR code**.
4. La platea inquadra il QR e vota da `/vote/:id`.
5. Premi **Chiudi e mostra risultati**: compare il **grafico** con i risultati.

## Architettura

| File | Ruolo |
|------|-------|
| `server.js` | Server Express + Socket.io, store sondaggi in memoria, API QR. |
| `public/admin.html` / `admin.js` | Backoffice del presentatore. |
| `public/vote.html` / `vote.js` | Pagina di voto per la platea (target del QR). |
| `public/present.html` / `present.js` | Schermo di presentazione: QR + grafico. |
| `public/styles.css` | Stile condiviso. |

I dati dei sondaggi sono mantenuti **in memoria** (adatto a eventi dal vivo):
riavviando il server vengono azzerati.
