// NOTTE — per ogni salone approvato: analisi → demo → messaggio → QC (1 rigenerazione, poi scarto).
import { readFileSync, writeFileSync } from 'node:fs';
import { cartella } from './lib/config.js';
import { leggiLead, aggiornaLead } from './lib/registro.js';
import { oggi } from './lib/tempo.js';
import { log } from './lib/log.js';
import { invia } from './lib/telegram.js';
import { costoOggi } from './lib/llm.js';
import { elaboraTelegram } from './lib/comandi.js';
import { analizza } from './analista.js';
import { renderDemo, chiudiBrowser } from './demo.js';
import { scegliFoto } from './foto.js';
import { piccola } from './lib/immagini.js';
import { scrivi } from './copywriter.js';
import { controllaMessaggio, controllaDemo } from './qc.js';

const A = 'notte';

export async function preparaSalone(l) {
  const d = JSON.parse(readFileSync(`${cartella('dati', 'lead')}/${l.id}.json`, 'utf8'));
  d.id = l.id;
  // Prima le foto: se non ce n'è una adatta il salone si scarta senza spendere altro.
  const foto = await scegliFoto(d);
  if (foto.errore) return { ok: false, motivo: `foto: ${foto.errore}` };
  const analisi = await analizza(d);
  if (analisi.errore) return { ok: false, motivo: `analista: ${analisi.errore}` };

  const demo = await renderDemo(d, analisi, foto.foto);
  if (demo.errore) return { ok: false, motivo: `demo: ${demo.errore}` };
  const qcDemo = controllaDemo(d, demo.dati, demo.png);
  if (!qcDemo.ok) return { ok: false, motivo: `QC demo: ${qcDemo.problemi.join('; ')}` };

  const canale = l.canale === 'email' ? 'email' : 'whatsapp';
  const demoMini = piccola(demo.png, 640);
  let msg = await scrivi(d, analisi, canale);
  let qc = await controllaMessaggio(d, analisi, msg, demoMini);
  if (!qc.ok && qc.demo_ok) {
    log(A, 'qc_rosso_riprovo', { msg: `${l.id}: ${qc.problemi.join('; ')}` });
    msg = await scrivi(d, analisi, canale, qc.problemi);
    qc = await controllaMessaggio(d, analisi, msg, demoMini);
  }
  if (!qc.ok) return { ok: false, motivo: `QC: ${qc.problemi.join('; ')}` };

  const pronto = { id: l.id, canale: l.canale, analisi, foto: foto.dettaglio, messaggio: msg, demo: demo.file, qc: 'verde' };
  writeFileSync(`${cartella('dati', 'pronti')}/${l.id}.json`, JSON.stringify(pronto, null, 2));
  return { ok: true, pronto };
}

export async function notte(data = oggi()) {
  await elaboraTelegram({ chiudiApprovazione: true });
  const approvati = leggiLead().filter((l) => l.stato === 'approvato');
  if (!approvati.length) { log(A, 'niente_da_preparare'); return; }
  const esito = { pronti: [], scartati: [] };
  for (const l of approvati) {
    try {
      const r = await preparaSalone(l);
      if (r.ok) { aggiornaLead(l.id, { stato: 'pronto' }); esito.pronti.push(l.nome); }
      else { aggiornaLead(l.id, { stato: 'scartato', note: r.motivo }); esito.scartati.push(`${l.nome}: ${r.motivo}`); log(A, 'scartato', { msg: `${l.id} — ${r.motivo}` }); }
    } catch (e) {
      aggiornaLead(l.id, { stato: 'scartato', note: `errore: ${e.message}` });
      esito.scartati.push(`${l.nome}: errore ${e.message}`);
      log(A, 'errore', { msg: `${l.id}: ${e.message}` });
      if (/Budget/.test(e.message)) break;
    }
  }
  await chiudiBrowser();
  log(A, 'fine', { msg: `${esito.pronti.length} pronti, ${esito.scartati.length} scartati, costo oggi ${costoOggi(data).toFixed(4)} $` });
  if (esito.scartati.length) await invia(`Notte: ${esito.pronti.length} pronti.\nScartati dal controllo qualità:\n- ${esito.scartati.join('\n- ')}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  notte().catch(async (e) => { log(A, 'errore', { msg: e.message }); await chiudiBrowser(); process.exit(1); });
}
