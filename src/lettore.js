// LETTORE RISPOSTE — ogni 20 minuti.
// Legge SOLO le email che rispondono ai nostri invii (le altre non vengono nemmeno aperte dall'LLM).
// "no"/"stop" → esclusione permanente subito (a codice). Interessato/domanda → scheda cliente + preparazione call.
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { simpleParser } from 'mailparser';
import { config, cartella, percorso, inProva } from './lib/config.js';
import { leggiLead, aggiornaLead, escludi, normEmail } from './lib/registro.js';
import { chiediJson } from './lib/llm.js';
import { apriImap, inviati, avvisaGmail } from './lib/posta.js';
import { invia } from './lib/telegram.js';
import { elaboraTelegram } from './lib/comandi.js';
import { prezzoSuggerito } from './lib/leve.js';
import { oggi } from './lib/tempo.js';
import { log } from './lib/log.js';

const A = 'lettore';
const FILE_STATO = percorso('dati', 'imap-stato.json');

// ---------- classificazione ----------
const RE_NO = /\b(no|stop|non (mi |ci )?interess|non siamo interessat|cancella|rimuov|non scriv|basta|no grazie)\b/i;
const RE_AUTO = /fuori ufficio|out of office|risposta automatica|auto(matic)? reply|assente fino|in ferie/i;

export function pulisciRisposta(testo) {
  // Toglie la citazione del messaggio originale
  const righe = String(testo).split('\n');
  const fine = righe.findIndex((r) => /^>|^(Il|On) .+(ha scritto|wrote):?\s*$|^-{2,}\s*Messaggio originale|^From:|^Da:/i.test(r.trim()));
  return (fine >= 0 ? righe.slice(0, fine) : righe).join('\n').trim();
}

export function classificaCodice(testo, intestazioni = {}) {
  const t = testo.trim();
  if (intestazioni['auto-submitted'] && intestazioni['auto-submitted'] !== 'no') return 'fuori_ufficio';
  if (RE_AUTO.test(t.slice(0, 300))) return 'fuori_ufficio';
  // "no" breve e chiaro: esclusione senza chiedere all'LLM
  if (t.length < 160 && RE_NO.test(t) && !/\?/.test(t)) return 'no';
  return null;
}

const SISTEMA_CLASSE = `Classifica la risposta di un salone a un primo contatto commerciale (proposta di una pagina web con prenotazioni).
Categorie: "interessato" (vuole saperne di più, chiede di sentirsi, apprezza la proposta), "domanda" (chiede prezzo, tempi o dettagli senza dire sì o no), "no" (rifiuta o chiede di non essere ricontattato, anche in modo gentile), "fuori_ufficio" (risposta automatica).
Nel dubbio tra "no" e altro, scegli "no". Rispondi SOLO con JSON: {"classe":"...","sintesi":"max 15 parole"}`;

// ---------- scheda per la call ----------
const SISTEMA_SCHEDA = `Prepari Giovanni Zattera (web designer freelance, Napoli) a una telefonata con un salone che ha risposto al suo primo contatto.
Usa SOLO i dati forniti. Non inventare fatti sul salone. Italiano diretto, pratico, niente frasi motivazionali.
Rispondi SOLO con JSON:
{"chi":"2 righe su chi è il salone (dai dati)","cosa_vuole":"cosa ha chiesto/detto davvero, 1-2 righe","strategia":"3-4 righe: come condurre la call, cosa mostrare, obiettivo (chiudere o fissare la consegna)","domande":["3 domande da fargli"],"obiezioni":[{"obiezione":"...","risposta":"..."}],"prezzo":"proposta concreta usando la fascia data, con come presentarla","prossimo_passo":"1 riga"}
Obiezioni: 3, le più probabili per un parrucchiere (costo, "ho già Instagram", "non ho tempo", "i clienti chiamano già", ecc.).`;

