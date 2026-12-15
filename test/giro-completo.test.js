// Giro completo in modalità finta: dati dello scraper anonimizzati, LLM/Telegram/SMTP e foto simulati.
// Nessuna chiamata esterna.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmp = mkdtempSync(join(tmpdir(), 'agente-test-'));
process.env.AGENTE_FINTO = '1';
process.env.AGENTE_DATI = join(tmp, 'dati');
process.env.AGENTE_REPORT = join(tmp, 'report');
process.env.GMAIL_PERSONALE = 'io@test.local';
process.env.MAIL_USER = 'tua-casella@esempio.it';

const fixture = new URL('./fixtures/maps-vomero.jsonl', import.meta.url).pathname;

// Le foto del fixture sono finte (example.com): le serviamo da un file locale, così il test non va in rete.
const fotoProva = readFileSync(new URL('./fixtures/foto-prova.png', import.meta.url));
const fetchVero = globalThis.fetch;
globalThis.fetch = async (url, opz) => String(url).startsWith('https://example.com/foto/')
  ? new Response(fotoProva, { headers: { 'content-type': 'image/png' } })
  : fetchVero(url, opz);
const { ricerca } = await import('../src/ricercatore.js');
const { inviaLista } = await import('../src/approvazione.js');
const { scriviAlBot } = await import('../src/lib/finto.js');
const { notte } = await import('../src/notte.js');
const { invio } = await import('../src/invio.js');
const { gestisciRisposta } = await import('../src/lettore.js');
const { report } = await import('../src/report.js');
const { leggiLead, leggiEsclusi, insiemeChiaviNote, chiavi } = await import('../src/lib/registro.js');
const { inviati } = await import('../src/lib/posta.js');
const { config } = await import('../src/lib/config.js');

const tg = () => readFileSync(join(tmp, 'dati', 'telegram-finto.log'), 'utf8');

test('giro completo: ricerca → scelta → notte → invio → risposte → report', { timeout: 240_000 }, async () => {
  assert.equal(config.modalita, 'prova', 'i test girano solo in prova');

  const r = await ricerca({ fileGrezzo: fixture });
  assert.ok(r.scelti.length >= 3, 'almeno 3 candidati');
  assert.ok(r.scartati.some((s) => s.motivo === 'catena/franchising'));

  await inviaLista();
  assert.match(tg(), /Saloni di stasera/);

  // Ricerca ripetuta: nessun doppione
  const r2 = await ricerca({ fileGrezzo: fixture });
  assert.equal(r2.scelti.length, 0, 'già visti → nessun nuovo candidato');

  // Un salone con email pubblica, per esercitare l'invio email (in prova va a me)
  const { aggiornaLead } = await import('../src/lib/registro.js');
  aggiornaLead(r.scelti[2].id, { email: 'info@salone-test.it', canale: 'email' });

  scriviAlBot('non ho tempo, scegli tu');
  await notte();
  let L = leggiLead();
  assert.equal(L.filter((l) => l.stato === 'pronto').length, 3, '3 pronti con QC verde');
  assert.equal(L.filter((l) => l.stato === 'non_scelto').length, r.scelti.length - 3);

  await invio();
  L = leggiLead();
  const inviatiOra = L.filter((l) => l.stato === 'inviato');
  assert.equal(inviatiOra.length, 3);
  // Questi saloni non hanno email pubblica: tutti su canali manuali, pacchetto su Telegram
  assert.match(tg(), /wa\.me\/39|instagram\.com/);
  assert.match(tg(), /potete comunicarmelo e non vi riscrivo/);
  // Nessuna email ai saloni: in prova eventuali email vanno solo a me
  const email = inviati();
  assert.equal(email.length, 1, 'una email (il salone con email)');
  for (const e of email) { assert.equal(e.a, 'io@test.local'); assert.equal(e.prova, true); }

  // Risposte
  const [a, b] = inviatiOra;
  assert.equal(await gestisciRisposta(a, 'No grazie, non ci interessa.', 'whatsapp'), 'no');
  assert.ok(leggiEsclusi().some((e) => e.nome === a.nome), 'il no finisce in esclusi.csv');
  assert.ok(chiavi(a).every((k) => insiemeChiaviNote().has(k)));
  assert.equal(await gestisciRisposta(b, 'Buongiorno, quanto costerebbe una cosa così?', 'whatsapp'), 'interessato');
  assert.ok(readdirSync(join(tmp, 'dati', 'schede')).length === 1, 'scheda cliente scritta');
  assert.match(tg(), /ha risposto/);

  await report();
  const rep = readdirSync(join(tmp, 'report'));
  assert.equal(rep.length, 1);
  const testo = readFileSync(join(tmp, 'report', rep[0]), 'utf8');
  assert.match(testo, /Costo DeepSeek/);
  console.log(`\nCartella del test: ${tmp}`);
});
