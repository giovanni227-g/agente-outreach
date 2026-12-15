// RICERCATORE — codice puro, zero LLM.
// Trova saloni via scraper (Docker), verifica che siano attivi, controlla il sito,
// scarta esclusi e già visti, salva i migliori come "candidati".
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { config, cartella, percorso } from './lib/config.js';
import { leggiLead, salvaLead, insiemeChiaviNote, chiavi, nuovoId } from './lib/registro.js';
import { oggi, attendi } from './lib/tempo.js';
import { instagramSicuro } from './lib/contatti.js';
import { lookup as dnsLookup } from 'node:dns';
import { isIP, BlockList } from 'node:net';
import http from 'node:http';
import https from 'node:https';
import { log } from './lib/log.js';

const R = config.ricerca;
const A = 'ricercatore';

export function queryDelGiorno(data = oggi()) {
  const giorno = Math.floor(new Date(`${data}T12:00:00Z`).getTime() / 864e5);
  const q = R.query; const n = R.query_al_giorno ?? 1;
  return Array.from({ length: n }, (_, i) => q[(giorno * n + i) % q.length]);
}

// Una query alla volta, concorrenza 1, pausa casuale tra le query.
// Stop immediato su captcha / blocco / risultati vuoti: si riprova il giorno dopo.
function lanciaUna(query, fileOut) {
  const dir = cartella('dati', 'grezzi');
  const fileQ = `${dir}/query.txt`;
  writeFileSync(fileQ, query + '\n');
  const nome = fileOut.split('/').pop();
  const args = ['run', '--rm', '-v', 'gmaps-playwright-cache:/opt', '-v', `${fileQ}:/queries.txt:ro`, '-v', `${dir}:/out`,
    R.docker_image, '-input', '/queries.txt', '-results', `/out/${nome}`, '-json', '-depth', '1', '-c', '1', '-lang', 'it',
    '-email', '-exit-on-inactivity', '2m'];
  const r = spawnSync('docker', args, { encoding: 'utf8', timeout: R.timeout_minuti * 60_000 });
  if (r.error) throw new Error(`Docker non disponibile o timeout: ${r.error.message}`);
  const out = (r.stderr || '') + (r.stdout || '');
  if (/captcha|unusual traffic|sorry\/index|\b429\b/i.test(out)) throw new Error('Google ha mostrato un blocco/captcha: mi fermo fino a domani.');
  const righe = existsSync(fileOut) ? readFileSync(fileOut, 'utf8').split('\n').filter(Boolean) : [];
  if (!righe.length) throw new Error(`Nessun risultato per "${query}": possibile blocco, mi fermo fino a domani.`);
  return righe.map((l) => JSON.parse(l));
}

async function lanciaScraper(query, data) {
  const tutte = [];
  for (let i = 0; i < query.length; i++) {
    if (i > 0) {
      const [a, b] = R.pausa_secondi ?? [120, 180];
      await attendi((a + Math.random() * (b - a)) * 1000);
    }
    const file = percorso('dati', 'grezzi', `${data}-${i + 1}.jsonl`);
    log(A, 'query', { msg: query[i] });
    tutte.push(...lanciaUna(query[i], file));
  }
  return tutte;
}

// ---------- normalizzazione ----------
const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
export function emailValida(e) {
  e = String(e).trim().toLowerCase();
  if (!EMAIL_RE.test(e)) return false;
  if (/@(pec\.|.*\.pec\.)|legalmail|esempio|example|sentry|wix|domain\.|\.(png|jpe?g|gif|webp)$/.test(e)) return false;
  return true;
}

