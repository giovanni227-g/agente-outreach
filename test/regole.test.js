// Regole deterministiche: QC, scelta serale, filtri, email valide.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.AGENTE_FINTO = '1';
const { controlliCodice } = await import('../src/qc.js');
const { componi } = await import('../src/copywriter.js');
const { interpreta } = await import('../src/approvazione.js');
const { emailValida, canaleDi } = await import('../src/ricercatore.js');
const { classificaCodice, pulisciRisposta } = await import('../src/lettore.js');
const { numeroWa } = await import('../src/lib/contatti.js');

const d = { nome: 'Salone Prova Vomero', voto: 4.9, recensioni_n: 118 };
const buono = componi(d, {
  oggetto: 'Una pagina per Salone Prova',
  apertura: 'Sono Giovanni Zattera, faccio siti per saloni a Napoli e vi scrivo perché il vostro 4,9 su 118 recensioni dice che qui si lavora bene.',
  proposta: 'Con una pagina vostra le clienti potrebbero prenotare da sole dal telefono, anche quando siete chiusi.',
  prova: 'possiamo cambiarla come preferite',
  domanda: 'Vi piacerebbe una cosa così per il salone?',
}, 'email');

test('QC: messaggio pulito passa', () => assert.deepEqual(controlliCodice(d, buono), []));

test('QC: blocca critiche, promesse, frasi da AI, numeri inventati, prezzi', () => {
  const m = componi(d, { oggetto: 'Offerta gratis!', apertura: "Nell'era digitale il vostro sito è purtroppo vecchio.", proposta: 'Garantito il 30% di clienti in più a soli 300 €.', domanda: 'Ok' }, 'email');
  const p = controlliCodice(d, m).join(' | ');
  for (const atteso of ["l'apertura deve iniziare", 'vecchio', 'purtroppo', "nell'era digitale", 'garantit', 'numero non verificato: 30', 'prezzi', 'oggetto da spam', 'non è una domanda']) {
    assert.ok(p.includes(atteso), `doveva bloccare: ${atteso}`);
  }
});

test('QC: opt-out e trasparenza sempre presenti (li mette il codice)', () => {
  assert.match(buono.corpo, /potete comunicarmelo e non vi riscrivo/);
  assert.match(buono.corpo, /Grazie dell'attenzione💪🏽/);
  assert.match(buono.corpo, /scheda pubblica di Google/);
  const wa = componi(d, buono.parti, 'whatsapp');
  assert.match(wa.corpo, /non vi riscrivo/);
});

test('scelta serale', () => {
  assert.deepEqual(interpreta('1, 3 e 9', 5), [0, 2]);
  assert.deepEqual(interpreta('tutti', 3), [0, 1, 2]);
  assert.deepEqual(interpreta('nessuno', 3), []);
  assert.equal(interpreta('boh', 3), null);
});

test('email: scarta PEC, esempi, immagini', () => {
  assert.equal(emailValida('info@salone.it'), true);
  assert.equal(emailValida('123@pec.it'), false);
  assert.equal(emailValida('nome@esempio.it'), false);
  assert.equal(emailValida('logo@2x.png'), false);
});

test('canale', () => {
  assert.equal(canaleDi({ email: 'a@b.it', telefono: '081 1' }), 'email');
  assert.equal(canaleDi({ email: '', telefono: '333 000 5678' }), 'whatsapp');
  assert.equal(canaleDi({ email: '', telefono: '081 000 1111', instagram: 'https://instagram.com/x' }), 'instagram');
  assert.equal(numeroWa('+39 333 000 1234'), '393330001234');
});

test('lettore: no e fuori ufficio a codice, citazione tolta', () => {
  assert.equal(classificaCodice('No grazie'), 'no');
  assert.equal(classificaCodice('STOP'), 'no');
  assert.equal(classificaCodice('Sono fuori ufficio fino al 10'), 'fuori_ufficio');
  assert.equal(classificaCodice('Interessante, quanto costa?'), null);
  assert.equal(pulisciRisposta('Sì, chiamami\n\nIl giorno lun 8 dic Giovanni ha scritto:\n> testo'), 'Sì, chiamami');
});

test('sicurezza: link Instagram solo verso instagram.com', async () => {
  const { instagramSicuro } = await import('../src/lib/contatti.js');
  assert.equal(instagramSicuro('http://www.instagram.com/salone_prova/'), 'https://www.instagram.com/salone_prova/');
  assert.equal(instagramSicuro('https://instagram.com.truffa.it/x'), '');
  assert.equal(instagramSicuro('javascript:alert(1)//instagram.com'), '');
  assert.equal(instagramSicuro('https://esempio.it/?r=instagram.com'), '');
});

test('sicurezza: classificazione indirizzi', async () => {
  const { ipVietato } = await import('../src/ricercatore.js');
  for (const ip of ['127.0.0.1', '10.1.2.3', '::ffff:7f00:1', '::ffff:127.0.0.1', 'fe80::1', '2002:7f00:1::', 'boh']) assert.equal(ipVietato(ip), true, ip);
  for (const ip of ['93.184.216.34', '2606:4700::6810:84e5']) assert.equal(ipVietato(ip), false, ip);
});

test('sicurezza: il controllo del sito non apre indirizzi interni', async () => {
  const { controllaSito } = await import('../src/ricercatore.js');
  for (const url of ['http://127.0.0.1/', 'http://169.254.169.254/latest/meta-data/', 'http://192.168.1.1/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://[::ffff:a9fe:a9fe]/', 'http://[64:ff9b::7f00:1]/', 'http://localhost/', 'file:///etc/passwd']) {
    assert.equal((await controllaSito(url)).stato, 'rotto', url);
  }
});

test('sicurezza: il CSV non scrive formule', async () => {
  const { mkdtempSync, readFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { scriviCsv, leggiCsv } = await import('../src/lib/csv.js');
  const f = join(mkdtempSync(join(tmpdir(), 'csv-')), 'x.csv');
  scriviCsv(f, ['nome', 'tel'], [{ nome: '=HYPERLINK("http://x")', tel: '+39 333 000 1234' }, { nome: '@SOMMA(A1)', tel: '-1' }]);
  const testo = readFileSync(f, 'utf8');
  assert.ok(!/(^|,)[=@]/m.test(testo), testo);
  const [a, b] = leggiCsv(f);
  assert.equal(a.tel, '+39 333 000 1234');
  assert.equal(b.tel, '-1');
  assert.ok(a.nome.startsWith("'="));
  scriviCsv(f, ['nome'], [{ nome: '+1+cmd|calc' }, { nome: '-2+3' }]);
  assert.ok(leggiCsv(f).every((r) => r.nome.startsWith("'")), 'valori che iniziano con + o - ma non sono telefoni');
});
