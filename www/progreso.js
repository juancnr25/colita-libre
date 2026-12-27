/* Colita · progreso (v3.0): racha, mapa de actividad, en qué se fue el tiempo, exámenes y lo que ya quedó firme */
import { grafico } from './graficos.js?v=300';

const DIA = 864e5, K = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const QUE = [['mensajes', 'mensaje'], ['tarjetas', 'tarjeta'], ['documentos', 'documento'], ['actas', 'acta'], ['examenes', 'examen']];
export const puntos = d => d ? (d.mensajes || 0) + (d.tarjetas || 0) + 5 * ((d.documentos || 0) + (d.actas || 0) + (d.examenes || 0)) : 0;
export const nivel = n => !n ? 0 : n <= 5 ? 1 : n <= 15 ? 2 : n <= 35 ? 3 : 4;
/* días seguidos con actividad; hoy cuenta si ya hubo algo, y si no, la racha sigue viva hasta medianoche */
export function racha(dias, hoy = new Date()) { let n = 0; const d = new Date(hoy); d.setHours(12, 0, 0, 0); if (!puntos(dias[K(d)])) d.setDate(d.getDate() - 1); while (puntos(dias[K(d)])) { n++; d.setDate(d.getDate() - 1); } return n; }
export function mejorRacha(dias) { const l = Object.keys(dias).filter(k => puntos(dias[k])).sort(); let m = 0, a = 0, u = 0; for (const k of l) { const t = new Date(k + 'T12:00').getTime(); a = Math.round((t - u) / DIA) === 1 ? a + 1 : 1; u = t; m = Math.max(m, a); } return m; }
export const sumar = (dias, desde, hasta, q) => { let s = 0; for (const k in dias) { const t = new Date(k + 'T12:00').getTime(); if (t >= desde && t < hasta) s += q === 'dias' ? (puntos(dias[k]) ? 1 : 0) : dias[k][q] || 0; } return s; };

