/* Colita · Biblioteca en la app (v2.8): cargar normas e instructivos, buscarlos sin internet, citarlos y tomar examen */
import * as B from './biblio.js';

const NORMAS = [
  ['Ley 29783 y D.S. 005-2012-TR, edición actualizada de El Peruano', 'https://diariooficial.elperuano.pe/Normas/obtenerDocumento?idNorma=38'],
  ['Ley 29783, Ley 30222, D.S. 005-2012-TR y sus modificatorias, por separado (gob.pe)', 'https://www.gob.pe/institucion/servir/informes-publicaciones/3572362-normatividad-relacionada-a-la-seguridad-y-salud-en-el-trabajo-sst'],
  ['D.S. 024-2016-EM, seguridad en minería (El Peruano)', 'https://busquedas.elperuano.pe/dispositivo/NL/1409579-1']
];
const RX_WEB2 = /\b(vigente|vigencia|actualizad|modificatori|modificad|[uú]ltim[ao]s?|nuev[ao]s?|noticias?|internet|b[uú]sca(lo|me)?)\b/i;

export function make(ctx) {
  const { $, esc, toast, buzz, kvGet, kvSet, onChange = () => {} } = ctx;
  let idx = [], cache = new Map(), fallos = {}, listo = null;
  const cargar = () => listo || (listo = (async () => { idx = (await kvGet('biblio:idx')) || []; fallos = (await kvGet('biblio:fallos')) || {}; })());
  const guardarIdx = async () => { await kvSet('biblio:idx', idx); };
  async function chunks(id) { if (!cache.has(id)) { const d = await kvGet('biblio:doc:' + id); cache.set(id, (d && d.chunks) || []); } return cache.get(id); }
  async function libs(solo) { await cargar(); const out = []; for (const d of idx) if (!solo || solo.includes(d.id)) out.push({ ...d, chunks: await chunks(d.id) }); return out.filter(l => l.chunks.length); }

  /* ---------- cargar ---------- */
  async function docxPaginas(file) {
    const JSZip = await ctx.zip(); const z = await JSZip.loadAsync(file); const f = z.file('word/document.xml'); if (!f) throw new Error('no es un Word válido');
    const x = new DOMParser().parseFromString(await f.async('string'), 'application/xml'); const out = []; const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    for (const p of x.getElementsByTagNameNS(W, 'p')) {
      let t = ''; for (const n of p.getElementsByTagNameNS(W, '*')) { if (n.localName === 't') t += n.textContent; else if (n.localName === 'tab') t += ' '; else if (n.localName === 'br') t += '\n'; } t = t.trim(); if (!t) { out.push(''); continue; }
      const st = p.getElementsByTagNameNS(W, 'pStyle')[0], v = st ? st.getAttributeNS(W, 'val') || st.getAttribute('w:val') || '' : '';
      // Word numera los títulos por su cuenta y ese número no está en el texto: se cita el título, no un numeral inventado
      out.push(/^(heading|t[ií]?tulo|ttulo)\s?\d/i.test(v) && !/^\d/.test(t) && !/^(art[ií]culo|cap[ií]tulo|t[ií]tulo|anexo)/i.test(t) && t.length < 120 ? '§§ ' + t : t);
    }
    return [{ n: null, text: out.join('\n') }];
  }
  async function huella(bytes) { const h = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)); return [...h.slice(0, 8)].map(b => b.toString(16).padStart(2, '0')).join(''); }
  async function agregar(file, prog = () => {}) {
    await cargar(); const bytes = file.bytes instanceof Uint8Array ? file.bytes : new Uint8Array(await file.arrayBuffer()), name = file.name || 'Documento', id = await huella(bytes);
    if (idx.some(d => d.id === id)) return { ya: true, doc: idx.find(d => d.id === id) };
    let pages, viaOcr = 0;
    if (/\.docx$/i.test(name)) pages = await docxPaginas(new Blob([bytes]));
    else if (/\.(txt|md)$/i.test(name)) pages = [{ n: null, text: new TextDecoder().decode(bytes) }];
    else if (/\.pdf$/i.test(name) || (bytes[0] === 0x25 && bytes[1] === 0x50)) { const r = await (await ctx.pdf()).pages(bytes, prog); pages = r.pages; viaOcr = r.viaOcr; }
    else throw new Error('solo leo PDF, Word (.docx) y texto');
    prog('Ordenando por artículo…'); const r = B.trocear(id, pages); if (r.chars < 80) throw new Error('no encontré texto legible en el documento');
    const doc = { id, nombre: name, corto: B.nombreCorto(name, r.normas), n: r.chunks.length, arts: r.arts, normas: r.normas, pag: pages[0] && pages[0].n != null ? pages.length : 0, hash: id, ocr: viaOcr, t: Date.now() };
    await kvSet('biblio:doc:' + id, { chunks: r.chunks }); cache.set(id, r.chunks); idx.push(doc); await guardarIdx(); onChange(); return { doc };
  }
  async function borrar(id) { await cargar(); idx = idx.filter(d => d.id !== id); cache.delete(id); await kvSet('biblio:doc:' + id, null); await guardarIdx(); onChange(); }
  async function renombrar(id, corto) { const d = idx.find(x => x.id === id); if (!d || !corto.trim()) return; d.corto = corto.trim().slice(0, 60); await guardarIdx(); onChange(); }

  /* ---------- turno de conversación ---------- */
  async function paraTurno(texto, previo, modo, nombre) {
    await cargar(); const pide = B.pideBiblio(texto), norma = B.RX_NORMA.test(texto); if (!idx.length) return pide ? { vacia: true } : null;
    if (modo !== 'sst' && !pide && !norma) return null;
    const ls = await libs(); let b = B.buscar(ls, texto);
    if (previo && B.tokens(texto).length < 7 && !b.seguro) { const b2 = B.buscar(ls, previo.slice(0, 300) + ' ' + texto); if (b2.seguro) b = b2; }   // "¿y en cuántos días?" sigue el tema anterior
    if (!b.hits.length || !(b.seguro || pide || norma || b.cob >= 0.34)) return null;
    return { hits: b.hits, seguro: b.seguro, web: RX_WEB2.test(texto), extra: B.contexto(b.hits, { seguro: b.seguro, nombre }) };
  }
  /* respuesta de la IA → texto limpio + citas para guardar en la conversación */
  function cerrar(texto, hits) {
    const c = B.revisarCitas(texto, hits);
    return { texto: c.texto + (c.raros.length ? `\n\nOjo: mencioné ${c.raros.length === 1 ? 'el artículo' : 'los artículos'} ${c.raros.join(', ')} y no ${c.raros.length === 1 ? 'está' : 'están'} en los extractos. Verifícalo antes de usarlo.` : ''), citas: c.usados.map(i => ({ n: i + 1, e: B.etiqueta(hits[i]), id: hits[i].id })) };
  }
  function pintar(el, citas) {
    if (!citas || !citas.length) return;
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), ns = []; while (w.nextNode()) if (/\[\d{1,2}\]/.test(w.currentNode.data)) ns.push(w.currentNode);
    for (const n of ns) { const fr = document.createDocumentFragment(); n.data.split(/(\[\d{1,2}\])/).forEach(p => { const m = /^\[(\d+)\]$/.exec(p), c = m && citas.find(x => x.n === +m[1]); if (!c) { fr.append(p); return; } const b = document.createElement('button'); b.className = 'cit'; b.textContent = c.n; b.setAttribute('aria-label', 'Leer ' + c.e); b.onclick = () => leer(c); fr.append(b); }); n.replaceWith(fr); }
    const d = document.createElement('div'); d.className = 'src bib'; d.innerHTML = '<span>En tu biblioteca:</span>'; for (const c of citas) { const b = document.createElement('button'); b.textContent = `${c.n}. ${c.e}`; b.onclick = () => leer(c); d.append(b); }
    const say = el.querySelector(':scope > .say'); if (say) say.before(d); else el.append(d);
  }
  async function leer(c) {
    buzz(); const doc = String(c.id).split(':')[0]; const l = await chunks(doc); const i = l.findIndex(x => x.id === c.id);
    if (i < 0) { toast('Ese documento ya no está en tu biblioteca'); return; }
    // el artículo completo, aunque esté partido en varios trozos
    const ch = l[i]; let a = i, b = i; if (ch.a) { while (a > 0 && l[a - 1].a === ch.a && l[a - 1].d === ch.d && l[a].k > 0) a--; while (b < l.length - 1 && l[b + 1].a === ch.a && l[b + 1].d === ch.d && l[b + 1].k > 0) b++; }
    const d = idx.find(x => x.id === doc) || {}; const u = l[b];
    $('#bibLeeT').textContent = B.etiqueta({ ...ch, corto: d.corto, p: l[a].p, q: u.q }); $('#bibLeeS').textContent = [ch.s, d.nombre].filter(Boolean).join(' · ');
    const box = $('#bibLeeX'); box.innerHTML = l.slice(a, b + 1).map((x, k) => `<div class="${a + k === i ? 'aqui' : ''}">${esc(x.x).replace(/\n/g, '<br>')}</div>`).join(''); ctx.open('bibLee'); const h = box.querySelector('.aqui'); if (h && b > a) h.scrollIntoView({ block: 'center' });
  }

  /* ---------- hoja Biblioteca ---------- */
  function lista() {
    const box = $('#bibList'); $('#bibQ').parentElement.hidden = !idx.length; $('#bibExamen').hidden = !idx.length;
    box.innerHTML = idx.length ? idx.map(d => `<div class="remRow" data-id="${d.id}"><div class="t"><b>${esc(d.corto)}</b><small>${d.arts ? d.arts + ' artículos' : d.n + ' secciones'}${d.pag ? ` · ${d.pag} ${d.pag === 1 ? "pág." : "págs."}` : ''}${d.ocr ? ` · ${d.ocr} leídas por foto` : ''}<br>${esc(d.nombre)}</small></div><div class="a"><button data-a="ren">Nombre</button><button data-a="del">Borrar</button></div></div>`).join('')
      : '<div class="hint" style="font-size:14px">Agrega la Ley 29783, su reglamento o tus instructivos. Colita los lee en este teléfono, los ordena por artículo y responde con la cita y la página.</div>';
    box.querySelectorAll('[data-a]').forEach(b => b.onclick = async () => { buzz(); const id = b.closest('.remRow').dataset.id, d = idx.find(x => x.id === id); if (b.dataset.a === 'del') { if (confirm(`¿Quitar «${d.corto}» de tu biblioteca?${ctx.enTodos ? ctx.enTodos() : ''}`)) { await borrar(id); lista(); } } else { const v = prompt('¿Cómo quieres que Colita lo cite?', d.corto); if (v) { await renombrar(id, v); lista(); } } });
    $('#bibLinks').innerHTML = NORMAS.map(([t, u]) => `<div style="margin-top:8px"><a href="${u}" target="_blank" rel="noopener">${esc(t)}</a></div>`).join('') + '<div style="margin-top:8px">Para Lote 88 agrega también el D.S. 043-2007-EM, el reglamento de seguridad de hidrocarburos. El D.S. 024-2016-EM es de minería.</div>';
  }
  async function verBusqueda() {
    const q = $('#bibQ').value.trim(), box = $('#bibRes'); if (q.length < 3) { box.innerHTML = ''; return; }
    const { hits } = B.buscar(await libs(), q, { k: 6 }); if ($('#bibQ').value.trim() !== q) return;
    box.innerHTML = hits.length ? hits.map((h, i) => `<button class="bibHit" data-i="${i}"><b>${esc(B.etiqueta(h))}</b>${h.t && h.a ? `<i>${esc(h.t)}</i>` : ''}<span>${esc(h.x.slice(0, 210))}${h.x.length > 210 ? '…' : ''}</span></button>`).join('') : '<div class="hint">No encontré eso en tu biblioteca.</div>';
    box.querySelectorAll('.bibHit').forEach(b => b.onclick = () => leer(hits[+b.dataset.i]));
  }
  async function subir(files) {
    const prog = t => { $('#bibEst').textContent = t; }; $('#bibAdd').disabled = true; let ok = 0;
    for (const f of files) { prog(`Abriendo ${f.name}…`); try { const r = await agregar(f, prog); if (r.ya) toast(`«${r.doc.corto}» ya estaba en tu biblioteca`, 3500); else ok++; } catch (e) { toast(`${f.name}: ${e.message || e}`, 6000); } }
    $('#bibAdd').disabled = false; prog(''); lista(); if (ok) toast(ok === 1 ? 'Listo, ya puedes preguntarme' : `Agregué ${ok} documentos`, 3000);
  }
  let t; function conectar() {
    $('#bibAdd').onclick = () => { buzz(); $('#bibFile').click(); }; $('#bibFile').onchange = e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) subir(f); };
    $('#bibQ').oninput = () => { clearTimeout(t); t = setTimeout(verBusqueda, 180); }; $('#bibExamen').onclick = () => { buzz(); prepararExamen(); };
  }
  conectar();
  async function abrir() { await cargar(); lista(); $('#bibRes').innerHTML = ''; $('#bibQ').value = ''; ctx.open('bibSheet'); }

  /* ---------- examen ---------- */
  let ex = null;
  async function prepararExamen() {
    await cargar(); if (!idx.length) { abrir(); return; }
    $('#exT').textContent = 'Examen'; $('#exBody').innerHTML = `<label for="exDoc">¿De qué documento?</label><select id="exDoc"><option value="">Toda mi biblioteca</option>${idx.map(d => `<option value="${d.id}">${esc(d.corto)}</option>`).join('')}</select><label for="exN">Preguntas</label><select id="exN"><option>5</option><option>10</option></select><div class="hint">Las preguntas salen de tus documentos y cada respuesta trae su artículo. Lo que falles volverá a salir.</div><div class="btns"><button class="btn pri" id="exGo">Empezar</button></div>`;
    ctx.open('exSheet'); $('#exGo').onclick = () => { buzz(); empezar($('#exDoc').value, +$('#exN').value); };
  }
  async function empezar(doc, n) {
    if (!ctx.online()) { toast('Para crear las preguntas necesito internet', 4000); return; }
    const fr = B.elegirParaExamen(await libs(doc ? [doc] : null), n, fallos); if (!fr.length) { toast('No encontré artículos con suficiente texto', 4000); return; }
    $('#exBody').innerHTML = `<div class="hint" style="font-size:15px;padding:20px 0">Leyendo ${fr.length} artículos y preparando las preguntas…</div>`; let ps = [];
    for (let i = 0; i < fr.length; i += 5) { const g = fr.slice(i, i + 5); try { ps.push(...B.leerExamen(await ctx.ask(B.promptExamen(g)), g)); } catch (e) { if (!ps.length && i + 5 >= fr.length) { toast('No pude crear el examen: ' + (e.message || e), 5000); prepararExamen(); return; } } }
    if (!ps.length) { toast('La IA no devolvió preguntas válidas. Prueba otra vez.', 4500); prepararExamen(); return; } ex = { ps, i: 0, ok: 0, mal: [] }; pregunta();
  }
  function pregunta() {
    const p = ex.ps[ex.i]; $('#exT').textContent = `Pregunta ${ex.i + 1} de ${ex.ps.length}`;
    $('#exBody').innerHTML = `<p class="exP">${esc(p.pregunta)}</p><div class="exO">${p.opciones.map((o, i) => `<button data-i="${i}">${esc(o)}</button>`).join('')}</div><div id="exR" aria-live="polite"></div>`;
    $('#exBody').querySelectorAll('.exO button').forEach(b => b.onclick = async () => {
      if (b.parentElement.classList.contains('ya')) return; const i = +b.dataset.i, bien = i === p.correcta; buzz(bien ? 15 : [30, 50, 30]); b.parentElement.classList.add('ya');
      b.parentElement.children[p.correcta].classList.add('ok'); if (!bien) b.classList.add('no'); if (bien) ex.ok++; else ex.mal.push(p.frag);
      const k = p.frag.id; if (bien) { if (fallos[k]) fallos[k]--; if (!fallos[k]) delete fallos[k]; } else fallos[k] = (fallos[k] || 0) + 1; kvSet('biblio:fallos', fallos);
      $('#exR').innerHTML = `<p><b>${bien ? 'Correcto.' : 'No era esa.'}</b> ${esc(p.porque)}</p><div class="btns"><button class="btn" id="exLee">${esc(B.etiqueta(p.frag))}</button><button class="btn pri" id="exSig">${ex.i + 1 < ex.ps.length ? 'Siguiente' : 'Ver resultado'}</button></div>`;
      $('#exLee').onclick = () => leer(p.frag); $('#exSig').onclick = () => { buzz(); ex.i++; if (ex.i < ex.ps.length) pregunta(); else resultado(); }; $('#exSig').scrollIntoView({ block: 'nearest' });
    });
  }
  function resultado() {
    const n = ex.ps.length; $('#exT').textContent = 'Resultado';
    $('#exBody').innerHTML = `<p class="exP">Acertaste ${ex.ok} de ${n}</p>${ex.mal.length ? `<div class="hint" style="font-size:14px">Repasa:</div>${ex.mal.map((f, i) => `<button class="bibHit" data-i="${i}"><b>${esc(B.etiqueta(f))}</b><i>${esc(f.t || '')}</i></button>`).join('')}` : '<div class="hint" style="font-size:14px">Dominaste este bloque.</div>'}<div class="btns"><button class="btn pri" id="exOtra">Otro examen</button><button class="btn" data-close>Cerrar</button></div>`;
    $('#exBody').querySelectorAll('.bibHit').forEach(b => b.onclick = () => leer(ex.mal[+b.dataset.i])); $('#exOtra').onclick = () => { buzz(); prepararExamen(); }; if (ctx.onExamen) ctx.onExamen(ex.ok, n, ex.mal.map(f => B.etiqueta(f)));
  }

  return { abrir, agregar, paraTurno, cerrar, pintar, leer, examen: prepararExamen, vacia: async () => { await cargar(); return !idx.length; },
    /* para sincronizar y para la copia de seguridad */
    lista: async () => { await cargar(); return idx; }, texto: async id => JSON.stringify(await chunks(id)),
    async recibir(l) { await cargar(); const ids = new Set(l.map(d => d.id)); for (const d of idx.slice()) if (!ids.has(d.id)) { cache.delete(d.id); await kvSet('biblio:doc:' + d.id, null); } idx = l.map(d => ({ ...idx.find(x => x.id === d.id), ...d })); await guardarIdx(); if ($('#bibSheet').classList.contains('open')) lista(); },
    async poner(d, json) { await cargar(); const c = JSON.parse(json); await kvSet('biblio:doc:' + d.id, { chunks: c }); cache.set(d.id, c); idx = [...idx.filter(x => x.id !== d.id), d]; await guardarIdx(); if ($('#bibSheet').classList.contains('open')) lista(); },
    async sacar(id) { await cargar(); cache.delete(id); await kvSet('biblio:doc:' + id, null); idx = idx.filter(x => x.id !== id); await guardarIdx(); if ($('#bibSheet').classList.contains('open')) lista(); },
    async ponerTexto(id, json) { const c = JSON.parse(json); await kvSet('biblio:doc:' + id, { chunks: c }); cache.set(id, c); }, tiene: async id => (await chunks(id)).length > 0,
    async exportar() { await cargar(); const docs = {}; for (const d of idx) docs[d.id] = await chunks(d.id); return { idx, docs }; },
    async importar(b) { await cargar(); for (const d of (b && b.idx) || []) if (!idx.some(x => x.id === d.id) && b.docs[d.id]) { await kvSet('biblio:doc:' + d.id, { chunks: b.docs[d.id] }); idx.push(d); } await guardarIdx(); }
  };
}
