// SOLO PER I TEST (AGENTE_FINTO=1): LLM e Telegram simulati, nessuna chiamata esterna.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { percorso } from './config.js';

export function rispostaFinta(agente, utente, immagini = []) {
  const u = JSON.parse(utente.startsWith('{') ? utente : '{}');
  if (agente === 'analista') return { leve: u.leve.slice(0, 2).map((l) => l.id), stile: 'elegante', recensione: u.recensioni?.[0]?.i ?? 0, nota: 'test' };
  if (agente === 'copywriter') return {
    oggetto: `Un'idea per ${u.salone}`,
    apertura: `Sono Giovanni Zattera, faccio siti per saloni a Napoli e vi scrivo perché il vostro ${String(u.voto).replace('.', ',')} su ${u.numero_recensioni} recensioni Google dice che qui il lavoro viene fatto bene.`,
    proposta: 'Con una pagina vostra le clienti potrebbero scegliere servizio e orario dal telefono, e a voi arriverebbe la richiesta su WhatsApp.',
    prova: 'possiamo cambiarla come preferite',
    domanda: 'Vi piacerebbe una cosa così per il salone?',
  };
  if (agente === 'foto') return { foto: immagini.map((_, i) => ({ i, tipo: i === 0 ? 'interno' : 'lavoro', bella: 4 })) };
  if (agente === 'qc') return { messaggio_ok: true, demo_ok: true, problemi: [] };
  if (agente === 'interprete') return /scegli tu/i.test(u.messaggio || '') ? { azione: 'scelta', numeri: [1, 2, 3], risposta: 'Prendo i primi 3.' } : { azione: 'niente', risposta: 'Ok.' };
  if (agente === 'lettore') return { classe: 'interessato', sintesi: 'chiede quanto costa e come funziona' };
  if (agente === 'scheda') return { chi: 'test', cosa_vuole: 'test', strategia: 'test', domande: ['a', 'b', 'c'], obiezioni: [{ obiezione: 'costa', risposta: 'test' }], prezzo: 'test', prossimo_passo: 'test' };
  return {};
}

const FILE_TG = () => percorso('dati', 'telegram-finto.log');
const FILE_IN = () => percorso('dati', 'telegram-finto-in.json');
export function telegramFinto(metodo, corpo) {
  if (metodo === 'getUpdates') {
    if (!existsSync(FILE_IN())) return [];
    const msgs = JSON.parse(readFileSync(FILE_IN(), 'utf8'));
    writeFileSync(FILE_IN(), '[]');
    return msgs.map((t, i) => ({ update_id: Date.now() + i, message: { chat: { id: 1 }, text: t, date: 0 } }));
  }
  const bottoni = (corpo.reply_markup?.inline_keyboard || []).flat().map((b) => `[${b.text} → ${b.url}]`).join(' ');
  appendFileSync(FILE_TG(), `--- ${metodo} ---\n${corpo.text || `[FOTO ${corpo.photo}] ${corpo.caption}`}${bottoni ? '\n' + bottoni : ''}\n\n`);
  return {};
}
// Simula un tuo messaggio al bot
export const scriviAlBot = (...testi) => writeFileSync(FILE_IN(), JSON.stringify(testi));