// Idempotente. Le foto delle recensioni (grass-cs) accettano solo il suffisso originale
// (=k-no): con =w1080 Google risponde 400 e la demo restava con la sola copertina.
const ingrandisci = (url) => {
  const u = String(url).replace(/(=w1080)+$/, '');
  if (/\/grass-cs\//.test(u)) return u;
  return u.replace(/=s\d+.*$|=w\d+-h\d+.*$/, '') + '=w1080';
};

export function normalizza(d) {
  const ca = d.complete_address || {};
  const sito = (d.web_site || '').trim();
  const social = /instagram\.com|facebook\.com|tiktok\.com/i.test(sito);
  const recensioni = (d.user_reviews || [])
    .map((r) => ({
      nome: String(r.Name || '').split(' ')[0],
      voto: r.Rating,
      testo: String(r.Description || r.text_original || '').trim(),
      quando: r.posted_at_unix_micros ? new Date(r.posted_at_unix_micros / 1000).toISOString().slice(0, 10) : '',
      foto: (r.Images || []).map(ingrandisci),
      risposta_titolare: Boolean(r.reply_text_original),
    }));
  // Solo foto da recensioni positive: quelle da 1-3 stelle sono spesso foto di reclami.
  const fotoLavori = recensioni.filter((r) => r.voto >= 4).flatMap((r) => r.foto);
  const foto = [d.thumbnail && ingrandisci(d.thumbnail), ...fotoLavori].filter(Boolean);
  return {
    nome: String(d.title || '').trim(),
    indirizzo: [ca.street, ca.city].filter(Boolean).join(', ') || d.address || '',
    zona: ca.borough || ca.city || '',
    telefono: d.phone || '',
    email: (d.emails || []).find(emailValida) || '',
    instagram: instagramSicuro(sito),
    sito: social ? '' : sito,
    voto: Number(d.review_rating) || 0,
    recensioni_n: Number(d.review_count) || 0,
    categoria: (d.categories || [d.category]).filter(Boolean).join(', '),
    place_id: d.place_id || '',
    link_maps: d.link || '',
    stato_google: d.status || '',
    orari: d.open_hours || {},
    prenotazioni_online: d.reservations && d.reservations !== 'None' ? d.reservations : null,
    risponde_recensioni: recensioni.some((r) => r.risposta_titolare),
    foto: [...new Set(foto)].slice(0, 8),
    recensioni,
  };
}

// ---------- filtri deterministici ----------
export function motivoScarto(s, note) {
  const n = s.nome.toLowerCase();
  if (!s.nome) return 'senza nome';
  if (/chius/i.test(s.stato_google)) return `stato Google: ${s.stato_google}`;
  if (!R.categorie_ammesse.some((c) => s.categoria.toLowerCase().includes(c) || n.includes(c))) return `categoria: ${s.categoria}`;
  if (R.catene_escluse.some((c) => n.includes(c))) return 'catena/franchising';
  if (!s.telefono) return 'senza telefono';
  if (s.voto < R.voto_minimo) return `voto ${s.voto}`;
  if (s.recensioni_n < R.recensioni_minime) return `poche recensioni (${s.recensioni_n})`;
  if (!s.foto.length) return 'nessuna foto pubblica';
  const limite = new Date(); limite.setMonth(limite.getMonth() - R.attivo_se_recensione_entro_mesi);
  const ultima = s.recensioni.map((r) => r.quando).filter(Boolean).sort().at(-1);
  if (!ultima || new Date(ultima) < limite) return `nessuna recensione recente (ultima: ${ultima || 'mai'})`;
  if (chiavi({ ...s, email: s.email }).some((k) => note.has(k))) return 'già visto o escluso';
  return null;
}

// ---------- controllo sito ----------
// Il sito arriva dalla scheda Google, che chiunque può modificare: niente indirizzi interni
// (localhost, rete di casa, metadata dei cloud), solo http/https, e ogni redirect si ricontrolla.
// Il controllo avviene nel `lookup` della connessione: ci si collega proprio all'indirizzo verificato
// (niente DNS rebinding tra controllo e richiesta).
const vietati = new BlockList();
for (const [rete, bit] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]]) vietati.addSubnet(rete, bit, 'ipv4');
for (const [rete, bit] of [['::', 128], ['::1', 128], ['64:ff9b::', 96], ['64:ff9b:1::', 48],
  ['100::', 64], ['2001::', 32], ['2001:db8::', 32], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) vietati.addSubnet(rete, bit, 'ipv6');

// IPv4 dentro IPv6 (::ffff:7f00:1 o ::ffff:127.0.0.1). Non va nella BlockList: lì ::ffff:0:0/96
// coprirebbe anche tutti gli IPv4 normali. Queste forme si bloccano sempre.
function comeIPv4(ip) {
  const m = /^(?:0{0,4}:){0,5}:?ffff:(.+)$/i.exec(ip) || /^::(.+)$/.exec(ip);
  if (!m) return null;
  if (isIP(m[1]) === 4) return m[1];
  const g = m[1].split(':');
  if (g.length !== 2 || !g.every((x) => /^[0-9a-f]{1,4}$/i.test(x))) return null;
  const n = g.map((x) => parseInt(x, 16));
  return [n[0] >> 8, n[0] & 255, n[1] >> 8, n[1] & 255].join('.');
}

export function ipVietato(ip) {
  const v = isIP(ip);
  if (v === 4) return vietati.check(ip, 'ipv4');
  if (v === 6) {
    const quattro = comeIPv4(ip);
    if (quattro) return true; // forme mappate o compatibili: un sito vero non le pubblica
    return vietati.check(ip, 'ipv6');
  }
  return true; // non si riesce a leggere: si blocca
}

function lookupSicuro(host, opz, cb) {
  dnsLookup(host, { all: true }, (err, indirizzi) => {
    if (err) return cb(err);
    if (!indirizzi.length || indirizzi.some((x) => ipVietato(x.address))) return cb(new Error('indirizzo interno'));
    const { address, family } = indirizzi[0];
    return opz?.all ? cb(null, [{ address, family }]) : cb(null, address, family);
  });
}

function richiesta(url) {
  return new Promise((ok, ko) => {
    const u = new URL(url);
    if (!['http:', 'https:'].includes(u.protocol)) return ko(new Error('protocollo non ammesso'));
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (isIP(host) && ipVietato(host)) return ko(new Error('indirizzo interno'));
    const mod = u.protocol === 'https:' ? https : http;
    // 12 secondi in tutto (non solo di silenzio) e massimo 400 KB: un sito lento o enorme non blocca la ricerca.
    const scadenza = setTimeout(() => req.destroy(Object.assign(new Error('timeout'), { name: 'TimeoutError' })), 12_000);
    const fine = (fn, v) => { clearTimeout(scadenza); fn(v); };
    const req = mod.get(u, { lookup: lookupSicuro, headers: { 'User-Agent': 'Mozilla/5.0 (verifica sito)' } }, (r) => {
      const pezzi = []; let tot = 0;
      const risposta = () => ({ status: r.statusCode, location: r.headers.location, testo: Buffer.concat(pezzi).toString('utf8') });
      r.on('data', (c) => {
        pezzi.push(c); tot += c.length;
        if (tot >= 400_000) { r.destroy(); fine(ok, risposta()); }
      });
      r.on('end', () => fine(ok, risposta()));
      r.on('error', (e) => fine(ko, e));
    });
    req.on('error', (e) => fine(ko, e));
  });
}

async function scaricaPagina(url, salti = 5) {
  for (let i = 0; i <= salti; i++) {
    const r = await richiesta(url);
    if (r.status >= 300 && r.status < 400 && r.location) { url = new URL(r.location, url).href; continue; }
    return { r, finale: url };
  }
  throw new Error('troppi redirect');
}

export async function controllaSito(url) {
  if (!url) return { stato: 'assente' };
  try {
    const { r, finale } = await scaricaPagina(url);
    if (r.status >= 400) return { stato: 'rotto', dettaglio: `HTTP ${r.status}` };
    const html = r.testo.slice(0, 400_000);
    const segnali = [];
    if (!/<meta[^>]+name=["']viewport/i.test(html)) segnali.push('non adatto al telefono');
    if (!finale.startsWith('https')) segnali.push('senza https');
    const anni = [...html.matchAll(/(?:©|&copy;|copyright)\s*(?:\d{4}\s*[-–]\s*)?(20\d\d)/gi)].map((m) => Number(m[1]));
    if (anni.length && Math.max(...anni) <= new Date().getFullYear() - 4) segnali.push(`copyright fermo al ${Math.max(...anni)}`);
    if (html.length < 1500) segnali.push('pagina quasi vuota');
    if (/parked|domain (is )?for sale|dominio in vendita|this domain/i.test(html)) return { stato: 'rotto', dettaglio: 'dominio parcheggiato' };
    return segnali.length ? { stato: 'vecchio', dettaglio: segnali.join(', ') } : { stato: 'ok' };
  } catch (e) {
    return { stato: 'rotto', dettaglio: e.name === 'TimeoutError' ? 'non risponde' : 'non raggiungibile' };
  }
}

export function canaleDi(s) {
  if (s.email) return 'email';
  const t = s.telefono.replace(/\D/g, '').replace(/^39/, '');
  if (t.startsWith('3')) return 'whatsapp';
  return s.instagram ? 'instagram' : 'whatsapp_fisso';
}

const PRIORITA = { assente: 3, rotto: 3, vecchio: 2, ok: 0 };
const punteggio = (s) => PRIORITA[s.stato_sito] * 1000 + Math.min(s.recensioni_n, 500) + s.voto * 20 + (s.email ? 50 : 0);

export async function ricerca({ data = oggi(), fileGrezzo } = {}) {
  const note = insiemeChiaviNote();
  let righe = [];
  if (fileGrezzo) righe = readFileSync(fileGrezzo, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  else {
    const q = queryDelGiorno(data);
    log(A, 'avvio', { msg: q.join(' | ') });
    righe = await lanciaScraper(q, data);
  }
  const scartati = []; const validi = []; const visti = new Set();
  for (const d of righe) {
    const s = normalizza(d);
    if (visti.has(s.place_id || s.nome)) continue;
    visti.add(s.place_id || s.nome);
    const m = motivoScarto(s, note);
    if (m) { scartati.push({ nome: s.nome, motivo: m }); continue; }
    validi.push(s);
  }
  for (const s of validi) {
    const c = await controllaSito(s.sito);
    s.stato_sito = c.stato; s.dettaglio_sito = c.dettaglio || '';
  }
  const scelti = validi.filter((s) => s.stato_sito !== 'ok').sort((a, b) => punteggio(b) - punteggio(a)).slice(0, R.candidati_al_giorno);
  for (const s of validi.filter((v) => v.stato_sito === 'ok')) scartati.push({ nome: s.nome, motivo: 'ha già un sito decente' });

  const lead = leggiLead();
  const dirLead = cartella('dati', 'lead');
  for (const s of scelti) {
    s.id = nuovoId(s.nome);
    writeFileSync(`${dirLead}/${s.id}.json`, JSON.stringify(s, null, 2));
    lead.push({
      id: s.id, nome: s.nome, indirizzo: s.indirizzo, zona: s.zona, telefono: s.telefono, email: s.email,
      instagram: s.instagram, sito: s.sito, stato_sito: s.stato_sito + (s.dettaglio_sito ? ` (${s.dettaglio_sito})` : ''),
      voto: s.voto, recensioni: s.recensioni_n, categoria: s.categoria, place_id: s.place_id, link_maps: s.link_maps,
      trovato_il: data, stato: 'candidato', canale: canaleDi(s), followup_n: 0,
    });
    salvaLead(lead);
  }
  log(A, 'fine', { msg: `${righe.length} trovati, ${scelti.length} candidati, ${scartati.length} scartati`, scartati });
  return { scelti, scartati, totale: righe.length };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const file = process.argv.find((a) => a.startsWith('--file='))?.slice(7);
  ricerca({ fileGrezzo: file }).catch((e) => { log(A, 'errore', { msg: e.message }); process.exit(1); });
}
