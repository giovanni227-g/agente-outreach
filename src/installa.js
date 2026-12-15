// SCHEDULAZIONE
// Mac:   node src/installa.js          → crea e carica i job launchd (ricalcola i percorsi qui, nessun percorso fisso nel codice)
//        node src/installa.js --rimuovi
// Linux: node src/installa.js --cron   → stampa le righe da incollare in `crontab -e`
import { writeFileSync, existsSync, unlinkSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir, platform } from 'node:os';
import { ROOT, cartella } from './lib/config.js';

const PREFISSO = 'it.giovannizattera.outreach';
// weekday: 0 = domenica
const JOB = [
  { nome: 'sera', script: 'src/sera.js', quando: [0, 1, 2, 3, 4, 5].map((g) => ({ Weekday: g, Hour: 19, Minute: 30 })), cron: '30 19 * * 0-5' },
  { nome: 'notte', script: 'src/notte.js', quando: [{ Hour: 23, Minute: 5 }], cron: '5 23 * * *' },
  { nome: 'invio', script: 'src/invio.js', quando: [1, 2, 3, 4, 5, 6].map((g) => ({ Weekday: g, Hour: 9, Minute: 30 })), cron: '30 9 * * 1-6' },
  { nome: 'lettore', script: 'src/lettore.js', intervallo: 1200, cron: '*/20 8-23 * * *' },
  { nome: 'report', script: 'src/report.js', quando: [{ Weekday: 0, Hour: 20, Minute: 0 }], cron: '0 20 * * 0' },
];

const xml = (v) => {
  if (Array.isArray(v)) return `<array>${v.map(xml).join('')}</array>`;
  if (typeof v === 'object') return `<dict>${Object.entries(v).map(([k, x]) => `<key>${k}</key>${xml(x)}`).join('')}</dict>`;
  if (typeof v === 'number') return `<integer>${v}</integer>`;
  if (typeof v === 'boolean') return v ? '<true/>' : '<false/>';
  return `<string>${String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</string>`;
};

function plist(j) {
  const log = `${cartella('dati', 'log')}/launchd-${j.nome}.log`;
  const d = {
    Label: `${PREFISSO}.${j.nome}`,
    ProgramArguments: [process.execPath, `${ROOT}/${j.script}`],
    WorkingDirectory: ROOT,
    EnvironmentVariables: { PATH: '/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin' },
    StandardOutPath: log, StandardErrorPath: log,
    ...(j.intervallo ? { StartInterval: j.intervallo } : { StartCalendarInterval: j.quando }),
  };
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">${xml(d)}</plist>\n`;
}

const arg = process.argv[2];
if (arg === '--cron' || platform() !== 'darwin') {
  console.log('# Incolla in `crontab -e` (fuso orario del server: Europe/Rome)');
  console.log('CRON_TZ=Europe/Rome');
  for (const j of JOB) console.log(`${j.cron} cd ${ROOT} && ${process.execPath} ${j.script} >> ${cartella('dati', 'log')}/cron-${j.nome}.log 2>&1`);
} else {
  const dir = `${homedir()}/Library/LaunchAgents`;
  mkdirSync(dir, { recursive: true });
  const uid = process.getuid();
  for (const j of JOB) {
    const file = `${dir}/${PREFISSO}.${j.nome}.plist`;
    try { execFileSync('launchctl', ['bootout', `gui/${uid}`, file], { stdio: 'ignore' }); } catch {}
    if (arg === '--rimuovi') { if (existsSync(file)) unlinkSync(file); console.log(`rimosso ${j.nome}`); continue; }
    writeFileSync(file, plist(j));
    execFileSync('launchctl', ['bootstrap', `gui/${uid}`, file]);
    console.log(`attivo ${j.nome}`);
  }
}
