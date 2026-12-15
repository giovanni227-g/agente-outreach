// MINI-DEMO — codice puro, zero LLM. Template HTML + render headless (Playwright).
// Produce: schermata home con prenotazione, schermata conferma, e la tavola con entrambe (per WhatsApp/email).
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { cartella, percorso, config } from './lib/config.js';
import { serviziDaRecensioni } from './lib/leve.js';
import { nomeBreve } from './copywriter.js';
import { oggi } from './lib/tempo.js';
import { log } from './lib/log.js';

const tronca = (t, n) => (t.length <= n ? t : t.slice(0, t.lastIndexOf(' ', n)) + '…');

// foto: data URI già scelte e ordinate da foto.js (la prima è la grande).
export async function preparaDati(d, analisi, foto) {
  const rec = analisi?.recensione != null ? d.recensioni[analisi.recensione] : d.recensioni.find((r) => r.voto >= 5 && r.testo.length > 40);
  return {
    nome: nomeBreve(d.nome),
    voto: d.voto,
    recensioni_n: d.recensioni_n,
    via: (d.indirizzo.split(',').slice(0, 2).join(',').replace(/,\s*Napoli$/i, '') || d.zona).trim(),
    foto,
    foto_caricate: foto.length,
    servizi: serviziDaRecensioni(d),
    orari: d.orari,
    recensione: rec && rec.testo ? { nome: rec.nome.charAt(0).toUpperCase() + rec.nome.slice(1), voto: Math.round(rec.voto), testo: tronca(rec.testo.replace(/\s+/g, ' '), 170) } : null,
    stile: analisi?.stile || 'quartiere',
    data: oggi(),
    autore: config.mittente.nome,
  };
}

let browser;
export async function chiudiBrowser() { await browser?.close(); browser = null; }

export async function renderDemo(d, analisi, foto) {
  const dati = await preparaDati(d, analisi, foto);
  if (!dati.foto.length) return { errore: 'nessuna foto scaricabile', dati };
  browser ??= await chromium.launch();
  const pagina = await browser.newPage({ viewport: { width: 1000, height: 1000 }, deviceScaleFactor: 2 });
  await pagina.goto(`file://${percorso('src', 'template', 'demo.html')}`);
  await pagina.evaluate((D) => window.disegna(D), dati);
  await pagina.waitForFunction(() => window.__pronto === true, null, { timeout: 30_000 });
  await pagina.waitForTimeout(300);
  const dir = cartella('dati', 'demo', d.id);
  const tavola = await pagina.locator('#tavola').screenshot({ path: `${dir}/anteprima.png` });
  await pagina.locator('#tel1').screenshot({ path: `${dir}/home.png` });
  await pagina.locator('#tel2').screenshot({ path: `${dir}/conferma.png` });
  await pagina.close();
  writeFileSync(`${dir}/dati.json`, JSON.stringify({ ...dati, foto: `${dati.foto.length} foto` }, null, 2));
  log('demo', 'render', { msg: `${d.id} (${dati.stile}, ${dati.foto.length} foto)` });
  return { dati, file: `${dir}/anteprima.png`, png: tavola };
}
