// COPYWRITER — LLM (Flash). Scrive SOLO le righe centrali, nel tono dei messaggi di Gio (2026-12-09);
// saluto, riga anteprima, trasparenza, opt-out e firma li aggiunge il codice, così non possono mai mancare.
import { chiediJson } from './lib/llm.js';
import { config } from './lib/config.js';
import { serviziDaRecensioni } from './lib/leve.js';

export const nomeBreve = (nome) => nome.split(/\s[|\-–·]\s|\s\|/)[0].trim();

const SISTEMA = `Scrivi un primo contatto per Giovanni Zattera, 22 anni, che fa siti per saloni a Napoli, a un salone di parrucchieri.
Tono: quello di Giovanni. Un ragazzo napoletano educato che scrive a un'attività che stima: diretto, caldo, concreto, frasi normali. Dai del "voi".

Il messaggio finale ha questa struttura FISSA. Tu scrivi SOLO le parti tra [ ]; il resto lo aggiunge il programma:
  Buongiorno,
  [APERTURA]
  [PROPOSTA]
  Vi ho preparato un'anteprima di come potrebbe apparire la vostra pagina sul telefono, con le vostre foto e recensioni: ve la mando insieme a questo messaggio (è solo una prova, [PROVA]).
  [DOMANDA]
  Ho trovato il vostro contatto sulla vostra scheda pubblica di Google. Se non vi interessa potete comunicarmelo e non vi riscrivo.
  Grazie dell'attenzione💪🏽

Due messaggi scritti da Giovanni, come riferimento di TONO (non copiarli, ogni salone è diverso):
- "Sono Giovanni Zattera, faccio siti per saloni a Napoli e vi scrivo perché il vostro 4,8 su 200 recensioni Google dice che qui il lavoro viene fatto bene e in modo professionale." / "Una pagina vostra farebbe vedere le recensioni vere anche a chi non passa da Google, e le clienti potrebbero scegliere servizio e orario dal telefono, con la richiesta che vi arriva subito." / prova: "siamo liberissimi di modificarla a vostro piacimento" / "Vi piacerebbe per il salone?"
- "...e vi scrivo perché il vostro 4,9 su Google e le 1467 recensioni mi hanno fatto subito notare che siete il tipo di salone a cui piace lavorare bene." / "La pagina che preparo fa scegliere alla cliente servizio e orario dal telefono, anche a salone chiuso, e a voi arriva la richiesta già scritta." / prova: "possiamo personalizzarla e renderla vostra al cento per cento"

- "apertura": 1 frase che inizia ESATTAMENTE con "Sono Giovanni Zattera, faccio siti per saloni a Napoli e vi scrivo perché". Il motivo è UN fatto vero tra quelli forniti (voto e recensioni, un servizio per cui le clienti li lodano, il titolare che risponde alle recensioni...), detto in modo semplice. Voti con la virgola (4,8). Il voto al massimo una volta.
- "proposta": 1-2 frasi su cosa fa la pagina per loro, legata alla leva fornita. Descrivi cosa fa, non promettere risultati. Mai criticare, mai dire che qualcosa manca o è vecchio.
- "prova": 4-12 parole che chiudono la parentesi, tipo "possiamo cambiarla come preferite". Minuscolo, senza punto finale.
- "domanda": breve, si risponde con una parola (es. "Vi piacerebbe una cosa così per il salone?").
- "oggetto": solo per email, max 7 parole, concreto.
Niente cringe e niente banale. Vietato: complimenti gonfiati ("eccellenza", "passione", "professionalità impeccabile", "siete il top", "complimenti"), "mi hanno colpito", "ho notato con piacere", frasi da agenzia o da AI ("presenza online", "soluzione su misura", "nell'era digitale", "non esitare", "elevare", "potenziare"), promesse (più clienti, %), prezzi, emoji, punti esclamativi.
Usa SOLO i fatti forniti. Non inventare nomi, servizi, numeri, follower.
Rispondi SOLO con JSON: {"oggetto":"...","apertura":"...","proposta":"...","prova":"...","domanda":"..."}`;

export async function scrivi(d, analisi, canale, feedbackQc = null) {
  const utente = JSON.stringify({
    canale, salone: nomeBreve(d.nome), zona: d.zona, voto: d.voto, numero_recensioni: d.recensioni_n,
    leve: analisi.leve.map(({ fatto, proposta }) => ({ fatto, proposta })),
    servizi_lodati_nelle_recensioni: serviziDaRecensioni(d),
    titolare_risponde_alle_recensioni: Boolean(d.risponde_recensioni),
    ...(feedbackQc ? { correggi_questi_problemi: feedbackQc } : {}),
  });
  const r = await chiediJson({ agente: 'copywriter', sistema: SISTEMA, utente, maxToken: 2000, temperatura: 0.6 });
  return componi(d, { oggetto: r.oggetto, apertura: r.apertura, proposta: r.proposta, prova: r.prova, domanda: r.domanda }, canale);
}

export const APERTURA_FISSA = 'Sono Giovanni Zattera, faccio siti per saloni a Napoli e vi scrivo perché';
export const RIGA_TRASPARENZA = 'Ho trovato il vostro contatto sulla vostra scheda pubblica di Google.';
export const RIGA_OPTOUT = 'Se non vi interessa potete comunicarmelo e non vi riscrivo.';
export const FIRMA = "Grazie dell'attenzione💪🏽";
const PROVA_DEFAULT = 'possiamo cambiarla come preferite';
export const rigaDemo = (canale, prova = PROVA_DEFAULT) => `Vi ho preparato un'anteprima di come potrebbe apparire la vostra pagina sul telefono, con le vostre foto e recensioni: ${canale === 'email' ? 'la trovate in allegato' : 've la mando insieme a questo messaggio'} (è solo una prova, ${prova}).`;

export function componi(d, parti, canale) {
  const s = (x) => String(x || '').trim();
  const m = config.mittente;
  const prova = s(parti.prova).replace(/[.!]+$/, '').replace(/^\w/, (c) => c.toLowerCase()) || PROVA_DEFAULT;
  const centro = [
    'Buongiorno,', s(parti.apertura).replace(/^(Ciao|Buongiorno)[,!]?\s*/i, ''), s(parti.proposta), '',
    rigaDemo(canale, prova), s(parti.domanda), '',
    `${RIGA_TRASPARENZA} ${RIGA_OPTOUT}`, FIRMA,
  ];
  if (canale === 'email') {
    const corpo = [...centro, '', m.nome, `Web designer · Napoli${m.sito ? ' · ' + m.sito.replace(/^https?:\/\//, '') : ''}${m.telefono ? ' · ' + m.telefono : ''}`].join('\n');
    return { canale, oggetto: s(parti.oggetto), corpo, parti: { ...parti, prova } };
  }
  return { canale, oggetto: '', corpo: centro.join('\n'), parti: { ...parti, prova } };
}
