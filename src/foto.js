// SCELTA FOTO — prima della demo. DeepSeek Flash guarda le foto (rimpicciolite, una sola chiamata)
// e il codice decide: 1) un lavoro recente e bello; 2) se non c'è, una foto almeno discreta del salone (decisione di Gio, 2026-12-09); 3) se no, scarto.
import { chiediJson } from './lib/llm.js';
import { piccola } from './lib/immagini.js';
import { oggi } from './lib/tempo.js';
import { log } from './lib/log.js';

const MAX_CANDIDATE = 8;
const MESI_RECENTE = 24;

async function scarica(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    const tipo = r.headers.get('content-type') || '';
    if (!r.ok || !tipo.startsWith('image/')) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 8_000) return null; // icone e segnaposto
    return { tipo, buf };
  } catch { return null; }
}

const mesiFa = (data) => {
  if (!data) return null;
  const [a, m] = data.split('-').map(Number); const [ao, mo] = oggi().split('-').map(Number);
  return (ao - a) * 12 + (mo - m);
};

// Candidate: copertina della scheda + foto di recensioni da 4-5 stelle (con la data della recensione).
export function candidate(d) {
  const c = [];
  if (d.foto?.[0]) c.push({ url: d.foto[0], fonte: 'copertina', data: '' });
  for (const r of d.recensioni || []) {
    if (r.voto < 4) continue;
    for (const url of r.foto || []) c.push({ url, fonte: 'recensione', data: r.quando || '' });
  }
  // Lead salvati prima della correzione: link grass-cs con =w1080 aggiunto (Google risponde 400).
  for (const x of c) if (/\/grass-cs\//.test(x.url)) x.url = x.url.replace(/(=w1080)+$/, '');
  const visti = new Set();
  return c.filter((x) => !visti.has(x.url) && visti.add(x.url)).slice(0, MAX_CANDIDATE);
}

const SISTEMA = `Sei il fotografo di un web designer. Ricevi foto pubbliche della scheda Google di un salone di parrucchieri, numerate nell'ordine in cui arrivano (0, 1, 2...).
Servono per una pagina di prenotazione che vedrà il TITOLARE: devono farlo sentire fiero del suo salone.
Per ogni foto, IN QUESTO ORDINE:
- "vedo": cosa si vede, max 10 parole (serve a te per giudicare bene).
- "tipo": "lavoro" (capelli fatti, risultato visibile: piega, colore, taglio, acconciatura), "interno" (il salone dentro), "esterno" (vetrina/insegna), "selfie" (cliente che si fotografa, viso protagonista), "persona" (ritratto, titolare in posa, gruppo), "altro" (prodotti, screenshot, testo, locandine, sfocate, irriconoscibili).
- "bella": 1-5. 5 = da portfolio: nitida, luce buona, inquadratura pulita, il lavoro/il salone si vede bene. 3 = accettabile. 1-2 = sfocata, buia, storta, disordinata, imbarazzante, o mostra un difetto.
Giudica come un fotografo onesto: né generoso né pignolo. Una foto normale, nitida e ordinata è 3. Rispondi SOLO con JSON: {"foto":[{"i":0,"vedo":"...","tipo":"...","bella":4}]} con una voce per OGNI foto ricevuta.`;

export async function scegliFoto(d) {
  const cand = candidate(d);
  const scaricate = [];
  for (const c of cand) {
    const f = await scarica(c.url);
    if (!f) continue;
    let mini;
    try { mini = piccola(f.buf); } catch { continue; }
    scaricate.push({ ...c, dataUri: `data:${f.tipo};base64,${f.buf.toString('base64')}`, mini });
  }
  if (!scaricate.length) return { errore: 'nessuna foto scaricabile' };

  const r = await chiediJson({
    agente: 'foto', sistema: SISTEMA, maxToken: 2500, temperatura: 0,
    utente: JSON.stringify({ salone: d.nome, foto: scaricate.length }),
    immagini: scaricate.map((x) => x.mini),
  });
  const lista = Array.isArray(r.foto) ? r.foto : [];
  // Se gli indici non tornano (es. contati da 1) ma il numero sì, vale l'ordine.
  const indiciOk = lista.every((g) => Number(g.i) >= 0 && Number(g.i) < scaricate.length) && new Set(lista.map((g) => Number(g.i))).size === lista.length;
  const giudizi = new Map(lista.map((g, k) => [indiciOk ? Number(g.i) : k, g]));
  const valutate = scaricate.map((x, i) => {
    const g = giudizi.get(i) || {};
    const m = mesiFa(x.data);
    return { ...x, tipo: String(g.tipo || 'altro'), bella: Number(g.bella) || 0, recente: m === null || m <= MESI_RECENTE };
  });

  const perBellezza = (a, b) => b.bella - a.bella;
  const lavoriTop = valutate.filter((x) => x.tipo === 'lavoro' && x.bella >= 4 && x.recente).sort(perBellezza);
  const saloneTop = valutate.filter((x) => (x.tipo === 'interno' || x.tipo === 'esterno') && x.bella >= 3)
    .sort((a, b) => perBellezza(a, b) || (a.tipo === 'interno' ? -1 : 1));
  const principale = lavoriTop[0] || saloneTop[0];
  if (!principale) {
    log('foto', 'nessuna_adatta', { msg: `${d.id || d.nome}: ${valutate.map((x) => `${x.tipo}/${x.bella}`).join(' ')}` });
    return { errore: 'nessuna foto bella di lavori o del salone' };
  }
  // Riempie fino a 3 con lavori e salone almeno decenti; mai selfie, persone o altro.
  const altre = valutate.filter((x) => x !== principale && (x.tipo === 'lavoro' ? x.recente : ['interno', 'esterno'].includes(x.tipo)) && x.bella >= 3)
    .sort((a, b) => (b.tipo === 'lavoro') - (a.tipo === 'lavoro') || perBellezza(a, b));
  const scelte = [principale, ...altre].slice(0, 3);
  log('foto', 'scelte', { msg: `${d.id || d.nome}: ${scelte.map((x) => `${x.tipo}/${x.bella}`).join(' ')} (su ${valutate.length})` });
  return { foto: scelte.map((x) => x.dataUri), dettaglio: scelte.map(({ tipo, bella, fonte, data }) => ({ tipo, bella, fonte, data })) };
}
