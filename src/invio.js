// INVIO — mattina, orari lavorativi. Codice puro, zero LLM.
// 1. Email: max N al giorno, pause casuali, solo messaggi con QC verde. In prova vanno tutte a te.
// 2. WhatsApp/Instagram: su Telegram ti arrivano immagine (salvabile), testo da copiare e un pulsante
//    che apre la chat. Li invii tu a mano. Max 5 al giorno, solo saloni approvati da te e con QC verde.
// 3. Follow-up: uno solo, dopo X giorni lavorativi, poi basta per sempre.
import { readFileSync, existsSync } from 'node:fs';
import { config, cartella, inProva } from './lib/config.js';
import { leggiLead, aggiornaLead, escluso } from './lib/registro.js';
import { oggi, adesso, sommaGiorniLavorativi, attendi } from './lib/tempo.js';
import { inviaEmail, inviati } from './lib/posta.js';
import { invia, inviaFoto } from './lib/telegram.js';
import { linkWa, numeroWa, instagramSicuro, ISTRUZIONI_CANALE } from './lib/contatti.js';
import { registraInvio, leggiInvii } from './lib/invii.js';
import { fermo, elaboraTelegram } from './lib/comandi.js';
import { nomeBreve, RIGA_OPTOUT } from './copywriter.js';
import { log } from './lib/log.js';

const A = 'invio';
const I = config.invio;
const pronto = (id) => {
  const f = `${cartella('dati', 'pronti')}/${id}.json`;
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null;
};

export const testoFollowup = (l) => [
  'Buongiorno,', '',
  `vi riscrivo solo una volta per sapere se avete visto l'anteprima che avevo preparato per ${nomeBreve(l.nome)}.`,
  'Se non è il momento nessun problema, non insisto.', '',
  config.mittente.nome, '', '—', RIGA_OPTOUT,
].join('\n');

function dentroFinestra() {
  const { ora } = adesso();
  return ora >= I.finestra[0] && ora <= I.finestra[1];
}

async function pausa() {
  if (inProva()) return;
  const [a, b] = I.pausa_minuti;
  await attendi((a + Math.random() * (b - a)) * 60_000);
}

// Tre messaggi: 1) immagine (tieni premuto → salva), 2) solo il testo (tieni premuto → copia),
// 3) pulsante che apre la chat già scritta, al posto del link lunghissimo.
async function pacchetto(l, testo, immagine) {
  const nome = nomeBreve(l.nome);
  if (immagine) await inviaFoto(immagine, `${l.nome} · ${l.canale === 'instagram' ? 'Instagram' : 'WhatsApp'}`);
  await invia(testo);
  const ig = instagramSicuro(l.instagram);
  const url = l.canale === 'instagram' && ig ? ig : linkWa(l.telefono, testo);
  const etichetta = l.canale === 'instagram' ? 'Apri Instagram' : 'Apri WhatsApp col testo';
  const nota = `${ISTRUZIONI_CANALE[l.canale] || ''}\nNon lo mandi? /noninviato ${nome} · Non vuole? /no ${nome}`;
  try {
    await invia(nota, { reply_markup: { inline_keyboard: [[{ text: etichetta, url }]] } });
  } catch {
    // Telegram rifiuta URL troppo lunghi: link corto senza testo (il testo è nel messaggio sopra)
    const corto = l.canale === 'instagram' && ig ? ig : `https://wa.me/${numeroWa(l.telefono)}`;
    await invia(`${nota}\n👉 ${corto}`);
  }
}

