// Posta: SMTP per inviare, IMAP per leggere. Credenziali solo dal .env.
// In modalità prova OGNI email va a GMAIL_PERSONALE, mai al salone.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import nodemailer from 'nodemailer';
import { ImapFlow } from 'imapflow';
import { config, env, inProva, percorso } from './config.js';
import { adesso } from './tempo.js';

export const FILE_INVIATI = percorso('dati', 'inviati.jsonl');

let trasporto;
function smtp() {
  if (process.env.AGENTE_FINTO === '1') return (trasporto ??= nodemailer.createTransport({ jsonTransport: true }));
  trasporto ??= nodemailer.createTransport({
    host: env('SMTP_HOST'), port: Number(env('SMTP_PORT')), secure: Number(env('SMTP_PORT')) === 465,
    auth: { user: env('MAIL_USER'), pass: env('MAIL_PASS') },
  });
  return trasporto;
}

export function inviati() {
  if (!existsSync(FILE_INVIATI)) return [];
  return readFileSync(FILE_INVIATI, 'utf8').split('\n').filter(Boolean).map((r) => JSON.parse(r));
}

export async function inviaEmail({ lead, oggetto, corpo, allegato, tipo = 'primo', rispostaA = null }) {
  const prova = inProva();
  const a = prova ? env('GMAIL_PERSONALE') : lead.email;
  if (!a) throw new Error('destinatario mancante');
  const dominio = env('MAIL_USER').split('@')[1];
  const messageId = `<${lead.id}.${Date.now()}@${dominio}>`;
  const opz = {
    from: `"${config.mittente.nome}" <${env('MAIL_USER')}>`,
    to: a,
    subject: prova ? `[PROVA → ${lead.email || lead.nome}] ${oggetto}` : oggetto,
    text: corpo,
    messageId,
    headers: { 'List-Unsubscribe': `<mailto:${env('MAIL_USER')}?subject=no>` },
    attachments: allegato ? [{ filename: `anteprima-${lead.id}.png`, path: allegato }] : [],
  };
  if (rispostaA) { opz.inReplyTo = rispostaA; opz.references = [rispostaA]; }
  const info = await smtp().sendMail(opz);
  appendFileSync(FILE_INVIATI, JSON.stringify({ t: adesso().iso, id: lead.id, tipo, a, prova, message_id: messageId, smtp: info.response?.slice(0, 80) }) + '\n');
  return messageId;
}

// Avviso a te (Gmail personale): unica email "interna" oltre alle prove.
export async function avvisaGmail(oggetto, corpo) {
  await smtp().sendMail({ from: `"Agente outreach" <${env('MAIL_USER')}>`, to: env('GMAIL_PERSONALE'), subject: oggetto, text: corpo });
}

export async function apriImap() {
  const c = new ImapFlow({
    host: env('IMAP_HOST'), port: Number(env('IMAP_PORT')), secure: true,
    auth: { user: env('MAIL_USER'), pass: env('MAIL_PASS') }, logger: false,
  });
  await c.connect();
  return c;
}
