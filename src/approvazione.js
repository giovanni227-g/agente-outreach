// APPROVAZIONE SERALE — codice; l'LLM entra solo se scrivi a parole (vedi lib/interprete.js).
// inviaLista: manda su Telegram i candidati di oggi (1 riga + perché, costruito dai dati).
// applicaScelta: "1 3 5", "tutti", "nessuno" a codice; altrimenti null e decide l'interprete.
// chiudiApprovazione: alla scadenza segna approvati / non scelti. Niente risposta = niente invio.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { config, cartella } from './lib/config.js';
import { leggiLead, salvaLead } from './lib/registro.js';
import { oggi, adesso } from './lib/tempo.js';
import { invia } from './lib/telegram.js';
import { log } from './lib/log.js';

const A = 'approvazione';
const dirGiorno = (data) => cartella('dati', 'giorni', data);
const fileLista = (data) => `${dirGiorno(data)}/lista.json`;
const fileScelta = (data) => `${dirGiorno(data)}/scelta.json`;
const dettaglio = (id) => JSON.parse(readFileSync(`${cartella('dati', 'lead')}/${id}.json`, 'utf8'));

export function perche(l, d) {
  const p = [];
  if (l.stato_sito.startsWith('assente')) p.push(d.instagram ? 'solo Instagram, nessun sito' : 'nessun sito');
  else if (l.stato_sito.startsWith('rotto')) p.push(`sito non funzionante: ${d.dettaglio_sito}`);
  else if (l.stato_sito.startsWith('vecchio')) p.push(`sito da aggiornare: ${d.dettaglio_sito}`);
  if (d.recensioni_n >= 100) p.push(`${d.recensioni_n} recensioni`);
  if (!d.prenotazioni_online) p.push('niente prenotazione online');
  if (d.risponde_recensioni) p.push('il titolare risponde alle recensioni');
  return p.join(', ');
}

const ICONA = { email: '✉️', whatsapp: '💬', whatsapp_fisso: '☎️', instagram: '📷' };

export function testoLista(righe, data) {
  const corpo = righe.map((r, i) => {
    const maps = r.lead.place_id ? `https://www.google.com/maps/place/?q=place_id:${r.lead.place_id}` : r.lead.link_maps;
    return `${i + 1}. ${ICONA[r.lead.canale] || '💬'} ${r.lead.nome}\n   ${r.lead.indirizzo}\n   ★${r.lead.voto} (${r.lead.recensioni}) · ${perche(r.lead, r.d)}\n   ${maps}`;
  }).join('\n\n');
  return `Saloni di stasera (${data})\n✉️ email · 💬 WhatsApp · ☎️ fisso · 📷 solo Instagram\n\n${corpo}\n\nRispondi con i numeri (es. "1 3 5"), "tutti" o "nessuno" entro le ${config.approvazione.scadenza}.\nSenza risposta non parte niente.`;
}

export async function inviaLista(data = oggi()) {
  const lead = leggiLead().filter((l) => l.stato === 'candidato' && l.trovato_il === data);
  if (!lead.length) { await invia(`Stasera nessun salone valido trovato (${data}).`); log(A, 'lista_vuota'); return; }
  const righe = lead.map((l) => ({ lead: l, d: dettaglio(l.id) }));
  writeFileSync(fileLista(data), JSON.stringify(lead.map((l) => l.id)));
  await invia(testoLista(righe, data));
  log(A, 'lista_inviata', { msg: `${lead.length} saloni` });
}

export function interpreta(testo, n) {
  const t = testo.trim().toLowerCase();
  if (/^(nessuno|niente|no)$/.test(t)) return [];
  if (/^(tutti|tutto|si|sì|ok)$/.test(t)) return Array.from({ length: n }, (_, i) => i);
  if (!/^[\d\s,;.e-]+$/.test(t)) return null; // frasi con numeri dentro ("ne mando 2") → interprete
  const numeri = (t.match(/\d+/g) || []).map(Number).filter((x) => x >= 1 && x <= n);
  return numeri.length ? [...new Set(numeri)].map((x) => x - 1) : null;
}

// La lista di stasera se è ancora aperta: { ids } oppure { errore } oppure null (nessuna lista).
export function listaAperta(data = oggi()) {
  if (!existsSync(fileLista(data)) || existsSync(`${dirGiorno(data)}/chiusa`)) return null;
  if (adesso().ora > config.approvazione.scadenza) return { errore: 'La lista di stasera è già chiusa: questa scelta non vale.' };
  return { ids: JSON.parse(readFileSync(fileLista(data), 'utf8')) };
}

// Per l'interprete: la lista com'è su Telegram, in breve.
export function righeLista(ids) {
  const L = leggiLead();
  return ids.map((id, i) => {
    const l = L.find((x) => x.id === id);
    return l ? { n: i + 1, nome: l.nome, voto: Number(l.voto), recensioni: Number(l.recensioni), canale: l.canale, perche: perche(l, dettaglio(id)) } : { n: i + 1, nome: id };
  });
}

export function salvaScelta(idx, data = oggi()) {
  const ids = JSON.parse(readFileSync(fileLista(data), 'utf8'));
  const scelta = [...new Set(idx)].filter((i) => i >= 0 && i < ids.length).map((i) => ids[i]); // l'ultima risposta vince
  writeFileSync(fileScelta(data), JSON.stringify(scelta));
  log(A, 'scelta', { msg: scelta.join(', ') || 'nessuno' });
  return scelta.length ? `Ok, ${scelta.length} saloni. Li preparo stanotte; domattina ti mando quelli da inviare.` : 'Ok, stasera niente.';
}

export async function applicaScelta(testo, data = oggi()) {
  const lista = listaAperta(data);
  if (!lista) return null;
  if (lista.errore) return lista.errore;
  const idx = interpreta(testo, lista.ids.length);
  return idx === null ? null : salvaScelta(idx, data);
}

export function chiudiApprovazione(data = oggi()) {
  if (!existsSync(fileLista(data)) || existsSync(`${dirGiorno(data)}/chiusa`)) return;
  const ids = JSON.parse(readFileSync(fileLista(data), 'utf8'));
  const scelta = existsSync(fileScelta(data)) ? JSON.parse(readFileSync(fileScelta(data), 'utf8')) : null;
  const lead = leggiLead();
  for (const l of lead) {
    if (!ids.includes(l.id) || l.stato !== 'candidato') continue;
    l.stato = scelta?.includes(l.id) ? 'approvato' : 'non_scelto';
  }
  salvaLead(lead);
  writeFileSync(`${dirGiorno(data)}/chiusa`, '');
  log(A, 'chiusura', { msg: scelta ? `${scelta.length} approvati` : 'nessuna risposta: niente invio' });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  inviaLista().catch((e) => { log(A, 'errore', { msg: e.message }); process.exit(1); });
}
