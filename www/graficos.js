/* Colita · gráficos dentro del chat y de Progreso (v3.0)
   Entra un JSON sencillo y sale HTML que se adapta al ancho del celular. Reglas: un solo eje, un color si hay una sola
   serie, colores validados para daltonismo si hay varias, valores escritos solo donde ayudan y la tabla siempre a mano. */
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const num = v => { if (typeof v === 'number') return isFinite(v) ? v : null; const s = String(v == null ? '' : v).replace(/[^\d.,-]/g, ''); if (!s) return null; const n = +(/,\d{1,2}$/.test(s) && !/\.\d/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '')); return isFinite(n) ? n : null; };
const fmt = (n, u = '') => { if (n == null) return 's/d'; const a = Math.abs(n), t = a >= 1e6 ? (n / 1e6).toLocaleString('es-PE', { maximumFractionDigits: 1 }) + ' M' : n.toLocaleString('es-PE', { maximumFractionDigits: a < 10 && a % 1 ? 2 : a % 1 ? 1 : 0 }); return u === '%' ? t + '%' : /^(S\/|US?\$|\$)/.test(u) ? u + ' ' + t : u ? t + ' ' + u : t; };
/* marcas redondas para el eje */
function escala(max, min = 0) { const r = (max - min) || 1, p = Math.pow(10, Math.floor(Math.log10(r / 4))), k = [1, 2, 2.5, 5, 10].find(x => r / (x * p) <= 5) * p; const a = Math.floor(min / k) * k, b = Math.ceil(max / k - 1e-9) * k, l = []; for (let v = a; v <= b + k / 2; v += k) l.push(+v.toFixed(10)); return l; }

/* acepta varias formas de escribir lo mismo y descarta lo que no se puede dibujar */
export function normal(g) {
  if (typeof g === 'string') { try { g = JSON.parse(g); } catch (e) { return null; } } if (!g || typeof g !== 'object') return null;
  let et = g.etiquetas || g.labels || g.categorias, se = g.series; const d = g.datos || g.data || g.valores;
  if (!se && Array.isArray(d)) { if (d.length && typeof d[0] === 'object' && d[0]) { et = d.map(x => x.etiqueta ?? x.nombre ?? x.label ?? x.x); se = [{ nombre: g.serie || '', valores: d.map(x => x.valor ?? x.value ?? x.y) }]; } else se = [{ nombre: g.serie || '', valores: d }]; }
  if (!Array.isArray(et) || !et.length || !Array.isArray(se) || !se.length) return null;
  et = et.slice(0, 40).map(x => String(x == null ? '' : x).slice(0, 60));
  se = se.slice(0, 6).map(s => ({ nombre: String((s && (s.nombre || s.name)) || '').slice(0, 40), valores: et.map((_, i) => num(((s && (s.valores || s.values || s.data)) || [])[i])) })).filter(s => s.valores.some(v => v != null)); if (!se.length) return null;
  let t = String(g.tipo || g.type || '').toLowerCase(); t = /l[ií]nea|line|tendencia/.test(t) ? 'lineas' : /parte|torta|pie|pastel|dona|circular/.test(t) ? 'partes' : /colum/.test(t) ? 'columnas' : 'barras';
  if (t === 'partes' && (se.length > 1 || et.length > 6 || et.length < 2 || se[0].valores.some(v => v == null || v < 0))) t = 'barras';
  if (t === 'barras' && et.length > 2 && et.every(x => /^(ene|feb|mar|abr|may|jun|jul|ago|set|sep|oct|nov|dic|lun|mar|mi[eé]|jue|vie|s[aá]b|dom|\d{4}|t[1-4]|q[1-4]|sem)/i.test(x) && x.length < 9)) t = 'columnas';
  if (t === 'columnas' && (et.length > 12 || et.some(x => x.length > 12) || se.length > 3)) t = 'barras';
  if (t === 'lineas' && et.length < 2) t = 'barras';
  const m = g.meta || g.objetivo || g.limite; const meta = m == null ? null : typeof m === 'object' ? { nombre: String(m.nombre || 'Meta').slice(0, 24), valor: num(m.valor ?? m.value) } : { nombre: 'Meta', valor: num(m) };
  const uni = String(g.unidad || g.unit || '').slice(0, 14);
  return { u: uni.length <= 3 || /^(S\/|US?\$|\$)/.test(uni) ? uni : '', tipo: t, titulo: String(g.titulo || g.title || '').slice(0, 120), unidad: uni, et, se, meta: meta && meta.valor != null && t !== 'partes' ? meta : null };
}

