/* Colita · documentos (v3.0)
   Lo que Colita redacta queda en su propia página: se edita tocando el texto, se le piden cambios a la IA (a todo o
   solo a lo seleccionado), guarda versiones y sale a Word o PDF con tu membrete. También trae el modo para dar la charla. */

/* ---------- lo que se ve en pantalla → Markdown ---------- */
const limpioT = s => s.replace(/\u00a0/g, ' ').replace(/\u200b/g, '');
function enLinea(n, celda) {
  let o = '';
  for (const c of n.childNodes) {
    if (c.nodeType === 3) { o += limpioT(c.data).replace(/\n+/g, ' ').replace(/([*`~]|\\)/g, '\\$1').replace(celda ? /\|/g : /(?!)/g, '\\|'); continue; }
    if (c.nodeType !== 1) continue; const t = c.tagName;
    if (c.dataset && c.dataset.tex !== undefined) { o += `$${c.dataset.tex}$`; continue; }
    if (t === 'BR') { o += celda ? '<br>' : '\n'; continue; } if (t === 'INPUT' || t === 'UL' || t === 'OL') continue;
    if (t === 'CODE') { o += '`' + limpioT(c.textContent) + '`'; continue; }
    const x = enLinea(c, celda), f = window.getComputedStyle ? c.style : {}; const marca = (m, s) => { const k = /^(\s*)([\s\S]*?)(\s*)$/.exec(s); return k[2] ? k[1] + m + k[2] + m + k[3] : s; };
    if (t === 'B' || t === 'STRONG' || /^(bold|[6-9]00)$/.test(f.fontWeight || '')) o += marca('**', x); else if (t === 'I' || t === 'EM' || f.fontStyle === 'italic') o += marca('*', x); else if (t === 'S' || t === 'DEL' || t === 'STRIKE') o += marca('~~', x);
    else if (t === 'A' && /^(https?:|mailto:|tel:)/.test(c.getAttribute('href') || '')) o += `[${x}](${c.getAttribute('href')})`; else o += x + (/^(DIV|P)$/.test(t) && c.nextSibling ? '\n' : '');
  }
  return o;
}
export function aMarkdown(raiz) {
  const B = [];
  const lista = (l, niv) => [...l.children].filter(x => x.tagName === 'LI').flatMap((li, i) => { const chk = l.classList.contains('chk') || li.querySelector(':scope > input[type=checkbox]'), k = li.querySelector(':scope > input[type=checkbox]'), m = l.tagName === 'OL' ? `${(+l.getAttribute('start') || 1) + i}.` : '-'; const t = enLinea(li).trim().replace(/\n+/g, ' '); const s = [...li.children].filter(x => /^(UL|OL)$/.test(x.tagName)).flatMap(x => lista(x, niv + 1)); return [`${'   '.repeat(niv)}${m} ${chk ? `[${k && (k.checked || k.hasAttribute('checked') && k.checked !== false) ? 'x' : ' '}] ` : ''}${t}`, ...s]; });
  const tabla = t => { const F = [...t.querySelectorAll('tr')].map(r => [...r.children].map(c => enLinea(c, true).trim().replace(/\n/g, ' '))); if (!F.length) return ''; const al = [...(t.querySelector('tr').children)].map(c => c.classList.contains('num') ? '---:' : '---'); return [`| ${F[0].join(' | ')} |`, `| ${al.join(' | ')} |`, ...F.slice(1).map(r => `| ${r.join(' | ')} |`)].join('\n'); };
  const rec = n => { let suelto = ''; const cierra = () => { if (suelto.trim()) B.push(suelto.trim()); suelto = ''; };
    for (const c of n.childNodes) {
      if (c.nodeType === 3) { suelto += limpioT(c.data).replace(/\s+/g, ' '); continue; } if (c.nodeType !== 1) continue; const t = c.tagName;
      if (c.dataset.md !== undefined) { cierra(); B.push(c.dataset.md); continue; }
      const h = /^H([1-6])$/.exec(t); if (h) { cierra(); const x = enLinea(c).trim().replace(/\n+/g, ' ').replace(/^\*\*(.+)\*\*$/, '$1'); if (x) B.push('#'.repeat(Math.max(2, +h[1])) + ' ' + x); continue; }
      if (t === 'UL' || t === 'OL') { cierra(); const l = lista(c, 0); if (l.length) B.push(l.join('\n')); continue; }
      if (t === 'TABLE') { cierra(); B.push(tabla(c)); continue; } if (c.classList.contains('tab')) { cierra(); const x = c.querySelector('table'); if (x) B.push(tabla(x)); continue; }
      if (t === 'BLOCKQUOTE') { cierra(); const y = aMarkdown(c); if (y) B.push(y.split('\n').map(x => '> ' + x).join('\n')); continue; }
      if (t === 'HR') { cierra(); B.push('---'); continue; }
      if (t === 'P' || t === 'DIV' || t === 'SECTION' || t === 'ARTICLE') { cierra(); if (c.querySelector('p,div,ul,ol,table,h1,h2,h3,h4,blockquote')) rec(c); else { const x = enLinea(c).split('\n').map(y => y.trim()).join('\n').trim(); if (x) B.push(x); } continue; }
      if (t === 'BR') { suelto += '\n'; continue; } const tmp = document.createElement('span'); tmp.append(c.cloneNode(true)); suelto += enLinea(tmp);
    } cierra(); };
  rec(raiz); return B.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
}

const PAL = t => (String(t || '').match(/[\p{L}\p{N}]+/gu) || []).length;
const dura = n => { const s = Math.round(n / 130 * 60); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 >= 10 ? ` ${s % 60} s` : ''}`; };
const EDITA = 'Eres Colita, editora de documentos en español de Perú. Aplicas exactamente el cambio que te piden y conservas todo lo demás igual: datos, cifras, nombres y formato Markdown (títulos ##, tablas, listas, casillas - [ ]). No inventas datos: lo que falte va como POR CONFIRMAR. No comentas ni explicas.';

export function make(ctx) {
  const { $, esc, ic, uid, buzz, toast, menu, hoja, DB } = ctx; let V = null, L = null, cur = null, ed = null, tm = 0, ocupado = null, sel = null;
  const loadJS = (u, g) => window[g] ? Promise.resolve(window[g]) : new Promise((ok, no) => { const s = document.createElement('script'); s.src = u; s.onload = () => ok(window[g]); s.onerror = () => no(new Error('no se pudo cargar ' + g)); document.head.append(s); });
  const leer = id => DB.get('doc:' + id), guardar = d => { d.m = Date.now(); return DB.set('doc:' + d.id, d); };
  const todos = async () => { const o = []; for (const k of await DB.claves('doc:')) { const d = await DB.get(k); if (d && d.id) o.push(d); } return o.sort((a, b) => b.m - a.m); };
  const cuando = t => { const d = new Date(t), h = new Date(); h.setHours(0, 0, 0, 0); return t >= h.getTime() ? 'Hoy, ' + d.toLocaleTimeString('es-PE', { hour: 'numeric', minute: '2-digit' }) : t >= h.getTime() - 864e5 ? 'Ayer' : d.toLocaleDateString('es-PE', { day: 'numeric', month: 'short', year: d.getFullYear() === h.getFullYear() ? undefined : 'numeric' }); };

  async function crear({ titulo, md = '', chat, modo }) { const m1 = /^\s*#\s+(.+)\n+/.exec(md + '\n'); if (m1) { titulo = titulo || m1[1].replace(/[*_`]/g, ''); md = md.slice(m1[0].length); } const d = { id: uid(), titulo: String(titulo || 'Documento').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Documento', md: String(md).trim(), c: Date.now(), m: Date.now(), v: [], chat: chat || null, modo: modo || ctx.S.mode }; await DB.set('doc:' + d.id, d); ctx.anotar('documentos'); return d.id; }
  const version = (d, por, nota) => { if (!d.md) return; const u = d.v[d.v.length - 1]; if (u && u.md === d.md) return; d.v.push({ t: Date.now(), md: d.md, por, nota: nota || '' }); d.v = d.v.slice(-20); };
  async function cambiar(id, md, { por = 'Colita', titulo, nota } = {}) { if (cur && cur.id === id) await yaGuarda(); const d = cur && cur.id === id ? cur : await leer(id); if (!d) return; version(d, por === 'Colita' ? 'antes del cambio' : por, nota); d.md = md.trim(); if (titulo) d.titulo = titulo.slice(0, 120); await guardar(d); if (cur && cur.id === id) pintar(); }
  async function borrar(id) { await DB.del('doc:' + id); if (cur && cur.id === id) { cur = null; V.cerrar(); } }

  /* ---------- lista ---------- */
  async function lista() {
    L = ctx.vista('vDocs', 'Documentos'); L.acc.innerHTML = `<button class="ib" aria-label="Documento nuevo">${ic('plus')}</button>`; L.acc.firstChild.onclick = () => { buzz(); nuevo(); }; L.el._refresca = lista; if (!L.abierta) L.abrir();
    const l = await todos();
    L.cuerpo.innerHTML = l.length ? l.map(d => `<div class="linD" data-id="${d.id}"><button class="fila">${ic('file-text')}<span class="t"><b>${esc(d.titulo)}</b><small>${cuando(d.m)}, ${PAL(d.md)} palabras</small></span></button><button class="ib" data-mas aria-label="Opciones">${ic('ellipsis', 'ch')}</button></div>`).join('')
      : `<div class="vacioG"><b>Tus documentos van a vivir aquí</b><p>Pídeme una charla, un informe o una carta y la dejo lista para editar y mandar en Word o PDF.</p><div class="btns"><button class="btn pri" id="dPri">Escribir el primero</button></div></div>`;
    const p = $('#dPri'); if (p) p.onclick = () => { buzz(); nuevo(); };
    L.cuerpo.onclick = e => { const r = e.target.closest('.linD'); if (!r) return; buzz(); if (e.target.closest('[data-mas]')) opciones(r.dataset.id, e.target.closest('[data-mas]'), lista); else abrir(r.dataset.id); };
  }
  async function opciones(id, ancla, alVolver) {
    const d = await leer(id); if (!d) return;
    menu([
      { ic: 'file-down', t: 'Descargar en Word', fn: () => exportar(id, 'docx') }, { ic: 'file-down', t: 'Descargar en PDF', fn: () => exportar(id, 'pdf') }, { ic: 'pencil', t: 'Firmar en PDF', d: 'Con tu firma guardada', fn: () => exportar(id, 'firma') },
      '-', { ic: 'copy', t: 'Copiar con formato', d: 'Para pegar en Word o en un correo', fn: () => ctx.copiar(`# ${d.titulo}\n\n${d.md}`) }, { ic: 'share-2', t: 'Compartir como texto', fn: () => ctx.compartirTexto(`# ${d.titulo}\n\n${d.md}`) },
      '-', { ic: 'presentation', t: 'Dar la charla', d: 'Letra grande que avanza sola, con reloj', fn: () => tele(d) }, { ic: 'volume-2', t: 'Que lo lea Colita', fn: () => { ctx.Speaker.stop(); ctx.Voice.unlock(); ctx.splitSentences(d.md, true).forEach(s => ctx.decir(s)); } }, { ic: 'layers', t: 'Hacer tarjetas de repaso', fn: async () => (await ctx.mod('tarjetas')).crearDe(d.md, d.titulo) },
      '-', d.v.length ? { ic: 'history', t: `Versiones anteriores (${d.v.length})`, fn: () => versiones(d) } : null, { ic: 'house', t: 'Membrete', d: 'Empresa, logo y autor', fn: membrete }, { ic: 'file-plus-2', t: 'Duplicar', fn: async () => { const n = await crear({ titulo: d.titulo + ' (copia)', md: d.md }); abrir(n); } },
      { ic: 'trash-2', t: 'Eliminar', mal: true, fn: async () => { if (!confirm(`¿Eliminar «${d.titulo}»?${ctx.enTodos()} No se puede deshacer.`)) return; await borrar(id); toast('Documento eliminado'); if (alVolver) alVolver(); } }
    ], { ancla, titulo: d.titulo });
  }

  /* ---------- crear uno nuevo ---------- */
  async function nuevo() {
    const X = await ctx.EX(), T = X.TEMPLATES.filter(t => t.doc);
    const c = hoja('Documento nuevo', `<label for="dPide" style="margin-top:0">¿Qué necesitas escribir?</label><textarea id="dPide" rows="4" placeholder="Ej.: una carta al administrador de Malvinas pidiendo reparar los tachos del punto verde C6, formal y de una página"></textarea><div class="btns"><button class="btn pri" id="dIA">Escribir con Colita</button><button class="btn" id="dBl">Empezar en blanco</button></div><h3>Plantillas de seguridad</h3>${T.map(t => `<button class="fila" data-t="${t.id}"><span class="t"><b>${esc(t.name)}</b><small>${esc(t.desc)}</small></span>${ic('chevron-right', 'ch')}</button>`).join('')}`);
    const cerrar = () => $('#hojaX').classList.remove('open');
    $('#dBl').onclick = async () => { buzz(); cerrar(); const id = await crear({ titulo: 'Sin título', md: '' }); await abrir(id); $('#dTit').focus(); $('#dTit').select(); };
    $('#dIA').onclick = () => { buzz(); const t = $('#dPide').value.trim(); if (t.length < 8) { toast('Cuéntame un poco más de lo que necesitas'); $('#dPide').focus(); return; } if (!ctx.Net.up) { toast('Para escribirlo necesito internet. Puedes empezar en blanco.', 4000); return; } cerrar(); ctx.send(`Escríbeme este documento: ${t}`, [], [], { show: t, doc: true }); };
    c.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { buzz(); cerrar(); ctx.hacer('tpl:' + b.dataset.t); }); setTimeout(() => $('#dPide').focus(), 80);
  }

  /* ---------- editor ---------- */
  async function abrir(id) {
    const d = await leer(id); if (!d) { toast('Ese documento ya no está'); return; } await ctx.cargarFM(); if (cur && cur.id !== id) await yaGuarda(); cur = d; d.v = d.v || [];
    V = ctx.vista('vDoc', 'Documento', { atras: async () => { await yaGuarda(); V.cerrar(); } });
    if (!V.el.dataset.ok) armar(); V.abrir(); pintar();
  }
  function armar() {
    V.el.dataset.ok = 1; V.el._cierra = () => { yaGuarda(); };
    V.el.querySelector('.vCab h2').id = 'dEst'; V.titulo('');
    V.acc.innerHTML = `<button class="ib" id="dDes" aria-label="Deshacer">${ic('undo-2')}</button><button class="ib" id="dMas" aria-label="Descargar y más opciones">${ic('ellipsis')}</button><button class="btn pri" id="dSal">${ic('file-down', 'ch')}<span>Word</span></button>`;
    V.cuerpo.innerHTML = '<div class="hojaD"><textarea id="dTit" rows="1" aria-label="Título del documento" placeholder="Título" autocomplete="off" maxlength="120"></textarea><div id="dEd" class="md" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Texto del documento" spellcheck="true"></div></div>';
    V.el.insertAdjacentHTML('beforeend', `<div class="vPieB dPie"><div class="dForm" role="toolbar" aria-label="Formato">${[['heading', 'Título', 'h'], ['bold', 'Negrita', 'b'], ['list', 'Lista', 'ul'], ['list-ordered', 'Numerada', 'ol'], ['list-checks', 'Casillas', 'chk'], ['table', 'Tabla', 'tab']].map(([i, t, k]) => `<button data-f="${k}" aria-label="${t}" title="${t}">${ic(i)}</button>`).join('')}<span id="dInfo"></span></div><div class="dIdeas" id="dIdeas"></div><div class="dPed"><textarea id="dPed" rows="1" placeholder="Pídele un cambio a Colita" aria-label="Pídele un cambio a Colita"></textarea><button class="blk" id="dVa" aria-label="Aplicar el cambio">${ic('arrow-up')}</button></div></div>`);
    ed = $('#dEd'); $('#dTit').oninput = () => { altoT(); if (cur) { cur.titulo = $('#dTit').value.trim() || 'Sin título'; pronto(); } }; $('#dTit').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); ed.focus(); } }; if (window.ResizeObserver) new ResizeObserver(() => altoT()).observe(V.cuerpo);
    ed.addEventListener('input', () => { arregla(); pronto(); }); ed.addEventListener('change', e => { if (e.target.type === 'checkbox') { e.target.closest('li').classList.toggle('ya', e.target.checked); e.target.toggleAttribute('checked', e.target.checked); pronto(); } });
    ed.addEventListener('paste', e => { const t = (e.clipboardData || {}).getData ? e.clipboardData.getData('text/plain') : ''; if (!t) return; e.preventDefault(); const h = e.clipboardData.getData('text/html'); if (h && /<(table|li|h[1-4]|b|strong)/i.test(h)) { const x = new DOMParser().parseFromString(h, 'text/html'); x.querySelectorAll('script,style,meta,link,img,svg').forEach(n => n.remove()); document.execCommand('insertHTML', false, ctx.FM.html(aMarkdown(x.body))); } else document.execCommand('insertHTML', false, /\n/.test(t) ? ctx.FM.html(t) : esc(t)); });
    document.addEventListener('selectionchange', () => { if (!V.abierta || ocupado) return; const s = getSelection(); if (s.rangeCount && !s.isCollapsed && ed.contains(s.anchorNode) && ed.contains(s.focusNode) && s.toString().trim().length > 2) sel = s.getRangeAt(0).cloneRange(); else if (document.activeElement === ed) sel = null; else if (document.activeElement !== $('#dPed')) return; ideas(); });
    V.el.querySelector('.dForm').addEventListener('pointerdown', e => { const b = e.target.closest('[data-f]'); if (!b) return; e.preventDefault(); buzz(); formato(b.dataset.f); });
    $('#dDes').onclick = () => { buzz(); if (document.activeElement === ed || !cur.v.length) { ed.focus(); document.execCommand('undo'); pronto(); } else volver(cur.v.length - 1); };
    $('#dMas').onclick = async e => { buzz(); const a = e.currentTarget; await yaGuarda(); opciones(cur.id, a); }; $('#dSal').onclick = async () => { buzz(); await yaGuarda(); exportar(cur.id, 'docx'); };
    const p = $('#dPed'); p.oninput = () => { p.style.height = 'auto'; p.style.height = Math.min(120, p.scrollHeight) + 'px'; }; p.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !matchMedia('(pointer:coarse)').matches) { e.preventDefault(); pedir(p.value); } };
    $('#dVa').onclick = () => { buzz(); if (ocupado) { ocupado.abort(); return; } pedir(p.value); }; $('#dIdeas').onclick = e => { const b = e.target.closest('button'); if (!b) return; buzz(); if (b.dataset.q === '-') { sel = null; ideas(); return; } pedir(b.dataset.q); };
  }
  function altoT() { const t = $('#dTit'); if (!t) return; t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; }
  /* bloques que no se editan letra por letra (gráficos, código, fórmulas) guardan su origen para no perderse */
  function pintar() {
    $('#dTit').value = cur.titulo === 'Sin título' ? '' : cur.titulo; altoT(); $('#dEst').textContent = ''; const FM = ctx.FM, b = FM.bloques(cur.md); ed.innerHTML = ''; let est = 0;
    for (const x of b) { const t = document.createElement('div'); t.innerHTML = FM.html([x]); if (x.t === 'cod' || x.t === 'mat') { const n = t.firstElementChild; if (!n) continue; const w = document.createElement('div'); w.contentEditable = 'false'; w.dataset.md = x.t === 'mat' ? `$$\n${x.x}\n$$` : '```' + x.l + '\n' + x.x + '\n```'; w.append(n); ed.append(w); } else ed.append(...t.childNodes); est++; }
    ed.querySelectorAll('.tex').forEach(t => { const s = document.createElement('span'); s.contentEditable = 'false'; s.dataset.tex = t.textContent; t.replaceWith(s); s.append(t); }); ctx.formulas(ed);
    ed.querySelectorAll('a').forEach(a => { a.onclick = e => { if (e.ctrlKey || e.metaKey) window.open(a.href, '_blank'); }; });
    if (!cur.md) ed.innerHTML = '<p><br></p>'; sel = null; info(); ideas(); V.cuerpo.scrollTop = V.cuerpo.scrollTop || 0;
  }
  function arregla() { ed.querySelectorAll('ul.chk > li').forEach(li => { if (!li.querySelector(':scope > input')) { const i = document.createElement('input'); i.type = 'checkbox'; li.prepend(i); li.classList.remove('ya'); } }); if (!ed.firstChild) ed.innerHTML = '<p><br></p>'; }
  function info() { const n = PAL(cur.md); $('#dInfo').textContent = n ? `${n} palabras, ${dura(n)} hablando` : ''; }
  let tecla = 0; const pronto = () => { tecla = Date.now(); $('#dEst').textContent = 'Guardando…'; clearTimeout(tm); tm = setTimeout(yaGuarda, 600); };
  let sesion = 0;
  async function yaGuarda() { clearTimeout(tm); if (!cur || !ed || !V) return; const md = aMarkdown(ed); const t = $('#dTit').value.trim() || 'Sin título'; const dbd = cur._t === undefined ? cur.titulo === t : cur._t === t; if (md === cur.md && dbd) { if ($('#dEst').textContent) $('#dEst').textContent = 'Guardado'; return; } if (md !== cur.md && Date.now() - sesion > 600e3) { version(cur, 'tú'); sesion = Date.now(); } cur.md = md; cur.titulo = t; cur._t = t; const { _t, ...d } = cur; await guardar(d); cur.m = d.m; $('#dEst').textContent = 'Guardado'; info(); ctx.renderHist && document.querySelectorAll(`[data-doc="${cur.id}"] .inf>b`).forEach(b => { b.textContent = t; }); }
  function formato(k) {
    ed.focus(); const dentro = q => { const s = getSelection(); let n = s.anchorNode; n = n && (n.nodeType === 1 ? n : n.parentElement); return n && ed.contains(n) ? n.closest(q) : null; };
    if (k === 'b') document.execCommand('bold'); else if (k === 'h') document.execCommand('formatBlock', false, dentro('h2') ? 'h3' : dentro('h3') ? 'p' : 'h2');
    else if (k === 'ul' || k === 'ol') document.execCommand(k === 'ul' ? 'insertUnorderedList' : 'insertOrderedList');
    else if (k === 'chk') { const u = dentro('ul'); if (u) { u.classList.toggle('chk'); if (!u.classList.contains('chk')) u.querySelectorAll(':scope > li > input').forEach(i => i.remove()); } else { document.execCommand('insertUnorderedList'); const n = dentro('ul'); if (n) n.classList.add('chk'); } }
    else if (k === 'tab') { const t = dentro('table'), f = dentro('tr'); if (t) return menuTabla(t, f, dentro('td,th')); document.execCommand('insertHTML', false, '<div class="tab"><table><thead><tr><th>Columna 1</th><th>Columna 2</th><th>Columna 3</th></tr></thead><tbody><tr><td><br></td><td><br></td><td><br></td></tr><tr><td><br></td><td><br></td><td><br></td></tr></tbody></table></div><p><br></p>'); }
    arregla(); pronto();
  }
  function menuTabla(t, f, c) {
    const i = c ? [...f.children].indexOf(c) : 0, fila = () => { const r = document.createElement('tr'); for (let k = 0; k < t.rows[0].children.length; k++) { const d = document.createElement('td'); d.innerHTML = '<br>'; r.append(d); } return r; }, hecho = () => pronto();
    menu([{ ic: 'plus', t: 'Agregar fila', fn: () => { const n = fila(); (f && f.parentElement.tagName === 'TBODY' ? f : null) ? f.after(n) : t.tBodies[0].append(n); hecho(); } }, { ic: 'plus', t: 'Agregar columna', fn: () => { for (const r of t.rows) { const n = document.createElement(r.parentElement.tagName === 'THEAD' ? 'th' : 'td'); n.innerHTML = '<br>'; r.children[i] ? r.children[i].after(n) : r.append(n); } hecho(); } }, '-', f && f.parentElement.tagName === 'TBODY' && t.rows.length > 2 ? { ic: 'x', t: 'Quitar esta fila', fn: () => { f.remove(); hecho(); } } : null, t.rows[0].children.length > 2 ? { ic: 'x', t: 'Quitar esta columna', fn: () => { for (const r of [...t.rows]) if (r.children[i]) r.children[i].remove(); hecho(); } } : null, { ic: 'trash-2', t: 'Quitar la tabla', mal: true, fn: () => { (t.closest('.tab') || t).remove(); hecho(); } }], { ancla: V.el.querySelector('[data-f=tab]') });
  }

  /* ---------- cambios con IA ---------- */
  function ideas() {
    const I = $('#dIdeas'); if (ocupado) return; V.el.classList.toggle('consel', !!sel); const l = sel ? [['Hazlo más corto', 'Más corto'], ['Hazlo más formal', 'Más formal'], ['Corrige la ortografía y la redacción', 'Corregir'], ['Explícalo más simple', 'Más simple'], ['-', 'Soltar selección']] : cur && cur.md ? [['Corrige la ortografía y la redacción sin cambiar el contenido', 'Corregir ortografía'], ['Hazlo más corto, solo lo esencial', 'Más corto'], ['Hazlo más formal', 'Más formal'], ['Agrega una lista de verificación con casillas al final', 'Agregar casillas'], ['Tradúcelo al inglés', 'Al inglés']] : [];
    I.innerHTML = (sel ? '<span>Lo seleccionado:</span>' : '') + l.map(([q, t]) => `<button data-q="${esc(q)}">${t}</button>`).join(''); $('#dPed').placeholder = sel ? 'Qué cambio en lo seleccionado' : 'Pídele un cambio a Colita';
  }
  async function pedir(q) {
    q = (q || '').trim(); if (!q || ocupado || !cur) return; if (!ctx.Net.up) { toast('Para editar con Colita necesito internet', 3500); return; }
    await yaGuarda(); let nodos = null, frag = '';
    if (sel) { const arriba = n => { while (n && n.parentNode !== ed) n = n.parentNode; return n; }; const a = arriba(sel.startContainer), b = arriba(sel.endContainer); if (a && b) { nodos = []; for (let n = a; n; n = n.nextSibling) { nodos.push(n); if (n === b) break; } const t = document.createElement('div'); nodos.forEach(n => t.append(n.cloneNode(true))); nodos.forEach((n, i) => { if (n.nodeType === 1) n.querySelectorAll('input').forEach((x, k) => { const y = t.children[i] && t.children[i].querySelectorAll('input')[k]; if (y) y.checked = x.checked; }); }); frag = aMarkdown(t); } }
    const c = ocupado = new AbortController(); V.el.classList.add('editando'); $('#dVa').innerHTML = ic('square'); $('#dVa').setAttribute('aria-label', 'Detener'); const I = $('#dIdeas'); I.innerHTML = '<span class="dEst">Colita está editando…</span>'; if (nodos) nodos.forEach(n => n.classList && n.classList.add('tocado')); let n = 0;
    try {
      const fecha = new Date().toLocaleDateString('es-PE', { day: 'numeric', month: 'long', year: 'numeric' });
      const r = await ctx.pregunta(EDITA, frag ? `Documento «${cur.titulo}» (solo para que tengas contexto):\n---\n${cur.md.slice(0, 6000)}\n---\n\nFragmento que debes cambiar:\n---\n${frag}\n---\n\nCambio pedido: ${q}\nDevuelve SOLO el fragmento ya cambiado, en Markdown, sin comillas ni explicación.` : `Hoy es ${fecha}. Documento «${cur.titulo}»:\n---\n${cur.md || '(vacío)'}\n---\n\nCambio pedido: ${q}\nDevuelve SOLO el documento completo ya cambiado, en Markdown, sin el título general, sin comillas ni explicación.`, { ms: 90000, effort: cur.md.length > 2500 ? 'low' : 'medium', senal: c.signal, onDelta: t => { n += PAL(t); const e = I.querySelector('.dEst'); if (e) e.textContent = `Colita está editando… ${n} palabras`; } });
      let x = r.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n```\s*$/i, '$1').replace(/^\s*<documento[^>]*>|<\/documento>\s*$/gi, '').replace(/^---\n|\n---$/g, '').replace(/<(emo|memoria|siguiente)>[\s\S]*?(<\/\1>|$)/gi, '').trim();
      if (x.length < 2) throw new Error('no devolvió texto'); if (!frag && cur.md.length > 1500 && x.length < cur.md.length * .25 && !/cort|resum|esencial|breve/i.test(q)) throw new Error('la respuesta llegó incompleta');
      version(cur, 'antes del cambio', q);
      if (frag) { const t = document.createElement('div'); t.innerHTML = ctx.FM.html(x); const pr = [...t.childNodes]; nodos[0].before(...pr); nodos.forEach(k => k.remove()); cur.md = aMarkdown(ed); } else cur.md = x;
      const { _t, ...d } = cur; await guardar(d); const y = V.cuerpo.scrollTop; pintar(); V.cuerpo.scrollTop = y; $('#dPed').value = ''; $('#dPed').style.height = ''; buzz(20); ctx.emote('alegre'); toast('Cambio aplicado. Con la flecha de arriba lo deshaces.', 3200);
    } catch (e) { if (e.message !== 'cancelado') toast('No pude hacer el cambio: ' + (e.message || e), 4500); ed.querySelectorAll('.tocado').forEach(k => k.classList.remove('tocado')); }
    finally { ocupado = null; V.el.classList.remove('editando'); $('#dVa').innerHTML = ic('arrow-up'); $('#dVa').setAttribute('aria-label', 'Aplicar el cambio'); ideas(); }
  }
  async function volver(i) { const x = cur.v[i]; if (!x) return; const act = cur.md; cur.v = cur.v.slice(0, i); cur.v.push({ t: Date.now(), md: act, por: 'antes de volver', nota: '' }); if (cur.v.length > 1 && cur.v[cur.v.length - 1].md === x.md) cur.v.pop(); cur.md = x.md; cur.v = cur.v.filter(v => v.md !== cur.md); const { _t, ...d } = cur; await guardar(d); pintar(); toast('Volviste a la versión anterior'); }
  function versiones(d) {
    const c = hoja('Versiones de «' + d.titulo + '»', d.v.map((v, i) => `<div class="remRow" data-i="${i}"><div class="t"><b>${cuando(v.t)}</b><small>${esc(v.nota ? 'Antes de: ' + v.nota : v.por === 'tú' ? 'Lo que tenías antes de editar' : 'Versión anterior')}, ${PAL(v.md)} palabras</small></div><div class="a"><button data-a="ver">Ver</button><button data-a="volver">Volver a esta</button></div></div>`).reverse().join(''));
    c.querySelectorAll('[data-a]').forEach(b => b.onclick = async () => { buzz(); const i = +b.closest('.remRow').dataset.i; if (b.dataset.a === 'ver') { c.innerHTML = `<div class="btns" style="margin:0 0 14px"><button class="btn pri" id="vVol">Volver a esta</button><button class="btn" id="vOtr">Ver las demás</button></div><div class="md">${ctx.FM.html(d.v[i].md)}</div>`; $('#vVol').onclick = ir; $('#vOtr').onclick = () => versiones(d); } else ir(); async function ir() { $('#hojaX').classList.remove('open'); if (!cur || cur.id !== d.id) await abrir(d.id); volver(i); } });
  }

  /* ---------- sacar el documento ---------- */
  async function exportar(id, tipo) {
    if (cur && cur.id === id) await yaGuarda(); const d = await leer(id); if (!d) return; if (!d.md) { toast('El documento está vacío'); return; }
    try {
      toast('Preparando el archivo…', 20000); const E = await import('./exportar.js' + ctx.VER), nom = E.nombreArchivo(d.titulo), memb = { autor: ctx.P.name, ...(ctx.S.memb || {}) }, dat = { titulo: d.titulo, md: d.md, memb };
      if (tipo === 'docx') { const b = await E.docx(dat, await loadJS('./vendor/jszip.min.js', 'JSZip')); toast('', 1); await ctx.saveBlob(b, nom + '.docx', 'save'); return; }
      const by = await E.pdf(dat, await loadJS('./vendor/pdf-lib.min.js', 'PDFLib')), ops = await ctx.PDFX(), en = await ops.importPdf(new File([by], nom + '.pdf', { type: 'application/pdf' })); toast('', 1);
      if (tipo === 'firma') { const r = await ops.sign(en, {}); if (r && r.entry) { toast('Firmado y guardado en Mis PDF', 3000); await ops.save(r.entry, 'save'); } return; }
      await ops.save(en, tipo === 'share' ? 'share' : 'save');
    } catch (e) { toast('No pude crear el archivo: ' + (e.message || e), 5000); }
  }
  function membrete() {
    const m = { ...(ctx.S.memb || {}) }; const c = hoja('Membrete', `<div class="hint" style="margin-top:0">Sale arriba de cada página en Word y PDF.</div><label for="mE">Empresa o área</label><input type="text" id="mE" autocomplete="off" placeholder="Ej.: Logística Selva S.A.C."><label for="mA">Autor</label><input type="text" id="mA" autocomplete="off" placeholder="Tu nombre completo"><label for="mC">Cargo</label><input type="text" id="mC" autocomplete="off" placeholder="Ej.: Supervisor HSEQ"><label>Logo</label><div id="mL" style="display:flex;gap:12px;align-items:center"></div><div class="btns"><button class="btn pri" id="mG">Guardar</button></div>`);
    $('#mE').value = m.emp || ''; $('#mA').value = m.autor || ctx.P.name || ''; $('#mC').value = m.cargo || '';
    const logo = () => { $('#mL').innerHTML = (m.logo ? `<img src="${m.logo}" alt="Logo" style="max-height:52px;max-width:150px;background:#fff;padding:4px">` : '') + `<button class="btn" id="mS">${m.logo ? 'Cambiar' : 'Elegir imagen'}</button>${m.logo ? '<button class="btn" id="mQ">Quitar</button>' : ''}`; $('#mS').onclick = async () => { const [f] = await ctx.elegir({ accept: 'image/png,image/jpeg,image/webp' }); if (!f) return; try { const u = URL.createObjectURL(f), im = new Image(); im.src = u; await im.decode(); const k = Math.min(1, 560 / Math.max(im.width, im.height)), cv = document.createElement('canvas'); cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k); cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height); URL.revokeObjectURL(u); m.logo = cv.toDataURL('image/png'); logo(); } catch (e) { toast('No pude leer esa imagen'); } }; const q = $('#mQ'); if (q) q.onclick = () => { delete m.logo; logo(); }; }; logo();
    $('#mG').onclick = () => { buzz(); ctx.S.memb = { ...m, emp: $('#mE').value.trim(), autor: $('#mA').value.trim(), cargo: $('#mC').value.trim() }; ctx.saveS(); $('#hojaX').classList.remove('open'); toast('Membrete guardado'); };
  }

  /* ---------- dar la charla: letra grande, avance suave y reloj ---------- */
  function tele(d) {
    const n = PAL(d.md), meta = Math.max(60, Math.round(n / 130 * 60)); let v = +(ctx.S.teleV || 1), fs = +(ctx.S.teleF || 34), anda = false, t0 = 0, ac = 0, pos = 0, raf = 0, ult = 0, lock = null, el = document.getElementById('tele');
    if (el) el.remove(); el = document.createElement('section'); el.id = 'tele'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Dar la charla');
    el.innerHTML = `<div class="tTop"><button class="ib" data-x aria-label="Salir">${ic('x')}</button><b id="tR">0:00</b><span id="tM">de ${Math.floor(meta / 60)}:${String(meta % 60).padStart(2, '0')}</span><span class="sp"></span><button class="ib" data-f="-" aria-label="Letra más chica" style="font-size:16px">A</button><button class="ib" data-f="+" aria-label="Letra más grande" style="font-size:23px">A</button></div><i class="tBar"><u></u></i><div class="tCu"><div class="md">${ctx.FM.html(d.md)}</div></div><div class="tPi"><button class="ib" data-v="-" aria-label="Más lento">${ic('chevron-down')}</button><button class="blk" data-p>${ic('play')}<span>Empezar</span></button><button class="ib" data-v="+" aria-label="Más rápido">${ic('chevron-down')}</button></div>`;
    document.body.append(el); const cu = el.querySelector('.tCu'), pone = () => { cu.style.fontSize = fs + 'px'; }; pone();
    const paso = t => { if (!anda) return; const dt = Math.min(.1, (t - ult) / 1000); ult = t; ac += dt; const alto = cu.scrollHeight - cu.clientHeight; pos = Math.min(alto, pos + alto / meta * v * dt); if (Math.abs(cu.scrollTop - pos) > 40) pos = cu.scrollTop; cu.scrollTop = pos; el.querySelector('#tR').textContent = `${Math.floor(ac / 60)}:${String(Math.floor(ac % 60)).padStart(2, '0')}`; el.querySelector('#tR').classList.toggle('pasa', ac > meta * 1.1); el.querySelector('.tBar u').style.width = Math.min(100, ac / meta * 100) + '%'; raf = requestAnimationFrame(paso); };
    const alterna = async () => { anda = !anda; const b = el.querySelector('[data-p]'); b.innerHTML = ic(anda ? 'pause' : 'play') + `<span>${anda ? 'Pausar' : 'Seguir'}</span>`; if (anda) { ult = performance.now(); pos = cu.scrollTop; raf = requestAnimationFrame(paso); try { lock = navigator.wakeLock && await navigator.wakeLock.request('screen'); } catch (e) {} } else { cancelAnimationFrame(raf); if (lock) lock.release().catch(() => {}); } };
    const fin = () => { anda = false; cancelAnimationFrame(raf); if (lock) lock.release().catch(() => {}); document.removeEventListener('keydown', tec, true); el.remove(); }; el._fin = fin;
    const tec = e => { if (e.key === 'Escape') { e.stopPropagation(); fin(); } else if (e.key === ' ') { e.preventDefault(); alterna(); } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); cu.scrollTop += e.key === 'ArrowUp' ? -90 : 90; pos = cu.scrollTop; } }; document.addEventListener('keydown', tec, true);
    el.onclick = e => { const b = e.target.closest('button'); if (!b) return; buzz(); if (b.dataset.x !== undefined) fin(); else if (b.dataset.p !== undefined) alterna(); else if (b.dataset.f) { fs = Math.max(22, Math.min(64, fs + (b.dataset.f === '+' ? 4 : -4))); ctx.S.teleF = fs; ctx.saveS(); pone(); } else if (b.dataset.v) { v = Math.max(.4, Math.min(2.5, +(v + (b.dataset.v === '+' ? .1 : -.1)).toFixed(1))); ctx.S.teleV = v; ctx.saveS(); toast(`Velocidad ${v.toFixed(1)}`, 900); } };
  }
  /* lo que llega de otro equipo: si lo tienes abierto se actualiza en la página */
  const leerFresco = async id => { if (cur && cur.id === id) await yaGuarda(); return leer(id); };
  async function recibir(id, d) { if (!d) { await DB.del('doc:' + id); if (cur && cur.id === id) { cur = null; if (V && V.abierta) V.cerrar(); } return; } await DB.set('doc:' + id, d); if (cur && cur.id === id) { Object.assign(cur, d); if (V && V.abierta) pintar(); } }
  return { crear, cambiar, abrir, lista, nuevo, exportar, todos, tele, aMarkdown, leerFresco, recibir, get escribiendo() { return !!(V && V.abierta) && Date.now() - tecla < 3000; } };
}