export function make(ctx) {
  const { $, esc, ic, buzz, DB } = ctx; let V = null; const pl = (n, s) => `${n.toLocaleString('es-PE')} ${n === 1 ? s : /n$/.test(s) ? s.replace(/examen$/, 'exámenes') : s + 's'}`;
  /* la primera vez se arma con las conversaciones que ya tenías */
  async function historia() {
    const p = (await DB.get('progreso')) || { dias: {}, ex: [] }; if (p.hist) return p; const hoy = K(new Date()); for (const c of await DB.chats()) for (const m of c.messages || []) if (m.role === 'user' && m.ts) { const k = K(new Date(m.ts)); if (k === hoy) continue; const d = p.dias[k] = p.dias[k] || {}; d.mensajes = (d.mensajes || 0) + 1; d['m_' + c.mode] = (d['m_' + c.mode] || 0) + 1; }
    p.hist = 1; await DB.set('progreso', p); return p;
  }
  function mapa(dias, sem) {
    const f = new Date(); f.setHours(12, 0, 0, 0); const dow = (f.getDay() + 6) % 7, ini = new Date(f); ini.setDate(ini.getDate() - dow - (sem - 1) * 7); let h = '', mes = -1, cab = '';
    for (let s = 0; s < sem; s++) { let col = ''; for (let j = 0; j < 7; j++) { const d = new Date(ini); d.setDate(d.getDate() + s * 7 + j); if (j === 0) { const n = d.getMonth(); cab += `<span>${n !== mes && s < sem - 1 ? d.toLocaleDateString('es-PE', { month: 'short' }).replace('.', '') : ''}</span>`; mes = n; } if (d > f) { col += '<i class="no"></i>'; continue; } const x = dias[K(d)], t = QUE.map(([k, u]) => x && x[k] ? [ '', pl(x[k], u), 0 ] : null).filter(Boolean); col += `<i class="n${nivel(puntos(x))}" data-tip="${esc(JSON.stringify({ c: d.toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long' }), f: t.length ? t : [['', 'Sin actividad', 0]] }))}"></i>`; } h += `<div>${col}</div>`; }
    return `<div class="pMap" role="img" aria-label="Actividad de las últimas ${sem} semanas"><div class="pMes">${cab}</div><div class="pGr">${h}</div></div><div class="pLey">Menos <i class="n0"></i><i class="n1"></i><i class="n2"></i><i class="n3"></i><i class="n4"></i> Más</div>`;
  }
  async function lista() {
    V = ctx.vista('vPro', 'Progreso'); V.acc.innerHTML = ''; V.el._refresca = lista; if (!V.abierta) V.abrir(); const p = await historia(), D = p.dias, r = racha(D), mj = mejorRacha(D), now = Date.now() + 1, t = (await DB.get('tarjetas')) || { cartas: [] };
    const w = Math.max(280, V.cuerpo.clientWidth - 40), sem = Math.max(12, Math.min(40, Math.floor(Math.min(w, 760) / 19))), S7 = q => [sumar(D, now - 7 * DIA, now, q), sumar(D, now - 14 * DIA, now - 7 * DIA, q)];
    const fi = [['dias', 'Días activos'], ['mensajes', 'Mensajes'], ['tarjetas', 'Tarjetas'], ['documentos', 'Documentos']].map(([q, n]) => { const [a, b] = S7(q), d = a - b; return `<div><span>${n}</span><b>${a.toLocaleString('es-PE')}</b><small>${d === 0 ? 'igual que antes' : `antes ${b.toLocaleString('es-PE')}`}</small></div>`; }).join('');
    const mo = Object.entries(ctx.MODES).map(([k, m]) => [m.label, sumar(D, now - 30 * DIA, now, 'm_' + k)]).filter(x => x[1]).sort((a, b) => b[1] - a[1]); const ex = (p.ex || []).slice(-14), firm = t.cartas.filter(c => (c.iv || 0) >= 21).length;
    const log = Object.entries(ctx.MODES).flatMap(([k, m]) => ((ctx.M[k] || {}).logros || []).slice(-4).map(x => [m, x])).slice(-8).reverse(), niv = Object.entries(ctx.MODES).filter(([k]) => (ctx.M[k] || {}).nivel).map(([k, m]) => [m.label, ctx.M[k].nivel]);
    V.cuerpo.innerHTML = `<div class="pHero"><b>${r}</b><div><strong>${r === 1 ? 'día seguido' : 'días seguidos'}</strong><span>${r ? (mj > r ? `Tu mejor racha fue de ${mj}` : r > 2 ? 'Es tu mejor racha' : 'Vuelve mañana y la hacemos crecer') : mj ? `Tu mejor racha fue de ${mj}. Hoy puede empezar otra.` : 'Escríbeme algo y empieza hoy'}</span></div></div>${mapa(D, sem)}<h3>Estos 7 días</h3><div class="pFi">${fi}</div>${mo.length ? '<h3>En qué conversamos este mes</h3>' + grafico({ tipo: 'barras', unidad: 'mensajes', etiquetas: mo.map(x => x[0]), series: [{ nombre: 'Mensajes', valores: mo.map(x => x[1]) }] }) : ''}<h3>Exámenes de normas</h3>${ex.length > 1 ? grafico({ tipo: 'lineas', unidad: '%', etiquetas: ex.map(e => new Date(e.t).toLocaleDateString('es-PE', { day: 'numeric', month: 'short' }).replace('.', '')), series: [{ nombre: 'Aciertos', valores: ex.map(e => Math.round(e.ok / e.n * 100)) }] }) : `<div class="hint">${ex.length ? `Tu primer examen: ${ex[0].ok} de ${ex[0].n}. Con el segundo ya se ve la tendencia.` : 'Todavía no tomas ninguno. Las preguntas salen de las normas que cargues.'}</div>`}<div class="btns"><button class="btn" id="pEx">Tomar un examen</button></div>${t.cartas.length ? `<h3>Tarjetas que ya quedaron firmes</h3><div class="cupo"><div><b>${firm} de ${t.cartas.length}</b><span>vuelven cada 3 semanas o más</span></div><i><u style="width:${firm / t.cartas.length * 100}%"></u></i></div>` : ''}${niv.length ? `<h3>Tu nivel, según Colita</h3>${niv.map(([a, b]) => `<div class="pNi"><span>${esc(a)}</span><b>${esc(b)}</b></div>`).join('')}` : ''}${log.length ? `<h3>Logros que anotó Colita</h3><div class="pLo">${log.map(([m, x]) => `<div><i class="cubo" data-c="${m.acc}"></i><span>${esc(x)}</span></div>`).join('')}</div>` : ''}`;
    $('#pEx').onclick = () => { buzz(); ctx.hacer('ir:examen'); };
  }
  return { lista, historia };
}
