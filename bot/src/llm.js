/* Groq: conversación y transcripción de notas de voz */
const clean = s => String(s || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();

/* Telegram muestra texto plano: se quitan los símbolos de Markdown que el modelo a veces deja */
export function plain(s) {
  return clean(s)
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/(^|\s)\*(\S[^*\n]*?)\*(?=\s|[.,;:!?]|$)/g, '$1$2')
    .replace(/`{1,3}([^`]+)`{1,3}/g, '$1')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/\n{3,}/g, '\n\n');
}

export async function chat(env, messages) {
  const base = env.GROQ_API || 'https://api.groq.com/openai/v1';
  const models = [env.MODEL || 'openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'llama-3.3-70b-versatile'];
  let lastErr = '';
  for (const model of models) {
    try {
      const body = { model, messages, temperature: 0.7, max_completion_tokens: 1400 };
      if (model.includes('gpt-oss')) body.reasoning_effort = 'low';
      const r = await fetch(`${base}/chat/completions`, { method: 'POST', headers: { authorization: `Bearer ${env.GROQ_API_KEY}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (!r.ok) { lastErr = `${model}: HTTP ${r.status}`; continue; }
      const j = await r.json();
      const t = plain(j.choices?.[0]?.message?.content);
      if (t) return t;
      lastErr = `${model}: respuesta vacía`;
    } catch (e) { lastErr = `${model}: ${e.message}`; }
  }
  throw new Error(lastErr || 'sin respuesta');
}

export async function transcribe(env, bytes, filename = 'nota.ogg') {
  const base = env.GROQ_API || 'https://api.groq.com/openai/v1';
  const fd = new FormData();
  fd.append('file', new Blob([bytes]), filename);
  fd.append('model', 'whisper-large-v3-turbo');
  fd.append('language', 'es');
  fd.append('response_format', 'json');
  const r = await fetch(`${base}/audio/transcriptions`, { method: 'POST', headers: { authorization: `Bearer ${env.GROQ_API_KEY}` }, body: fd });
  if (!r.ok) throw new Error(`transcripción HTTP ${r.status}`);
  const j = await r.json();
  return String(j.text || '').trim();
}
