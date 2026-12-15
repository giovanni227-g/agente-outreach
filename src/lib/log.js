// Log JSONL giornaliero. I segreti presenti nel .env vengono sempre oscurati.
import { appendFileSync } from 'node:fs';
import { cartella } from './config.js';
import { adesso } from './tempo.js';

const SEGRETI = () => Object.entries(process.env)
  .filter(([k, v]) => /PASS|KEY|TOKEN|SECRET/i.test(k) && v && v.length > 5)
  .map(([, v]) => v);

export function oscura(testo) {
  let t = String(testo);
  for (const s of SEGRETI()) t = t.split(s).join('***');
  return t;
}

export function log(agente, evento, dettagli = {}) {
  const t = adesso();
  const riga = oscura(JSON.stringify({ t: t.iso, agente, evento, ...dettagli }));
  appendFileSync(`${cartella('dati', 'log')}/${t.data}.jsonl`, riga + '\n');
  console.log(`[${t.ora}] ${agente}: ${evento}${dettagli.msg ? ' — ' + oscura(dettagli.msg) : ''}`);
}
