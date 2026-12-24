/* Colita · cupo de IA (v2.8): cuánto llevas usado hoy de cada modelo gratis y a cuál toca ir.
   Lo comparten la app y el bot de Telegram. Los límites son los que cada proveedor publica para su capa gratis
   (Groq desde el 14-dic-2026: 100 mensajes y 200 mil tokens al día por modelo; Gemini: 20 en Flash y 500 en Flash-Lite).
   Si tu cuenta tiene otros, Colita aprende el número real de la respuesta del proveedor. */

export const LIMITES = {
  'groq|openai/gpt-oss-120b': { r: 100, t: 200000 }, 'groq|openai/gpt-oss-20b': { r: 100, t: 200000 }, 'groq|qwen/qwen3.8-27b': { r: 100, t: 200000 },
  'gemini|gemini-3.8-flash': { r: 20 }, 'gemini|gemini-3.6-flash': { r: 20 }, 'gemini|gemini-3.5-flash-lite': { r: 500 }, 'gemini|gemini-3.1-flash-lite': { r: 500 }
};
/* orden de relevo dentro de cada proveedor gratis */
export const RELEVO = { groq: ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b'], gemini: ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.8-flash', 'gemini-3.6-flash'] };
/* capas gratis que por defecto pueden usar lo que envías para mejorar sus modelos */
export const ENTRENAN = ['gemini', 'mistral'];
export const NOMBRE = m => ({ 'openai/gpt-oss-120b': 'Groq · GPT-OSS 120B', 'openai/gpt-oss-20b': 'Groq · GPT-OSS 20B', 'qwen/qwen3.8-27b': 'Groq · Qwen 3.8 (ve fotos)', 'gemini-3.8-flash': 'Gemini 3.8 Flash', 'gemini-3.6-flash': 'Gemini 3.6 Flash', 'gemini-3.5-flash-lite': 'Gemini 3.5 Flash-Lite', 'gemini-3.1-flash-lite': 'Gemini 3.1 Flash-Lite' }[m] || m);

/* Gemini renueva a la medianoche del Pacífico; para Groq se cuenta el día UTC */
export function dia(prov, now = Date.now()) {
  if (prov === 'gemini') { try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now)); } catch (e) { now -= 8 * 3600e3; } }
  return new Date(now).toISOString().slice(0, 10);
}
/* estado: { uso: { 'prov|modelo': { d, r, t } }, alto: { clave: hasta }, lim: { clave: {r} } } */
export const vacio = () => ({ uso: {}, alto: {}, lim: {} });
const clave = (p, m) => p + '|' + m;
const usoDe = (e, k, now) => { const u = e && e.uso && e.uso[k]; return u && u.d === dia(k.split('|')[0], now) ? u : { r: 0, t: 0 }; };

export function sumar(e, p, m, { tokens = 0, limite, quedan } = {}, now = Date.now()) {
  const k = clave(p, m), d = dia(p, now); const u = e.uso[k] && e.uso[k].d === d ? e.uso[k] : (e.uso[k] = { d, r: 0, t: 0 });
  u.r++; u.t += Math.max(0, Math.round(tokens)); delete e.alto[k];
  if (+limite > 0) { e.lim[k] = { r: +limite }; if (quedan != null && isFinite(+quedan)) u.r = Math.max(u.r, +limite - +quedan); }
}
/* tras un error: ¿el modelo se queda fuera un minuto, el resto del día o nada? */
export function anotarError(e, p, m, status, msg = '', now = Date.now()) {
  const k = clave(p, m); const s = String(msg);
  if (status !== 429 && !/rate.?limit|quota|resource_exhausted|too many requests/i.test(s)) { if (status === 404 || /decommissioned|model_not_found|does not exist/i.test(s)) { e.alto[k] = now + 24 * 3600e3; return 'retirado'; } return null; }
  const min = /per minute|\b[rt]pm\b|perminute/i.test(s), diario = /per day|\b[rt]pd\b|perday|daily/i.test(s);
  let ms = 65e3; const w = /try again in\s+(?:(\d+)h)?(?:(\d+)m(?!s))?(?:([\d.]+)s)?/i.exec(s) || /retry in\s+()()([\d.]+)s/i.exec(s);
  if (w && (w[1] || w[2] || w[3])) ms = ((+w[1] || 0) * 3600 + (+w[2] || 0) * 60 + (+w[3] || 0)) * 1000 + 1500;
  if (diario && !min) {
    ms = Math.max(ms, 30 * 60e3); const L = e.lim[k] || LIMITES[k];
    if (L && /requests|\brpd\b|perday/i.test(s)) { const d = dia(p, now); e.uso[k] = { d, r: Math.max(L.r || 0, usoDe(e, k, now).r), t: usoDe(e, k, now).t }; }
  }
  e.alto[k] = now + Math.min(ms, 24 * 3600e3); return diario && !min ? 'dia' : 'minuto';
}
/* otros: usos de los demás dispositivos y del bot (misma cuenta, mismo cupo) */
export function quedan(e, p, m, otros = [], now = Date.now()) {
  const k = clave(p, m); const L = (e.lim && e.lim[k] && { ...LIMITES[k], ...e.lim[k] }) || LIMITES[k]; if (!L) return null;
  const d = dia(p, now); let r = usoDe(e, k, now).r, t = usoDe(e, k, now).t;
  for (const o of otros) { const u = o && o[k]; if (u && u.d === d) { r += u.r; t += u.t; } }
  const fr = L.r ? r / L.r : 0, ft = L.t ? t / L.t : 0; const porTok = L.t && t > 0 && r > 0 ? Math.floor((L.t - t) / (t / r)) : Infinity;
  return { usados: r, limite: L.r, tokens: t, limiteTok: L.t || 0, frac: Math.min(1, Math.max(fr, ft)), libres: Math.max(0, Math.min((L.r || Infinity) - r, porTok)) };
}
export function disponible(e, p, m, otros = [], now = Date.now()) {
  const k = clave(p, m); if (e.alto && e.alto[k] > now) return false;
  const q = quedan(e, p, m, otros, now); return !q || q.libres > 0;
}
/* modelos de un proveedor en orden: el elegido primero, los agotados al final (por si el conteo se equivocó) */
export function modelos(e, p, elegido, otros = [], { liviano = false } = {}, now = Date.now()) {
  const base = RELEVO[p] || []; let l = [...new Set([elegido, ...base].filter(Boolean))];
  if (liviano && p === 'gemini') l = [...new Set([...base, elegido].filter(Boolean))];   // como respaldo conviene el que da 500 al día
  return [...l.filter(m => disponible(e, p, m, otros, now)), ...l.filter(m => !disponible(e, p, m, otros, now))];
}
export function resumen(e, provs, otros = [], now = Date.now()) {
  const filas = []; for (const p of provs) for (const m of RELEVO[p] || []) { const q = quedan(e, p, m, otros, now); if (q) filas.push({ p, m, nombre: NOMBRE(m), ...q, pausa: e.alto && e.alto[clave(p, m)] > now ? e.alto[clave(p, m)] : 0 }); }
  return { filas, libres: filas.reduce((a, f) => a + (f.pausa - now > 300e3 ? 0 : f.libres), 0) };
}
