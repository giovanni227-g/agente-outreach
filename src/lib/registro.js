// Registro dei lead (lead.csv) e lista di esclusione permanente (esclusi.csv).
import { percorso } from './config.js';
import { leggiCsv, scriviCsv, aggiungiCsv } from './csv.js';
import { oggi } from './tempo.js';

export const FILE_LEAD = percorso('dati', 'lead.csv');
export const FILE_ESCLUSI = percorso('dati', 'esclusi.csv');

export const COLONNE_LEAD = [
  'id', 'nome', 'indirizzo', 'zona', 'telefono', 'email', 'instagram', 'sito', 'stato_sito',
  'voto', 'recensioni', 'categoria', 'place_id', 'link_maps', 'trovato_il', 'stato',
  'canale', 'inviato_il', 'followup_il', 'followup_n', 'risposta', 'note',
];
// stati: candidato → approvato → pronto → inviato → (followup) → risposto | scartato | escluso | ignorato
const COLONNE_ESCLUSI = ['chiave', 'nome', 'motivo', 'data'];

export const normTel = (t) => {
  let s = String(t || '').replace(/[^\d+]/g, '');
  if (s.startsWith('+39')) s = s.slice(3);
  else if (s.startsWith('0039')) s = s.slice(4);
  return s;
};
export const normTesto = (t) => String(t || '').toLowerCase().normalize('NFD')
  .replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
export const normEmail = (e) => String(e || '').trim().toLowerCase();

export function chiavi(l) {
  const k = [];
  if (l.place_id) k.push(`place:${l.place_id}`);
  if (normTel(l.telefono)) k.push(`tel:${normTel(l.telefono)}`);
  if (normEmail(l.email)) k.push(`email:${normEmail(l.email)}`);
  if (l.nome) k.push(`nome:${normTesto(l.nome)}|${normTesto(l.indirizzo).split(' ').slice(0, 3).join(' ')}`);
  return k;
}

export const leggiLead = () => leggiCsv(FILE_LEAD);
export const salvaLead = (righe) => scriviCsv(FILE_LEAD, COLONNE_LEAD, righe);
export const leggiEsclusi = () => leggiCsv(FILE_ESCLUSI);

export function aggiornaLead(id, campi) {
  const righe = leggiLead();
  const r = righe.find((x) => x.id === id);
  if (!r) throw new Error(`Lead ${id} non trovato`);
  Object.assign(r, campi);
  salvaLead(righe);
  return r;
}

export function insiemeChiaviNote() {
  const s = new Set();
  for (const e of leggiEsclusi()) s.add(e.chiave);
  for (const l of leggiLead()) for (const k of chiavi(l)) s.add(k);
  return s;
}

export function escluso(lead) {
  const es = new Set(leggiEsclusi().map((e) => e.chiave));
  return chiavi(lead).some((k) => es.has(k));
}

// Esclusione permanente: registra tutte le chiavi del lead, così non torna mai.
export function escludi(lead, motivo) {
  const presenti = new Set(leggiEsclusi().map((e) => e.chiave));
  for (const k of chiavi(lead)) {
    if (!presenti.has(k)) aggiungiCsv(FILE_ESCLUSI, COLONNE_ESCLUSI, { chiave: k, nome: lead.nome, motivo, data: oggi() });
  }
  if (lead.id) {
    try { aggiornaLead(lead.id, { stato: 'escluso', note: motivo }); } catch {}
  }
}

export function nuovoId(nome) {
  const base = normTesto(nome).replace(/ /g, '-').slice(0, 30) || 'salone';
  const esistenti = new Set(leggiLead().map((l) => l.id));
  let id = base; let n = 2;
  while (esistenti.has(id)) id = `${base}-${n++}`;
  return id;
}
