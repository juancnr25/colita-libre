/* Colita · vínculo con el bot de Telegram (v2.8): sincroniza perfil, memoria, recordatorios y biblioteca */
import { aplanar, cambios, armar, leerCodigo } from './sync.js';
const PARTE = 450000;

export function make(ctx) {
  let L = null, tm = 0, corriendo = null, otraVez = false, estado = '';
  const guardar = () => ctx.kvSet('enlace', L);
  const listo = ctx.kvGet('enlace').then(v => { L = v || null; });
  const est = t => { estado = t; if (ctx.onEstado) ctx.onEstado(); };
  async function pedir(ruta, b) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 25000);
    try {
      const r = await fetch(L.u + ruta, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${L.c}:${L.t}` }, body: JSON.stringify(b), signal: c.signal });
      if (r.status === 401) { const e = new Error('El código ya no vale. Pide otro con /vincular en Telegram.'); e.fuera = true; throw e; } if (!r.ok) throw new Error('El bot respondió ' + r.status); return await r.json();
    } finally { clearTimeout(t); }
  }
  async function plano() { const e = await ctx.estado(); if (!L.bib) e.lib = []; const o = aplanar(e); if (!L.bib) for (const k in L.base) if (k.startsWith('b:')) o[k] = L.base[k]; const u = ctx.uso(); if (u) o['c:' + L.dev] = u; return o; }
  async function una() {
    let primera = !L.seq && !Object.keys(L.base).length;
    if (primera) {   // lo que ya sabe el bot manda sobre el nombre y la descripción de un aparato nuevo
      const r0 = await pedir('/sync', { seq: 0, ch: {} }), cur0 = await plano(); for (const k of ['p:name', 'p:about']) if (r0.ch[k] && r0.ch[k][0] && cur0[k]) L.base[k] = cur0[k];
    }
    const cur = await plano(), ch = cambios(L.base, cur); const r = await pedir('/sync', { seq: L.seq, ch });
    const ahora = await plano(), nuevo = { ...ahora }, ord = {}; const uso = {};
    for (const k in r.ch) { const [v, t] = r.ch[k]; if (k.startsWith('c:')) { if (k !== 'c:' + L.dev && v) uso[k] = v; continue; } if (JSON.stringify(ahora[k]) !== JSON.stringify(cur[k])) continue; ord[k] = t; if (v === null) delete nuevo[k]; else nuevo[k] = v; }
    const base = { ...cur }; for (const k in r.ch) if (!k.startsWith('c:')) { if (r.ch[k][0] === null) delete base[k]; else base[k] = r.ch[k][0]; }
    if (JSON.stringify(nuevo) !== JSON.stringify(ahora)) await ctx.aplicar(armar(nuevo, ord), !!L.bib);
    L.seq = r.seq; L.base = base; L.uso = { ...(L.uso || {}), ...uso }; L.last = Date.now(); await guardar(); ctx.otros(Object.values(L.uso));
    if (L.bib) await documentos(r.docs || {});
  }
  async function documentos(alla) {
    const bib = await ctx.biblio(), l = await bib.lista();
    for (const d of l) {
      if (await bib.tiene(d.id)) { if (alla[d.id] === d.hash) continue; const s = await bib.texto(d.id), n = Math.max(1, Math.ceil(s.length / PARTE)); est(`Enviando «${d.corto}»…`); for (let i = 0; i < n; i++) await pedir('/biblio/put', { id: d.id, hash: d.hash, i, n, data: s.slice(i * PARTE, (i + 1) * PARTE) }); }
      else if (alla[d.id]) { est(`Bajando «${d.corto}»…`); let s = '', n = 1; for (let i = 0; i < n; i++) { const r = await pedir('/biblio/get', { id: d.id, i }); n = r.n; s += r.data || ''; } await bib.ponerTexto(d.id, s); }
    }
  }
  async function sync(manual) {
    await listo; if (!L || !ctx.online()) { if (manual) ctx.toast(L ? 'Sin internet por ahora' : 'Primero pega el código de Telegram', 3000); return false; }
    if (corriendo) { otraVez = true; return corriendo; }
    corriendo = (async () => { try { if (manual) est('Sincronizando…'); await una(); est(''); return true; } catch (e) { est(e.fuera ? e.message : 'No pude sincronizar: ' + (e.name === 'AbortError' ? 'el bot tardó demasiado' : e.message || e)); return false; } })();
    const r = await corriendo; corriendo = null; if (otraVez) { otraVez = false; pronto(400); } return r;
  }
  function pronto(ms = 1500) { if (!L) return; clearTimeout(tm); tm = setTimeout(() => sync(), ms); }
  async function vincular(texto, bib = true) {
    if (/^\s*\d{6,12}:[A-Za-z0-9_-]{30,}\s*$/.test(texto)) throw Object.assign(new Error('Eso es el token de BotFather, y va en los secretos de GitHub, no aquí. Aquí se pega el código que empieza con COLITA-, que tu bot te da cuando le escribes /vincular.'), { borrar: true });
    const c = leerCodigo(texto); if (!c) throw new Error('Ese código no está completo. Empieza con COLITA-. Cópialo otra vez desde el chat con tu bot, con /vincular.');
    await listo; const antes = L; L = { ...c, dev: (antes && antes.dev) || Math.random().toString(36).slice(2, 10), seq: 0, base: {}, uso: {}, bib }; const ok = await sync(true); if (!ok) { const m = estado; L = antes; est(''); throw new Error(m || 'No pude conectar con el bot'); } await guardar(); return true;
  }
  return { listo, sync, pronto, vincular, get on() { return !!L; }, info: () => ({ on: !!L, last: L && L.last, estado, bib: !!(L && L.bib) }),
    async compartirBiblio(v) { if (!L) return; L.bib = v; if (!v) for (const k in L.base) if (k.startsWith('b:')) { /* se conserva allá hasta que lo borres */ } await guardar(); if (v) sync(true); },
    async soltar() { L = null; await ctx.kvSet('enlace', null); ctx.otros([]); est(''); } };
}