const color = (i, n) => n === 1 ? 'var(--g0)' : `var(--g${i + 1})`;
const pista = (cab, filas) => `data-tip="${esc(JSON.stringify({ c: cab, f: filas }))}" tabindex="0"`;
function leyenda(G) { return G.se.length > 1 ? `<div class="gLey">${G.se.map((s, i) => `<span><i style="background:${color(i, G.se.length)}"></i>${esc(s.nombre || 'Serie ' + (i + 1))}</span>`).join('')}</div>` : ''; }
function tabla(G) {
  const uni = G.unidad ? ` (${esc(G.unidad)})` : '';
  return `<details class="gTab"><summary>Ver los números</summary><div class="tab"><table><thead><tr><th></th>${G.se.map((s, i) => `<th class="num">${esc(s.nombre || 'Valor')}${i === 0 || G.se.length > 1 ? uni : ''}</th>`).join('')}</tr></thead><tbody>${G.et.map((e, k) => `<tr><td>${esc(e)}</td>${G.se.map(s => `<td class="num">${fmt(s.valores[k])}</td>`).join('')}</tr>`).join('')}${G.meta ? `<tr><td>${esc(G.meta.nombre)}</td>${G.se.map(() => `<td class="num">${fmt(G.meta.valor)}</td>`).join('')}</tr>` : ''}</tbody></table></div></details>`;
}
const todos = G => G.se.flatMap(s => s.valores).filter(v => v != null).concat(G.meta ? [G.meta.valor] : []);

function barras(G) {
  const v = todos(G), max = Math.max(0, ...v), min = Math.min(0, ...v), r = (max - min) || 1, cero = -min / r * 100;
  return `<div class="gBar">${G.et.map((e, k) => `<div class="gF" ${pista(e, G.se.map((s, i) => [s.nombre || 'Valor', fmt(s.valores[k], G.unidad), G.se.length > 1 ? i + 1 : 0]))}><span class="gE">${esc(e)}</span><div class="gP">${G.meta ? `<u style="left:${(G.meta.valor - min) / r * 100}%"></u>` : ''}${G.se.map((s, i) => { const x = s.valores[k]; if (x == null) return '<div class="gB"><b>s/d</b></div>'; const w = Math.abs(x) / r * 100, l = x < 0 ? cero - w : cero; return `<div class="gB"><i style="margin-left:${l.toFixed(2)}%;width:${w.toFixed(2)}%;background:${color(i, G.se.length)}"></i><b>${fmt(x, G.u)}</b></div>`; }).join('')}</div></div>`).join('')}${G.meta ? `<div class="gMeta">${esc(G.meta.nombre)}: ${fmt(G.meta.valor, G.unidad)}</div>` : ''}</div>`;
}
function ejes(G, l, dentro) {
  const a = l[0], b = l[l.length - 1], y = v => (1 - (v - a) / (b - a)) * 100;
  const cada = Math.ceil(G.et.length / 8), n = G.et.length, lib = k => Math.min(...G.se.map(s => s.valores[k] == null ? 1e9 : Math.abs(s.valores[k] - G.meta.valor)));   // el nombre de la meta va del lado que está más libre
  return `<div class="gXY"><div class="gY">${l.map(v => `<span style="top:${y(v)}%">${fmt(v, G.unidad === '%' ? '%' : '')}</span>`).join('')}</div><div class="gA">${l.map(v => `<hr style="top:${y(v)}%">`).join('')}${dentro(y)}${G.meta ? `<u class="${lib(0) > lib(n - 1) ? 'izq' : ''}" style="top:${y(G.meta.valor)}%"><em>${esc(G.meta.nombre)} ${fmt(G.meta.valor, G.unidad)}</em></u>` : ''}</div><div class="gX">${G.et.map((e, i) => `<span${i % cada && i !== n - 1 ? ' class="no"' : ''}>${esc(e)}</span>`).join('')}</div></div>`;
}
function columnas(G) {
  const v = todos(G), l = escala(Math.max(0, ...v), Math.min(0, ...v)), rot = G.se.length === 1 && G.et.length <= 8;
  return ejes(G, l, y => `<div class="gC">${G.et.map((e, k) => `<div class="gK" ${pista(e, G.se.map((s, i) => [s.nombre || 'Valor', fmt(s.valores[k], G.unidad), G.se.length > 1 ? i + 1 : 0]))}>${G.se.map((s, i) => { const x = s.valores[k]; if (x == null) return '<i></i>'; const t = Math.min(y(x), y(0)), h = Math.abs(y(x) - y(0)); return `<i class="${x < 0 ? 'neg' : ''}" style="top:${t.toFixed(2)}%;height:${h.toFixed(2)}%;background:${color(i, G.se.length)}">${rot ? `<b>${fmt(x, G.unidad === '%' ? '%' : '')}</b>` : ''}</i>`; }).join('')}</div>`).join('')}</div>`);
}
function lineas(G) {
  const v = todos(G), mx = Math.max(...v), mn = Math.min(...v), l = escala(mx, mn >= 0 && mn < mx * .6 ? 0 : mn), n = G.et.length, x = i => n === 1 ? 50 : (i + .5) / n * 100, S = G.se.length;
  return ejes(G, l, y => {
    const tr = s => { let d = '', on = false; s.valores.forEach((q, i) => { if (q == null) { on = false; return; } d += `${on ? 'L' : 'M'}${x(i).toFixed(2)} ${y(q).toFixed(2)}`; on = true; }); return d; };
    const area = S === 1 && !G.se[0].valores.includes(null) ? `<path d="${tr(G.se[0])}L${x(n - 1)} 100L${x(0)} 100z" fill="${color(0, 1)}" opacity=".12"/>` : '';
    const fin = S === 1 ? (() => { const i = n - 1, q = G.se[0].valores[i]; return q == null ? '' : `<b class="gFin" style="left:${x(i)}%;top:${y(q)}%">${fmt(q, G.u)}</b>`; })() : '';
    return `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${area}${G.se.map((s, i) => `<path d="${tr(s)}" fill="none" stroke="${color(i, S)}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`).join('')}</svg>${G.se.map((s, i) => s.valores.map((q, k) => q == null || (n > 14 && k !== n - 1) ? '' : `<i class="gD" style="left:${x(k)}%;top:${y(q)}%;background:${color(i, S)}"></i>`).join('')).join('')}${fin}<div class="gC cruz">${G.et.map((e, k) => `<div class="gK" ${pista(e, G.se.map((s, i) => [s.nombre || 'Valor', fmt(s.valores[k], G.unidad), G.se.length > 1 ? i + 1 : 0]))}></div>`).join('')}</div>`;
  });
}
function partes(G) {
  const v = G.se[0].valores, t = v.reduce((a, b) => a + b, 0) || 1, n = v.length;
  return `<div class="gPar" role="img" aria-label="${esc(G.et.map((e, i) => `${e}: ${fmt(v[i] / t * 100, '%')}`).join(', '))}">${v.map((q, i) => q ? `<i style="flex:${q} 1 0;background:${color(i, n)}" class="t${i + 1}" ${pista(G.et[i], [[fmt(q, G.unidad), fmt(q / t * 100, '%'), i + 1]])}>${q / t > .11 ? `<b>${Math.round(q / t * 100)}%</b>` : ''}</i>` : '').join('')}</div><div class="gLey">${G.et.map((e, i) => `<span><i style="background:${color(i, n)}"></i>${esc(e)}${v[i] / t <= .11 ? ` ${Math.round(v[i] / t * 100)}%` : ''}</span>`).join('')}</div>`;
}
/* devuelve el gráfico listo, o null si los datos no alcanzan */
export function grafico(spec) {
  const G = normal(spec); if (!G) return null;
  const cuerpo = { barras, columnas, lineas, partes }[G.tipo](G);
  return `<figure class="gra">${G.titulo ? `<figcaption>${esc(G.titulo)}${G.unidad && G.unidad !== '%' && (G.tipo !== 'barras' || !G.u) ? `<small>${esc(G.unidad)}</small>` : ''}</figcaption>` : ''}${G.tipo === 'partes' ? '' : leyenda(G)}${cuerpo}${tabla(G)}</figure>`;
}

