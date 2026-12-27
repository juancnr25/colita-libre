/* Colita · mismo historial en todos tus equipos (v3.1)
   Cada equipo cifra sus datos con una llave que sale del código de emparejamiento y sube bloques que nadie más puede leer.
   Los demás equipos los bajan, los descifran y los juntan con lo suyo. Si dos equipos cambian lo mismo, se une; no se pierde. */
import { aplanar, cambios, armar, vista } from './sync.js';

/* ---------- utilidades puras ---------- */
const ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';   // sin I, L, O ni U: no se confunden al copiarlos a mano
export function nuevoCodigo() { const b = crypto.getRandomValues(new Uint8Array(24)); let s = ''; for (const x of b) s += ABC[x & 31]; return bonito(s); }
export const bonito = c => (c.match(/.{1,4}/g) || []).join('-');
/* acepta el código suelto, el enlace completo del QR, minúsculas, espacios y las confusiones de siempre (O por 0, I o L por 1) */
export function leerClave(t) {
  t = String(t || ''); const m = /emparejar=([^&\s]+)/i.exec(t); if (m) t = m[1]; else if (/^\s*https?:/i.test(t) || /COLITA-/i.test(t)) return '';
  const s = t.toUpperCase().replace(/[\s\-–—.]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1'); return new RegExp(`^[${ABC}]{24}$`).test(s) ? s : '';
}
/* texto igual para datos iguales, sin importar el orden en que se guardaron */
export function fijo(v) {
  if (v === undefined) return 'null'; if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(fijo).join(',') + ']';
  return '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + fijo(v[k])).join(',') + '}';
}
export function huella(s) {
  let a = 0xdeadbeef, b = 0x41c6ce57, c = 0x9e3779b9; for (let i = 0; i < s.length; i++) { const x = s.charCodeAt(i); a = Math.imul(a ^ x, 2654435761); b = Math.imul(b ^ x, 1597334677); c = Math.imul(c ^ x, 2246822519); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909); c = Math.imul(c ^ (c >>> 15), 2654435761) ^ (a >>> 7);
  return (a >>> 0).toString(36) + (b >>> 0).toString(36) + (c >>> 0).toString(36) + s.length.toString(36);
}
const hv = v => huella(fijo(v));
const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); };
const de64 = s => { const t = atob(s), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; };
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');

/* ---------- cifrado: AES-GCM de 256 bits, con el nombre del bloque amarrado para que nadie lo cambie de sitio ---------- */
export async function llaves(codigo) {
  const te = new TextEncoder(), base = await crypto.subtle.importKey('raw', te.encode(leerClave(codigo)), 'HKDF', false, ['deriveBits']);
  const d = info => crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: te.encode('colita-libre'), info: te.encode(info) }, base, 256);
  const [sp, k, h] = await Promise.all([d('espacio'), d('llave'), d('nombres')]);
  return { espacio: hex(sp), aes: await crypto.subtle.importKey('raw', k, 'AES-GCM', false, ['encrypt', 'decrypt']), mac: await crypto.subtle.importKey('raw', h, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']) };
}
export const idDe = async (L, k) => hex(await crypto.subtle.sign('HMAC', L.mac, new TextEncoder().encode(k))).slice(0, 40);
const flujo = async (u, T, f) => new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(new T(f))).arrayBuffer());
export async function cerrar(L, id, obj, bin, pako) {
  let j = new TextEncoder().encode(JSON.stringify(obj)), fl = 0;
  if (!bin && j.length > 300) { if (typeof CompressionStream !== 'undefined') { j = await flujo(j, CompressionStream, 'gzip'); fl = 1; } else if (pako) { j = (await pako()).gzip(j); fl = 1; } }
  const p = new Uint8Array(4 + j.length + (bin ? bin.length : 0)); new DataView(p.buffer).setUint32(0, j.length); p.set(j, 4); if (bin) p.set(bin, 4 + j.length);
  const iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(id + fl) }, L.aes, p));
  const o = new Uint8Array(13 + c.length); o[0] = fl; o.set(iv, 1); o.set(c, 13); return b64(o);
}
export async function abrir(L, id, s, pako) {
  const o = de64(s), fl = o[0], p = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: o.subarray(1, 13), additionalData: new TextEncoder().encode(id + fl) }, L.aes, o.subarray(13)));
  const n = new DataView(p.buffer).getUint32(0); let j = p.subarray(4, 4 + n); if (fl) j = typeof DecompressionStream !== 'undefined' ? await flujo(j, DecompressionStream, 'gzip') : (await pako()).ungzip(j);
  return { o: JSON.parse(new TextDecoder().decode(j)), bin: p.length > 4 + n ? p.slice(4 + n) : null };
}