export async function invio() {
  await elaboraTelegram();
  if (config.stop || fermo()) { log(A, 'fermo', { msg: 'interruttore stop attivo' }); return; }
  const data = oggi();
  const giaOggi = inviati().filter((x) => x.t.startsWith(data) && x.tipo === 'primo').length;
  let quota = Math.max(0, I.email_al_giorno - giaOggi);
  const lead = leggiLead();

  // 1. Email (prima i follow-up dovuti, poi i nuovi)
  const followup = lead.filter((l) => l.stato === 'inviato' && l.canale === 'email' && l.followup_il && l.followup_il <= data && Number(l.followup_n || 0) < I.followup_max);
  for (const l of followup) {
    if (!inProva() && !dentroFinestra()) break;
    if (escluso(l)) continue;
    const primo = inviati().find((x) => x.id === l.id && x.tipo === 'primo');
    await inviaEmail({ lead: l, oggetto: `Re: ${pronto(l.id)?.messaggio.oggetto || 'anteprima'}`, corpo: testoFollowup(l), tipo: 'followup', rispostaA: primo?.message_id });
    aggiornaLead(l.id, { followup_n: Number(l.followup_n || 0) + 1, followup_il: '' });
    log(A, 'followup_email', { msg: l.id });
    await pausa();
  }

  const nuoviEmail = lead.filter((l) => l.stato === 'pronto' && l.canale === 'email');
  for (const l of nuoviEmail) {
    if (quota <= 0) break;
    if (!inProva() && !dentroFinestra()) { log(A, 'fuori_finestra'); break; }
    if (fermo()) break;
    if (escluso(l)) { aggiornaLead(l.id, { stato: 'escluso' }); continue; }
    const p = pronto(l.id);
    if (p?.qc !== 'verde') { log(A, 'saltato_senza_qc', { msg: l.id }); continue; }
    await inviaEmail({ lead: l, oggetto: p.messaggio.oggetto, corpo: p.messaggio.corpo, allegato: p.demo });
    aggiornaLead(l.id, { stato: 'inviato', inviato_il: data, followup_il: sommaGiorniLavorativi(data, I.followup_giorni_lavorativi) });
    registraInvio({ id: l.id, nome: l.nome, canale: 'email', a: inProva() ? 'prova: a te' : l.email, tipo: 'email', testo: p.messaggio.corpo });
    log(A, 'email', { msg: `${l.id}${inProva() ? ' (PROVA → a te)' : ''}` });
    quota--;
    if (quota > 0) await pausa();
  }

  // 2. Canali manuali: pacchetto pronto su Telegram (stesso limite giornaliero delle email)
  let quotaManuale = Math.max(0, I.email_al_giorno - leggiInvii().filter((x) => x.t.startsWith(data) && x.tipo === 'pacchetto').length);
  const manuali = lead.filter((l) => l.stato === 'pronto' && l.canale !== 'email');
  for (const l of manuali) {
    if (quotaManuale <= 0) { log(A, 'limite_giornaliero', { msg: `${manuali.length} pronti, limite ${I.email_al_giorno}` }); break; }
    if (escluso(l)) { aggiornaLead(l.id, { stato: 'escluso' }); continue; }
    const p = pronto(l.id);
    if (p?.qc !== 'verde') continue;
    await pacchetto(l, p.messaggio.corpo, p.demo);
    aggiornaLead(l.id, { stato: 'inviato', inviato_il: data, followup_il: sommaGiorniLavorativi(data, I.followup_giorni_lavorativi) });
    registraInvio({ id: l.id, nome: l.nome, canale: l.canale, a: l.canale === 'instagram' ? instagramSicuro(l.instagram) : numeroWa(l.telefono), tipo: 'pacchetto', testo: p.messaggio.corpo });
    log(A, 'pacchetto_manuale', { msg: `${l.id} (${l.canale})` });
    quotaManuale--;
  }

  // 3. Follow-up manuali: promemoria
  const fuManuali = lead.filter((l) => l.stato === 'inviato' && l.canale !== 'email' && l.followup_il && l.followup_il <= data && Number(l.followup_n || 0) < I.followup_max);
  for (const l of fuManuali) {
    if (escluso(l)) continue;
    const t = testoFollowup(l);
    await invia(`Follow-up (unico) per ${l.nome} 👇`);
    await pacchetto(l, t, null);
    registraInvio({ id: l.id, nome: l.nome, canale: l.canale, tipo: 'followup_pacchetto', testo: t });
    aggiornaLead(l.id, { followup_n: Number(l.followup_n || 0) + 1, followup_il: '' });
  }

  // 4. Chi non ha risposto dopo il follow-up: chiuso, non si riscrive più
  for (const l of leggiLead()) {
    if (l.stato !== 'inviato' || Number(l.followup_n || 0) < I.followup_max || l.followup_il) continue;
    if (sommaGiorniLavorativi(l.inviato_il, I.followup_giorni_lavorativi * 2) <= data) aggiornaLead(l.id, { stato: 'chiuso_senza_risposta' });
  }
  log(A, 'fine');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  invio().catch((e) => { log(A, 'errore', { msg: e.message }); process.exit(1); });
}
