// Leve commerciali calcolate dai DATI (deterministiche). L'LLM può solo sceglierne 1-2 e formularle:
// così non può inventare problemi che il salone non ha.
export function leveDisponibili(d) {
  const L = [];
  const treatwell = /treatwell/i.test(JSON.stringify(d.prenotazioni_online || ''));
  if (treatwell) L.push({ id: 'treatwell', fatto: 'prenota tramite Treatwell', proposta: 'prenotazioni dirette dal proprio sito, senza commissione sul cliente' });
  if (!d.prenotazioni_online) L.push({ id: 'prenota_online', fatto: 'nessuna prenotazione online trovata', proposta: 'le clienti prenotano da sole dal telefono, anche a salone chiuso' });
  if (!d.sito && d.instagram) L.push({ id: 'solo_instagram', fatto: 'presente solo su Instagram', proposta: 'una pagina propria che raccoglie lavori, orari e prenotazione, collegata a Instagram' });
  if (!d.sito && !d.instagram) L.push({ id: 'nessun_sito', fatto: 'nessun sito', proposta: 'una pagina semplice che compare su Google con orari, lavori e prenotazione' });
  if (d.stato_sito === 'rotto') L.push({ id: 'sito_non_raggiungibile', fatto: `il sito collegato su Google non si apre (${d.dettaglio_sito})`, proposta: 'un sito che funziona, così chi vi cerca su Google trova voi' });
  if (d.stato_sito === 'vecchio') L.push({ id: 'sito_da_aggiornare', fatto: `sito: ${d.dettaglio_sito}`, proposta: 'una versione pensata per il telefono, da cui arriva la maggior parte delle visite' });
  if (d.recensioni_n >= 80 && d.voto >= 4.6) L.push({ id: 'recensioni', fatto: `${d.voto} stelle su ${d.recensioni_n} recensioni Google`, proposta: 'mettere in vetrina le recensioni vere, che oggi restano solo su Google' });
  return L;
}

// Servizi citati nelle recensioni (per la demo): niente prezzi, niente invenzioni.
const SERVIZI = [
  ['balayage', /balayage|shatush|degrad/i], ['colore', /colore|tinta|colorazion/i], ['schiariture', /schiarit|biond|meches|colpi di sole/i],
  ['taglio', /taglio|tagliat/i], ['piega', /piega|messa in piega/i], ['trattamenti', /trattament|cheratin|ricostruz|botox/i],
  ['extension', /extension/i], ['barba', /barba/i], ['sposa', /sposa|matrimonio|cerimoni/i], ['taglio uomo', /uomo|barbier/i],
];
export function serviziDaRecensioni(d) {
  const testo = (d.recensioni || []).map((r) => r.testo).join(' ');
  const trovati = SERVIZI.filter(([, re]) => re.test(testo)).map(([n]) => n);
  const base = /barbier/i.test(d.categoria) ? ['taglio uomo', 'barba', 'sfumatura'] : ['taglio', 'piega', 'colore'];
  return [...new Set([...trovati, ...base])].slice(0, 4);
}

// Prezzo suggerito per la call (regole fisse, modificabili).
export function prezzoSuggerito(d) {
  let min = 400; let max = 500; const motivi = ['pagina + prenotazione via WhatsApp'];
  if (d.recensioni_n >= 300) { min += 100; max += 150; motivi.push('salone molto frequentato'); }
  if (/treatwell/i.test(JSON.stringify(d.prenotazioni_online || ''))) { max += 100; motivi.push('risparmio commissioni Treatwell da far pesare'); }
  return { min, max, canone_mensile: '20-30 € (hosting, modifiche, aggiornamento foto)', motivi };
}
