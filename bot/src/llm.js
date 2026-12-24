/* IA del bot: reparte los mensajes entre los modelos gratis y cambia solo cuando uno se queda sin cupo */
import { sumar, anotarError, modelos } from '../../www/cupo.js';

const clean = s => String(s || '').replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trim();

/* Telegram muestra texto plano: se quitan los símbolos de Markdown que el modelo a veces deja */
export function plain(s) {
  return clean(s)
    .replace(/<(memoria|emo|siguiente|accion)>[\s\S]*?(<\/\1>|$)/gi, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/(^|\s)\*(\S[^*\n]*?)\*(?=\s|[.,;:!?]|$)/g, '$1$2')
    .replace(/`{1,3}([^`]+)`{1,3}/g, '$1')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/\n{3,}/g, '\n\n').trim();
}

const GEM = 'https://generativelanguage.googleapis.com/v1beta/openai';
/* privado: solo Groq (Gemini gratis puede usar lo que recibe para mejorar sus modelos).
   fotos: solo modelos que ven. json: pide un objeto JSON. e: estado del cupo (se modifica). */
export async function pensar(env, e, messages, { privado = false, fotos = false, json = false, max = 1400, otros = [], esfuerzo = 'low' } = {}) {
  const principal = env.MODEL || 'openai/gpt-oss-120b'; const cola = [];
  if (env.GROQ_API_KEY) for (const m of fotos ? ['qwen/qwen3.8-27b'] : modelos(e, 'groq', principal, otros)) cola.push(['groq', m]);
  if (env.GEMINI_API_KEY && !privado) for (const m of modelos(e, 'gemini', '', otros, { liviano: true })) cola.push(['gemini', m]);
  let ultimo = '', agotados = 0;
  for (const [p, model] of cola) {
    const base = p === 'groq' ? env.GROQ_API || 'https://api.groq.com/openai/v1' : env.GEMINI_API || GEM;
    const body = { model, messages, max_completion_tokens: max };
    if (p === 'gemini') { delete body.max_completion_tokens; body.max_tokens = max + 1000; body.reasoning_effort = 'low'; }
    else if (model.includes('gpt-oss')) { body.reasoning_effort = esfuerzo; body.max_completion_tokens = max + 600; }
    else if (model.includes('qwen')) body.reasoning_effort = 'none';
    if (json) { body.response_format = { type: 'json_object' }; body.temperature = 0.3; } else body.temperature = 0.7;
    try {
      const r = await fetch(`${base}/chat/completions`, { method: 'POST', headers: { authorization: `Bearer ${p === 'groq' ? env.GROQ_API_KEY : env.GEMINI_API_KEY}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (!r.ok) { const t = await r.text(); if (anotarError(e, p, model, r.status, t)) agotados++; ultimo = `${model}: HTTP ${r.status}`; continue; }
      const j = await r.json(); const u = j.usage || {}; const cache = (u.prompt_tokens_details && u.prompt_tokens_details.cached_tokens) || 0;
      sumar(e, p, model, { tokens: (u.total_tokens || 0) - cache, limite: r.headers.get('x-ratelimit-limit-requests'), quedan: r.headers.get('x-ratelimit-remaining-requests') });
      const t = clean(j.choices?.[0]?.message?.content); if (t) return { raw: t, text: plain(t), model };
      ultimo = `${model}: respuesta vacía`;
    } catch (err) { ultimo = `${model}: ${err.message}`; }
  }
  const er = new Error(ultimo || 'sin respuesta'); er.cupo = agotados > 0 && agotados >= cola.length; throw er;
}
export const leerJson = s => { try { return JSON.parse((String(s).match(/\{[\s\S]*\}/) || [''])[0]); } catch (e) { return null; } };

export async function transcribe(env, bytes, filename = 'nota.ogg') {
  const base = env.GROQ_API || 'https://api.groq.com/openai/v1'; let err = '';
  for (const model of ['whisper-large-v3-turbo', 'whisper-large-v3']) {   // cada uno tiene su propio cupo diario
    const fd = new FormData();
    fd.append('file', new Blob([bytes]), filename); fd.append('model', model); fd.append('language', 'es'); fd.append('response_format', 'json');
    fd.append('prompt', 'AST, IPERC, TOP, EPP, PETAR, izaje, eslinga, grillete, maniobrista, Muelle, Malvinas, Pluspetrol, Slug Catcher, Criogénica.');
    const r = await fetch(`${base}/audio/transcriptions`, { method: 'POST', headers: { authorization: `Bearer ${env.GROQ_API_KEY}` }, body: fd });
    if (r.ok) return String((await r.json()).text || '').trim();
    err = `transcripción HTTP ${r.status}`; if (r.status !== 429 && r.status < 500) break;
  }
  throw new Error(err);
}
