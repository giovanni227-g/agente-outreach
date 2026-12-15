// Date sempre nel fuso di Napoli, indipendentemente dal server.
const fmt = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
});

export function adesso() {
  const s = fmt.format(new Date()); // "2026-12-08 19:30:00"
  return { data: s.slice(0, 10), ora: s.slice(11, 16), iso: s.replace(' ', 'T') };
}
export const oggi = () => adesso().data;

export function sommaGiorni(data, n) {
  const d = new Date(`${data}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function giornoSettimana(data) {
  return new Date(`${data}T12:00:00Z`).getUTCDay(); // 0 domenica
}

export function sommaGiorniLavorativi(data, n) {
  let d = data;
  while (n > 0) {
    d = sommaGiorni(d, 1);
    const g = giornoSettimana(d);
    if (g !== 0 && g !== 6) n--;
  }
  return d;
}

export const attendi = (ms) => new Promise((r) => setTimeout(r, ms));
