// Immagini piccole per il modello: meno pixel = meno token. Usa `sips` (macOS), niente dipendenze.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const LATO = 448; // abbastanza per capire cosa c'è e se è bella

// buf: Buffer di un'immagine (jpeg/png/webp). Ritorna un data URI jpeg col lato lungo di LATO px.
export function piccola(buf, lato = LATO) {
  const dir = mkdtempSync(join(tmpdir(), 'img-'));
  try {
    const src = join(dir, 'in'); const out = join(dir, 'out.jpg');
    writeFileSync(src, buf);
    execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '70', '-Z', String(lato), src, '--out', out], { stdio: 'ignore' });
    return `data:image/jpeg;base64,${readFileSync(out).toString('base64')}`;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
