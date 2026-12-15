// ANALISTA BUSINESS — LLM (Flash). Sceglie 1-2 leve TRA QUELLE CALCOLATE DAI DATI e lo stile della demo.
// Non può inventare leve: l'output viene validato contro la lista.
import { chiediJson } from './lib/llm.js';
import { leveDisponibili } from './lib/leve.js';

const SISTEMA = `Sei l'analista commerciale di Giovanni Zattera, web designer a Napoli che propone ai parrucchieri una pagina con prenotazione online.
Ricevi i dati PUBBLICI di un salone e una lista di LEVE già verificate sui dati.
Compito:
1. Scegli 1 o 2 leve dalla lista (solo per id), le più forti per far sentire al titolare un vantaggio concreto.
2. Scegli lo stile della demo: "elegante" (salone curato, colore/balayage, clientela femminile esigente), "urban" (barbiere, giovane, tagli moderni), "quartiere" (salone di fiducia, familiare, clientela abituale).
3. Scegli la recensione più adatta da mostrare nella demo (indice), positiva, concreta, senza dati personali sensibili.
Regole: non criticare mai il salone; non usare informazioni che non sono nei dati; niente prezzi.
Rispondi SOLO con JSON: {"leve":["id",...],"stile":"elegante|urban|quartiere","recensione":0,"nota":"max 25 parole: perché queste leve"}`;

export async function analizza(d) {
  const leve = leveDisponibili(d);
  if (!leve.length) return { errore: 'nessuna leva concreta nei dati' };
  const recensioni = d.recensioni.map((r, i) => ({ i, voto: r.voto, testo: r.testo.slice(0, 280) })).filter((r) => r.testo && r.voto >= 4);
  const utente = JSON.stringify({
    salone: { nome: d.nome, zona: d.zona, categoria: d.categoria, voto: d.voto, recensioni: d.recensioni_n, instagram: Boolean(d.instagram), sito: d.stato_sito },
    leve: leve.map(({ id, fatto }) => ({ id, fatto })),
    recensioni,
  });
  const r = await chiediJson({ agente: 'analista', sistema: SISTEMA, utente, maxToken: 1500, temperatura: 0.2 });
  // Validazione rigida
  const ids = new Set(leve.map((l) => l.id));
  const scelte = (Array.isArray(r.leve) ? r.leve : []).filter((x) => ids.has(x)).slice(0, 2);
  if (!scelte.length) return { errore: `leve non valide: ${JSON.stringify(r.leve)}` };
  const stile = ['elegante', 'urban', 'quartiere'].includes(r.stile) ? r.stile : 'quartiere';
  const idx = recensioni.some((x) => x.i === r.recensione) ? r.recensione : recensioni[0]?.i;
  return { leve: leve.filter((l) => scelte.includes(l.id)), stile, recensione: idx ?? null, nota: String(r.nota || '').slice(0, 200) };
}
