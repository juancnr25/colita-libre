/* Colita · tarjetas de repaso (v3.0)
   Repetición espaciada: cada tarjeta vuelve justo antes de que se te olvide. Repasar funciona sin internet; la IA solo
   hace falta para crearlas a partir de un tema, un documento, una conversación o los artículos de tu biblioteca. */
import * as B from './biblio.js';

const D = 864e5; const medianoche = t => { const d = new Date(t); d.setHours(4, 0, 0, 0); if (d.getTime() > t) d.setDate(d.getDate() - 1); return d.getTime(); };
/* nota: 0 otra vez, 1 difícil, 2 bien, 3 fácil → tarjeta con su próxima fecha (azar entre 0 y 1 para que no caigan todas juntas) */
export function siguiente(c, nota, ahora = Date.now(), azar = .5) {
  let iv = c.iv || 0, e = c.e || 2.5, n = c.n || 0, l = c.l || 0;
  if (nota === 0) return { ...c, iv: 0, e: Math.max(1.3, e - .2), n: 0, l: l + (n ? 1 : 0), v: ahora + 10 * 60e3, u: ahora };
  if (n === 0) iv = [0, 1, 2, 5][nota]; else iv = nota === 1 ? Math.max(iv + 1, iv * 1.2) : nota === 2 ? Math.max(iv + 1, iv * e) : Math.max(iv + 2, iv * e * 1.35);
  if (iv >= 5) iv *= .94 + azar * .12; iv = Math.min(365, Math.max(1, Math.round(iv))); e = Math.max(1.3, Math.min(3, e + [0, -.15, 0, .12][nota]));
  return { ...c, iv, e, n: n + 1, l, v: medianoche(ahora) + iv * D, u: ahora };
}
export const plazo = (c, nota, ahora = Date.now()) => { const x = siguiente(c, nota, ahora); if (nota === 0) return '10 min'; return x.iv === 1 ? '1 día' : x.iv < 30 ? `${x.iv} días` : x.iv < 345 ? `${Math.round(x.iv / 30)} ${Math.round(x.iv / 30) === 1 ? 'mes' : 'meses'}` : '1 año'; };
/* la IA a veces rodea el JSON de texto: se saca la lista y se descarta lo que no sirve */
export function leerTarjetas(r, max = 40) { const m = /\[[\s\S]*\]/.exec(String(r).replace(/<think>[\s\S]*?<\/think>/gi, '')); if (!m) return []; let l; try { l = JSON.parse(m[0]); } catch (e) { try { l = JSON.parse(m[0].replace(/,\s*([\]}])/g, '$1')); } catch (e2) { return []; } } const ya = new Set(); return (Array.isArray(l) ? l : []).map(x => ({ i: +x.i || 0, f: String(x.p || x.pregunta || x.f || '').trim().slice(0, 300), r: String(x.r || x.respuesta || '').trim().slice(0, 500), q: String(x.c || x.nota || '').trim().slice(0, 300) })).filter(x => { const k = x.f.toLowerCase(); if (x.f.length < 4 || !x.r || ya.has(k)) return false; ya.add(k); return true; }).slice(0, max); }
export const aCsv = l => '\ufeff' + l.map(c => [c.f, c.r + (c.q ? `\n(${c.q})` : '')].map(x => `"${x.replace(/"/g, '""')}"`).join(';')).join('\r\n');

const REGLA = 'Reglas: una sola idea por tarjeta; la pregunta se entiende sola, sin decir "según el texto"; la respuesta tiene menos de 25 palabras; nada de preguntas de sí o no ni datos sin importancia; no inventes. "c" es una aclaración o truco corto para recordarlo, o vacío. Responde SOLO con el JSON: [{"p":"pregunta","r":"respuesta","c":""}]';