/* globo con el valor al pasar el dedo, el mouse o el teclado: uno solo para toda la app */
export function conectarGlobo(doc = document) {
  let g; const cerrar = () => { if (g) g.hidden = true; };
  const ver = (el, x, y) => {
    let d; try { d = JSON.parse(el.dataset.tip); } catch (e) { return; }
    if (!g) { g = doc.createElement('div'); g.id = 'gTip'; g.setAttribute('role', 'status'); doc.body.append(g); }
    g.textContent = ''; const c = doc.createElement('small'); c.textContent = d.c; g.append(c);
    for (const [n, v, i] of d.f) { const r = doc.createElement('div'), k = doc.createElement('i'), b = doc.createElement('b'), s = doc.createElement('span'); k.style.background = `var(--g${+i || 0})`; b.textContent = v; s.textContent = n === 'Valor' ? '' : n; r.append(k, b, s); g.append(r); }
    g.hidden = false; const w = g.offsetWidth, h = g.offsetHeight; g.style.left = Math.max(8, Math.min(innerWidth - w - 8, x - w / 2)) + 'px'; g.style.top = (y - h - 14 < 8 ? y + 18 : y - h - 14) + 'px';
  };
  doc.addEventListener('pointermove', e => { const el = e.target.closest && e.target.closest('[data-tip]'); if (el) ver(el, e.clientX, e.clientY); else cerrar(); }, { passive: true });
  doc.addEventListener('pointerdown', e => { const el = e.target.closest && e.target.closest('[data-tip]'); if (el) ver(el, e.clientX, e.clientY); else cerrar(); }, { passive: true });
  doc.addEventListener('focusin', e => { const el = e.target.closest && e.target.closest('[data-tip]'); if (el && el.matches(':focus-visible')) { const r = el.getBoundingClientRect(); ver(el, r.left + r.width / 2, r.top + 6); } });
  doc.addEventListener('focusout', cerrar); doc.addEventListener('scroll', cerrar, { capture: true, passive: true });
}
