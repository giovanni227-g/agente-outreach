// VERIFICA — controlla chiavi e connessioni prima di accendere tutto. Non invia nulla ai saloni.
//   node src/verifica.js            → controlla tutto
//   node src/verifica.js --email    → manda una email di prova a GMAIL_PERSONALE
import { spawnSync } from 'node:child_process';
import nodemailer from 'nodemailer';
import { config, env } from './lib/config.js';
import { apriImap } from './lib/posta.js';
import { scopriChatId } from './lib/telegram.js';

const ok = (m) => console.log(`✅ ${m}`);
const ko = (m) => console.log(`❌ ${m}`);

async function prova(nome, fn) {
  try { const r = await fn(); ok(`${nome}${r ? ': ' + r : ''}`); } catch (e) { ko(`${nome}: ${e.message}`); }
}

console.log(`Modalità: ${config.modalita}${config.modalita === 'prova' ? ' (nessun invio ai saloni)' : ' ⚠️ LIVE'}\n`);

await prova('DeepSeek', async () => {
  const r = await fetch(`${config.llm.base_url}/models`, { headers: { Authorization: `Bearer ${env('DEEPSEEK_API_KEY')}` } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const modelli = (await r.json()).data.map((m) => m.id);
  for (const m of [config.llm.modello_veloce, config.llm.modello_forte]) if (!modelli.includes(m)) throw new Error(`il modello "${m}" non esiste. Disponibili: ${modelli.join(', ')}`);
  const { chiediJson } = await import('./lib/llm.js');
  for (const forte of [false, true]) {
    const r = await chiediJson({ agente: 'verifica', forte, sistema: 'Rispondi SOLO con JSON {"ok":true}', utente: 'test', maxToken: 200 });
    if (r.ok !== true) throw new Error(`risposta JSON inattesa dal modello ${forte ? 'forte' : 'veloce'}`);
  }
  return `modelli ok e risposte JSON valide (${config.llm.modello_veloce}, ${config.llm.modello_forte})`;
});

await prova('Telegram', async () => {
  env('TELEGRAM_BOT_TOKEN');
  if (!/^-?\d+$/.test(process.env.TELEGRAM_CHAT_ID || "")) {
    const ids = await scopriChatId();
    throw new Error(ids.length ? `metti TELEGRAM_CHAT_ID=${ids[0]} nel .env` : 'scrivi /start al tuo bot su Telegram e rilancia la verifica');
  }
  const { invia } = await import('./lib/telegram.js');
  await invia('✅ Agente outreach collegato.');
  return 'messaggio di prova inviato';
});

const trasporto = () => nodemailer.createTransport({
  host: env('SMTP_HOST'), port: Number(env('SMTP_PORT')), secure: Number(env('SMTP_PORT')) === 465,
  auth: { user: env('MAIL_USER'), pass: env('MAIL_PASS') },
});
await prova('SMTP (invio)', async () => { await trasporto().verify(); return env('SMTP_HOST'); });
await prova('IMAP (lettura)', async () => { const c = await apriImap(); await c.logout(); return env('IMAP_HOST'); });
await prova('Gmail personale', async () => env('GMAIL_PERSONALE'));
if (process.argv.includes('--email')) {
  await prova('Email di prova', async () => {
    await trasporto().sendMail({ from: env('MAIL_USER'), to: env('GMAIL_PERSONALE'), subject: '[PROVA] Agente outreach', text: 'Se leggi questa email, l\'invio funziona. Controlla che non sia finita in spam.' });
    return `inviata a ${env('GMAIL_PERSONALE')}`;
  });
}
await prova('Docker (scraper)', async () => {
  const r = spawnSync('docker', ['info'], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('Docker non è acceso: apri Docker Desktop');
  return 'acceso';
});
