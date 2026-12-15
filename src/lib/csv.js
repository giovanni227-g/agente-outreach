// CSV minimale (virgolette, virgole e a capo gestiti). Niente dipendenze.
import { existsSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';

function analizza(testo) {
  const righe = []; let riga = []; let campo = ''; let tra = false;
  for (let i = 0; i < testo.length; i++) {
    const c = testo[i];
    if (tra) {
      if (c === '"' && testo[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') tra = false;
      else campo += c;
    } else if (c === '"') tra = true;
    else if (c === ',') { riga.push(campo); campo = ''; }
    else if (c === '\n') { riga.push(campo); righe.push(riga); riga = []; campo = ''; }
    else if (c !== '\r') campo += c;
  }
  if (campo || riga.length) { riga.push(campo); righe.push(riga); }
  return righe;
}

// Un nome di salone che inizia con = o @ diventerebbe una formula aprendo il CSV in Excel o Sheets.
// Restano come sono solo i valori che sono per intero un numero di telefono (+39 333 000 1234, -1).
const formula = /^[=+\-@\t\r]/;
const telefono = /^[+-]?[\d\s().-]+$/;
const cella = (v) => {
  let s = v == null ? '' : String(v);
  if (formula.test(s) && !telefono.test(s)) s = `'${s}`;
  return /[",\n']/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function leggiCsv(file) {
  if (!existsSync(file)) return [];
  const [intest, ...righe] = analizza(readFileSync(file, 'utf8'));
  if (!intest) return [];
  return righe.filter((r) => r.some((c) => c !== '')).map((r) => Object.fromEntries(intest.map((h, i) => [h, r[i] ?? ''])));
}

export function aggiungiCsv(file, colonne, oggetto) {
  if (!existsSync(file)) writeFileSync(file, colonne.join(',') + '\n');
  appendFileSync(file, colonne.map((c) => cella(oggetto[c])).join(',') + '\n');
}

export function scriviCsv(file, colonne, righe) {
  writeFileSync(file, [colonne.join(','), ...righe.map((o) => colonne.map((c) => cella(o[c])).join(','))].join('\n') + '\n');
}
