/* Colita · memoria compartida (v2.8): la app, tus otros teléfonos y el bot de Telegram guardan lo mismo.
   Cada dato viaja por separado con su hora; si dos aparatos cambian lo mismo, gana el cambio más reciente. */

const LISTAS = { logros: 14, dificultades: 10, objetivos: 6, pendientes: 6 };
const MODOS = ['libre', 'sst', 'ingles', 'ciencia'];
export const memVacia = () => ({ nivel: '', tema: '', logros: [], dificultades: [], objetivos: [], pendientes: [] });
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* estado de la app → mapa plano { clave: valor } */
export function aplanar({ P = {}, M = {}, rem = [], lib = [] }, modos = MODOS) {
  const o = {};
  if (P.name) o['p:name'] = P.name; if (P.about) o['p:about'] = P.about;
  for (const f of P.facts || []) o['f:' + f] = 1;
  for (const k of modos) { const m = M[k]; if (!m) continue; if (m.nivel) o[`m:${k}:nivel`] = m.nivel; if (m.tema) o[`m:${k}:tema`] = m.tema; for (const l of Object.keys(LISTAS)) for (const x of m[l] || []) o[`m:${k}:${l}:${x}`] = 1; }
  for (const r of rem) o['r:' + r.id] = { text: r.text, at: r.at, done: !!r.done, made: r.made || 0 };
  for (const d of lib) o['b:' + d.id] = { nombre: d.nombre, corto: d.corto, n: d.n, pag: d.pag || 0, arts: d.arts || 0, hash: d.hash || '', t: d.t || 0 };
  return o;
}
/* qué cambió desde lo último sincronizado → { clave: [valor|null, hora] } */
export function cambios(base, cur, now = Date.now()) {
  const c = {}; for (const k in cur) if (!(k in base) || !igual(base[k], cur[k])) c[k] = [cur[k], now]; for (const k in base) if (!(k in cur)) c[k] = [null, now]; return c;
}
/* mapa plano → estado. ord: horas por clave para ordenar las listas (opcional). libre: acepta también los modos propios */
export function armar(o, ord = {}, libre = false) {
  const P = { name: o['p:name'] || '', about: o['p:about'] || '', facts: [] }, M = {}; for (const k of MODOS) M[k] = memVacia(); const rem = [], lib = [];
  for (const k of Object.keys(o).sort((a, b) => (ord[a] || 0) - (ord[b] || 0))) {
    const v = o[k]; if (v == null) continue;
    if (k.startsWith('f:')) P.facts.push(k.slice(2)); else if (k.startsWith('r:')) rem.push({ id: k.slice(2), ...v }); else if (k.startsWith('b:')) lib.push({ id: k.slice(2), ...v });
    else if (k.startsWith('m:')) { const [, md, l] = k.split(':'); if (!M[md]) { if (!libre) continue; M[md] = memVacia(); } if (l in LISTAS) M[md][l].push(k.slice(`m:${md}:${l}:`.length)); else if (l === 'nivel' || l === 'tema') M[md][l] = v; }
  }
  P.facts = P.facts.slice(-20); for (const k in M) for (const l in LISTAS) M[k][l] = M[k][l].slice(-LISTAS[l]);
  return { P, M, rem, lib };
}

/* ---------- lado del bot: reg = { seq, map: { clave: { v, t, n } } } ---------- */
export const regVacio = () => ({ seq: 0, map: {} });
export function recibir(reg, ch, now = Date.now()) {
  let n = 0; for (const k in ch || {}) {
    if (k.length > 400 || !/^[pfmrbc]:/.test(k) || !Array.isArray(ch[k])) continue;
    const [v, t0] = ch[k]; const t = Math.min(+t0 || 0, now + 60e3); const a = reg.map[k];
    if (a && (a.t > t || igual(a.v, v))) continue; if (!a && v === null) continue;
    reg.map[k] = { v, t, n: ++reg.seq }; n++;
  } return n;
}
export const desde = (reg, seq = 0) => { const o = {}; for (const k in reg.map) if (reg.map[k].n > seq) o[k] = [reg.map[k].v, reg.map[k].t]; return o; };
export const vista = (reg, libre) => { const o = {}, ord = {}; for (const k in reg.map) if (reg.map[k].v !== null) { o[k] = reg.map[k].v; ord[k] = reg.map[k].t; } return armar(o, ord, libre); };
export function limpiar(reg, now = Date.now()) { for (const k in reg.map) { const e = reg.map[k]; if ((e.v === null && now - e.t > 90 * 864e5) || (k.startsWith('r:') && e.v && e.v.done && now - e.v.at > 30 * 864e5)) delete reg.map[k]; } }

/* ---------- etiqueta <memoria> que escribe la IA al final de su respuesta ---------- */
export function aplicarMemoria(raw, P, m) {
  const mm = /<memoria>([\s\S]*?)<\/memoria>/i.exec(raw || ''); if (!mm) return { cambio: false, celebra: false };
  let j; try { j = JSON.parse(mm[1].trim()); } catch (e) { return { cambio: false, celebra: false }; }
  let celebra = false;
  const add = (arr, v, cap) => { v = String(v).trim().slice(0, 140); if (v && !arr.includes(v)) { arr.push(v); while (arr.length > cap) arr.shift(); } };
  const quita = (arr, s) => { s = String(s).toLowerCase(); return arr.filter(d => !d.toLowerCase().includes(s) && !s.includes(d.toLowerCase())); };
  if (j.tema) m.tema = String(j.tema).slice(0, 80); if (j.nivel) m.nivel = String(j.nivel).slice(0, 40);
  if (j.logro) { add(m.logros, j.logro, LISTAS.logros); celebra = true; } if (j.dificultad) add(m.dificultades, j.dificultad, LISTAS.dificultades);
  if (j.supero) { m.dificultades = quita(m.dificultades, j.supero); celebra = true; }
  if (j.objetivo) add(m.objetivos, j.objetivo, LISTAS.objetivos); if (j.pendiente) add(m.pendientes, j.pendiente, LISTAS.pendientes);
  if (j.listo) { m.pendientes = quita(m.pendientes, j.listo); celebra = true; }
  if (j.perfil) { P.facts = P.facts || []; add(P.facts, j.perfil, 20); }
  return { cambio: true, celebra };
}

/* ---------- código para vincular ---------- */
export const hacerCodigo = o => 'COLITA-' + btoa(JSON.stringify([o.u, o.c, o.t])).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export function leerCodigo(s) {
  s = String(s || '');   // primero tal cual (pudiste copiar el mensaje entero); si no, sin espacios (el código se partió en dos renglones)
  for (const t of [s, s.replace(/\s+/g, '')]) {
    const m = /COLITA-([A-Za-z0-9_-]{20,})/.exec(t); if (!m) continue;
    try { const [u, c, k] = JSON.parse(atob(m[1].replace(/-/g, '+').replace(/_/g, '/'))); if (/^https?:\/\//.test(u) && c && k) return { u: u.replace(/\/+$/, ''), c: String(c), t: k }; } catch (e) { /* prueba la otra forma */ }
  }
  return null;
}
