// CONTROLLO QUALITÀ — prima regole a codice (rigide), poi UNA chiamata LLM che guarda insieme
// messaggio e immagine della demo (tono, fatti, foto, nome, impaginazione). Nulla parte senza QC verde.
import { chiediJson } from './lib/llm.js';
import { RIGA_OPTOUT, RIGA_TRASPARENZA, APERTURA_FISSA, FIRMA, nomeBreve } from './copywriter.js';
import { normTesto } from './lib/registro.js';

const FRASI_AI = [
  "nell'era digitale", 'presenza online', 'soluzione su misura', 'non esitare', 'spero che', 'elevare', 'potenziare',
  'valorizzare al meglio', 'in un mondo', 'al giorno d\'oggi', 'fare la differenza', 'a 360', 'portare al livello',
  'esperienza unica', 'rivoluzion', 'game changer', 'sinergi', 'ottimizzare', 'è fondamentale', 'oggigiorno', 'mi permetto di',
  // cringe / banale
  'mi hanno colpito', 'mi ha colpito', 'ho notato con piacere', 'eccellenza', 'passione', 'impeccabil', 'siete il top', 'complimenti',
  'straordinari', 'incredibil', 'fantastic', 'eccezional', 'perfett',
];
const CRITICHE = ['vecchio', 'obsolet', 'brutto', 'pessim', 'non funziona', 'sbagliat', 'scadente', 'datato', 'trascurat', 'purtroppo', 'peccato', 'carente', 'antiquat'];
const PROMESSE = ['garantit', 'raddoppi', 'triplic', 'più clienti', '%', 'sicuramente', 'boom', 'gratis', 'gratuito'];
const EMOJI = /\p{Extended_Pictographic}/u;

export function controlliCodice(d, msg) {
  const p = [];
  const t = msg.corpo; const tl = t.toLowerCase();
  const centrale = [msg.parti.apertura, msg.parti.proposta, msg.parti.prova, msg.parti.domanda].join(' ');
  const cl = centrale.toLowerCase();
  if (!t.includes(RIGA_OPTOUT)) p.push('manca opt-out');
  if (!t.includes(RIGA_TRASPARENZA)) p.push('manca riga trasparenza');
  if (!t.includes(FIRMA)) p.push('manca la firma');
  if (!String(msg.parti.apertura || '').trim().startsWith(APERTURA_FISSA)) p.push(`l'apertura deve iniziare con "${APERTURA_FISSA}"`);
  const np = String(msg.parti.prova || '').split(/\s+/).filter(Boolean).length;
  if (np < 3 || np > 14) p.push('la frase nella parentesi (prova) deve avere 3-14 parole');
  if (!msg.parti.apertura || !msg.parti.proposta || !msg.parti.domanda) p.push('parti mancanti');
  if (!/\?/.test(msg.parti.domanda || '')) p.push('la domanda non è una domanda');
  const parole = centrale.split(/\s+/).filter(Boolean).length;
  if (parole < 25) p.push(`troppo corto (${parole} parole)`);
  if (parole > 110) p.push(`troppo lungo (${parole} parole)`);
  for (const f of FRASI_AI) if (cl.includes(f)) p.push(`frase da AI: "${f}"`);
  for (const f of CRITICHE) if (cl.includes(f)) p.push(`suona come critica: "${f}"`);
  for (const f of PROMESSE) if (cl.includes(f)) p.push(`promessa/claim: "${f}"`);
  if (/€|euro\b/.test(cl)) p.push('contiene prezzi');
  if (EMOJI.test(centrale)) p.push('contiene emoji');
  if ((centrale.match(/!/g) || []).length) p.push('punti esclamativi');
  // Numeri: solo quelli presenti nei dati
  const v1 = Number(d.voto).toFixed(1);
  const ammessi = new Set([String(d.voto), String(d.voto).replace('.', ','), v1, v1.replace('.', ','), String(d.recensioni_n), '10', '5', '3', '2', '1']);
  for (const n of centrale.match(/\d+(?:[.,]\d+)?/g) || []) if (!ammessi.has(n)) p.push(`numero non verificato: ${n}`);
  // Nomi propri: il nome del salone, se citato, deve essere giusto
  const nb = normTesto(nomeBreve(d.nome));
  if (/salone\s+[A-Z]/.test(centrale) && !normTesto(centrale).includes(nb)) p.push('nome del salone diverso dai dati');
  if (msg.canale === 'email') {
    const o = msg.oggetto || '';
    if (!o || o.length > 60) p.push('oggetto mancante o troppo lungo');
    if (/!|\?{2,}|gratis|urgente|offerta/i.test(o)) p.push('oggetto da spam');
  }
  if (/\bciao\b/i.test(cl) && msg.canale === 'email') p.push('"ciao" in email a freddo');
  return p;
}