export async function gestisciRisposta(l, testoGrezzo, via, intestazioni = {}) {
  const testo = pulisciRisposta(testoGrezzo);
  let classe = classificaCodice(testo, intestazioni);
  let sintesi = '';
  if (!classe) {
    const r = await chiediJson({ agente: 'lettore', sistema: SISTEMA_CLASSE, utente: testo.slice(0, 1500), maxToken: 1000, temperatura: 0 });
    classe = ['interessato', 'domanda', 'no', 'fuori_ufficio'].includes(r.classe) ? r.classe : 'domanda';
    sintesi = r.sintesi || '';
  }
  log(A, 'risposta', { msg: `${l.id}: ${classe}` });

  if (classe === 'fuori_ufficio') return classe; // resta "inviato", il follow-up seguirà
  if (classe === 'no') {
    escludi(l, `ha risposto no (${via})`);
    aggiornaLead(l.id, { stato: 'escluso', risposta: 'no' });
    return classe;
  }
  aggiornaLead(l.id, { stato: 'risposto', risposta: classe, followup_il: '' });

  const d = JSON.parse(readFileSync(`${cartella('dati', 'lead')}/${l.id}.json`, 'utf8'));
  const pf = `${cartella('dati', 'pronti')}/${l.id}.json`;
  const pronto = existsSync(pf) ? JSON.parse(readFileSync(pf, 'utf8')) : null;
  const prezzo = prezzoSuggerito(d);
  const s = await chiediJson({
    agente: 'scheda', forte: true, sistema: SISTEMA_SCHEDA, maxToken: 4000,
    utente: JSON.stringify({
      salone: { nome: d.nome, indirizzo: d.indirizzo, telefono: d.telefono, voto: d.voto, recensioni: d.recensioni_n, instagram: d.instagram, sito: d.stato_sito, prenotazioni_online: Boolean(d.prenotazioni_online) },
      recensioni_esempio: d.recensioni.slice(0, 3).map((r) => r.testo.slice(0, 200)),
      leve_usate: pronto?.analisi?.leve?.map((x) => x.fatto) || [],
      messaggio_inviato: pronto?.messaggio?.corpo || '',
      inviato_il: l.inviato_il, canale: via, risposta: testo.slice(0, 2000), classe,
      fascia_prezzo: prezzo,
    }),
  });
  const scheda = [
    `# ${d.nome} — ${classe.toUpperCase()}`,
    `${d.indirizzo} · ${d.telefono}${d.instagram ? ' · ' + d.instagram : ''}`,
    `★${d.voto} (${d.recensioni_n}) · contattato il ${l.inviato_il} via ${l.canale} · risposta via ${via}`, '',
    '## Cosa ha risposto', testo, '',
    '## Chi è', s.chi || '', '', '## Cosa vuole', s.cosa_vuole || '', '',
    '## Strategia', s.strategia || '', '',
    '## 3 domande da fargli', ...(s.domande || []).map((q) => `- ${q}`), '',
    '## Obiezioni probabili', ...(s.obiezioni || []).map((o) => `- **${o.obiezione}** → ${o.risposta}`), '',
    '## Prezzo', s.prezzo || `${prezzo.min}-${prezzo.max} € + ${prezzo.canone_mensile}`, '',
    '## Prossimo passo', s.prossimo_passo || '', '',
    '## Storico', `Messaggio inviato:\n${pronto?.messaggio?.corpo || '(non trovato)'}`,
  ].join('\n');
  const file = `${cartella('dati', 'schede')}/${oggi()}-${l.id}.md`;
  writeFileSync(file, scheda);
  const oggetto = `${inProva() ? '[PROVA] ' : ''}🔥 ${d.nome} ha risposto: ${classe}`;
  try { await avvisaGmail(oggetto, scheda); } catch (e) { log(A, 'errore_gmail', { msg: e.message }); }
  try { await invia(`${oggetto}\n${sintesi || testo.slice(0, 200)}\n\nScheda completa nella tua Gmail.`); } catch (e) { log(A, 'errore_telegram', { msg: e.message }); }
  return classe;
}

// ---------- casella ----------
export async function leggiCasella() {
  const stato = existsSync(FILE_STATO) ? JSON.parse(readFileSync(FILE_STATO, 'utf8')) : { ultimoUid: 0 };
  const mieiId = new Map(inviati().map((x) => [x.message_id, x.id]));
  const lead = leggiLead().filter((l) => ['inviato', 'risposto'].includes(l.stato));
  const perEmail = new Map(lead.filter((l) => l.email).map((l) => [normEmail(l.email), l]));
  const c = await apriImap();
  let gestite = 0;
  try {
    const lock = await c.getMailboxLock('INBOX');
    try {
      if (!stato.ultimoUid) { // primo avvio: parti da adesso, non rileggere la casella vecchia
        stato.ultimoUid = (c.mailbox.uidNext || 1) - 1;
      } else {
        for await (const m of c.fetch(`${stato.ultimoUid + 1}:*`, { uid: true, envelope: true, headers: ['auto-submitted', 'in-reply-to', 'references'] }, { uid: true })) {
          if (m.uid <= stato.ultimoUid) continue;
          stato.ultimoUid = Math.max(stato.ultimoUid, m.uid);
          const h = m.headers?.toString() || '';
          const rif = [...h.matchAll(/<[^>]+>/g)].map((x) => x[0]);
          const mitt = normEmail(m.envelope?.from?.[0]?.address);
          let l = null;
          for (const r of rif) if (mieiId.has(r)) { l = leggiLead().find((x) => x.id === mieiId.get(r)); break; }
          if (!l && !inProva()) l = perEmail.get(mitt) || null;
          if (!l) continue; // non è una risposta ai nostri invii: non la tocchiamo
          // scarica SOLO questa email (senza segnarla come letta)
          const msg = await c.fetchOne(String(m.uid), { source: true }, { uid: true });
          const testo = (await simpleParser(msg.source)).text || '';
          const auto = /auto-submitted:\s*(\S+)/i.exec(h)?.[1];
          await gestisciRisposta(l, testo, 'email', { 'auto-submitted': auto });
          gestite++;
        }
      }
    } finally { lock.release(); }
  } finally { await c.logout(); }
  writeFileSync(FILE_STATO, JSON.stringify(stato));
  return gestite;
}

export async function lettore() {
  await elaboraTelegram();
  const { ora } = (await import('./lib/tempo.js')).adesso();
  if (ora < '08:00') return; // di notte non legge la casella
  // Nessuna email in attesa di risposta (oggi si va solo su WhatsApp/Instagram): la casella non si apre nemmeno.
  if (!leggiLead().some((l) => l.canale === 'email' && ['inviato', 'risposto'].includes(l.stato))) return;
  try {
    const n = await leggiCasella();
    if (n) log(A, 'fine', { msg: `${n} risposte gestite` });
  } catch (e) {
    log(A, 'errore', { msg: e.message });
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  lettore().catch((e) => { log(A, 'errore', { msg: e.message }); process.exit(1); });
}
