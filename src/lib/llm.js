// Client DeepSeek (API compatibile OpenAI). Ogni chiamata registra token e costo in dati/costi.jsonl.
// Gli agenti LLM non hanno strumenti: ricevono testo, restituiscono SOLO JSON.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { config, env, percorso } from './config.js';
import { adesso, oggi } from './tempo.js';
import { log } from './log.js';

const FILE_COSTI = percorso('dati', 'costi.jsonl');

export function costoOggi(data = oggi()) {
  if (!existsSync(FILE_COSTI)) return 0;
  return readFileSync(FILE_COSTI, 'utf8').split('\n').filter(Boolean)
    .map((r) => JSON.parse(r)).filter((r) => r.t.startsWith(data))
    .reduce((s, r) => s + r.usd, 0);
}

function prezzo(modello, uso) {
  const p = config.llm.prezzi[modello];
  if (!p) return 0;
  const inCache = uso.prompt_cache_hit_tokens ?? 0;
  const inPieno = (uso.prompt_tokens ?? 0) - inCache;
  return (inPieno * p.input + inCache * (p.input_cache ?? p.input / 4) + (uso.completion_tokens ?? 0) * p.output) / 1e6;
}

// immagini: data URI già rimpicciolite (vedi lib/immagini.js) — DeepSeek Flash le legge.
export async function chiediJson({ agente, sistema, utente, immagini = [], forte = false, temperatura = 0.4, maxToken = 900, tentativo = 0 }) {
  if (process.env.AGENTE_FINTO === '1') return (await import('./finto.js')).rispostaFinta(agente, utente, immagini);
  if (costoOggi() >= config.llm.budget_giornaliero_usd) {
    throw new Error(`Budget giornaliero LLM superato (${config.llm.budget_giornaliero_usd} $)`);
  }
  const modello = forte ? config.llm.modello_forte : config.llm.modello_veloce;
  const corpo = {
    model: modello,
    messages: [{ role: 'system', content: sistema }, {
      role: 'user',
      content: immagini.length ? [{ type: 'text', text: utente }, ...immagini.map((url) => ({ type: 'image_url', image_url: { url } }))] : utente,
    }],
    response_format: { type: 'json_object' },
    max_tokens: maxToken,
  };
  if (!forte) corpo.temperature = temperatura;
  const risp = await fetch(`${config.llm.base_url}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env('DEEPSEEK_API_KEY')}` },
    body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(120_000),
  });
  if (!risp.ok) throw new Error(`DeepSeek ${risp.status}: ${(await risp.text()).slice(0, 300)}`);
  const dati = await risp.json();
  const uso = dati.usage ?? {};
  const usd = prezzo(modello, uso);
  appendFileSync(FILE_COSTI, JSON.stringify({
    t: adesso().iso, agente, modello, in: uso.prompt_tokens, out: uso.completion_tokens,
    cache: uso.prompt_cache_hit_tokens ?? 0, usd: Number(usd.toFixed(6)),
  }) + '\n');
  const scelta = dati.choices?.[0] ?? {};
  const testo = scelta.message?.content ?? '';
  try {
    return JSON.parse(testo);
  } catch {
    // Il modello ha finito i token ragionando: riprova una volta con il doppio
    if (scelta.finish_reason === 'length' && !tentativo) {
      log(agente, 'token_esauriti_riprovo', { msg: `${maxToken} → ${maxToken * 2}` });
      return chiediJson({ agente, sistema, utente, immagini, forte, temperatura, maxToken: maxToken * 2, tentativo: 1 });
    }
    log(agente, 'json_non_valido', { msg: `${scelta.finish_reason}: ${testo.slice(0, 200)}` });
    throw new Error(`${agente}: risposta non JSON`);
  }
}