/* ---------- juntar cuando dos equipos cambiaron lo mismo ---------- */
const kMsg = m => `${m.ts || 0}|${m.role || ''}|${huella(String(m.content || '') + (m.card ? 'c' + m.card.id : '') + (m.doc ? 'd' + m.doc.id : ''))}`;
/* conversación: la versión más nueva manda y se le agregan los mensajes que el otro equipo escribió después del último en común */
export function unirChat(a, b) {
  const [n, v] = (a.updated || 0) >= (b.updated || 0) ? [a, b] : [b, a], kn = new Set((n.messages || []).map(kMsg)); let i = -1; (v.messages || []).forEach((m, j) => { if (kn.has(kMsg(m))) i = j; });
  const mas = (v.messages || []).slice(i + 1); if (!mas.length) return { ...n, fijo: n.fijo };
  const l = [...(n.messages || []), ...mas].map((m, j) => [m.ts || 0, j, m]).sort((x, y) => x[0] - y[0] || x[1] - y[1]).map(x => x[2]), f = new Map([...(v.files || []), ...(n.files || [])].map(x => [x.ref, x]));
  return { ...n, title: n.title || v.title, messages: l, files: [...f.values()], updated: Math.max(a.updated || 0, b.updated || 0) };
}
/* documento: queda el más reciente y el otro texto se guarda como versión */
export function unirDoc(a, b) {
  const [n, v] = (a.m || 0) >= (b.m || 0) ? [a, b] : [b, a], vs = new Map(); for (const x of [...(v.v || []), ...(n.v || [])]) vs.set(x.t + '|' + huella(x.md || ''), x);
  if (v.md && v.md !== n.md && ![...vs.values()].some(x => x.md === v.md)) vs.set('o', { t: v.m || 0, md: v.md, por: 'otro equipo', nota: 'Lo que tenías en el otro equipo' });
  return { ...n, v: [...vs.values()].sort((x, y) => x.t - y.t).slice(-20) };
}
/* mazo: carta por carta; gana el último repaso. Con «base» se sabe si algo que falta se borró o es nuevo */
export function unirMazo(base, a, b) {
  const B = new Map(((base && base.c) || []).map(c => [c.id, c])), X = new Map(a.c.map(c => [c.id, c])), Y = new Map(b.c.map(c => [c.id, c])), o = [];
  for (const id of new Set([...Y.keys(), ...X.keys()])) { const x = X.get(id), y = Y.get(id), z = B.get(id); if (x && y) o.push((x.u || 0) > (y.u || 0) ? x : y); else if (!z || fijo(z) !== fijo(x || y)) o.push(x || y); }
  return { m: base && fijo(base.m) === fijo(a.m) ? b.m : base && fijo(base.m) === fijo(b.m) ? a.m : { ...a.m, ...b.m }, c: o.sort((p, q) => (p.id < q.id ? -1 : 1)) };
}
/* progreso: cada equipo suma lo suyo sobre lo último que tenían en común. La primera vez queda el mayor: emparejar de nuevo no infla la cuenta */
export function unirProgreso(base, a, b) {
  const D = (base && base.dias) || {}, dias = {};
  for (const k of new Set([...Object.keys(a.dias || {}), ...Object.keys(b.dias || {})])) {
    const x = (a.dias || {})[k] || {}, y = (b.dias || {})[k] || {}, z = D[k] || {}; if (fijo(x) === fijo(y)) { dias[k] = x; continue; } const d = dias[k] = {};
    for (const q of new Set([...Object.keys(x), ...Object.keys(y)])) d[q] = typeof x[q] === 'number' || typeof y[q] === 'number' ? (base ? Math.max(0, (y[q] || 0) + (x[q] || 0) - (z[q] || 0)) : Math.max(x[q] || 0, y[q] || 0)) : y[q] === undefined ? x[q] : y[q];
  }
  const ex = new Map([...(a.ex || []), ...(b.ex || [])].map(e => [e.t, e])); return { ...a, ...b, dias, ex: [...ex.values()].sort((p, q) => p.t - q.t).slice(-60) };
}
/* memoria, perfil y recordatorios: dato por dato, gana el cambio más reciente */
export function unirMem(a, b) { const o = { ...b }; for (const k in a) if (!o[k] || a[k][1] > o[k][1]) o[k] = a[k]; return o; }
export const unirReunion = (a, b) => ({ ...a, ...b, txt: b.txt || a.txt, doc: b.doc || a.doc, acuerdos: b.acuerdos || a.acuerdos });

/* fotos dentro de los mensajes: viajan una sola vez, aparte de la conversación */
const NB = 'nube:';
export function sacarFotos(c) {
  const fotos = {}; if (!(c.messages || []).some(m => m.img && m.img.length)) return { c, fotos };
  return { c: { ...c, messages: c.messages.map(m => !m.img || !m.img.length ? m : { ...m, img: m.img.map(u => { if (typeof u !== 'string' || u.length < 2000) return u; const h = huella(u); fotos[h] = u; return NB + h; }) }) }, fotos };
}
export const ponerFotos = (c, busca) => ({ ...c, messages: (c.messages || []).map(m => !m.img || !m.img.length ? m : { ...m, img: m.img.map(u => typeof u === 'string' && u.startsWith(NB) ? busca(u.slice(NB.length)) || u : u) }) });   // si la foto no está, queda su referencia: así no se borra en el equipo que sí la tiene

