// REGISTRO INVII — la promessa tracciata: ogni messaggio a un salone (email, pacchetto per l'invio a mano,
// conferma tua) finisce qui, con ora, destinatario e impronta del testo. Il report della domenica lo legge.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { percorso } from './config.js';
import { adesso } from './tempo.js';

const FILE = () => percorso('dati', 'invii.jsonl');

export function registraInvio({ id, nome, canale, a = '', tipo, testo = '' }) {
  const impronta = testo ? createHash('sha256').update(testo).digest('hex').slice(0, 12) : '';
  appendFileSync(FILE(), JSON.stringify({ t: adesso().iso, id, nome, canale, a, tipo, impronta }) + '\n');
}

export const leggiInvii = () => (existsSync(FILE()) ? readFileSync(FILE(), 'utf8').split('\n').filter(Boolean).map((r) => JSON.parse(r)) : []);
