// Unico punto che legge Telegram: smista le tue risposte e i comandi.
//   1 3 5 / tutti / nessuno         → scelta della lista di stasera (a codice)
//   /risposta Nome: testo            → incolli una risposta arrivata su WhatsApp/Instagram
//   /no Nome                         → il salone non vuole essere ricontattato (esclusione permanente)
//   /inviato Nome  /noninviato Nome  → confermi o annulli un invio fatto a mano
//   /stop  /riprendi                 → blocca/sblocca ogni invio
//   /stato                           → numeri e costo di oggi
//   qualsiasi altra frase            → la capisce lib/interprete.js ("scegli tu", "Bassani l'ho mandato", "fermati")
import { existsSync, writeFileSync, unlinkSync } from 'node:fs';
import { percorso, config } from './config.js';
import { invia, nuoviMessaggi } from './telegram.js';
import { leggiLead, escludi, normTesto, aggiornaLead } from './registro.js';
import { registraInvio } from './invii.js';
import { costoOggi } from './llm.js';
import { oggi, sommaGiorniLavorativi } from './tempo.js';
import { log } from './log.js';
import { applicaScelta, chiudiApprovazione, listaAperta, salvaScelta } from '../approvazione.js';
import { capisci } from './interprete.js';

export const FILE_STOP = percorso('dati', 'STOP');
export const fermo = () => existsSync(FILE_STOP);

export function trovaLead(nome) {
  const q = normTesto(nome);
  if (!q) return null;
  const lead = leggiLead().filter((l) => ['inviato', 'pronto', 'risposto', 'chiuso_senza_risposta'].includes(l.stato));
  return lead.find((l) => l.id === nome.trim()) || lead.find((l) => normTesto(l.nome).includes(q))
    || lead.find((l) => q.split(' ').some((p) => p.length > 3 && normTesto(l.nome).includes(p))) || null;
}

async function stato() {
  const L = leggiLead(); const c = (s) => L.filter((l) => l.stato === s).length;
  await invia(`Oggi ${oggi()}\nCandidati ${c('candidato')} · pronti ${c('pronto')} · inviati ${c('inviato')} · risposte ${c('risposto')} · esclusi ${c('escluso')}\nCosto DeepSeek oggi: ${costoOggi().toFixed(4)} $${fermo() ? '\n⛔ invii fermi (/riprendi)' : ''}`);
}
async function stop() { writeFileSync(FILE_STOP, oggi()); await invia('Fermo: nessun invio finché non scrivi /riprendi.'); log('comandi', 'stop'); }
async function riprendi() { if (fermo()) unlinkSync(FILE_STOP); await invia('Ripartito.'); log('comandi', 'riprendi'); }

async function segnaInviato(nome, si) {
  const l = trovaLead(nome);
  if (!l) return invia(`Non trovo "${nome}".`);
  if (si) {
    const fu = sommaGiorniLavorativi(oggi(), config.invio.followup_giorni_lavorativi);
    aggiornaLead(l.id, { stato: 'inviato', inviato_il: oggi(), followup_il: fu });
    registraInvio({ id: l.id, nome: l.nome, canale: l.canale, tipo: 'confermato_da_te' });
    return invia(`${l.nome}: segnato come inviato oggi. Follow-up il ${fu}.`);
  }
  aggiornaLead(l.id, { stato: 'pronto', inviato_il: '', followup_il: '' });
  return invia(`${l.nome}: non inviato, te lo ripropongo domattina.`);
}

async function rispostaSalone(nome, testo) {
  const l = trovaLead(nome);
  if (!l) return invia(`Non trovo "${nome}". Usa il nome come nella lista.`);
  const { gestisciRisposta } = await import('../lettore.js');
  return gestisciRisposta(l, testo, 'whatsapp');
}

async function noSalone(nome) {
  const l = trovaLead(nome);
  if (!l) return invia(`Non trovo "${nome}".`);
  escludi(l, 'ha detto no (segnalato da te)');
  return invia(`${l.nome} escluso per sempre.`);
}

async function fraseLibera(t) {
  let c;
  try { c = await capisci(t); } catch (e) {
    log('interprete', 'errore', { msg: e.message });
    return invia('Non sono riuscito a capire, riprova o usa i comandi (/start).');
  }
  log('interprete', c.azione, { msg: `"${t.slice(0, 80)}" → ${c.numeri.join(' ') || c.salone}` });
  if (c.azione === 'scelta') {
    const lista = listaAperta();
    if (!lista) return invia('Non c\'è una lista aperta adesso.');
    if (lista.errore) return invia(lista.errore);
    return invia(`${c.risposta}\n${salvaScelta(c.numeri.map((x) => x - 1))}`.trim());
  }
  if (c.azione === 'inviato' || c.azione === 'non_inviato') return segnaInviato(c.salone, c.azione === 'inviato');
  if (c.azione === 'no') return noSalone(c.salone);
  if (c.azione === 'risposta') return rispostaSalone(c.salone, c.testo || t);
  if (c.azione === 'stop') return stop();
  if (c.azione === 'riprendi') return riprendi();
  if (c.azione === 'stato') return stato();
  return invia(c.risposta || 'Ok.');
}

export async function elaboraTelegram({ chiudiApprovazione: chiudi = false } = {}) {
  let msgs = [];
  try { msgs = await nuoviMessaggi(); } catch (e) { log('telegram', 'errore', { msg: e.message }); }
  for (const { testo } of msgs) {
    const t = testo.trim();
    // 1. Comandi esatti: a codice, zero token
    if (/^\/start/i.test(t)) { await invia('Agente attivo. Scrivimi anche a parole ("scegli tu", "Bassani l\'ho mandato", "fermati").\nComandi: /stato /stop /riprendi /no Nome /inviato Nome /noninviato Nome /risposta Nome: testo'); continue; }
    if (/^\/stop/i.test(t)) { await stop(); continue; }
    if (/^\/riprendi/i.test(t)) { await riprendi(); continue; }
    if (/^\/stato/i.test(t)) { await stato(); continue; }
    let m = t.match(/^\/no\s+(.+)$/i);
    if (m) { await noSalone(m[1]); continue; }
    m = t.match(/^\/(non)?inviato\s+(.+)$/i);
    if (m) { await segnaInviato(m[2], !m[1]); continue; }
    m = t.match(/^\/risposta\s+([^:]+):\s*([\s\S]+)$/i);
    if (m) { await rispostaSalone(m[1], m[2]); continue; }
    const conferma = await applicaScelta(t);
    if (conferma) { await invia(conferma); continue; }
    // 2. Frase libera: la capisce l'interprete; le azioni possibili restano solo queste
    await fraseLibera(t);
  }
  if (chiudi) chiudiApprovazione();
}
