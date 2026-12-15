// Bot Telegram: invio messaggi e lettura risposte (long polling, nessun server da esporre).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { env, percorso } from './config.js';

const FILE_OFFSET = percorso('dati', 'telegram-offset.txt');
const api = (metodo) => `https://api.telegram.org/bot${env('TELEGRAM_BOT_TOKEN')}/${metodo}`;

async function chiama(metodo, corpo) {
  if (process.env.AGENTE_FINTO === '1') return (await import('./finto.js')).telegramFinto(metodo, corpo);
  const r = await fetch(api(metodo), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(60_000),
  });
  const j = await r.json();
  if (!j.ok) throw new Error(`Telegram ${metodo}: ${j.description}`);
  return j.result;
}

// Telegram limita i messaggi a 4096 caratteri: spezza se serve.
export async function invia(testo, extra = {}) {
  const pezzi = [];
  let t = testo;
  while (t.length > 3900) { const i = t.lastIndexOf('\n', 3900); pezzi.push(t.slice(0, i)); t = t.slice(i + 1); }
  pezzi.push(t);
  for (const p of pezzi) {
    await chiama('sendMessage', { chat_id: process.env.AGENTE_FINTO === '1' ? 1 : env('TELEGRAM_CHAT_ID'), text: p, disable_web_page_preview: true, ...extra });
  }
}

export async function inviaFoto(file, didascalia) {
  if (process.env.AGENTE_FINTO === '1') return chiama('sendPhoto', { photo: file, caption: didascalia });
  const form = new FormData();
  form.append('chat_id', env('TELEGRAM_CHAT_ID'));
  form.append('caption', didascalia.slice(0, 1000));
  form.append('photo', new Blob([readFileSync(file)]), 'demo.png');
  const r = await fetch(api('sendPhoto'), { method: 'POST', body: form });
  const j = await r.json();
  if (!j.ok) throw new Error(`Telegram sendPhoto: ${j.description}`);
}

// Restituisce solo i messaggi di testo arrivati dalla TUA chat (gli altri vengono ignorati).
export async function nuoviMessaggi() {
  const offset = existsSync(FILE_OFFSET) ? Number(readFileSync(FILE_OFFSET, 'utf8')) : 0;
  const agg = await chiama('getUpdates', { offset, timeout: 0, allowed_updates: ['message'] });
  if (agg.length) writeFileSync(FILE_OFFSET, String(agg.at(-1).update_id + 1));
  const mia = String(process.env.AGENTE_FINTO === '1' ? 1 : env('TELEGRAM_CHAT_ID'));
  return agg.map((u) => u.message)
    .filter((m) => m && String(m.chat?.id) === mia && m.text)
    .map((m) => ({ testo: m.text, data: m.date }));
}

// Per il primo avvio: scopre il tuo chat id dopo che hai scritto /start al bot.
export async function scopriChatId() {
  const agg = await chiama('getUpdates', { timeout: 0 });
  return [...new Set(agg.map((u) => u.message?.chat?.id).filter(Boolean))];
}
