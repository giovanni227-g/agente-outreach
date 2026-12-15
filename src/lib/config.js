// Carica config.yaml + .env. Tutti i percorsi sono relativi alla cartella dell'agente.
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

const envPath = resolve(ROOT, '.env');
if (existsSync(envPath)) process.loadEnvFile(envPath);

export const config = YAML.parse(readFileSync(resolve(ROOT, 'config.yaml'), 'utf8'));

// "dati" può essere spostato (es. test o server) con AGENTE_DATI, senza toccare il codice.
const BASE_DATI = () => resolve(ROOT, process.env.AGENTE_DATI || config.percorsi.dati);
export function percorso(...parti) {
  if (parti[0] === 'dati' || parti[0] === config.percorsi.dati) return resolve(BASE_DATI(), ...parti.slice(1));
  return resolve(ROOT, ...parti);
}

export function cartella(...parti) {
  const p = percorso(...parti);
  mkdirSync(p, { recursive: true });
  return p;
}

export const DATI = cartella('dati');

export function env(nome, { obbligatoria = true } = {}) {
  const v = process.env[nome];
  if (obbligatoria && !v) throw new Error(`Manca ${nome} nel file .env`);
  return v;
}

export const inProva = () => config.modalita !== 'live';
