// REPORT SETTIMANALE — domenica. Codice puro. Scrive in outreach/report/ così Claude nel progetto lo può leggere.
import { leggiInvii } from './lib/invii.js';
import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { config, cartella, percorso } from './lib/config.js';
import { leggiLead } from './lib/registro.js';
import { inviati } from './lib/posta.js';
import { oggi, sommaGiorni } from './lib/tempo.js';
import { invia } from './lib/telegram.js';
import { log } from './lib/log.js';

function righeJsonl(file) {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).map((r) => JSON.parse(r));
}

export function calcola(fine = oggi()) {
  const inizio = sommaGiorni(fine, -6);
  const nel = (d) => d && d >= inizio && d <= fine;
  const L = leggiLead();
  const logDir = cartella('dati', 'log');
  const eventi = readdirSync(logDir).filter((f) => nel(f.slice(0, 10))).flatMap((f) => righeJsonl(`${logDir}/${f}`));
  const costi = righeJsonl(percorso('dati', 'costi.jsonl')).filter((c) => nel(c.t.slice(0, 10)));
  const email = inviati().filter((x) => nel(x.t.slice(0, 10)));
  const usd = costi.reduce((s, c) => s + c.usd, 0);
  const perAgente = {};
  for (const c of costi) {
    perAgente[c.agente] ??= { chiamate: 0, in: 0, out: 0, usd: 0 };
    const a = perAgente[c.agente]; a.chiamate++; a.in += c.in || 0; a.out += c.out || 0; a.usd += c.usd;
  }
  const risposte = eventi.filter((e) => e.agente === 'lettore' && e.evento === 'risposta');
  const interessati = risposte.filter((e) => /interessato|domanda/.test(e.msg)).length;
  return {
    inizio, fine,
    trovati: L.filter((l) => nel(l.trovato_il)).length,
    approvati: eventi.filter((e) => e.evento === 'scelta').reduce((s, e) => s + (e.msg === 'nessuno' ? 0 : e.msg.split(',').length), 0),
    pronti: eventi.filter((e) => e.agente === 'notte' && e.evento === 'fine').length ? L.filter((l) => nel(l.trovato_il) && ['pronto', 'inviato', 'risposto', 'chiuso_senza_risposta', 'escluso'].includes(l.stato)).length : 0,
    scartati_qc: eventi.filter((e) => e.agente === 'notte' && e.evento === 'scartato').map((e) => e.msg),
    inviati_email: email.filter((x) => x.tipo === 'primo' && !x.prova).length,
    email_prova: email.filter((x) => x.prova).length,
    inviati_manuali: eventi.filter((e) => e.evento === 'pacchetto_manuale').length,
    followup: email.filter((x) => x.tipo === 'followup').length,
    risposte: risposte.length, interessati,
    no: risposte.filter((e) => /: no$/.test(e.msg)).length,
    invii: leggiInvii().filter((x) => nel(x.t.slice(0, 10))),
    usd, perAgente,
    giorni_con_costo: new Set(costi.map((c) => c.t.slice(0, 10))).size,
    errori: eventi.filter((e) => e.evento.startsWith('errore')).map((e) => `${e.t.slice(0, 16)} ${e.agente}: ${e.msg}`),
  };
}

export function testoReport(r) {
  const contatti = r.inviati_email + r.inviati_manuali;
  const medio = r.giorni_con_costo ? r.usd / r.giorni_con_costo : 0;
  return [
    `# Report outreach ${r.inizio} → ${r.fine}`, '',
    `Modalità: **${config.modalita}**`, '',
    '## Numeri',
    '| Trovati | Approvati | Pronti (QC verde) | Email inviate | WhatsApp/IG a mano | Follow-up | Risposte | Interessati | No |',
    '|---|---|---|---|---|---|---|---|---|',
    `| ${r.trovati} | ${r.approvati} | ${r.pronti} | ${r.inviati_email}${r.email_prova ? ` (+${r.email_prova} di prova)` : ''} | ${r.inviati_manuali} | ${r.followup} | ${r.risposte} | ${r.interessati} | ${r.no} |`, '',
    `Tasso di risposta: ${contatti ? ((r.risposte / contatti) * 100).toFixed(0) + '%' : '—'} · interessati su contatti: ${contatti ? ((r.interessati / contatti) * 100).toFixed(0) + '%' : '—'}`, '',
    '## Costo DeepSeek',
    `Settimana: **${r.usd.toFixed(4)} $** · media per giorno attivo: ${medio.toFixed(4)} $ · proiezione 30 giorni: ${(medio * 30).toFixed(2)} $`,
    r.interessati ? `Costo per interessato: ${(r.usd / r.interessati).toFixed(3)} $` : '', '',
    '| Agente | Chiamate | Token in | Token out | $ |', '|---|---|---|---|---|',
    ...Object.entries(r.perAgente).map(([k, a]) => `| ${k} | ${a.chiamate} | ${a.in} | ${a.out} | ${a.usd.toFixed(4)} |`), '',
    '## Registro invii (a chi, quando, come)', '| Quando | Salone | Canale | Tipo | Impronta testo |', '|---|---|---|---|---|',
    ...(r.invii.length ? r.invii.map((x) => `| ${x.t.slice(0, 16).replace('T', ' ')} | ${x.nome.replace(/\|/g, "·")} | ${x.canale} | ${x.tipo} | ${x.impronta} |`) : ['| — | nessuno | | | |']), '',
    '## Scartati dal controllo qualità', ...(r.scartati_qc.length ? r.scartati_qc.map((x) => `- ${x}`) : ['- nessuno']), '',
    '## Errori', ...(r.errori.length ? r.errori.map((x) => `- ${x}`) : ['- nessuno']), '',
  ].join('\n');
}

export async function report() {
  const r = calcola();
  const file = `${cartella(process.env.AGENTE_REPORT || config.percorsi.report)}/${r.fine}.md`;
  writeFileSync(file, testoReport(r));
  log('report', 'scritto', { msg: file });
  try {
    await invia(`Report settimana ${r.inizio} → ${r.fine}\nTrovati ${r.trovati} · approvati ${r.approvati} · inviati ${r.inviati_email + r.inviati_manuali} · risposte ${r.risposte} · interessati ${r.interessati}\nDeepSeek: ${r.usd.toFixed(3)} $ · errori: ${r.errori.length}`);
  } catch (e) { log('report', 'errore_telegram', { msg: e.message }); }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  report().catch((e) => { log('report', 'errore', { msg: e.message }); process.exit(1); });
}