const SISTEMA = `Sei il revisore finale. Controlli insieme il messaggio a freddo che Giovanni manda a un salone di parrucchieri e l'IMMAGINE della demo che parte con il messaggio (anteprima della loro pagina sul telefono, fatta con foto, orari e una recensione della loro scheda Google).
Le righe fisse (anteprima, scheda Google, opt-out, "Grazie dell'attenzione💪🏽") non giudicarle.
MESSAGGIO — bocci se anche UNA è vera:
- critica anche implicita al salone;
- afferma fatti non presenti nei DATI (nomi, servizi, numeri, anni, premi, follower);
- promette risultati di business (più clienti, incassi, %). Descrivere cosa fa la pagina NON è una promessa;
- suona da AI, da agenzia, cringe (complimenti gonfiati, enfasi) o banale (frasi che andrebbero bene per chiunque);
- goffo, servile, ripetitivo, contraddittorio, o non si capisce perché scrive proprio a loro.
DEMO — bocci se anche UNA è vera:
- la foto grande non mostra un lavoro (capelli fatti) o il salone: selfie, ritratto, titolare in posa, screenshot, prodotti;
- una foto è brutta, sfocata, imbarazzante o mostra un difetto;
- il nome del salone nella demo è diverso dai DATI, o testo tagliato/sovrapposto/illeggibile;
- la recensione mostrata è negativa o fuori luogo.
Non bocciare per gusto personale o dettagli minori. Rispondi SOLO con JSON:
{"messaggio_ok":true|false,"demo_ok":true|false,"problemi":["max 12 parole ciascuno, prefisso 'messaggio:' o 'demo:'"]}`;

// demoMini: data URI piccolo dell'anteprima (lib/immagini.js). Senza, controlla solo il testo.
export async function controllaMessaggio(d, analisi, msg, demoMini = null) {
  const codice = controlliCodice(d, msg);
  if (codice.length) return { ok: false, demo_ok: true, problemi: codice, livello: 'codice' };
  const r = await chiediJson({
    agente: 'qc', sistema: SISTEMA, maxToken: 1500, temperatura: 0,
    utente: JSON.stringify({ dati: { nome: d.nome, zona: d.zona, voto: d.voto, recensioni: d.recensioni_n, leve: analisi.leve.map((l) => l.fatto) }, messaggio: msg.corpo, oggetto: msg.oggetto }),
    immagini: demoMini ? [demoMini] : [],
  });
  const problemi = Array.isArray(r.problemi) ? r.problemi.slice(0, 5) : [];
  const demoOk = r.demo_ok !== false;
  return { ok: r.messaggio_ok === true && demoOk, demo_ok: demoOk, problemi, livello: 'llm' };
}

// QC della demo: controlli a codice sui dati renderizzati.
export function controllaDemo(d, datiDemo, png) {
  const p = [];
  if (!png || png.length < 30_000) p.push('immagine demo assente o vuota');
  if (datiDemo.nome !== nomeBreve(d.nome)) p.push('nome in demo diverso');
  if (datiDemo.voto !== d.voto) p.push('voto in demo diverso');
  if (!datiDemo.foto_caricate) p.push('foto non caricate');
  return { ok: !p.length, problemi: p };
}