const TIPOS = { chat: 'conversaciones', doc: 'documentos', mazo: 'tarjetas', min: 'reuniones', bib: 'normas', pdf: 'PDF' };
const MAXPDF = 3e6, NPDF = 25, TANDA = 8e5, TOPE = 6.8e6;
const PESO = k => k.startsWith('pdf:') ? 3 : k.startsWith('img:') ? 2 : k.startsWith('bib:') ? 1 : 0;

/* ---------- motor ---------- */
export function make(ctx) {
  let N = null, K = null, tm = 0, corre = null, otra = false, est = '', aplicando = 0, avance = '';
  const suc = { todo: true, chat: new Set(), doc: new Set(), g: new Set() };   // lo que cambió aquí desde la última vez
  const guardar = () => ctx.kvSet('nube', N), listo = ctx.kvGet('nube').then(async v => { N = v || null; if (N) { K = await llaves(N.codigo); cupos(); } });
  function cupos() { ctx.otros(Object.entries((N && N.cupos) || {}).filter(([d, u]) => d !== N.dev && u).map(x => x[1])); }
  const pinta = (t, av = '') => { est = t; avance = av; if (ctx.onEstado) ctx.onEstado(); }, pako = () => ctx.loadJS('./vendor/pako.min.js').then(() => window.pako);

  async function rpc(f, b, ms = 120000) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
    try {
      const r = await fetch(ctx.url + '/rest/v1/rpc/' + f, { method: 'POST', headers: { 'content-type': 'application/json', apikey: ctx.key }, body: JSON.stringify(b), signal: c.signal });
      if (!r.ok) throw new Error('el servidor respondió ' + r.status); return await r.json();
    } finally { clearTimeout(t); }
  }
  const malo = r => { if (r.ok) return r; const e = new Error({ 'no-existe': 'Ese código no existe o ya lo cambiaste. Mira el código vigente en tu otro equipo.', lleno: 'Se llenó el espacio de la nube.' }[r.err] || 'La nube no aceptó los datos (' + r.err + ')'); e.fuera = r.err === 'no-existe'; throw e; };

  /* ---- leer lo de aquí: { v: valor, bin?, saltar? } o null si no existe ---- */
  const S = () => ctx.S();
  const conf = () => ({ pdf: !!N.pdf, keys: !!N.keys });
  async function mem(primera) {
    const reg = (await ctx.kvGet('nube:reg')) || { map: {} }, e = await ctx.estado(), cur = aplanar({ ...e, lib: [] }, Object.keys(e.M)), base = {}; for (const k in reg.map) if (reg.map[k][0] !== null) base[k] = reg.map[k][0];
    const ch = cambios(base, cur, primera ? 1 : Date.now());
    for (const k in ch) { const m = /^m:(m_[^:]+):/.exec(k); if (ch[k][0] === null && m && !e.M[m[1]] && !N.v['modo:' + m[1]]) delete ch[k]; }   // la memoria de un modo que aún no llega a este equipo no cuenta como borrada
    if (Object.keys(ch).length) { Object.assign(reg.map, ch); const ya = Date.now(); for (const k in reg.map) if (reg.map[k][0] === null && ya - reg.map[k][1] > 120 * 864e5 && reg.map[k][1] > 1) delete reg.map[k]; await ctx.kvSet('nube:reg', reg); }
    return reg.map;
  }
  const limpiaChat = c => { const { c: x, fotos } = sacarFotos(c); return { v: JSON.parse(JSON.stringify(x, (k, v) => (k === '_el' ? undefined : v))), fotos }; };
  async function valor(k, mio) {
    const i = k.indexOf(':'), t = i < 0 ? k : k.slice(0, i), id = i < 0 ? '' : k.slice(i + 1);
    if (t === 'chat') { const c = mio || ctx.chatVivo(id) || await ctx.DB.chat(id); if (!c || !(c.messages || []).length) return null; const x = limpiaChat(c); return c.messages.some(m => m.queued) ? { saltar: 1, v: x.v } : x; }
    if (t === 'doc') { const d = mio || await ctx.doc(id); return d ? { v: d } : null; }
    if (t === 'mazo') { const m = (await ctx.mazos()).find(x => x.m.id === id); return m ? { v: m } : null; }
    if (t === 'min') { const m = mio || (await ctx.minutas()).find(x => x.id === id); if (!m) return null; if (m.estado === 'grabando') return { saltar: 1 }; const { sinAudio, ...v } = m; return { v: JSON.parse(JSON.stringify(v)) }; }
    if (t === 'progreso') { const p = await ctx.DB.get('progreso'); return p ? { v: p } : null; }
    if (t === 'modo') { const m = (S().modos || []).find(x => x.id === id); return m ? { v: m } : null; }
    if (t === 'aj') { const s = S(); return s.instr || s.vocab || s.memb || N.v.aj ? { v: { instr: s.instr || '', vocab: s.vocab || '', memb: s.memb || null } } : null; }
    if (t === 'conf') return { v: conf() };
    if (t === 'keys') { const o = {}; if (N.keys) for (const [p, x] of Object.entries(S().keys || {})) if (x) o[p] = x; return N.keys && Object.keys(o).length ? { v: o } : null; }
    if (t === 'mem') return { v: await mem() };
    if (t === 'bib') { const b = await ctx.biblio(), d = (await b.lista()).find(x => x.id === id); if (!d) return null; if (!(await b.tiene(id))) return { saltar: 1 }; return { v: { d, s: await b.texto(id) } }; }
    if (t === 'pdf') { const f = await ctx.pdf(id); if (!f) return null; if (!N.pdf || f.size > MAXPDF) return { saltar: 1 }; const { bytes, ...m } = f; return { v: m, bin: bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes) }; }
    return null;
  }
  const hash = x => hv(x.v);

  /* ---- escribir aquí lo que llegó ---- */
  async function poner(k, v, bin, visto) {
    const i = k.indexOf(':'), t = i < 0 ? k : k.slice(0, i), id = i < 0 ? '' : k.slice(i + 1); aplicando++; tocado.add(t);
    try {
      if (t === 'chat') {
        if (!v) { await ctx.DB.delChat(id); tocado.add('chat:' + id); return; }
        const loc = await ctx.DB.chat(id), mapa = new Map(); if (loc) for (const [h, u] of Object.entries(sacarFotos(loc).fotos)) mapa.set(h, u);
        for (const h of refs(v) || []) if (!mapa.has(h)) { let f = await ctx.kvGet('nubef:' + h); if (!f) for (const q in N.v) if (q.startsWith('chat:') && (N.v[q][3] || []).includes(h)) { const c = await ctx.DB.chat(q.slice(5)); f = c && sacarFotos(c).fotos[h]; if (f) break; } if (f) mapa.set(h, f); }
        await ctx.DB.saveChat(ctx.vivir(id, ponerFotos(v, h => mapa.get(h)), m => !visto || visto.has(kMsg(m)))); for (const h of mapa.keys()) await ctx.DB.del('nubef:' + h); tocado.add('chat:' + id);
      } else if (t === 'img') {   // la foto se pone en las conversaciones que la esperan; si aún no llegan, se guarda aparte
        if (!v) return; let puesta = false; for (const q in N.v) if (q.startsWith('chat:') && (N.v[q][3] || []).includes(id)) { const i2 = q.slice(5), c = ctx.chatVivo(i2) || await ctx.DB.chat(i2); if (c && refs(c)) { await ctx.DB.saveChat(ctx.vivir(i2, ponerFotos(c, h => h === id ? v : null), () => true)); tocado.add(q); puesta = true; } }
        if (!puesta) await ctx.kvSet('nubef:' + id, v);
      }
      else if (t === 'doc') { await ctx.ponerDoc(id, v); }
      else if (t === 'mazo') await ctx.ponerMazo(id, v);
      else if (t === 'min') await ctx.ponerMinuta(id, v);
      else if (t === 'progreso') { if (v) await ctx.DB.set('progreso', v); }
      else if (t === 'modo') { const s = S(), l = (s.modos || []).filter(m => m.id !== id); s.modos = v ? [...l, v] : l; await ctx.ajustes(); }
      else if (t === 'aj') { if (v) { const s = S(); s.instr = v.instr; s.vocab = v.vocab; if (v.memb) s.memb = v.memb; else delete s.memb; await ctx.ajustes(); } }
      else if (t === 'conf') { if (v) { N.pdf = !!v.pdf; N.keys = !!v.keys; if (N.pdf) suc.g.add('pdf'); } }
      else if (t === 'keys') { if (v) { const s = S(); for (const p of new Set([...Object.keys(s.keys), ...Object.keys(v)])) s.keys[p] = v[p] || ''; await ctx.ajustes(true); } }
      else if (t === 'mem') { await ctx.kvSet('nube:reg', { map: v }); const reg = { map: {} }; for (const q in v) reg.map[q] = { v: v[q][0], t: v[q][1] }; await ctx.aplicarMem(vista(reg, true)); }
      else if (t === 'bib') { const b = await ctx.biblio(); if (v) { for (const d of (await b.lista()).filter(d => d.id !== id && d.hash && d.hash === v.d.hash)) await b.sacar(d.id); await b.poner(v.d, v.s); N.bibc = { ...(N.bibc || {}), [id]: v.d.corto }; } else await b.sacar(id); }   // la misma norma cargada en dos equipos queda una vez
      else if (t === 'pdf') { if (v) await ctx.ponerPdf({ ...v, bytes: bin }); else await ctx.borrarPdf(id); }
      else if (t === 'cupo') { N.cupos = { ...(N.cupos || {}), [id]: v }; cupos(); }
      else if (t === 'eq') { N.equipos = { ...(N.equipos || {}) }; if (v) N.equipos[id] = v; else delete N.equipos[id]; }
    } finally { aplicando--; }
  }
  const BASE = k => k === 'progreso' || k.startsWith('mazo:');   // para estos se guarda la última versión común: con ella se suma o se une bien
  async function fusion(k, a, b) {
    const t = k.split(':')[0]; if (t === 'chat') return unirChat(a, b); if (t === 'doc') return unirDoc(a, b); if (t === 'mazo') return unirMazo(await ctx.kvGet('nubeb:' + k), a, b);
    if (t === 'progreso') return unirProgreso(await ctx.kvGet('nubeb:' + k), a, b); if (t === 'mem') return unirMem(a, b); if (t === 'min') return unirReunion(a, b); if (t === 'keys') return N.v[k] ? { ...b, ...a } : { ...a, ...b }; if (t === 'aj') return { instr: a.instr || b.instr, vocab: a.vocab || b.vocab, memb: a.memb || b.memb }; return N.v[k] ? a : b;
  }

  /* ---- bajar ---- */
  let tocado = new Set();
  async function bajar() {
    let mas = true;
    while (mas) {
      const r = malo(await rpc('colita_pull', { p_space: K.espacio, p_since: N.seq })); N.bytes = r.bytes;
      const rev = new Map(Object.entries(N.v).map(([k, x]) => [x[2], k])); let n = 0;
      for (const f of r.rows) {
        n++; if (r.rows.length > 12 && n % 5 === 1) pinta('Bajando…', `${n} de ${r.rows.length}${r.more ? ' y más' : ''}`);
        let k = rev.get(f.id), o = null, bin = null; if (k && N.v[k][0] >= f.ver) continue;
        if (f.del) { if (!k) continue; } else { try { ({ o, bin } = await abrir(K, f.id, f.data, pako)); } catch (e) { continue; } k = o.k; }
        const t = k.split(':')[0], solo = t === 'eq' || t === 'cupo' || t === 'img', b = N.v[k];
        if (t === 'pdf' && o && o.v.fuera) { N.v[k] = [f.ver, '', f.id]; continue; }   // salió de la nube; el archivo se queda donde está
        if (solo) { await poner(k, f.del ? null : o.v); N.v[k] = [f.ver, f.del ? '' : hv(o.v), f.id]; continue; }
        const cur = await valor(k), hc = cur && !cur.saltar ? hash(cur) : '', dif = cur && cur.saltar ? !!b : b ? hc !== b[1] : !!cur;
        if (f.del) { if (cur && dif) suc.g.add(k); else if (cur) await poner(k, null); if (BASE(k)) await ctx.DB.del('nubeb:' + k); N.v[k] = [f.ver, '', f.id]; continue; }   // si aquí lo seguiste cambiando, se queda y vuelve a subir
        const hr = hv(o.v), visto = cur && t === 'chat' ? new Set(((ctx.chatVivo(k.slice(5)) || cur.v).messages || []).map(kMsg)) : null;
        if (cur && hc === hr) { if (t === 'chat') for (const h of refs(o.v) || []) await ctx.DB.del('nubef:' + h); } else if (!cur || !dif || (cur.saltar && !cur.v)) await poner(k, o.v, bin, visto); else { const u = await fusion(k, cur.v, o.v); if (hv(u) !== hc) await poner(k, u, bin, visto); suc.g.add(k); }
        if (BASE(k)) await ctx.kvSet('nubeb:' + k, o.v); N.v[k] = [f.ver, hr, f.id, t === 'chat' ? refs(o.v) : undefined]; if (t === 'chat') N.de = { ...(N.de || {}), [k.slice(5)]: o.d }; if (t === 'conf' || t === 'keys') ctx.onEstado && ctx.onEstado();
      }
      N.seq = Math.max(N.seq, r.upto); mas = r.more; await guardar();
    }
  }
  const refs = c => { const l = []; for (const m of c.messages || []) for (const u of m.img || []) if (typeof u === 'string' && u.startsWith(NB)) l.push(u.slice(5)); return l.length ? l : undefined; };

  /* ---- qué hay que subir: [k, valor|null] ---- */
  async function pendientes() {
    const P = new Map(), vis = new Set(), todo = suc.todo, g = new Set(suc.g), cs = [...suc.chat], ds = [...suc.doc]; suc.todo = false; suc.g.clear(); suc.chat.clear(); suc.doc.clear();
    const G = t => todo || g.has(t); const ve = async (k, x) => { vis.add(k); if (!x || x.saltar) return; if (x.fotos) for (const [f, u] of Object.entries(x.fotos)) if (!N.v['img:' + f] || !N.v['img:' + f][1]) P.set('img:' + f, { v: u, h: 'f' }); const h = hash(x), b = N.v[k]; if (!b || b[1] !== h) P.set(k, { ...x, h }); };
    /* algo que estaba y ya no aparece se borró aquí. Antes de borrarlo en los demás se confirma buscándolo por su nombre */
    const faltan = async pre => { for (const k in N.v) if (k.startsWith(pre) && N.v[k][1] && !vis.has(k) && !await valor(k)) P.set(k, null); };
    const ids = todo ? await ctx.ids() : [];
    if (todo && !ids.length && Object.keys(N.v).filter(k => k.startsWith('chat:') && N.v[k][1]).length > 2) { N.v = {}; N.seq = 0; suc.todo = true; await guardar(); return P; }   // se vació todo de golpe: el sistema limpió el equipo, no fuiste tú. Se vuelve a bajar
    if (todo) { for (const id of ids) await ve('chat:' + id, await valor('chat:' + id)); await faltan('chat:'); } else for (const id of cs) { const x = await valor('chat:' + id); if (x) await ve('chat:' + id, x); else if (N.v['chat:' + id] && N.v['chat:' + id][1]) P.set('chat:' + id, null); }
    if (todo) { for (const d of await ctx.docs()) await ve('doc:' + d.id, { v: d }); await faltan('doc:'); } else for (const id of ds) { const x = await valor('doc:' + id); if (x) await ve('doc:' + id, x); else if (N.v['doc:' + id] && N.v['doc:' + id][1]) P.set('doc:' + id, null); }
    if (G('tarjetas')) { for (const m of await ctx.mazos()) await ve('mazo:' + m.m.id, { v: m }); await faltan('mazo:'); }
    if (G('minutas')) { for (const m of await ctx.minutas()) await ve('min:' + m.id, await valor('min:' + m.id, m)); await faltan('min:'); }
    if (G('ajustes')) { for (const m of S().modos || []) await ve('modo:' + m.id, { v: m }); await faltan('modo:'); for (const k of ['aj', 'conf', 'keys']) { const x = await valor(k); if (x) await ve(k, x); else if (k === 'keys' && N.v.keys && N.v.keys[1]) P.set(k, null); } }
    if (G('progreso')) await ve('progreso', await valor('progreso')); if (G('mem')) await ve('mem', await valor('mem'));
    if (G('bib')) { const b = await ctx.biblio(); for (const d of await b.lista()) { const k = 'bib:' + d.id; vis.add(k); if (!N.v[k] || !N.v[k][1] || (N.bibc || {})[d.id] !== d.corto) await ve(k, await valor(k)); } await faltan('bib:'); }
    if (G('pdf')) {   // viajan los más recientes; los que salen de la lista se quitan de la nube y se quedan en los equipos
      const arriba = Object.keys(N.v).filter(k => k.startsWith('pdf:') && N.v[k][1]), l = N.pdf || arriba.length ? await ctx.pdfs() : []; l.forEach(f => vis.add('pdf:' + f.id));
      const van = N.pdf ? l.filter(f => f.size <= MAXPDF).slice(0, NPDF) : [], ids = new Set(van.map(f => 'pdf:' + f.id)); for (const f of van) { const b = N.v['pdf:' + f.id]; if (!b || b[1] !== hv(f)) await ve('pdf:' + f.id, await valor('pdf:' + f.id)); }
      for (const k of arriba) if (!ids.has(k) && (vis.has(k) || !N.pdf)) P.set(k, { v: { fuera: 1 }, h: '' }); if (N.pdf) await faltan('pdf:');
    }
    for (const k of g) if (/^(chat|doc|mazo|min|modo|bib|pdf):|^(aj|keys|progreso|mem)$/.test(k) && !P.has(k)) { const x = await valor(k); if (x) await ve(k, x); }
    for (const [k, x] of [...P]) if (!x && k.startsWith('chat:') && N.v[k][3]) { const uso = new Set(); for (const q in N.v) if (q !== k && q.startsWith('chat:') && N.v[q][1]) (N.v[q][3] || []).forEach(h => uso.add(h)); for (const h of N.v[k][3]) if (!uso.has(h) && N.v['img:' + h]) P.set('img:' + h, null); }
    return P;
  }
  async function subir(P, latido) {
    const ahora = Date.now(); let hubo = false;
    if ((P.size || latido) && latido !== 'adios') {   // de paso avisa qué equipo es, cuándo se vio y cuánto cupo usó
      const yo = { n: N.nombre, p: ctx.plataforma, v: ctx.version, t: Math.floor(ahora / 6e5) * 6e5 }; if (!N.v['eq:' + N.dev] || N.v['eq:' + N.dev][1] !== hv(yo)) { P.set('eq:' + N.dev, { v: yo, h: hv(yo) }); N.equipos = { ...(N.equipos || {}), [N.dev]: yo }; }
      const u = ctx.uso(); if (u) { const h = hv(u); if (!N.v['cupo:' + N.dev] || N.v['cupo:' + N.dev][1] !== h) P.set('cupo:' + N.dev, { v: JSON.parse(JSON.stringify(u)), h }); }
    }
    const l = [...P].sort((a, b) => PESO(a[0]) - PESO(b[0]));   // primero el texto: con poca señal lo escrito llega antes que las fotos y los PDF
    let filas = [], peso = 0, hechas = 0; const mapa = new Map();
    const manda = async () => {
      if (!filas.length) return; if (l.length > 12) pinta('Subiendo…', `${hechas} de ${l.length}`); const r = malo(await rpc('colita_put', { p_space: K.espacio, p_rows: filas }, 180000)); N.bytes = r.bytes; const bien = r.res.filter(x => x.ok);
      for (const x of r.res) { const [k, v] = mapa.get(x.id); if (x.ok) { N.v[k] = [x.ver, v ? v.h : '', x.id, v && k.startsWith('chat:') ? refs(v.v) : undefined]; if (k.startsWith('chat:') && N.de) delete N.de[k.slice(5)]; if (BASE(k)) { if (v) await ctx.kvSet('nubeb:' + k, v.v); else await ctx.DB.del('nubeb:' + k); } if (k.startsWith('bib:') && v) N.bibc = { ...(N.bibc || {}), [k.slice(4)]: v.v.d.corto }; } else if (x.err === 'conflicto') { hubo = true; suc.g.add(k); } else if (x.err === 'lleno') N.lleno = Date.now(); }
      if (r.antes === N.seq && bien.length === r.res.length) N.seq = r.ver;   // nadie más escribió: no hace falta volver a bajar lo propio
      await guardar(); filas = []; peso = 0;
    };
    for (const [k, v] of l) {
      const id = (N.v[k] && N.v[k][2]) || await idDe(K, k), data = v ? await cerrar(K, id, { k, v: v.v, t: ahora, d: N.dev }, v.bin, pako) : null; hechas++;
      if (data && data.length > TOPE) { N.grandes = { ...(N.grandes || {}), [k]: 1 }; N.v[k] = [(N.v[k] || [0])[0], (N.v[k] || [0, ''])[1], id]; continue; }
      if (peso && peso + (data ? data.length : 0) > TANDA) await manda(); mapa.set(id, [k, v]); filas.push({ id, base: (N.v[k] || [0])[0], data, del: !v }); peso += (data ? data.length : 0) + 200; if (filas.length >= 150) await manda();
    }
    await manda(); return hubo;
  }

  async function una(tirar) {
    tocado = new Set(); let falta = tirar;
    if (!tirar) { const P = await pendientes(); if (!P.size) return; falta = await subir(P); }      // un cambio de aquí: sube de frente
    for (let i = 0; i < 6 && falta; i++) { await bajar(); falta = await subir(await pendientes(), !i); }   // si alguien cambió lo mismo, baja, une y vuelve a subir
    N.last = Date.now(); N.fuera = 0; await guardar(); if (tocado.size) await ctx.refrescar(tocado);
  }
  async function sync(manual, tirar = true) {
    await listo; if (!N) return false; if (!corre) { const g = await ctx.kvGet('nube'); if (!g) { N = K = null; pinta(''); return false; } if (g.codigo !== N.codigo) { N = { ...g, v: {}, seq: 0 }; K = await llaves(N.codigo); suc.todo = true; } }   // otra pestaña pudo soltar o cambiar el código
    if (!ctx.online()) { if (manual) ctx.toast('Sin internet por ahora. Se sincroniza apenas vuelva.', 3000); return false; } if (N.fuera && !manual) return false;
    if (corre) { otra = Math.max(otra || 0, tirar ? 2 : 1); return corre; } if (ctx.ocupado()) { if (manual) ctx.toast('Termino esto y sincronizo', 2500); pronto(6000); return false; }
    corre = (async () => { try { if (manual) pinta('Sincronizando…'); await una(tirar); pinta(''); return true; } catch (e) { suc.todo = true; if (e.fuera) { N.fuera = 1; await guardar(); } pinta(e.fuera ? e.message : 'No pude sincronizar: ' + (e.name === 'AbortError' ? 'la conexión está muy lenta' : /fetch|network|load failed/i.test(e.message) ? 'no hay conexión con la nube' : e.message || e)); return false; } })();
    const r = await corre; corre = null; if (otra) { const q = otra; otra = false; pronto(300, q === 2); } return r;
  }
  function pronto(ms = 2500, tirar = false) { if (!N || aplicando) return; clearTimeout(tm); tm = setTimeout(() => sync(false, tirar), ms); }
  function sucio(t, id) { if (id) suc[t].add(id); else suc.g.add(t); if (N && !aplicando) pronto(); }

  /* ---- emparejar ---- */
  const nuevoN = (codigo, o) => ({ codigo, dev: (N && N.dev) || Math.random().toString(36).slice(2, 10), nombre: o.nombre || ctx.nombre(), seq: 0, v: {}, pdf: !!o.pdf, keys: !!o.keys, equipos: {} });
  async function limpiar() { for (const k of await ctx.DB.claves('nube:')) await ctx.DB.del(k); for (const p of ['nubeb:', 'nubef:']) for (const k of await ctx.DB.claves(p)) await ctx.DB.del(k); }
  async function crear(o = {}) { await listo; const c = nuevoCodigo(), k = await llaves(c); malo(await rpc('colita_open', { p_space: k.espacio, p_create: true })); await limpiar(); N = nuevoN(c, o); K = k; suc.todo = true; await guardar(); sync(true); return c; }
  async function unir(texto, o = {}) {
    await listo; const c = leerClave(texto); if (!c) throw new Error(/COLITA-/i.test(texto) ? 'Ese código es de Telegram. Aquí va el que sale en tu otro equipo, en Ajustes > Mis equipos.' : 'Ese código no está completo: son 24 letras y números.');
    if (N && leerClave(N.codigo) === c) throw new Error('Ese es el código de este mismo equipo. Escríbelo en el otro.'); if (ctx.ocupado()) throw new Error('Espera a que termine lo que está en marcha'); if (corre) await corre;
    const k = await llaves(c); malo(await rpc('colita_open', { p_space: k.espacio, p_create: false })); await limpiar(); const antes = N; N = nuevoN(bonito(c), o); K = k; suc.todo = true;
    await guardar(); await mem(true);   // lo que ya sabía este equipo cuenta como antiguo: el nombre y el perfil de los demás mandan
    if (!await sync(true)) { const m = est; if (N.fuera || !N.last) { N = antes; await limpiar(); if (antes) { K = await llaves(antes.codigo); N.seq = 0; N.v = {}; } await ctx.kvSet('nube', N); } pinta(''); throw new Error(m || 'No pude conectar con la nube'); } return true;
  }
  /* código nuevo: sube todo a un espacio nuevo y borra el anterior. Los otros equipos quedan fuera hasta que pongan el código nuevo */
  async function cambiar() { if (!await sync(true)) throw new Error(est || 'Primero necesito sincronizar'); const viejo = K.espacio, o = { nombre: N.nombre, pdf: N.pdf, keys: N.keys }; const c = nuevoCodigo(), k = await llaves(c); malo(await rpc('colita_open', { p_space: k.espacio, p_create: true })); const reg = await ctx.kvGet('nube:reg'); await limpiar(); if (reg) await ctx.kvSet('nube:reg', reg); N = nuevoN(c, o); K = k; suc.todo = true; await guardar(); if (!await sync(true)) throw new Error(est); await rpc('colita_wipe', { p_space: viejo }); return c; }
  async function soltar(borrar) { await listo; if (!N) return; clearTimeout(tm); if (corre) await corre; try { if (borrar) await rpc('colita_wipe', { p_space: K.espacio }); else if (ctx.online() && !N.fuera && N.v['eq:' + N.dev]) await subir(new Map([['eq:' + N.dev, null], ['cupo:' + N.dev, null]].filter(([k]) => N.v[k] && N.v[k][1])), 'adios'); } catch (e) { if (borrar) throw e; } N = K = null; await limpiar(); await ctx.kvSet('nube', null); ctx.otros([]); pinta(''); }
  async function opcion(q, v) { if (!N) return; N[q] = v; await guardar(); suc.g.add('ajustes'); if (q === 'pdf') suc.g.add('pdf'); pronto(200); }
  async function renombrar(n) { if (!N || !n.trim()) return; N.nombre = n.trim().slice(0, 30); await guardar(); pronto(200, true); }

  return {
    listo, leerClave, sync, pronto, sucio, crear, unir, cambiar, soltar, opcion, renombrar, get on() { return !!N; }, get codigo() { return N ? N.codigo : ''; },
    deOtro: id => { const d = N && N.de && N.de[id]; return d && d !== N.dev ? ((N.equipos || {})[d] || {}).n || 'tu otro equipo' : ''; },
    info: () => !N ? { on: false } : { on: true, est, avance, fuera: !!N.fuera, last: N.last || 0, pdf: !!N.pdf, keys: !!N.keys, nombre: N.nombre, dev: N.dev, bytes: N.bytes || 0, lleno: !!N.lleno, grandes: Object.keys(N.grandes || {}).length,
      equipos: Object.entries({ ...(N.equipos || {}), [N.dev]: { ...((N.equipos || {})[N.dev] || {}), n: N.nombre, p: ctx.plataforma } }).map(([id, e]) => ({ id, ...e, yo: id === N.dev })).sort((a, b) => b.yo - a.yo || (b.t || 0) - (a.t || 0)),
      cuenta: Object.entries(TIPOS).map(([t, n]) => [n, Object.keys(N.v).filter(k => k.startsWith(t + ':') && N.v[k][1]).length]).filter(x => x[1]) }
  };
}
