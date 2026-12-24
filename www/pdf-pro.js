/* Colita · herramientas PDF avanzadas (v2.5): OCR local, texto a PDF, foto a Excel, firma y sello.
   Se carga solo cuando se usa; recibe los ayudantes internos de pdf-tools.js. */

const OCR = './vendor/ocr/';
const loadScript = src => new Promise((ok, ko) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => ko(new Error('No pude cargar ' + src)); document.head.appendChild(s); });

export function make(H) {
  const { need, pdfjsDoc, saveOut, dialog, menu, esc, whiteCanvas, canvasToJpg, placeOn, baseName, fmtSize } = H;
  const ctx = () => H.ctx();
  const toast = (t, ms) => ctx().toast(t, ms);
  const buzz = ms => ctx().buzz(ms);
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  /* ---------------------------------------------------------
     Motor de OCR (Tesseract, todo local, funciona sin internet)
     --------------------------------------------------------- */
  let tess = null, worker = null, workerLang = '', idle = 0;
  async function getWorker(lang = 'spa') {
    if (worker && workerLang === lang) { clearTimeout(idle); return worker; }
    if (worker) { try { await worker.terminate(); } catch (e) {} worker = null; }
    if (!window.Tesseract) await loadScript(OCR + 'tesseract.min.js');
    tess = window.Tesseract;
    worker = await tess.createWorker(lang, 1, { workerPath: OCR + 'worker.min.js', corePath: OCR, langPath: OCR, gzip: true, cacheMethod: 'none', workerBlobURL: false });
    workerLang = lang; return worker;
  }
  const park = () => { clearTimeout(idle); idle = setTimeout(async () => { try { if (worker) await worker.terminate(); } catch (e) {} worker = null; }, 45000); };
  async function recognize(canvas, lang) {
    const w = await getWorker(lang);
    try {
      const res = await w.recognize(canvas, {}, { blocks: true });
      const words = [];
      for (const bl of res.data.blocks || []) for (const p of bl.paragraphs || []) for (const l of p.lines || []) for (const wd of l.words || []) {
        if (wd.text && wd.text.trim() && wd.bbox) words.push({ t: wd.text, x0: wd.bbox.x0, y0: wd.bbox.y0, x1: wd.bbox.x1, y1: wd.bbox.y1, c: wd.confidence });
      }
      return { text: (res.data.text || '').trim(), words };
    } finally { park(); }
  }
  async function renderPage(pj, n, maxSide = 2200) {
    const page = await pj.getPage(n);
    const v0 = page.getViewport({ scale: 1 });
    const sc = Math.min(3, maxSide / Math.max(v0.width, v0.height));
    const vp = page.getViewport({ scale: sc });
    const c = whiteCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
    await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    page.cleanup();
    return { canvas: c, scale: sc, w: v0.width, h: v0.height };
  }
  /* texto sin cambiar de codificación del PDF (WinAnsi de Helvetica) */
  const SUB = { '“': '"', '”': '"', '‘': "'", '’': "'", '–': '-', '—': '-', '…': '...', '•': '*', '€': 'EUR', 'ı': 'i', 'ǁ': '|', '№': 'No' };
  function winAnsi(font, s) {
    let o = '';
    for (const ch of String(s)) {
      const r = SUB[ch] ?? ch;
      for (const c2 of String(r)) { try { font.encodeText(c2); o += c2; } catch (e) { o += c2.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '') || ''; } }
    }
    return o;
  }
  const hasText = async (pj, n) => { const p = await pj.getPage(n); const tc = await p.getTextContent(); p.cleanup(); return tc.items.map(i => i.str).join('').replace(/\s/g, '').length > 25; };

  /* Hace buscable un PDF escaneado (capa de texto invisible sobre cada página) */
  async function searchable(f, o = {}, prog = () => {}) {
    const lang = o.lang || 'spa';
    const { PDFDocument, StandardFonts } = await need.lib();
    const pj = await pdfjsDoc(f.bytes);
    const doc = await PDFDocument.load(f.bytes, { ignoreEncryption: true });
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const pages = doc.getPages(); let added = 0, skipped = 0, nWords = 0;
    for (let i = 1; i <= pj.numPages; i++) {
      prog(`Leyendo la página ${i} de ${pj.numPages}`);
      if (!o.force && await hasText(pj, i)) { skipped++; continue; }
      const r = await renderPage(pj, i);
      let res; try { res = await recognize(r.canvas, lang); } finally { r.canvas.width = r.canvas.height = 0; }
      const pg = pages[i - 1];
      for (const w of res.words) {
        const txt = winAnsi(font, w.t); if (!txt.trim()) continue;
        const vx = w.x0 / r.scale, vw = (w.x1 - w.x0) / r.scale, vh = (w.y1 - w.y0) / r.scale;
        const pl = placeOn(pg, vx, r.h - w.y1 / r.scale);
        let size = Math.max(3, Math.min(vh * 1.05, 40));
        const nat = font.widthOfTextAtSize(txt, size);
        if (nat > 0) size = Math.max(2.5, Math.min(size * (vw / nat), vh * 1.6));
        try { pg.drawText(txt, { x: pl.x, y: pl.y, size, font, opacity: 0, rotate: H.degrees(pl.r) }); nWords++; } catch (e) {}
      }
      added++;
    }
    try { pj.loadingTask ? pj.loadingTask.destroy() : pj.cleanup(); } catch (e) {}
    if (!added) return { entry: null, added, skipped, words: 0 };
    const bytes = await doc.save({ useObjectStreams: true });
    const entry = await saveOut(bytes, `${baseName(f.name)} buscable`, f.size, null, null);
    return { entry, added, skipped, words: nWords };
  }

  /* Texto de un PDF: el que ya tiene o el que lee el OCR */
  async function pdfText(f, o = {}, prog = () => {}) {
    const lang = o.lang || 'spa';
    const pj = await pdfjsDoc(f.bytes); const out = []; let viaOcr = 0;
    for (let i = 1; i <= pj.numPages; i++) {
      prog(`Leyendo la página ${i} de ${pj.numPages}`);
      if (await hasText(pj, i)) {
        const p = await pj.getPage(i); const tc = await p.getTextContent(); p.cleanup();
        let line = '', lastY = null, txt = '';
        for (const it of tc.items) { const y = it.transform ? Math.round(it.transform[5]) : 0; if (lastY !== null && Math.abs(y - lastY) > 3) { txt += line.trim() + '\n'; line = ''; } line += it.str + (it.hasEOL ? '\n' : ' '); lastY = y; }
        txt += line.trim(); out.push(txt);
      } else {
        const r = await renderPage(pj, i); let res;
        try { res = await recognize(r.canvas, lang); } finally { r.canvas.width = r.canvas.height = 0; }
        out.push(res.text); viaOcr++;
      }
    }
    try { pj.loadingTask ? pj.loadingTask.destroy() : pj.cleanup(); } catch (e) {}
    return { text: out.map((t, i) => (out.length > 1 ? `--- Página ${i + 1} ---\n` : '') + t).join('\n\n').trim(), pages: out.length, viaOcr };
  }
  /* Texto página por página en orden de lectura (también a dos o tres columnas, como El Peruano). Para la biblioteca */
  async function pdfPages(f, prog = () => {}) {
    const pj = await pdfjsDoc(f.bytes); const out = []; let viaOcr = 0;
    for (let i = 1; i <= pj.numPages; i++) {
      prog(`Leyendo la página ${i} de ${pj.numPages}`); const p = await pj.getPage(i); const tc = await p.getTextContent(); const W = p.getViewport({ scale: 1 }).width; p.cleanup();
      const ls = lineas(tc.items); const txt = ls.length ? ordenar(ls, W) : '';
      if (txt.replace(/\s/g, '').length > 25) { out.push({ n: i, text: txt }); continue; }
      const r = await renderPage(pj, i); let res; try { res = await recognize(r.canvas, 'spa'); } finally { r.canvas.width = r.canvas.height = 0; }
      out.push({ n: i, text: res.text || '' }); viaOcr++;
    }
    try { pj.loadingTask ? pj.loadingTask.destroy() : pj.cleanup(); } catch (e) {}
    return { pages: out, viaOcr };
  }
  function lineas(items) {
    const out = [];
    for (const it of items) {
      if (!it.str || !it.transform) continue; const [a, b, c, d, x, y] = it.transform; if (Math.abs(b) > Math.abs(a) + 0.01) continue;   // texto girado: sellos y márgenes
      const sz = Math.hypot(c, d) || it.height || 10, last = out[out.length - 1]; if (!it.str.trim()) { if (last) last.esp = true; continue; }
      const gap = last ? x - (last.x + last.w) : 0;
      if (last && Math.abs(last.y - y) < sz * 0.35 && gap > -sz * 0.6 && gap < sz * 1.1) { last.s += ((last.esp || gap > sz * 0.16) && !/\s$/.test(last.s) && !/^\s/.test(it.str) ? ' ' : '') + it.str; last.w = Math.max(last.w, x + it.width - last.x); last.esp = false; }
      else out.push({ s: it.str, x, y, w: it.width, sz, esp: false });
    }
    // trozos del mismo renglón que llegaron en desorden (p. ej. "4.1" y su título): se unen si están pegados
    return out.filter(l => l.s.trim());
  }
  function ordenar(ls, W) {
    const bandas = l => {   // corta en columnas si hay un canal vertical que ningún renglón cruza
      if (l.length < 8) return porY(l); const x0 = Math.min(...l.map(r => r.x)), x1 = Math.max(...l.map(r => r.x + r.w)), an = x1 - x0; let mejor = null;
      for (let g = x0 + an * 0.2; g < x1 - an * 0.2; g += 3) { let iz = 0, de = 0, cr = 0; for (const r of l) { if (r.x + r.w <= g) iz++; else if (r.x >= g) de++; else { cr++; break; } } if (!cr && iz >= 4 && de >= 4) { const eq = Math.min(iz, de); if (!mejor || eq > mejor.eq) mejor = { g, eq }; } }
      if (!mejor) return porY(l); return bandas(l.filter(r => r.x + r.w <= mejor.g)) + '\n' + bandas(l.filter(r => r.x >= mejor.g));
    };
    const porY = l => {
      const o = l.slice().sort((a, b) => b.y - a.y || a.x - b.x), f = []; for (const r of o) { const u = f[f.length - 1]; if (u && Math.abs(u.y - r.y) < r.sz * 0.4) { u.s += ' ' + r.s; continue; } if (u && u.y - r.y > r.sz * 2.1) f.push({ s: '', y: r.y }); f.push({ ...r }); }
      return f.map(r => r.s.replace(/\s+/g, ' ').trim()).join('\n');
    };
    // los renglones a todo lo ancho (títulos, encabezados) separan bandas
    const o = ls.slice().sort((a, b) => b.y - a.y); let out = '', grupo = []; const suelta = () => { if (grupo.length) out += bandas(grupo) + '\n'; grupo = []; };
    for (const r of o) { const centrado = Math.abs(r.x + r.w / 2 - W / 2) < W * 0.04 && r.w > W * 0.36; if (r.w > W * 0.56 || centrado) { suelta(); out += r.s + '\n'; } else grupo.push(r); } suelta();
    // una sola columna: todos los renglones son anchos y el orden ya es el de arriba hacia abajo
    return out.replace(/\n{3,}/g, '\n\n').trim();
  }
  async function imageText(file, o = {}) {
    const bmp = await createImageBitmap(file);
    const sc = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
    const c = whiteCanvas(Math.round(bmp.width * sc), Math.round(bmp.height * sc)); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    try { return (await recognize(c, o.lang || 'spa')).text; } finally { c.width = c.height = 0; bmp.close && bmp.close(); }
  }

  /* Texto en un PDF nuevo (para plantillas, reportes y textos extraídos) */
  async function textPdf(title, text, name) {
    const { PDFDocument, StandardFonts, rgb } = await need.lib();
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const W = 595.28, Hh = 841.89, mx = 54, my = 60, size = 11, lh = 15.5, maxW = W - mx * 2;
    let pg = doc.addPage([W, Hh]), y = Hh - my;
    const need1 = h => { if (y - h < my) { pg = doc.addPage([W, Hh]); y = Hh - my; } };
    const wrap = (t, f, s) => {
      const out = []; for (const para of String(t).split('\n')) {
        if (!para.trim()) { out.push(''); continue; }
        let line = ''; for (const w of para.split(/\s+/)) { const tryL = line ? line + ' ' + w : w; if (f.widthOfTextAtSize(tryL, s) > maxW && line) { out.push(line); line = w; } else line = tryL; }
        out.push(line);
      } return out;
    };
    if (title) { for (const l of wrap(winAnsi(bold, title), bold, 16)) { need1(22); pg.drawText(l, { x: mx, y: y - 16, size: 16, font: bold, color: rgb(0.1, 0.1, 0.15) }); y -= 22; } y -= 8; }
    for (const raw of String(text).split('\n')) {
      const t = winAnsi(font, raw.replace(/\t/g, '    '));
      const isHead = /^[A-ZÁÉÍÓÚÑ0-9 ,.:()\/-]{4,}$/.test(raw.trim()) && raw.trim().length < 70 && /[A-ZÁÉÍÓÚÑ]{3}/.test(raw);
      const lines = wrap(t, isHead ? bold : font, size);
      if (isHead) { y -= 4; }
      for (const l of lines) { need1(lh); if (l) pg.drawText(l, { x: mx, y: y - 11, size, font: isHead ? bold : font, color: rgb(0.08, 0.08, 0.1) }); y -= lh; }
    }
    const bytes = await doc.save({ useObjectStreams: true });
    return saveOut(bytes, name || title || 'Texto', 0, null, null);
  }

  /* ---------------------------------------------------------
     Foto o PDF a Excel (lee la tabla con un modelo con visión)
     --------------------------------------------------------- */
  const TABLE_PROMPT = 'Eres un extractor de tablas. Mira la imagen y devuelve SOLO un JSON válido, sin texto antes ni después ni bloques de código, con esta forma: {"titulo":"…","columnas":["…"],"filas":[["…"]]}. Copia el contenido tal como aparece (números con su formato, fechas tal cual). Si hay varias tablas, devuelve solo la más grande. Celda vacía = "". Si algo es ilegible, escribe "?" en esa celda. Todas las filas con el mismo número de celdas que las columnas. No inventes datos.';
  function parseTable(raw) {
    const t = String(raw || '').replace(/```json|```/gi, '').trim();
    const a = t.indexOf('{'), b = t.lastIndexOf('}'); if (a < 0 || b < a) throw new Error('el modelo no devolvió una tabla; prueba con una foto más recta y con buena luz');
    let j; try { j = JSON.parse(t.slice(a, b + 1)); } catch (e) { throw new Error('no pude leer la respuesta del modelo; intenta otra vez'); }
    let cols = (j.columnas || j.columns || []).map(x => String(x ?? '')); let rows = (j.filas || j.rows || []).map(r => (Array.isArray(r) ? r : Object.values(r)).map(x => String(x ?? '')));
    const n = Math.max(cols.length, ...rows.map(r => r.length), 1);
    cols = cols.concat(Array(n - cols.length).fill('')); rows = rows.map(r => r.concat(Array(n - r.length).fill('')));
    if (!rows.length && !cols.some(Boolean)) throw new Error('no encontré una tabla en esa imagen');
    return { title: String(j.titulo || j.title || ''), cols, rows };
  }
  async function pagesAsImages(items, max = 1600) {
    const urls = [];
    for (const it of items) {
      if (it.bytes && !(it instanceof Blob)) {
        const pj = await pdfjsDoc(it.bytes);
        for (let i = 1; i <= Math.min(pj.numPages, 4); i++) { const r = await renderPage(pj, i, max); urls.push(r.canvas.toDataURL('image/jpeg', 0.82)); r.canvas.width = r.canvas.height = 0; }
        try { pj.loadingTask ? pj.loadingTask.destroy() : pj.cleanup(); } catch (e) {}
      } else {
        const bmp = await createImageBitmap(it); const sc = Math.min(1, max / Math.max(bmp.width, bmp.height));
        const c = whiteCanvas(Math.round(bmp.width * sc), Math.round(bmp.height * sc)); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
        urls.push(c.toDataURL('image/jpeg', 0.82)); c.width = c.height = 0;
      }
    }
    return urls;
  }
  async function toTable(items, prog = () => {}) {
    const C = ctx(); if (!C.vision) throw new Error('esta versión no tiene lectura con visión');
    prog('Leyendo la tabla');
    const urls = await pagesAsImages(items);
    const raw = await C.vision(TABLE_PROMPT, urls.slice(0, 4));
    return parseTable(raw);
  }
  async function xlsxBlob(tb) {
    const X = await need.xlsx();
    const ws = X.utils.aoa_to_sheet([tb.cols, ...tb.rows]);
    ws['!cols'] = tb.cols.map((_, i) => ({ wch: Math.min(40, Math.max(8, ...[tb.cols[i], ...tb.rows.map(r => r[i])].map(v => String(v || '').length)) + 2) }));
    // los números reales se guardan como números
    const rng = X.utils.decode_range(ws['!ref']);
    for (let R = 1; R <= rng.e.r; R++) for (let Cc = 0; Cc <= rng.e.c; Cc++) { const a = X.utils.encode_cell({ r: R, c: Cc }), c = ws[a]; if (c && c.t === 's' && /^-?\d{1,12}([.,]\d+)?$/.test(c.v.trim()) && !/^0\d/.test(c.v.trim())) { c.t = 'n'; c.v = parseFloat(c.v.replace(',', '.')); } }
    const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, (tb.title || 'Tabla').slice(0, 28).replace(/[\\\/?*\[\]:]/g, ' ') || 'Tabla');
    return new Blob([X.write(wb, { type: 'array', bookType: 'xlsx' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  /* cuadro editable: corriges celdas antes de bajar el Excel */
  function tableDialog(tb, name) {
    const cell = (v, r, c, h) => `<td><input class="tcell${h ? ' th' : ''}" data-r="${r}" data-c="${c}" value="${esc(v)}" style="min-width:${h ? 90 : 70}px;width:100%;box-sizing:border-box;background:${h ? 'rgba(255,255,255,.1)' : 'transparent'};border:1px solid rgba(255,255,255,.14);border-radius:6px;color:inherit;padding:6px;font:inherit;font-size:13px;${h ? 'font-weight:700' : ''}"></td>`;
    const draw = () => `<h3>Revisa la tabla</h3><p style="font-size:13px;opacity:.8;margin:0 0 8px">${tb.rows.length} filas, ${tb.cols.length} columnas. Toca una celda para corregirla. Las que tienen ? no se pudieron leer.</p>
      <div id="tbWrap" style="max-height:48vh;overflow:auto;border-radius:8px"><table style="border-collapse:collapse;width:max-content;min-width:100%"><thead><tr>${tb.cols.map((v, c) => cell(v, -1, c, true)).join('')}</tr></thead><tbody>${tb.rows.map((r, i) => `<tr>${r.map((v, c) => cell(v, i, c)).join('')}</tr>`).join('')}</tbody></table></div>
      <div class="pxRow" style="flex-wrap:wrap"><button class="btn" data-x>Cerrar</button><button class="btn" data-share>Compartir</button><button class="btn pri" data-ok>Guardar Excel</button></div>`;
    return dialog(draw(), (d, done) => {
      d.querySelector('.box').style.maxWidth = '94vw';
      const sync = () => d.querySelectorAll('.tcell').forEach(i => { i.oninput = () => { const r = +i.dataset.r, c = +i.dataset.c; if (r < 0) tb.cols[c] = i.value; else tb.rows[r][c] = i.value; }; });
      sync();
      d.querySelector('[data-x]').onclick = () => done(null);
      const out = async mode => { buzz(); try { const b = await xlsxBlob(tb); await ctx().saveBlob(b, name + '.xlsx', mode); done({ saved: true }); } catch (e) { toast('No pude crear el Excel: ' + (e.message || e), 4500); } };
      d.querySelector('[data-ok]').onclick = () => out('save');
      d.querySelector('[data-share]').onclick = () => out('share');
    });
  }
  async function tableFlow(items, name, prog) {
    const tb = await toTable(items, prog);
    const nm = (name || tb.title || 'Tabla').replace(/[\\\/:*?"<>|]/g, ' ').trim().slice(0, 60) || 'Tabla';
    await tableDialog(tb, nm); return tb;
  }

  /* ---------------------------------------------------------
     Firma y sello
     --------------------------------------------------------- */
  const SIG_INK = '#0a1f7a';
  function trimCanvas(c) {
    const g = c.getContext('2d'), { width: w, height: h } = c; const d = g.getImageData(0, 0, w, h).data;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) return null;
    const p = 6; x0 = Math.max(0, x0 - p); y0 = Math.max(0, y0 - p); x1 = Math.min(w - 1, x1 + p); y1 = Math.min(h - 1, y1 + p);
    const o = document.createElement('canvas'); o.width = x1 - x0 + 1; o.height = y1 - y0 + 1; o.getContext('2d').drawImage(c, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
    return o.toDataURL('image/png');
  }
  function sigPad() {
    return dialog(`<h3>Tu firma</h3><p style="font-size:13px;opacity:.8;margin:0 0 8px">Firma con el dedo en el recuadro. Se guarda en tu teléfono y solo la usas tú.</p>
      <canvas id="sgPad" style="width:100%;height:190px;background:#fff;border-radius:10px;touch-action:none;display:block"></canvas>
      <div class="pxRow"><button class="btn" data-x>Cancelar</button><button class="btn" data-clr>Borrar</button><button class="btn pri" data-ok>Guardar firma</button></div>`, (d, done) => {
      const c = d.querySelector('#sgPad'); const dpr = Math.min(2, window.devicePixelRatio || 1);
      const fit = () => { const r = c.getBoundingClientRect(); c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); const g = c.getContext('2d'); g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = SIG_INK; g.lineWidth = 3.2 * dpr; };
      setTimeout(fit, 30);
      let down = false, last = null, mid = null;
      const pt = e => { const r = c.getBoundingClientRect(); return { x: (e.clientX - r.left) * c.width / r.width, y: (e.clientY - r.top) * c.height / r.height }; };
      c.onpointerdown = e => { down = true; c.setPointerCapture && c.setPointerCapture(e.pointerId); last = pt(e); mid = last; const g = c.getContext('2d'); g.beginPath(); g.arc(last.x, last.y, 1.4 * dpr, 0, 7); g.fillStyle = SIG_INK; g.fill(); e.preventDefault(); };
      c.onpointermove = e => { if (!down) return; const p = pt(e), g = c.getContext('2d'); const m = { x: (last.x + p.x) / 2, y: (last.y + p.y) / 2 }; g.beginPath(); g.moveTo(mid.x, mid.y); g.quadraticCurveTo(last.x, last.y, m.x, m.y); g.stroke(); last = p; mid = m; e.preventDefault(); };
      c.onpointerup = c.onpointercancel = () => { down = false; };
      d.querySelector('[data-clr]').onclick = () => { buzz(); c.getContext('2d').clearRect(0, 0, c.width, c.height); };
      d.querySelector('[data-x]').onclick = () => done(null);
      d.querySelector('[data-ok]').onclick = () => { const u = trimCanvas(c); if (!u) { toast('Dibuja tu firma primero'); return; } buzz(); done(u); };
    });
  }
  /* sello con nombre, cargo, lugar y fecha-hora */
  function stampPng(f) {
    const lines = [f.name, f.cargo, f.lugar, f.fecha].filter(Boolean);
    const sc = 3, pad = 14 * sc, fs = 15 * sc; const c = document.createElement('canvas'); const g = c.getContext('2d');
    g.font = `700 ${fs}px Helvetica, Arial, sans-serif`;
    const w = Math.max(...lines.map(l => g.measureText(l).width)) + pad * 2; const h = lines.length * fs * 1.3 + pad * 2 - fs * 0.3;
    c.width = Math.ceil(w); c.height = Math.ceil(h);
    const g2 = c.getContext('2d'); g2.strokeStyle = SIG_INK; g2.fillStyle = SIG_INK; g2.lineWidth = 2.2 * sc;
    const r = 10 * sc; g2.beginPath(); g2.moveTo(r + 2, 2); g2.arcTo(c.width - 2, 2, c.width - 2, c.height - 2, r); g2.arcTo(c.width - 2, c.height - 2, 2, c.height - 2, r); g2.arcTo(2, c.height - 2, 2, 2, r); g2.arcTo(2, 2, c.width - 2, 2, r); g2.closePath(); g2.stroke();
    lines.forEach((l, i) => { g2.font = `${i === 0 ? 700 : 500} ${fs}px Helvetica, Arial, sans-serif`; g2.textBaseline = 'top'; g2.fillText(l, pad, pad + i * fs * 1.3 - fs * 0.1); });
    return c.toDataURL('image/png');
  }
  const nowStamp = () => { const d = new Date(); return d.toLocaleDateString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric' }) + ' ' + d.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hour12: false }); };
  const loadImg = u => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = u; });

  async function signFlow(f, o = {}) {
    const C = ctx();
    let sig = C.kv ? await C.kv.get('signature') : null;
    if (!sig) { sig = await sigPad(); if (!sig) return null; if (C.kv) await C.kv.set('signature', sig); }
    const S = C.getS();
    const pj = await pdfjsDoc(f.bytes); const total = pj.numPages;
    const sigImg = await loadImg(sig);
    const st = { page: Math.max(1, Math.min(total, o.page || total)), stamp: !!o.stamp, name: S.stampName || (C.getProfile ? (C.getProfile().name || '') : ''), cargo: S.stampCargo || '', lugar: S.stampLugar || '', w: 0.28, cx: 0.7, cy: 0.86, where: 'one', sigW: sigImg.width, sigH: sigImg.height };
    const res = await dialog(`<h3>Firmar «${esc(f.name.length > 28 ? f.name.slice(0, 26) + '…' : f.name)}»</h3>
      <div style="display:flex;align-items:center;gap:8px;margin:2px 0 8px"><button class="btn" data-pg="-1" style="padding:6px 12px">‹</button><span id="sgPgL" style="flex:1;text-align:center;font-size:14px"></span><button class="btn" data-pg="1" style="padding:6px 12px">›</button></div>
      <div id="sgBox" style="position:relative;width:100%;overflow:hidden;border-radius:8px;background:#fff;touch-action:none;display:flex;justify-content:center"><canvas id="sgPage" style="display:block;flex:none"></canvas><img id="sgMark" style="position:absolute;left:0;top:0;width:30%;outline:2px dashed #1e6bff;outline-offset:2px;touch-action:none;cursor:grab" alt="firma"></div>
      <p style="font-size:12px;opacity:.75;margin:6px 0 0">Arrastra la firma donde va. Con el control cambias el tamaño.</p>
      <input id="sgSize" type="range" min="10" max="60" value="28" style="width:100%">
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin:6px 0"><label style="font-size:14px;display:flex;align-items:center;gap:6px"><input type="checkbox" id="sgStampOn"> Agregar sello con mis datos</label></div>
      <div id="sgStampF" style="display:none"><input class="pxField" id="sgN" placeholder="Nombre" style="margin-bottom:6px"><input class="pxField" id="sgC" placeholder="Cargo" style="margin-bottom:6px"><input class="pxField" id="sgL" placeholder="Lugar (opcional)"></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin:6px 0" id="sgWhere"><button class="btn pri" data-w="one">Esta página</button><button class="btn" data-w="all">Todas</button><button class="btn" data-w="last">Última</button></div>
      <div class="pxRow" style="flex-wrap:wrap"><button class="btn" data-x>Cancelar</button><button class="btn" data-new>Cambiar firma</button><button class="btn pri" data-ok>Firmar</button></div>`, (d, done) => {
      const box = d.querySelector('#sgBox'), cv = d.querySelector('#sgPage'), mark = d.querySelector('#sgMark'), lab = d.querySelector('#sgPgL');
      d.querySelector('.box').style.maxWidth = '420px';
      let cur = sig, drawing = 0;
      const stampObj = () => ({ name: d.querySelector('#sgN').value.trim(), cargo: d.querySelector('#sgC').value.trim(), lugar: d.querySelector('#sgL').value.trim(), fecha: nowStamp() });
      const markSrc = () => { if (st.stamp) { const s = stampObj(); if (s.name || s.cargo || s.lugar) { st.stampUrl = stampPng(s); } else st.stampUrl = null; } return st.stamp && st.stampUrl ? st.stampUrl : cur; };
      const refreshMark = async () => { const u = markSrc(); const im = await loadImg(u); st.sigW = im.width; st.sigH = im.height; mark.src = u; place(); };
      const place = () => {
        const r = cv.getBoundingClientRect(), b = box.getBoundingClientRect(); const ox = r.left - b.left, oy = r.top - b.top;
        const mw = st.w * r.width, mh = mw * st.sigH / st.sigW;
        mark.style.width = mw + 'px'; mark.style.left = (ox + st.cx * r.width - mw / 2) + 'px'; mark.style.top = (oy + st.cy * r.height - mh / 2) + 'px';
      };
      const draw = async () => {
        const my = ++drawing; lab.textContent = `Página ${st.page} de ${total}`;
        const p = await pj.getPage(st.page); const v0 = p.getViewport({ scale: 1 }); const sc = Math.min(1.6, 900 / v0.width);
        const vp = p.getViewport({ scale: sc }); if (my !== drawing) return;
        cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
        await p.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise; p.cleanup();
        const bw = box.clientWidth || 340, mh = Math.round(window.innerHeight * 0.44), k = Math.min(bw / cv.width, mh / cv.height);
        cv.style.width = Math.floor(cv.width * k) + 'px'; cv.style.height = Math.floor(cv.height * k) + 'px'; place();
      };
      d.querySelector('#sgN').value = st.name; d.querySelector('#sgC').value = st.cargo; d.querySelector('#sgL').value = st.lugar;
      d.querySelectorAll('[data-pg]').forEach(b => b.onclick = async () => { buzz(4); st.page = Math.max(1, Math.min(total, st.page + +b.dataset.pg)); await draw(); });
      d.querySelector('#sgSize').oninput = e => { st.w = e.target.value / 100; place(); };
      d.querySelector('#sgStampOn').onchange = async e => { st.stamp = e.target.checked; d.querySelector('#sgStampF').style.display = st.stamp ? 'block' : 'none'; await refreshMark(); };
      ['#sgN', '#sgC', '#sgL'].forEach(s => d.querySelector(s).oninput = () => { if (st.stamp) { clearTimeout(st._t); st._t = setTimeout(refreshMark, 250); } });
      d.querySelectorAll('[data-w]').forEach(b => b.onclick = () => { buzz(4); st.where = b.dataset.w; d.querySelectorAll('[data-w]').forEach(x => x.classList.toggle('pri', x === b)); });
      let drag = null;
      mark.onpointerdown = e => { drag = { x: e.clientX, y: e.clientY, cx: st.cx, cy: st.cy }; mark.setPointerCapture(e.pointerId); mark.style.cursor = 'grabbing'; e.preventDefault(); };
      mark.onpointermove = e => { if (!drag) return; const r = cv.getBoundingClientRect(); st.cx = Math.max(0.05, Math.min(0.95, drag.cx + (e.clientX - drag.x) / r.width)); st.cy = Math.max(0.03, Math.min(0.97, drag.cy + (e.clientY - drag.y) / r.height)); place(); };
      mark.onpointerup = mark.onpointercancel = () => { drag = null; mark.style.cursor = 'grab'; };
      d.querySelector('[data-x]').onclick = () => done(null);
      d.querySelector('[data-new]').onclick = async () => { buzz(); const n = await sigPad(); if (n) { cur = n; if (C.kv) await C.kv.set('signature', n); await refreshMark(); } };
      d.querySelector('[data-ok]').onclick = () => { buzz(); const s = stampObj(); if (st.stamp && !(s.name || s.cargo || s.lugar)) { toast('Escribe al menos tu nombre para el sello'); return; } done({ ...st, stampData: s, url: markSrc() }); };
      mark.onload = place; refreshMark(); draw();
    });
    try { pj.loadingTask ? pj.loadingTask.destroy() : pj.cleanup(); } catch (e) {}
    if (!res) return null;
    if (res.stamp) { C.setS('stampName', res.stampData.name); C.setS('stampCargo', res.stampData.cargo); C.setS('stampLugar', res.stampData.lugar); }
    return applySign(f, res, o.prog || (() => {}));
  }
  async function applySign(f, res, prog = () => {}) {
    const { PDFDocument } = await need.lib();
    const doc = await PDFDocument.load(f.bytes, { ignoreEncryption: true });
    const png = await doc.embedPng(await (await fetch(res.url)).arrayBuffer());
    const pages = doc.getPages();
    const targets = res.where === 'all' ? pages.map((_, i) => i) : res.where === 'last' ? [pages.length - 1] : [res.page - 1];
    for (const i of targets) {
      const pg = pages[i]; prog(`Firmando la página ${i + 1}`);
      const p0 = placeOn(pg, 0, 0), vw = p0.vw, vh = p0.vh;
      const w = res.w * vw, h = w * png.height / png.width;
      const vx = Math.max(0, Math.min(vw - w, res.cx * vw - w / 2)), vyTop = res.cy * vh - h / 2, vy = Math.max(0, Math.min(vh - h, vh - vyTop - h));
      const pl = placeOn(pg, vx, vy);
      pg.drawImage(png, { x: pl.x, y: pl.y, width: w, height: h, rotate: H.degrees(pl.r) });
    }
    const bytes = await doc.save({ useObjectStreams: true });
    const entry = await saveOut(bytes, `${baseName(f.name)} firmado`, f.size, null, null);
    return { entry, pages: targets.length };
  }
  /* ¿hay firma guardada? y borrarla */
  const hasSig = async () => !!(ctx().kv && await ctx().kv.get('signature'));
  const clearSig = async () => { if (ctx().kv) await ctx().kv.set('signature', null); };

  return { searchable, pdfText, pdfPages, imageText, textPdf, toTable, tableDialog, tableFlow, xlsxBlob, parseTable, signFlow, applySign, sigPad, hasSig, clearSig, stampPng, recognize, _park: park };
}
