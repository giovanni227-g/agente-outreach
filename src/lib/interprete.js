// INTERPRETE — capisce i messaggi liberi che scrivi al bot ("scegli tu", "fermati", "Bassani l'ho mandato").
// Entra SOLO quando i comandi a codice non bastano. Una chiamata Flash piccola; le azioni le esegue il codice,
// e solo quelle di questa lista: l'LLM non può fare altro.
import { chiediJson } from './llm.js';
import { leggiLead } from './registro.js';
import { listaAperta, righeLista } from '../approvazione.js';

const MAX_SCELTA = 5;

const SISTEMA = `Sei l'assistente Telegram di Giovanni per il suo agente che contatta saloni di parrucchieri. Giovanni ti scrive messaggi brevi e informali, anche con errori di battitura. Capisci cosa vuole e traducilo in UNA azione tra queste:
- "scelta": sceglie i saloni dalla lista di stasera. "numeri" = posizioni nella lista. Se dice "scegli tu", "fai tu", "i migliori" o simili, scegli tu al massimo ${MAX_SCELTA}: preferisci tanti recensioni con voto alto, nessun sito o sito rotto, niente prenotazione online. Se dice "nessuno", numeri = [].
- "inviato": ha mandato lui a mano il messaggio a un salone ("salone" = nome).
- "non_inviato": NON l'ha mandato e va riproposto ("salone" = nome).
- "no": il salone non vuole essere ricontattato ("salone" = nome).
- "risposta": incolla o riassume una risposta ricevuta da un salone ("salone" = nome, "testo" = la risposta del salone).
- "stop": vuole fermare tutti gli invii. "riprendi": vuole farli ripartire. "stato": chiede come va.
- "niente": saluti, ringraziamenti, o richieste fuori da queste azioni.
Se non è chiaro, azione "niente" e in "risposta" fai UNA domanda breve.
"risposta": 1 frase in italiano, diretta, che conferma cosa farai (o la domanda).
Rispondi SOLO con JSON: {"azione":"...","numeri":[],"salone":"","testo":"","risposta":"..."}`;

export async function capisci(testo) {
  const lista = listaAperta();
  const recenti = leggiLead()
    .filter((l) => ['pronto', 'inviato', 'risposto'].includes(l.stato))
    .slice(-20).map((l) => `${l.nome} (${l.stato}, ${l.canale})`);
  const r = await chiediJson({
    agente: 'interprete', sistema: SISTEMA, maxToken: 1200, temperatura: 0,
    utente: JSON.stringify({
      messaggio: testo,
      lista_di_stasera: lista?.ids ? righeLista(lista.ids) : (lista?.errore || 'nessuna lista aperta'),
      saloni_recenti: recenti,
    }),
  });
  const azioni = ['scelta', 'inviato', 'non_inviato', 'no', 'risposta', 'stop', 'riprendi', 'stato', 'niente'];
  const azione = azioni.includes(r.azione) ? r.azione : 'niente';
  const n = lista?.ids?.length || 0;
  const numeri = (Array.isArray(r.numeri) ? r.numeri : []).map(Number).filter((x) => x >= 1 && x <= n).slice(0, MAX_SCELTA);
  return { azione, numeri, salone: String(r.salone || ''), testo: String(r.testo || ''), risposta: String(r.risposta || '').slice(0, 300) };
}
