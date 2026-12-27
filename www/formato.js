/* Colita · texto enriquecido (v3.0)
   Un solo lector de Markdown para el chat, los documentos, el Word y el PDF: primero arma bloques y después cada
   salida los dibuja a su manera. No usa expresiones "lookbehind" porque Safari las acepta recién desde iOS 16.4. */
import { grafico } from './graficos.js?v=301';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = n => `<svg class="i ch" aria-hidden="true"><use href="#i-${n}"/></svg>`;

/* ---------- dentro de una línea ---------- */
const ESPACIO = /\s/, PALABRA = /[\p{L}\p{N}]/u;
/* devuelve nodos: {x:texto} {b:[…]} {i:[…]} {s:[…]} {c:código} {a:[…],h:enlace} {m:fórmula} {br:1} */
export function linea(s, vivo = false) {
  const out = []; let buf = ''; const suelta = () => { if (buf) { out.push({ x: buf }); buf = ''; } };
  for (let i = 0; i < s.length;) {
    const c = s[i], r = s.slice(i);
    if (c === '\\' && /[\\`*_{}[\]()#+\-.!|~$>]/.test(s[i + 1] || '')) { if (s[i + 1] === '(') { const f = s.indexOf('\\)', i + 2); if (f > 0) { suelta(); out.push({ m: s.slice(i + 2, f).trim() }); i = f + 2; continue; } } buf += s[i + 1]; i += 2; continue; }
    if (c === '`') { const f = s.indexOf('`', i + 1); if (f > i + 1) { suelta(); out.push({ c: s.slice(i + 1, f) }); i = f + 1; continue; } }
    if (c === '$') { const m = /^\$\$([^$]+)\$\$/.exec(r) || /^\$([^$\n]{1,200})\$(?!\d)/.exec(r); if (m && !ESPACIO.test(m[1][0]) && !ESPACIO.test(m[1].slice(-1)) && (/[\\^_=+*/<>]/.test(m[1]) || /^[A-Za-zΑ-ω]$/.test(m[1]))) { suelta(); out.push({ m: m[1] }); i += m[0].length; continue; } }
    if ((c === '*' || c === '_') && s[i + 1] === c) {
      const mk = c + c; let f = s.indexOf(mk, i + 2); while (f > 0 && s[f + 2] === c) f++;
      if (f > i + 2 && !ESPACIO.test(s[i + 2])) { suelta(); out.push({ b: linea(s.slice(i + 2, f)) }); i = f + 2; continue; }
      if (vivo && f < 0 && s[i + 2] && !ESPACIO.test(s[i + 2])) { suelta(); out.push({ b: linea(s.slice(i + 2), true) }); break; }
    } else if (c === '*' || c === '_') {
      const antes = s[i - 1] || ' ', sig = s[i + 1] || ' ';
      if (!ESPACIO.test(sig) && !(c === '_' && PALABRA.test(antes))) { let f = i + 1; for (;;) { f = s.indexOf(c, f + 1); if (f < 0) break; if (s[f + 1] === c) { f++; continue; } if (!ESPACIO.test(s[f - 1]) && !(c === '_' && PALABRA.test(s[f + 1] || ' '))) break; } if (f > i + 1) { suelta(); out.push({ i: linea(s.slice(i + 1, f)) }); i = f + 1; continue; } }
    }
    if (c === '~' && s[i + 1] === '~') { const f = s.indexOf('~~', i + 2); if (f > i + 2) { suelta(); out.push({ s: linea(s.slice(i + 2, f)) }); i = f + 2; continue; } }
    if (c === '[') { const m = /^\[([^\]\n]+)\]\((https?:\/\/[^)\s]+|mailto:[^)\s]+|tel:[^)\s]+)\)/.exec(r); if (m) { suelta(); out.push({ a: linea(m[1]), h: m[2] }); i += m[0].length; continue; } }
    if (c === 'h' && !PALABRA.test(s[i - 1] || ' ')) { const m = /^https?:\/\/[^\s<>"'»)\]]+/.exec(r); if (m) { const u = m[0].replace(/[.,;:!?]+$/, ''); suelta(); out.push({ a: [{ x: u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') }], h: u }); i += u.length; continue; } }
    if (c === '<') { const m = /^<br\s*\/?>/i.exec(r); if (m) { suelta(); out.push({ br: 1 }); i += m[0].length; continue; } }
    buf += c; i++;
  }
  suelta(); return out;
}
export const plano = l => l.map(n => n.x ?? n.c ?? n.m ?? (n.br ? ' ' : plano(n.b || n.i || n.s || n.a))).join('');

/* ---------- bloques ---------- */
const RX_VI = /^(\s*)([-*•+]|\d{1,3}[.)])\s+(.*)$/, RX_CHK = /^\[([ xX])\]\s*(.*)$/, RX_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const celdas = l => { let t = l.trim(); if (t[0] === '|') t = t.slice(1); if (t.endsWith('|') && !t.endsWith('\\|')) t = t.slice(0, -1); const o = []; let b = ''; for (let i = 0; i < t.length; i++) { if (t[i] === '\\' && t[i + 1] === '|') { b += '|'; i++; } else if (t[i] === '|') { o.push(b.trim()); b = ''; } else b += t[i]; } o.push(b.trim()); return o; };
/* vivo: el texto todavía se está escribiendo; se disimula lo que quedó a medias */
export function bloques(src, vivo = false) {
  const L = String(src || '').replace(/\r\n?/g, '\n').split('\n'), out = []; let i = 0; const ult = L.length - 1;
  const LN = (s, k) => linea(s, vivo && k === ult);
  while (i < L.length) {
    const l = L[i]; let m;
    if (!l.trim()) { i++; continue; }
    if ((m = /^\s*(```|~~~)\s*([^\s`]*)\s*(.*)$/.exec(l))) { const t = []; i++; let abierto = true; while (i < L.length) { if (L[i].trim() === m[1]) { abierto = false; i++; break; } t.push(L[i++]); } out.push({ t: 'cod', l: m[2].toLowerCase(), x: t.join('\n'), abierto: abierto && vivo }); continue; }
    if ((m = /^\s*(\$\$|\\\[)\s*(.*)$/.exec(l))) { const f = m[1] === '$$' ? '$$' : '\\]'; let r = m[2]; if (r.includes(f)) { out.push({ t: 'mat', x: r.slice(0, r.indexOf(f)).trim() }); i++; continue; } let j = i + 1; while (j < L.length && !L[j].includes(f)) { r += '\n' + L[j]; j++; } if (j < L.length) { r += '\n' + L[j].slice(0, L[j].indexOf(f)); out.push({ t: 'mat', x: r.trim() }); i = j + 1; continue; } if (vivo) { i = L.length; continue; } }
    if ((m = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(l))) { out.push({ t: 'h', n: m[1].length, l: LN(m[2].replace(/^\*\*(.+)\*\*$/, '$1'), i) }); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { if (vivo && i === ult) { i++; continue; } out.push({ t: 'hr' }); i++; continue; }
    if (l.includes('|') && i < ult && RX_SEP.test(L[i + 1]) && L[i + 1].includes('-') && (L[i + 1].includes('|') || l.trim()[0] === '|')) {
      const h = celdas(l), al = celdas(L[i + 1]).map(c => /^:-+:$/.test(c) ? 'c' : /-:$/.test(c) ? 'r' : ''); i += 2; const f = [];
      while (i < L.length && L[i].includes('|') && L[i].trim()) { const c = celdas(L[i]); f.push(h.map((_, k) => LN(c[k] || '', i))); i++; }
      const nm = h.map((_, k) => f.length > 0 && f.every(r => { const x = plano(r[k]).trim(); return !x || x === '-' || /^[^\p{L}]{0,4}[\d.,]+\s*(%|kg|t|m|km|h|min|°C|S\/|días?)?$/u.test(x); }) && f.some(r => plano(r[k]).trim()));
      out.push({ t: 'tab', h: h.map(x => linea(x)), f, al: al.map((a, k) => a || (nm[k] ? 'r' : '')) }); continue;
    }
    if (vivo && i >= ult - 1 && /^\s*\|/.test(l)) { i++; continue; }                    // cabecera de una tabla que recién empieza
    if (/^\s*>/.test(l)) { const t = []; while (i < L.length && /^\s*>/.test(L[i])) t.push(L[i++].replace(/^\s*>\s?/, '')); out.push({ t: 'cita', b: bloques(t.join('\n'), vivo) }); continue; }
    if ((m = RX_VI.exec(l))) { const r = lista(i, m[1].length); out.push(r.b); i = r.i; continue; }
    const t = []; while (i < L.length && L[i].trim() && !(t.length && (RX_VI.test(L[i]) || /^\s*(```|~~~|>|\$\$)/.test(L[i]) || /^\s{0,3}#{1,6}\s/.test(L[i]) || (L[i].includes('|') && i < ult && RX_SEP.test(L[i + 1]))))) { if (vivo && i === ult && /^\s*\|/.test(L[i])) { i++; break; } t.push(L[i]); i++; }
    const p = []; t.forEach((x, k) => { if (k) p.push({ br: 1 }); p.push(...LN(x.trim(), i - t.length + k)); }); if (p.length) out.push({ t: 'p', l: p });
  }
  return out;
  function lista(k, base) {
    const o = /\d/.test(RX_VI.exec(L[k])[2]), it = []; const b = { t: o ? 'ol' : 'ul', it, d: o ? parseInt(RX_VI.exec(L[k])[2]) || 1 : 0 };
    while (k < L.length) {
      if (!L[k].trim()) { let j = k; while (j < L.length && !L[j].trim()) j++; const q = j < L.length && RX_VI.exec(L[j]); if (q && q[1].length >= base && (/\d/.test(q[2]) === o || q[1].length > base + 1)) { k = j; continue; } break; }
      const q = RX_VI.exec(L[k]);
      if (!q) { if (it.length && /^\s{2,}\S/.test(L[k])) { const u = it[it.length - 1]; u.l.push({ br: 1 }, ...LN(L[k].trim(), k)); k++; continue; } break; }
      if (q[1].length < base) break;
      if (q[1].length > base + 1 && it.length) { const r = lista(k, q[1].length); (it[it.length - 1].s = it[it.length - 1].s || []).push(r.b); k = r.i; continue; }
      if (/\d/.test(q[2]) !== o) break;
      const c = RX_CHK.exec(q[3]); it.push({ l: LN(c ? c[2] : q[3], k), k: c ? (c[1] === ' ' ? 0 : 1) : null }); k++;
    }
    return { b, i: k };
  }
}

/* ---------- salida HTML ---------- */
let KT = null; export const ponerKatex = k => { KT = k; };
const tex = (x, d) => { if (KT) { try { return KT.renderToString(x, { displayMode: d, throwOnError: false, output: 'html' }); } catch (e) {} } return `<span class="tex" data-d="${d ? 1 : 0}">${esc(x)}</span>`; };
export const hlinea = l => l.map(n => n.x !== undefined ? esc(n.x) : n.b ? `<b>${hlinea(n.b)}</b>` : n.i ? `<i>${hlinea(n.i)}</i>` : n.s ? `<s>${hlinea(n.s)}</s>` : n.c !== undefined ? `<code>${esc(n.c)}</code>` : n.a ? `<a href="${esc(n.h)}" target="_blank" rel="noopener">${hlinea(n.a)}</a>` : n.m !== undefined ? tex(n.m, false) : '<br>').join('');
const CL = new Set('def class return if elif else for while in not and or import from as with try except finally raise lambda None True False self function const let var new await async export default switch case break continue null undefined true false typeof of int float void public private static String SELECT FROM WHERE INSERT INTO VALUES UPDATE SET DELETE JOIN LEFT ON GROUP BY ORDER LIMIT AND OR NOT CREATE TABLE echo then fi do done end sub dim'.split(' '));
function pinta(x, l) {
  if (/^(txt|text|texto|csv|md|markdown)?$/.test(l) || x.length > 20000) return esc(x);
  const com = /^(py|python|bash|sh|shell|yaml|yml|r|toml)$/.test(l) ? '#[^\\n]*' : /^(sql|lua)$/.test(l) ? '--[^\\n]*' : /^(html|xml|svg)$/.test(l) ? '<!--[\\s\\S]*?-->' : /^(json)$/.test(l) ? '(?!)' : '\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/';
  const rx = new RegExp(`(${com})|("(?:[^"\\\\\\n]|\\\\.)*"|'(?:[^'\\\\\\n]|\\\\.)*'|\`(?:[^\`\\\\]|\\\\.)*\`)|(\\b\\d+(?:\\.\\d+)?\\b)|([A-Za-z_][A-Za-z0-9_]*)`, 'g'); let o = '', u = 0, m;
  while ((m = rx.exec(x))) { if (!m[0]) { rx.lastIndex++; continue; } o += esc(x.slice(u, m.index)); const t = esc(m[0]); o += m[1] ? `<span class="c">${t}</span>` : m[2] ? `<span class="s">${t}</span>` : m[3] ? `<span class="m">${t}</span>` : CL.has(m[4]) ? `<span class="k">${t}</span>` : t; u = m.index + m[0].length; }
  return o + esc(x.slice(u));
}
export function html(src, { vivo = false } = {}) { const est = { n: 0 }; return hb(typeof src === 'string' ? bloques(src, vivo) : src, est); }
function hb(bs, est) {
  return bs.map(b => {
    if (b.t === 'p') return `<p>${hlinea(b.l)}</p>`;
    if (b.t === 'h') { const n = Math.min(4, Math.max(2, b.n + (b.n === 1 ? 1 : 0))); return `<h${n}>${hlinea(b.l)}</h${n}>`; }
    if (b.t === 'ul' || b.t === 'ol') { const chk = b.it.length > 0 && b.it.every(x => x.k !== null); return `<${b.t}${chk ? ' class="chk"' : ''}${b.t === 'ol' && b.d > 1 ? ` start="${b.d}"` : ''}>${b.it.map(x => { const s = x.s ? hb(x.s, est) : ''; return x.k === null ? `<li>${hlinea(x.l)}${s}</li>` : `<li class="${x.k ? 'ya' : ''}"><input type="checkbox" data-chk="${est.n++}"${x.k ? ' checked' : ''} aria-label="${esc(plano(x.l))}"><span>${hlinea(x.l)}</span>${s}</li>`; }).join('')}</${b.t}>`; }
    if (b.t === 'tab') { const lar = b.h.map((_, k) => b.f.some(r => plano(r[k]).length > 46)), c = k => { const l = [b.al[k] === 'r' ? 'num' : '', b.al[k] === 'c' ? 'cen' : '', lar[k] ? 'lar' : ''].filter(Boolean).join(' '); return l ? ` class="${l}"` : ''; }; return `<div class="tab"><table><thead><tr>${b.h.map((x, k) => `<th${c(k)}>${hlinea(x)}</th>`).join('')}</tr></thead><tbody>${b.f.map(r => `<tr>${r.map((x, k) => `<td${c(k)}>${hlinea(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`; }
    if (b.t === 'cod') {
      if (/^(grafico|gráfico|chart)$/.test(b.l)) { if (b.abierto) return '<p class="gEsp">Dibujando el gráfico…</p>'; const g = grafico(b.x); if (g) return g; }
      return `<div class="cod"><header><span>${esc(b.l || 'texto')}</span><button data-copia>${ic('copy')}Copiar</button></header><pre><code>${pinta(b.x, b.l)}</code></pre></div>`;
    }
    if (b.t === 'mat') return `<div class="mat">${tex(b.x, true)}</div>`;
    if (b.t === 'cita') return `<blockquote>${hb(b.b, est)}</blockquote>`;
    return '<hr>';
  }).join('');
}

/* marca o desmarca la casilla número n del texto original */
export function marcar(src, n, si) { let k = -1; return String(src).split('\n').map(l => { const m = /^(\s*(?:[-*•+]|\d{1,3}[.)])\s+)\[([ xX])\](.*)$/.exec(l); if (!m) return l; k++; return k === n ? `${m[1]}[${si ? 'x' : ' '}]${m[3]}` : l; }).join('\n'); }

/* ---------- salida de texto simple: para WhatsApp, correo y leer en voz alta ---------- */
export function texto(src) {
  const rec = (bs, sang = '') => bs.map(b => {
    if (b.t === 'p') return sang + pl(b.l); if (b.t === 'h') return sang + pl(b.l); if (b.t === 'mat') return sang + b.x; if (b.t === 'hr') return '';
    if (b.t === 'ul' || b.t === 'ol') return b.it.map((x, i) => `${sang}${x.k === null ? (b.t === 'ol' ? `${b.d + i}.` : '•') : x.k ? '☑' : '☐'} ${pl(x.l)}${x.s ? '\n' + rec(x.s, sang + '   ') : ''}`).join('\n');
    if (b.t === 'tab') return b.f.map(r => sang + r.map((c, k) => { const h = plano(b.h[k]).trim(), v = pl(c).trim(); return v ? (h ? `${h}: ${v}` : v) : ''; }).filter(Boolean).join('\n' + sang)).join('\n\n');
    if (b.t === 'cita') return rec(b.b, sang + '  '); if (b.t === 'cod') return b.x; return '';
  }).join('\n\n');
  const pl = l => l.map(n => n.x ?? n.c ?? n.m ?? (n.br ? '\n' : n.a ? (plano(n.a) === n.h ? n.h : `${pl(n.a)} (${n.h})`) : pl(n.b || n.i || n.s))).join('');
  return rec(bloques(src)).replace(/\n{3,}/g, '\n\n').trim();
}
/* HTML con estilos en línea: al pegar en Word, Outlook o Gmail conserva títulos y tablas */
export function htmlPegar(src) {
  return `<div style="font-family:Calibri,Arial,sans-serif;font-size:11pt">${html(bloques(src).filter(b => !(b.t === 'cod' && /^(grafico|gráfico|chart)$/.test(b.l)))).replace(/<div class="tab">|<\/div>(?=<|$)/g, '').replace(/<table>/g, '<table style="border-collapse:collapse" border="1" cellpadding="5">').replace(/<th/g, '<th style="background:#e8ecf1;text-align:left"').replace(/<input type="checkbox"[^>]*?( checked)?[^>]*>/g, (m) => / checked/.test(m) ? '☑ ' : '☐ ')}</div>`;
}
