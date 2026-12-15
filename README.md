# agente-outreach

Un agente in Node.js che trova saloni di parrucchieri a Napoli, prepara per ognuno un'anteprima di pagina web e un primo messaggio su misura, e li fa partire solo dopo il mio ok. Poi legge le risposte e mi avvisa quando qualcuno è interessato.

L'ho scritto per il mio lavoro di siti per saloni. Oggi gira in modalità prova: nessun messaggio è mai arrivato a un salone, tutte le email finiscono nella mia casella.

## L'idea di fondo: l'LLM propone, il codice decide

Un LLM lasciato da solo scrive bene ma inventa: numeri, promesse, prezzi, problemi del salone che non esistono. Per un messaggio che parte a nome mio non va bene. Quindi l'ho diviso così:

- **I dati li prende il codice.** Lo scraper legge la scheda Google del salone (voto, recensioni, orari, foto). I filtri a codice scartano catene, saloni inattivi, chi ha già un sito che funziona, chi ho già contattato o chi ha detto no.
- **Le "leve" le calcola il codice.** Per esempio "nessuna prenotazione online trovata" o "presente solo su Instagram". L'LLM può solo scegliere tra quelle, non inventarne altre.
- **L'LLM scrive.** Riceve testo e restituisce JSON, che viene validato. Non ha strumenti e non può inviare niente.
- **Il controllo qualità è prima di tutto codice.** `src/qc.js` blocca critiche al salone, promesse ("garantito"), prezzi, numeri che non stanno nei dati, emoji e frasi tipiche da AI. Solo dopo passa un secondo LLM che fa da revisore. Se il messaggio non passa lo rigenera una volta, poi lo scarta e mi avvisa.
- **Opt-out, firma e "dove ho trovato il vostro contatto" li aggiunge il codice**, così non possono mancare.
- **Inviare può solo il codice**, e solo dopo che ho scelto i saloni su Telegram. Senza risposta entro le 23 non parte niente.

## La giornata

| Quando | Cosa | LLM |
|---|---|---|
| sera | ricerca con lo scraper, filtri, lista dei candidati su Telegram | no |
| fino alle 23 | rispondo al bot con i numeri dei saloni che voglio | no |
| notte | analisi, scelta foto, anteprima della pagina, messaggio, controllo qualità | sì |
| mattina | invio email (massimo 5 al giorno, pause casuali); WhatsApp e Instagram li mando io a mano | no |
| ogni 20 minuti | legge solo le risposte ai miei invii: un "no" finisce subito nella lista di esclusione | sì |

Ogni chiamata all'LLM viene registrata con token e costo, e c'è un tetto di spesa giornaliero in `config.yaml`: superato quello, l'agente si ferma.

## Provarlo

Servono Node 20 o superiore e macOS: le immagini si ridimensionano con `sips` e gli orari usano launchd.

```bash
npm install
npx playwright install chromium
npm test
```

`npm test` non usa chiavi né rete. Fa un giro completo con LLM, Telegram, email e foto simulati, su dati dello scraper anonimizzati: ricerca, scelta, preparazione notturna, invio, risposte e report. I test in `test/regole.test.js` controllano le regole una per una, compresi i blocchi del controllo qualità.

Per usarlo davvero servono una chiave DeepSeek, un bot Telegram, una casella email e Docker per lo scraper (`gosom/google-maps-scraper`). Le variabili sono in `.env.example`.

## Struttura

- `src/ricercatore.js`: scraper, normalizzazione dei dati, filtri
- `src/analista.js`, `src/copywriter.js`, `src/foto.js`: le parti con l'LLM
- `src/qc.js`: controllo qualità, prima a codice e poi con l'LLM
- `src/approvazione.js`: la scelta serale via Telegram
- `src/invio.js`, `src/lettore.js`: invio e lettura delle risposte
- `src/lib/`: LLM, posta, registro dei contatti, costi, log
- `config.yaml`: zone, limiti, orari, modelli, prezzi

## Cosa non fa ancora

- Non è mai andato live.
- Alcune parti dipendono da macOS (`sips`, launchd, l'avvio di Docker Desktop).
- Il codice e i prompt sono in italiano, perché lavora su saloni italiani.
