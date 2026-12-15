// SERA (19:30) — ricerca + lista su Telegram.
// Sul Mac accende Docker Desktop prima della ricerca e lo richiude dopo (solo se l'ha acceso lui).
import { spawnSync } from 'node:child_process';
import { platform } from 'node:os';
import { ricerca } from './ricercatore.js';
import { inviaLista } from './approvazione.js';
import { invia } from './lib/telegram.js';
import { attendi } from './lib/tempo.js';
import { log } from './lib/log.js';

const dockerAcceso = () => spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0;

async function accendiDocker() {
  if (dockerAcceso()) return false;
  if (platform() !== 'darwin') throw new Error('Docker non è attivo');
  spawnSync('open', ['-a', 'Docker']);
  for (let i = 0; i < 36; i++) { // fino a 3 minuti
    await attendi(5000);
    if (dockerAcceso()) { log('sera', 'docker_acceso'); return true; }
  }
  throw new Error('Docker Desktop non si è avviato in 3 minuti');
}

function spegniDocker() {
  spawnSync('osascript', ['-e', 'quit app "Docker Desktop"']);
  spawnSync('osascript', ['-e', 'quit app "Docker"']);
  log('sera', 'docker_spento');
}

let accesoDaMe = false;
try {
  accesoDaMe = await accendiDocker();
  await ricerca();
  await inviaLista();
} catch (e) {
  log('sera', 'errore', { msg: e.message });
  try { await invia(`Ricerca di stasera fallita: ${e.message}`); } catch {}
  process.exitCode = 1;
} finally {
  if (accesoDaMe) spegniDocker();
}