export function make(ctx) {
  const { $, esc, ic, uid, buzz, toast, menu, hoja, DB } = ctx; let T = null, L = null, R = null, ses = null;
  const cargar = async () => { T = (await DB.get('tarjetas')) || { mazos: [], cartas: [] }; return T; }, guardar = async () => { await DB.set('tarjetas', T); ctx.porRepasar(); };
  const vence = (m, t = Date.now()) => T.cartas.filter(c => (!m || c.m === m) && c.v <= t), prox = m => { const l = T.cartas.filter(c => (!m || c.m === m) && c.v > Date.now()).map(c => c.v); if (!l.length) return ''; const v = Math.min(...l), d = Math.ceil((v - Date.now()) / D); return v - Date.now() < 3600e3 * 3 ? 'en un rato' : d <= 1 ? 'mañana' : `en ${d} días`; };

  async function lista() {
    await cargar(); L = ctx.vista('vTar', 'Tarjetas de repaso'); L.acc.innerHTML = `<button class="ib" aria-label="Crear tarjetas">${ic('plus')}</button>`; L.acc.firstChild.onclick = () => { buzz(); crear(); }; L.el._refresca = lista; if (!L.abierta) L.abrir(); const n = vence().length;
    L.cuerpo.innerHTML = !T.mazos.length ? `<div class="vacioG"><b>Repasa poco y acuérdate mucho</b><p>Dime un tema, o elige una norma de tu biblioteca, y saco las preguntas. Cada tarjeta vuelve justo antes de que se te olvide.</p><div class="btns"><button class="btn pri" id="tPri">Crear mis primeras tarjetas</button></div></div>`
      : `<div class="tCab"><div><b>${n || 'Al día'}</b><span>${n ? (n === 1 ? 'tarjeta por repasar' : 'tarjetas por repasar') : `La próxima toca ${prox() || 'cuando crees más'}`}</span></div>${n ? `<button class="btn pri" id="tRep">Repasar</button>` : ''}</div>` + T.mazos.map(m => { const t = T.cartas.filter(c => c.m === m.id), v = t.filter(c => c.v <= Date.now()).length, f = t.filter(c => (c.iv || 0) >= 21).length; return `<div class="linD" data-id="${m.id}"><button class="fila">${ic('layers')}<span class="t"><b>${esc(m.n)}</b><small>${v ? `${v} por repasar, ` : ''}${t.length} en total${f ? `, ${f} ya firme${f > 1 ? 's' : ''}` : ''}</small></span>${v ? `<b class="cuen">${v}</b>` : ''}</button><button class="ib" data-mas aria-label="Opciones">${ic('ellipsis', 'ch')}</button></div>`; }).join('');
    if ($('#tPri')) $('#tPri').onclick = () => { buzz(); crear(); }; if ($('#tRep')) $('#tRep').onclick = () => { buzz(); repasar(); };
    L.cuerpo.onclick = e => { const r = e.target.closest('.linD'); if (!r) return; buzz(); const m = T.mazos.find(x => x.id === r.dataset.id); if (e.target.closest('[data-mas]')) return opciones(m, e.target.closest('[data-mas]')); if (vence(m.id).length) repasar(m.id); else ver(m); };
  }
  function opciones(m, ancla) {
    menu([vence(m.id).length ? { ic: 'play', t: 'Repasar este mazo', fn: () => repasar(m.id) } : { ic: 'play', t: 'Repasar igual', d: 'Aunque todavía no toque', fn: () => repasar(m.id, true) }, { ic: 'list', t: 'Ver y corregir tarjetas', fn: () => ver(m) }, { ic: 'plus', t: 'Agregar a mano', fn: () => editar(null, m) }, { ic: 'pencil', t: 'Cambiar el nombre', fn: async () => { const t = prompt('Nombre del mazo', m.n); if (t && t.trim()) { m.n = t.trim().slice(0, 60); await guardar(); lista(); } } }, { ic: 'download', t: 'Exportar para Anki', d: 'Archivo CSV', fn: () => ctx.saveBlob(new Blob([aCsv(T.cartas.filter(c => c.m === m.id))], { type: 'text/csv' }), `${m.n.replace(/[\\/:*?"<>|#%&,]/g, ' ').trim()}.csv`, 'save') }, '-', { ic: 'trash-2', t: 'Eliminar mazo', mal: true, fn: async () => { if (!confirm(`¿Eliminar «${m.n}» y sus tarjetas?${ctx.enTodos()} No se puede deshacer.`)) return; T.mazos = T.mazos.filter(x => x !== m); T.cartas = T.cartas.filter(c => c.m !== m.id); await guardar(); lista(); } }], { ancla, titulo: m.n });
  }
  function ver(m) {
    const t = T.cartas.filter(c => c.m === m.id), c = hoja(m.n, `<div class="btns" style="margin:0 0 6px"><button class="btn" id="tAg">${ic('plus', 'ch')}Agregar tarjeta</button></div>` + (t.map(x => `<button class="bibHit" data-id="${x.id}"><i style="margin:0">${esc(x.f)}</i><span>${esc(x.r)}</span></button>`).join('') || '<div class="hint">Este mazo está vacío.</div>'), () => { if (L && L.abierta) lista(); });
    $('#tAg').onclick = () => { buzz(); editar(null, m); }; c.querySelectorAll('.bibHit').forEach(b => b.onclick = () => { buzz(); editar(t.find(x => x.id === b.dataset.id), m); });
  }
  function editar(x, m) {
    hoja(x ? 'Editar tarjeta' : 'Tarjeta nueva', `<label for="tF" style="margin-top:0">Pregunta</label><textarea id="tF" rows="3"></textarea><label for="tR">Respuesta</label><textarea id="tR" rows="3"></textarea><label for="tQ">Nota o truco para recordarla (opcional)</label><input type="text" id="tQ" autocomplete="off"><div class="btns"><button class="btn pri" id="tG">Guardar</button>${x ? '<button class="btn danger" id="tB">Eliminar</button>' : ''}</div>`); if (x) { $('#tF').value = x.f; $('#tR').value = x.r; $('#tQ').value = x.q || ''; }
    $('#tG').onclick = async () => { buzz(); const f = $('#tF').value.trim(), r = $('#tR').value.trim(); if (!f || !r) { toast('Faltan la pregunta o la respuesta'); return; } if (x) Object.assign(x, { f, r, q: $('#tQ').value.trim(), u: Date.now() }); else T.cartas.push({ id: uid(), m: m.id, f, r, q: $('#tQ').value.trim(), v: Date.now(), iv: 0, e: 2.5, n: 0, l: 0, u: Date.now() }); await guardar(); if (R && R.abierta) { $('#hojaX').classList.remove('open'); carta(); } else ver(m); toast('Guardada', 1200); }; if ($('#tB')) $('#tB').onclick = async () => { buzz(); T.cartas = T.cartas.filter(c => c !== x); await guardar(); if (R && R.abierta) { $('#hojaX').classList.remove('open'); ses.cola.shift(); carta(); } else ver(m); };
  }

  /* ---------- crear ---------- */
  async function crear() {
    const b = await ctx.BIB(), bl = await b.lista(), docs = await (await ctx.mod('documentos')).todos();
    hoja('Crear tarjetas', `<label for="tDe" style="margin-top:0">¿De dónde salen?</label><select id="tDe"><option value="tema">De un tema</option>${bl.length ? `<optgroup label="Tu biblioteca">${bl.map(d => `<option value="b:${d.id}">${esc(d.corto)}</option>`).join('')}</optgroup>` : ''}${docs.length ? `<optgroup label="Tus documentos">${docs.slice(0, 20).map(d => `<option value="d:${d.id}">${esc(d.titulo)}</option>`).join('')}</optgroup>` : ''}<option value="texto">De un texto que pego</option></select><div id="tCampo"><label for="tTema">Tema</label><textarea id="tTema" rows="3" placeholder="Ej.: inspección de eslingas y grilletes; phrasal verbs para reuniones; leyes de Kirchhoff"></textarea></div><label for="tN">¿Cuántas?</label><select id="tN"><option>8</option><option selected>12</option><option>20</option></select><div class="btns"><button class="btn pri" id="tCr">Crear</button><button class="btn" id="tMan">Escribirlas yo</button></div>${bl.length ? '' : '<div class="hint">Si cargas la Ley 29783 o tus instructivos en la Biblioteca, las tarjetas salen de ahí con su artículo.</div>'}`);
    const de = $('#tDe'); de.onchange = () => { const v = de.value; $('#tCampo').hidden = /^[bd]:/.test(v); $('#tCampo label').textContent = v === 'texto' ? 'Texto' : 'Tema'; $('#tTema').placeholder = v === 'texto' ? 'Pega aquí tus apuntes' : 'Ej.: inspección de eslingas y grilletes'; };
    $('#tMan').onclick = async () => { buzz(); await cargar(); const t = prompt('Nombre del mazo', 'Mis tarjetas'); if (!t || !t.trim()) return; const m = mazo(t.trim()); await guardar(); editar(null, m); if (L && L.abierta) lista(); };
    $('#tCr').onclick = async () => { buzz(); const v = de.value, n = +$('#tN').value, t = $('#tTema').value.trim(); if (!/^[bd]:/.test(v) && t.length < 4) { toast(v === 'texto' ? 'Pega el texto primero' : 'Escribe el tema'); return; } if (v === 'tema') return generar({ nombre: t.split(/[.;\n]/)[0], tema: t, n }); if (v === 'texto') return generar({ nombre: t.split(/[.\n]/)[0].slice(0, 50), texto: t, n }); if (v[0] === 'd') { const d = docs.find(x => x.id === v.slice(2)); return generar({ nombre: d.titulo, texto: d.md, n }); } const d = bl.find(x => x.id === v.slice(2)); generar({ nombre: d.corto, bib: d, n }); };
  }
  const crearDe = async (texto, titulo) => { await cargar(); return generar({ nombre: (titulo || 'Repaso').slice(0, 60), texto, n: Math.max(5, Math.min(14, Math.round(texto.length / 260))) }); };
  function mazo(n) { n = n.replace(/\s+/g, ' ').trim().slice(0, 60) || 'Repaso'; let m = T.mazos.find(x => x.n.toLowerCase() === n.toLowerCase()); if (!m) { m = { id: uid(), n: n[0].toUpperCase() + n.slice(1), c: Date.now() }; T.mazos.unshift(m); } return m; }
  async function generar({ nombre, tema, texto, bib, n }) {
    await cargar(); if (!ctx.Net.up) { toast('Para crear las tarjetas necesito internet', 3500); return; }
    const c = hoja('Crear tarjetas', '<div class="tEsp"><b>Leyendo y escogiendo lo importante…</b><p id="tAv"></p></div>'); let l = []; const en = ctx.S.mode === 'ingles' && !bib;
    try {
      if (bib) {   // de la norma: cada tarjeta guarda de qué artículo salió
        const ch = JSON.parse(await (await ctx.BIB()).texto(bib.id)), usados = new Set(T.cartas.map(x => x.fid).filter(Boolean)), libre = ch.filter(x => !usados.has(x.id)), lib = [{ ...bib, chunks: libre.length > 6 ? libre : ch }], fr = B.elegirParaExamen(lib, Math.ceil(n * .75), {}); if (!fr.length) throw new Error('no encontré artículos con suficiente texto');
        for (let i = 0; i < fr.length; i += 6) { const g = fr.slice(i, i + 6); $('#tAv') && ($('#tAv').textContent = `${l.length} de ${n}`); const r = await ctx.pregunta('', `Crea ${Math.min(n - l.length, Math.ceil(g.length * 1.4))} tarjetas de repaso para un supervisor de seguridad en Perú, solo con estos extractos de «${bib.corto}». Agrega en cada una "i": el número del extracto del que sale. En la pregunta di el tema, no el número del artículo.\n\n${g.map((f, k) => `[${k + 1}] ${B.etiqueta({ ...f, corto: bib.corto })}\n${f.x.slice(0, 1100)}`).join('\n\n')}\n\n${REGLA.replace('{"p"', '{"i":1,"p"')}`, { json: true, priv: ctx.S.priv !== false, ms: 80000 }); for (const x of leerTarjetas(r)) { const f = g[x.i - 1]; if (f && l.length < n) l.push({ ...x, q: B.etiqueta({ ...f, corto: bib.corto }), fid: f.id }); } }
      } else {
        const que = texto ? `con este texto:\n---\n${texto.slice(0, 14000)}\n---` : `sobre: ${tema}. Elige lo que más conviene recordar, de lo básico a lo práctico.`; const r = await ctx.pregunta('', `Crea ${n} tarjetas de repaso ${que}\n${en ? 'Son para practicar inglés: la pregunta va en español (o la frase en inglés con un hueco ___), la respuesta en inglés, y "c" es una frase de ejemplo en inglés.\n' : 'En español.\n'}${REGLA}`, { json: true, ms: 80000, effort: 'medium' }); l = leerTarjetas(r, n);
      }
      if (!l.length) throw new Error('la IA no devolvió tarjetas válidas; prueba otra vez');
    } catch (e) { toast('No pude crearlas: ' + (e.message || e), 5000); $('#hojaX').classList.remove('open'); return; }
    if (!$('#hojaX').classList.contains('open')) ctx.openSheet('hojaX');
    $('#hojaT').textContent = `${l.length} tarjetas listas`; c.innerHTML = `<label for="tNom" style="margin-top:0">Mazo</label><input type="text" id="tNom" autocomplete="off" maxlength="60"><div class="hint">Quita las que no te sirvan.</div><div class="tPre">${l.map((x, i) => `<label class="op"><input type="checkbox" data-i="${i}" checked><span><b>${esc(x.f)}</b><small>${esc(x.r)}</small>${x.q ? `<small class="q">${esc(x.q)}</small>` : ''}</span></label>`).join('')}</div><div class="btns"><button class="btn pri" id="tOk">Guardar tarjetas</button></div>`; $('#tNom').value = nombre.slice(0, 60);
    $('#tOk').onclick = async () => { buzz(20); const s = [...c.querySelectorAll('[data-i]:checked')].map(x => l[+x.dataset.i]); if (!s.length) { toast('No dejaste ninguna'); return; } const m = mazo($('#tNom').value); const t = Date.now(); for (const x of s) T.cartas.push({ id: uid(), m: m.id, f: x.f, r: x.r, q: x.q, ...(x.fid ? { fid: x.fid } : {}), v: t, iv: 0, e: 2.5, n: 0, l: 0, u: t }); await guardar(); $('#hojaX').classList.remove('open'); ctx.emote('alegre'); await lista(); toast(`Guardé ${s.length} tarjeta${s.length > 1 ? 's' : ''}. Haz el primer repaso ahora: ${s.length < 6 ? 'es un minuto' : `son unos ${Math.round(s.length / 4)} minutos`}.`, 3500); };
  }

  /* ---------- repasar ---------- */
  async function repasar(m, igual) {
    await cargar(); let l = igual ? T.cartas.filter(c => c.m === m) : vence(m); if (!l.length) { toast('No hay tarjetas por repasar'); return lista(); }
    l = l.map(c => [Math.random(), c]).sort((a, b) => a[0] - b[0]).map(x => x[1]).slice(0, 40); ses = { cola: l, tot: l.length, bien: 0, mal: new Set(), n: 0 };
    R = ctx.vista('vRep', 'Repaso', { atras: () => { document.removeEventListener('keydown', tecla); R.cerrar(); } }); R.el._cierra = () => document.removeEventListener('keydown', tecla); R.acc.innerHTML = `<button class="ib" aria-label="Editar tarjeta">${ic('pencil')}</button>`; R.acc.firstChild.onclick = () => { buzz(); const c = ses.cola[0]; if (c) editar(c, T.mazos.find(x => x.id === c.m)); }; R.abrir(); document.removeEventListener('keydown', tecla); document.addEventListener('keydown', tecla); carta();
  }
  const tecla = e => { if (!R || !R.abierta || e.target.closest('input,textarea') || document.querySelector('.sheet.open,#buscador.open,#menu.open')) return; if (e.key === ' ' || e.key === 'Enter') { const b = $('#tVe'); if (b) { e.preventDefault(); b.click(); } else if (e.key === ' ') { e.preventDefault(); notar(2); } } else if (/^[1-4]$/.test(e.key) && !$('#tVe')) notar(+e.key - 1); };
  function barra() { const h = ses.tot - new Set(ses.cola.map(c => c.id)).size; return `<div class="tPro" role="progressbar" aria-valuemin="0" aria-valuemax="${ses.tot}" aria-valuenow="${h}">${Array.from({ length: ses.tot }, (_, i) => `<i class="${i < h ? 'ya' : ''}"></i>`).join('')}</div>`; }
  function carta() {
    const c = ses.cola[0]; if (!c) return fin(); R.titulo((T.mazos.find(m => m.id === c.m) || {}).n || 'Repaso'); R.acc.hidden = false;
    R.cuerpo.innerHTML = `${barra()}<div class="tCar"><p class="tF">${esc(c.f)}</p><button class="ib" id="tOi" aria-label="Escuchar">${ic('volume-2', 'ch')}</button></div><div class="tAcc"><button class="btn pri" id="tVe">Ver respuesta</button></div>`;
    $('#tOi').onclick = () => { buzz(); decir(c.f); }; $('#tVe').onclick = () => { buzz(); voltear(c); };
  }
  function decir(t) { ctx.Speaker.stop(); ctx.Voice.unlock(); ctx.Speaker.push(t); }
  function voltear(c) {
    R.cuerpo.querySelector('.tCar').insertAdjacentHTML('beforeend', `<div class="tResp"><p>${esc(c.r)}</p>${c.q ? (c.fid ? `<button class="tCit">${esc(c.q)}</button>` : `<small>${esc(c.q)}</small>`) : ''}</div>`); const k = R.cuerpo.querySelector('.tCit'); if (k) k.onclick = async () => (await ctx.BIB()).leer({ id: c.fid }); $('#tOi').onclick = () => { buzz(); decir(c.r); };
    R.cuerpo.querySelector('.tAcc').innerHTML = `<div class="tNot">${['Otra vez', 'Difícil', 'Bien', 'Fácil'].map((t, i) => `<button data-n="${i}" class="${i === 2 ? 'on' : ''}"><b>${t}</b><small>${plazo(c, i)}</small></button>`).join('')}</div>`; R.cuerpo.querySelectorAll('[data-n]').forEach(b => b.onclick = () => notar(+b.dataset.n));
  }
  async function notar(n) {
    const c = ses.cola.shift(); if (!c) return; buzz(n ? 10 : [20, 40, 20]); Object.assign(c, siguiente(c, n, Date.now(), Math.random())); ses.n++; if (n === 0) { ses.mal.add(c.id); ses.cola.splice(Math.min(4, ses.cola.length), 0, c); } else if (!ses.mal.has(c.id)) ses.bien++; ctx.anotar('tarjetas'); await guardar(); carta();
  }
  function fin() {
    const t = ses.tot, p = ses.bien / t; document.removeEventListener('keydown', tecla); R.titulo('Repaso terminado'); R.acc.innerHTML = ''; ctx.emote('salto');
    R.cuerpo.innerHTML = `<div class="tFin"><b>${ses.bien} de ${t}</b><span>a la primera</span><p>${p === 1 ? 'Las tienes todas. Voy a espaciarlas más.' : p >= .7 ? 'Buen repaso. Las que fallaste vuelven pronto.' : 'Costaron, y por eso sirve: mañana vas a recordar bastante más.'}</p><p>El próximo repaso toca ${prox() || 'cuando crees más tarjetas'}.</p><div class="btns"><button class="btn pri" id="tCe">Listo</button></div></div>`; $('#tCe').onclick = () => { buzz(); R.cerrar(); if (!L || !L.abierta) lista(); };
  }
  /* mazos completos para tus otros equipos. Se cambia sobre lo que ya está en memoria: un repaso a medias no pisa lo que llega */
  const mazos = async () => { if (!T) await cargar(); return T.mazos.map(m => ({ m, c: T.cartas.filter(c => c.m === m.id).sort((a, b) => (a.id < b.id ? -1 : 1)) })); };
  async function recibir(id, x) { if (!T) await cargar(); const ids = new Set(x ? x.c.map(c => c.id) : []); T.cartas = T.cartas.filter(c => c.m !== id || ids.has(c.id)); if (!x) T.mazos = T.mazos.filter(m => m.id !== id); else { const m = T.mazos.find(y => y.id === id); if (m) Object.assign(m, x.m); else T.mazos.push(x.m); for (const c of x.c) { const y = T.cartas.find(z => z.id === c.id); if (y) Object.assign(y, c); else T.cartas.push(c); } } await guardar(); }
  return { mazos, recibir, get repasando() { return !!(ses && R && R.abierta); }, lista, repasar, crear, crearDe, cargar, todas: async () => { await cargar(); return T; } };
}
