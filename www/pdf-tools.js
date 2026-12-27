/* =========================================================
   Colita · Herramientas PDF
   Convierte Word, PowerPoint, Excel, imágenes y texto a PDF,
   y permite cortar, unir, reordenar, rotar, anotar, cambiar texto,
   comprimir, numerar, renombrar y escanear fotos de documentos
   (Original, Blanco y negro, Mejorado).
   Todo corre en el celular; CloudConvert es opcional.
   Se carga a pedido desde app.js
   ========================================================= */

import { scanCanvas, detectQuad, applyEffect, withBorders } from './scan.js';

const V = './vendor/';
let ctx = null;            // { toast, buzz, saveBlob, getS, setS }
const $p = s => document.querySelector(s);
const $$p = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const toast = (t, ms) => ctx.toast(t, ms);
const buzz = ms => ctx.buzz(ms);

/* ---------- carga de librerías a pedido ---------- */
const scripts = {};
function loadScript(src) {
  if (!scripts[src]) scripts[src] = new Promise((ok, ko) => {
    const s = document.createElement('script'); s.src = src; s.async = true;
    s.onload = ok; s.onerror = () => { delete scripts[src]; ko(new Error('No pude cargar ' + src)); };
    document.head.appendChild(s);
  });
  return scripts[src];
}
let pdfjsMod = null;
const need = {
  lib: () => loadScript(V + 'pdf-lib.min.js').then(() => window.PDFLib),
  async pdfjs() {
    if (!pdfjsMod) {
      await import(V + 'pdfjs/shim.mjs');          // iOS 16 o anterior (iPhone 8): completa lo que falta; en teléfonos nuevos no hace nada
      pdfjsMod = await import(V + 'pdfjs/pdf.min.mjs');
      pdfjsMod.GlobalWorkerOptions.workerSrc = new URL(V + 'pdfjs/pdf.worker.shim.mjs', location.href).href;
    }
    return pdfjsMod;
  },
  h2c: () => loadScript(V + 'html2canvas-pro.min.js').then(() => { const h = window.html2canvas; return (h && (h.default || h.html2canvas)) || h; }),
  async docx() { await loadScript(V + 'jszip.min.js'); await loadScript(V + 'docx-preview.min.js'); return window.docx; },
  xlsx: () => loadScript(V + 'xlsx.full.min.js').then(() => window.XLSX),
  heic: () => loadScript(V + 'heic2any.min.js').then(() => window.heic2any),
  async utif() { await loadScript(V + 'pako.min.js'); await loadScript(V + 'utif.js'); return window.UTIF; },
  pptx: () => loadScript(V + 'pptx-preview.min.js').then(() => window.pptxPreview)
};
const pdfjsDoc = async bytes => {
  const pj = await need.pdfjs();
  return pj.getDocument({
    data: new Uint8Array(bytes).slice(0),
    cMapUrl: new URL(V + 'pdfjs/cmaps/', location.href).href, cMapPacked: true,
    standardFontDataUrl: new URL(V + 'pdfjs/standard_fonts/', location.href).href
  }).promise;
};

/* ---------- almacenamiento: biblioteca "Mis PDF" ---------- */
const Store = {
  db: null,
  open() {
    if (this.db) return Promise.resolve();
    return new Promise((ok, ko) => {
      const r = indexedDB.open('colita-pdf', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('files', { keyPath: 'id' });
      r.onsuccess = () => { this.db = r.result; ok(); };
      r.onerror = () => ko(r.error);
    });
  },
  tx(mode, fn) {
    return new Promise((ok, ko) => {
      const t = this.db.transaction('files', mode); const req = fn(t.objectStore('files'));
      t.oncomplete = () => ok(req && req.result); t.onerror = () => ko(t.error);
    });
  },
  all: () => Store.tx('readonly', s => s.getAll()),
  get: id => Store.tx('readonly', s => s.get(id)),
  aviso: null,   // avisa cuando cambia Mis PDF (para tus otros equipos)
  put: f => Store.tx('readwrite', s => s.put(f)).then(r => { if (Store.aviso) Store.aviso(); return r; }),
  del: id => Store.tx('readwrite', s => s.delete(id)).then(r => { if (Store.aviso) Store.aviso(); return r; }),
  /* datos de cada PDF sin cargar los archivos en memoria a la vez */
  metas: () => new Promise((ok, ko) => { const o = [], q = Store.db.transaction('files', 'readonly').objectStore('files').openCursor(); q.onsuccess = () => { const c = q.result; if (!c) return ok(o.sort((a, b) => b.updated - a.updated)); const { bytes, ...m } = c.value; o.push(m); c.continue(); }; q.onerror = () => ko(q.error); })
};
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const cleanName = n => {
  n = String(n || '').replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|#%&{}$!'@+`=]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90);
  return (n || 'documento') + '.pdf';
};
const baseName = n => String(n).replace(/\.[^.]+$/, '');
const fmtSize = b => b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
async function countPages(bytes) {
  try { const { PDFDocument } = await need.lib(); return (await PDFDocument.load(bytes, { ignoreEncryption: true })).getPageCount(); }
  catch (e) { return 0; }
}
async function addToLibrary(bytes, name) {
  await Store.open();
  const f = { id: uid(), name: cleanName(name), bytes: bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), created: Date.now(), updated: Date.now() };
  f.size = f.bytes.byteLength; f.pages = await countPages(f.bytes);
  await Store.put(f); return f;
}

/* ---------- tamaños de página (puntos PDF) ---------- */
const SIZES = { a4: [595.28, 841.89], carta: [612, 792], oficio: [612, 1008] };
/* hoja vertical u horizontal según cada imagen (o forzada por el usuario) */
function pageFor(opts, w, h) {
  if (opts.size === 'auto') return [w, h];
  let [pw, ph] = SIZES[opts.size] || SIZES.a4;
  const land = opts.orient === 'h' ? true : opts.orient === 'v' ? false : w > h * 1.02;
  if (land) [pw, ph] = [ph, pw];
  return [pw, ph];
}

/* =========================================================
   CONVERSIÓN A PDF
   ========================================================= */
const EXT = {
  pdf: ['pdf'],
  img: ['jpg', 'jpeg', 'jfif', 'pjpeg', 'png', 'apng', 'webp', 'gif', 'bmp', 'dib', 'ico', 'cur', 'avif', 'svg', 'heic', 'heif', 'tif', 'tiff'],
  word: ['docx', 'docm', 'dotx', 'dotm'],
  ppt: ['pptx', 'pptm', 'ppsx', 'potx'],
  excel: ['xlsx', 'xlsm', 'xlsb', 'xls', 'xlt', 'xltx', 'ods', 'csv', 'tsv', 'fods', 'numbers'],
  text: ['txt', 'md', 'log', 'json', 'xml', 'html', 'htm', 'ini', 'cfg', 'yaml', 'yml'],
  cloud: ['doc', 'dot', 'rtf', 'odt', 'ott', 'wps', 'pages', 'ppt', 'pps', 'pot', 'odp', 'key', 'epub', 'xps', 'vsdx', 'pub']
};
const extOf = f => (f.name.match(/\.([a-z0-9]+)$/i) || [, ''])[1].toLowerCase();
function kindOf(f) {
  const e = extOf(f);
  for (const k of Object.keys(EXT)) if (EXT[k].includes(e)) return k;
  if (/^image\//.test(f.type)) return 'img';
  if (f.type === 'application/pdf') return 'pdf';
  if (/^text\//.test(f.type)) return 'text';
  return 'unknown';
}
const KIND_LABEL = { pdf: 'PDF', img: 'Imagen', word: 'Word', ppt: 'PowerPoint', excel: 'Excel', text: 'Texto', cloud: 'Requiere CloudConvert', unknown: 'No soportado' };

async function canvasToJpg(canvas, q = 0.9) {
  const b = await new Promise(r => canvas.toBlob(r, 'image/jpeg', q));
  return new Uint8Array(await b.arrayBuffer());
}
function whiteCanvas(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); return c;
}
function fitCanvas(src, max = 3000) {
  const s = Math.min(1, max / Math.max(src.width, src.height));
  const c = whiteCanvas(Math.max(1, Math.round(src.width * s)), Math.max(1, Math.round(src.height * s)));
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); return c;
}

/* lee la orientación EXIF y el tamaño real guardado en un JPEG */
async function jpegInfo(file) {
  const info = { o: 1, w: 0, h: 0, date: '' };
  try {
    const b = new DataView(await file.slice(0, 262144).arrayBuffer());
    if (b.getUint16(0) !== 0xFFD8) return info;
    let o = 2;
    while (o < b.byteLength - 9) {
      const m = b.getUint16(o); if ((m & 0xFF00) !== 0xFF00) break;
      const len = b.getUint16(o + 2);
      if (m === 0xFFE1 && b.getUint32(o + 4) === 0x45786966) {
        const t = o + 10, le = b.getUint16(t) === 0x4949, ifd = t + b.getUint32(t + 4, le), n = b.getUint16(ifd, le);
        let exif = 0;
        for (let i = 0; i < n; i++) { const e = ifd + 2 + i * 12, tag = b.getUint16(e, le); if (tag === 0x0112) info.o = b.getUint16(e + 8, le); if (tag === 0x8769) exif = t + b.getUint32(e + 8, le); }
        try {   // fecha en que se tomó la foto (DateTimeOriginal), para ordenar las páginas
          if (exif) { const m2 = b.getUint16(exif, le); for (let i = 0; i < m2; i++) { const e = exif + 2 + i * 12; if (b.getUint16(e, le) === 0x9003) { const off = t + b.getUint32(e + 8, le); let str = ''; for (let k = 0; k < 19; k++) str += String.fromCharCode(b.getUint8(off + k)); info.date = str; break; } } }
        } catch (e) { /* sin fecha */ }
      }
      if (m >= 0xFFC0 && m <= 0xFFC3) { info.h = b.getUint16(o + 5); info.w = b.getUint16(o + 7); break; }
      o += 2 + len;
    }
  } catch (e) { /* sin EXIF */ }
  return info;
}
/* si la foto dice "estoy girada" (EXIF 5-8) y el navegador no la giró, la giramos aquí */
async function fixExif(file, c, bw, bh) {
  if (!/jpe?g|jfif/i.test(file.type + extOf(file))) return c;
  const x = await jpegInfo(file);
  if (x.o < 5 || !x.w || x.w === x.h) return c;
  const notRotated = bw === x.w && bh === x.h;
  if (!notRotated) return c;
  const r = whiteCanvas(c.height, c.width), g = r.getContext('2d');
  if (x.o === 6 || x.o === 5) { g.translate(r.width, 0); g.rotate(Math.PI / 2); }
  else { g.translate(0, r.height); g.rotate(-Math.PI / 2); }
  g.drawImage(c, 0, 0); return r;
}

/* imágenes: devuelve una o varias páginas (TIFF multipágina) como canvas */
async function imageCanvases(file, max = 3000) {
  const e = extOf(file);
  if (e === 'heic' || e === 'heif' || /hei[cf]/.test(file.type)) {
    try {   // Safari (iPhone) abre HEIC solo: mucho más rápido y liviano que convertirlo
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const c = fitCanvas(bmp, max); bmp.close && bmp.close(); return [c];
    } catch (err) { /* este navegador no abre HEIC: se convierte */ }
    const h2a = await need.heic();
    let out = await h2a({ blob: file, toType: 'image/jpeg', quality: 0.92 });
    out = Array.isArray(out) ? out : [out];
    const res = []; for (const b of out) res.push(...await imageCanvases(new File([b], 'x.jpg', { type: 'image/jpeg' })));
    return res;
  }
  if (e === 'tif' || e === 'tiff') {
    const U = await need.utif(); const buf = await file.arrayBuffer();
    const ifds = U.decode(buf); const res = [];
    for (const ifd of ifds) {
      U.decodeImage(buf, ifd); if (!ifd.width) continue;
      const rgba = U.toRGBA8(ifd); const c = document.createElement('canvas'); c.width = ifd.width; c.height = ifd.height;
      c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer), ifd.width, ifd.height), 0, 0);
      res.push(fitCanvas(c));
    }
    if (!res.length) throw new Error('El TIFF no tiene imágenes legibles');
    return res;
  }
  if (e === 'svg' || file.type === 'image/svg+xml') {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image(); img.src = url; await img.decode();
      const w = img.naturalWidth || 1200, h = img.naturalHeight || 1200, k = Math.min(3, 2400 / Math.max(w, h));
      const c = whiteCanvas(Math.round(w * k), Math.round(h * k)); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return [c];
    } finally { URL.revokeObjectURL(url); }
  }
  try {
    // JPEG grande: se decodifica ya reducido (una foto de 12 MP no ocupa 48 MB de memoria)
    if (/jpe?g|jfif/i.test(file.type + e)) {
      const x = await jpegInfo(file);
      if (x.w && Math.max(x.w, x.h) > max * 1.15) {
        const sw = x.o >= 5 ? x.h : x.w, sh = x.o >= 5 ? x.w : x.h, k = max / Math.max(sw, sh);
        try {
          const bmp = await createImageBitmap(file, { imageOrientation: 'from-image', resizeWidth: Math.round(sw * k), resizeHeight: Math.round(sh * k), resizeQuality: 'high' });
          if (Math.abs(bmp.width / bmp.height - sw / sh) < 0.02) { const c = whiteCanvas(bmp.width, bmp.height); c.getContext('2d').drawImage(bmp, 0, 0); bmp.close && bmp.close(); return [c]; }
          bmp.close && bmp.close();
        } catch (err) { /* sin reducción al decodificar: camino normal */ }
      }
    }
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    let c = fitCanvas(bmp, max); const bw = bmp.width, bh = bmp.height; bmp.close && bmp.close();
    c = await fixExif(file, c, bw, bh);
    return [c];
  } catch (err) {
    const url = URL.createObjectURL(file);
    try { const img = new Image(); img.src = url; await img.decode(); return [fitCanvas(img, max)]; }
    catch (e2) { throw new Error('No pude leer la imagen ' + file.name); }
    finally { URL.revokeObjectURL(url); }
  }
}

/* coloca un lienzo en una hoja nueva del PDF según tamaño, orientación y ajuste (llenar / completa / margen).
   encode(lienzo) devuelve el JPEG; dpi limita la resolución guardada (null = la del lienzo) */
async function addImagePage(pdf, c, opts, encode, dpi = null) {
  const iw = c.width * 0.75, ih = c.height * 0.75;
  const [pw, ph] = pageFor(opts, iw, ih);
  const page = pdf.addPage([pw, ph]);
  let sx = 0, sy = 0, sw = c.width, sh = c.height, dx = 0, dy = 0, dw = pw, dh = ph;
  if (opts.size !== 'auto') {
    const fit = opts.fit || (opts.margin ? 'margin' : 'whole'); const m = fit === 'margin' ? 28 : 0;
    const sIn = Math.min((pw - 2 * m) / iw, (ph - 2 * m) / ih), sCover = Math.max(pw / iw, ph / ih);
    const sc = fit === 'fill' ? Math.min(sCover, sIn / (1 - 0.06)) : sIn;   // máx. 6 % recortado, protege sellos de fecha
    const w = iw * sc, h = ih * sc;
    dw = Math.min(w, pw); dh = Math.min(h, ph); dx = (pw - dw) / 2; dy = (ph - dh) / 2;
    sw = Math.round(c.width * Math.min(1, pw / w)); sh = Math.round(c.height * Math.min(1, ph / h));
    sx = Math.round((c.width - sw) / 2); sy = Math.round((c.height - sh) / 2);
  }
  // resolución guardada: la que pide el dpi en el tamaño final, sin agrandar
  const k = dpi ? Math.min(1, (dw / 72 * dpi) / sw) : 1;
  let cc = c;
  if (sx || sy || sw !== c.width || sh !== c.height || k < 1) {
    cc = whiteCanvas(Math.max(1, Math.round(sw * k)), Math.max(1, Math.round(sh * k)));
    const g = cc.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, sx, sy, sw, sh, 0, 0, cc.width, cc.height);
  }
  const jpg = await encode(cc);
  if (cc !== c) cc.width = cc.height = 0;
  page.drawImage(await pdf.embedJpg(jpg), { x: dx, y: dy, width: dw, height: dh });
  return jpg.byteLength;
}

/* JPEG dentro de un presupuesto: primero baja la calidad, luego la resolución, sin pasar del mínimo legible */
async function jpgBudget(c, budget, floorSide) {
  let cur = c, jpg = null;
  for (let it = 0; it < 10; it++) {   // tope de vueltas: nunca se queda pegado
    for (const q of [0.86, 0.8, 0.74, 0.68, 0.62]) { jpg = await canvasToJpg(cur, q); if (!budget || jpg.byteLength <= budget) break; }
    if (!budget || jpg.byteLength <= budget || Math.max(cur.width, cur.height) <= floorSide) break;
    const k = Math.min(0.92, Math.max(0.7, Math.sqrt(budget / jpg.byteLength) * 1.04, floorSide / Math.max(cur.width, cur.height)));   // siempre achica
    const sm = whiteCanvas(Math.max(1, Math.round(cur.width * k)), Math.max(1, Math.round(cur.height * k)));
    const g = sm.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(cur, 0, 0, sm.width, sm.height);
    if (cur !== c) cur.width = cur.height = 0; cur = sm;
  }
  if (cur !== c) cur.width = cur.height = 0;
  return jpg;
}
const rotCanvas = (c, deg) => {
  deg = ((deg || 0) % 360 + 360) % 360; if (!deg) return c;
  const r = whiteCanvas(deg % 180 ? c.height : c.width, deg % 180 ? c.width : c.height), g = r.getContext('2d');
  g.translate(r.width / 2, r.height / 2); g.rotate(deg * Math.PI / 180); g.drawImage(c, -c.width / 2, -c.height / 2);
  c.width = c.height = 0; return r;
};

/* VARIAS FOTOS → UN PDF en una sola pasada.
   list: [{ file | blob, quad?, rot? }]. Cada foto se lee, se endereza, se comprime ya con su
   presupuesto y se suelta antes de la siguiente: memoria constante aunque sean 30 fotos. */
async function buildImagesPdf(list, opts, prog = () => {}) {
  const { PDFDocument } = await need.lib();
  const pdf = await PDFDocument.create();
  const n = list.length, src = list.reduce((a, it) => a + ((it.file || it.blob || {}).size || 0), 0);
  const squeeze = autoOn() && src > AUTO_FROM;
  const scan = opts.scan && opts.scan !== 'none';
  // presupuesto: el total queda por debajo de 1 MB; nunca por debajo de lo legible (~120 ppp en A4)
  const per = squeeze ? Math.max(30000, (AUTO_MAX * 0.97 - 12000) / n) : 0;
  const floor = scan ? 1400 : 1200;
  const dpi = squeeze ? (per > 300000 ? 200 : per > 120000 ? 170 : 150) : 200;
  let used = 0; const errs = [];
  for (const [i, it] of list.entries()) {
    prog(`Página ${i + 1} de ${n}`, i, n); await sleep(8);
    const f = it.file || new File([it.blob], 'pagina.jpg', { type: 'image/jpeg' });
    let c;
    try { c = (await imageCanvases(f, squeeze ? 2600 : 3000))[0]; }
    catch (e) { errs.push(`${it.name || f.name}: no pude leer la foto`); continue; }
    if (scan) { const s2 = scanCanvas(c, { efecto: opts.scan, recorte: opts.crop !== false, quad: it.quad }); if (s2 !== c) { c.width = c.height = 0; c = s2; } }
    c = rotCanvas(c, it.rot);
    const left = n - i, budget = squeeze ? Math.max(30000, Math.min(per * 1.6, (AUTO_MAX * 0.97 - 12000 - used) / left)) : 0;
    used += await addImagePage(pdf, c, { ...opts, fit: opts.fit || 'fill' }, cc => squeeze ? jpgBudget(cc, budget, floor) : canvasToJpg(cc, 0.88), dpi);
    c.width = c.height = 0;
  }
  if (!pdf.getPageCount()) throw new Error(errs.join('; ') || 'no pude leer ninguna foto');
  prog('Guardando el PDF', n, n);
  const bytes = await pdf.save({ useObjectStreams: true });
  return { bytes, src, squeezed: squeeze, over: squeeze && bytes.byteLength > AUTO_MAX, errs };
}

/* pinta lienzos (páginas rasterizadas) dentro de un PDF nuevo */
async function canvasesToPdf(canvases, opts, mode = 'image') {
  const { PDFDocument } = await need.lib();
  const pdf = await PDFDocument.create();
  for (const c of canvases) {
    let _jpg = null; const jpgOf = async () => _jpg || (_jpg = await pdf.embedJpg(await canvasToJpg(c, mode === 'image' ? 0.9 : 0.88)));
    if (mode === 'doc') { const jpg = await jpgOf(); // páginas de documento: el lienzo ya trae su tamaño de hoja
      const p = pdf.addPage([c.pw, c.ph]); p.drawImage(jpg, { x: 0, y: 0, width: c.pw, height: c.ph }); continue;
    }
    const iw = c.width * 0.75, ih = c.height * 0.75;
    const [pw, ph] = pageFor(opts, iw, ih);
    const p = pdf.addPage([pw, ph]);
    if (opts.size === 'auto') { p.drawImage(await jpgOf(), { x: 0, y: 0, width: pw, height: ph }); continue; }
    // fill: la foto cubre la hoja sin deformarse; si las proporciones difieren se recorta un poco del borde
    // (máx. 6 %, unos 3 % por lado) y lo que falte queda como franja mínima
    const fit = opts.fit || (opts.margin ? 'margin' : 'whole');
    const m = fit === 'margin' ? 28 : 0;
    const sIn = Math.min((pw - 2 * m) / iw, (ph - 2 * m) / ih);
    const sCover = Math.max(pw / iw, ph / ih);
    const maxCrop = 0.06;   // protege sellos de fecha y coordenadas en las esquinas de las fotos
    const sc = fit === 'fill' ? Math.min(sCover, sIn / (1 - maxCrop)) : sIn;
    const w = iw * sc, h = ih * sc;
    if (w > pw + 0.5 || h > ph + 0.5) {
      // recorta de verdad lo que sale de la hoja (archivo más liviano y sin sorpresas al editar)
      const vw = Math.min(1, pw / w), vh = Math.min(1, ph / h);
      const cw = Math.round(c.width * vw), ch = Math.round(c.height * vh);
      const cc = document.createElement('canvas'); cc.width = cw; cc.height = ch;
      cc.getContext('2d').drawImage(c, Math.round((c.width - cw) / 2), Math.round((c.height - ch) / 2), cw, ch, 0, 0, cw, ch);
      const j2 = await pdf.embedJpg(await canvasToJpg(cc, mode === 'image' ? 0.9 : 0.88)); cc.width = cc.height = 0;
      const dw = Math.min(w, pw), dh = Math.min(h, ph);
      p.drawImage(j2, { x: (pw - dw) / 2, y: (ph - dh) / 2, width: dw, height: dh });
      continue;
    }
    p.drawImage(await jpgOf(), { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
  }
  return pdf.save();
}

/* zona de render oculta para Word, PowerPoint y Excel */
function ensureCss() {
  if (document.getElementById('pxCss')) return;
  const st = document.createElement('style'); st.id = 'pxCss'; st.textContent = CSS; document.head.appendChild(st);
}
function stage() {
  ensureCss();
  let s = $p('#pxStage');
  if (!s) { s = document.createElement('div'); s.id = 'pxStage'; document.documentElement.appendChild(s); }
  s.innerHTML = ''; return s;
}
const clearStage = () => { const s = $p('#pxStage'); if (s) s.innerHTML = ''; };

async function snap(el, scale = 2) {
  const h2c = await need.h2c();
  return h2c(el, { scale, backgroundColor: '#ffffff', useCORS: true, logging: false, windowWidth: Math.max(el.scrollWidth, 1200), onclone: async d => {
    /* la captura trabaja sobre una copia del documento: carga ahí las mismas fuentes antes de dibujar */
    if (!d.fonts) return;
    const want = [...document.fonts].filter(f => f.status === 'loaded');
    await Promise.all(want.map(f => d.fonts.load(`${f.style} ${f.weight} 16px "${f.family}"`).catch(() => {})));
    await d.fonts.ready; await new Promise(r => setTimeout(r, 30));
  } });
}

/* =========================================================
   MOTOR DE OFFICE LOCAL
   Fuentes con las mismas medidas que las de Office, paginación
   propia (cabecera en cada hoja, tablas partidas por filas con
   su fila de títulos), ajuste de ancho e imágenes EMF/WMF.
   ========================================================= */
const FONT_ALIAS = {
  carlito: ['Calibri', 'Calibri Light', 'Calibri (Cuerpo)', 'Calibri (Body)', 'Calibri (Títulos)', 'Calibri (Headings)'],
  caladea: ['Cambria', 'Cambria Math'],
  lsans: ['Arial', 'Arial MT', 'Helvetica', 'Helvetica Neue', 'Aptos', 'Aptos Display', 'Aptos Narrow'],
  lserif: ['Times New Roman', 'Times', 'Times New Roman PSMT'],
  lnarrow: ['Arial Narrow'],
  lmono: ['Courier New', 'Courier', 'Consolas', 'Lucida Console']
};
let fontsOn = false;
function officeFonts() {
  if (fontsOn) return; fontsOn = true;
  const css = [];
  const styles = [['regular', 400, 'normal'], ['bold', 700, 'normal'], ['italic', 400, 'italic'], ['bolditalic', 700, 'italic']];
  for (const [file, names] of Object.entries(FONT_ALIAS)) for (const n of names) for (const [st, w, it] of styles) {
    const url = new URL(V + `fonts/${file}-${st}.woff2`, location.href).href;
    css.push(`@font-face{font-family:"${n}";src:local("${n}${st === 'regular' ? '' : ' ' + (st === 'bold' ? 'Bold' : st === 'italic' ? 'Italic' : 'Bold Italic')}"),url(${url}) format("woff2");font-weight:${w};font-style:${it};font-display:block}`);
  }
  const el = document.createElement('style'); el.id = 'pxOfficeFonts'; el.textContent = css.join('\n'); document.head.appendChild(el);
}

/* EMF y WMF (diagramas pegados desde Visio, PowerPoint o el Paint de Windows) → SVG */
async function fixVectorImages(root) {
  const imgs = [...root.querySelectorAll('img')].filter(i => /^data:image\/(x-)?(emf|wmf|x-msmetafile)/i.test(i.src) || (i.complete && !i.naturalWidth && /^data:/.test(i.src)));
  if (!imgs.length) return 0;
  await loadScript(V + 'emf/EMFJS.bundle.min.js'); await loadScript(V + 'emf/WMFJS.bundle.min.js');
  let n = 0;
  for (const img of imgs) {
    try {
      const b64 = img.src.split(',')[1]; const bin = atob(b64); const u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      const w = Math.max(10, Math.round(img.getBoundingClientRect().width || 400)), h = Math.max(10, Math.round(img.getBoundingClientRect().height || 300));
      const isEmf = u8.length > 44 && String.fromCharCode(u8[41], u8[42], u8[43]) === 'EMF';
      let svg;
      const dv = new DataView(u8.buffer);
      if (isEmf) {
        /* extensión lógica del dibujo: marco del encabezado EMF */
        const bw = Math.max(1, dv.getInt32(16, true) - dv.getInt32(8, true)), bh = Math.max(1, dv.getInt32(20, true) - dv.getInt32(12, true));
        window.EMFJS.loggingEnabled && window.EMFJS.loggingEnabled(false);
        svg = new window.EMFJS.Renderer(u8.buffer).render({ width: w + 'px', height: h + 'px', wExt: bw, hExt: bh, xExt: bw, yExt: bh, mapMode: 8 });
      } else {
        let bw = w, bh = h;
        if (dv.getUint32(0, true) === 0x9AC6CDD7) { bw = Math.abs(dv.getInt16(10, true) - dv.getInt16(6, true)) || w; bh = Math.abs(dv.getInt16(12, true) - dv.getInt16(8, true)) || h; }
        window.WMFJS.loggingEnabled && window.WMFJS.loggingEnabled(false);
        svg = new window.WMFJS.Renderer(u8.buffer).render({ width: w + 'px', height: h + 'px', xExt: bw, yExt: bh, mapMode: 8 });
      }
      if (!svg.getAttribute('xmlns')) svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      /* el renderizador anida cada figura en un <svg> de 96 px que la recorta: se cambia por grupos */
      for (const inner of [...svg.querySelectorAll('svg')]) {
        const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        while (inner.firstChild) g.appendChild(inner.firstChild);
        inner.replaceWith(g);
      }
      svg.querySelectorAll('line,polyline').forEach(l => { if (!l.getAttribute('stroke')) l.setAttribute('stroke', '#000'); });
      const data = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(new XMLSerializer().serializeToString(svg))));
      img.src = data; await img.decode().catch(() => {}); n++;
    } catch (e) { console.warn('EMF/WMF', e); }
  }
  return n;
}

/* Marcas en el XML: saltos de página, "salto antes", "conservar con el siguiente",
   filas de título de tabla y número de página en cabeceras y pies */
const MK = { pb: '⁂PB⁂', pbb: '⁂PBB⁂', kn: '⁂KN⁂', th: '⁂TH⁂', pg: '⁂PG⁂', np: '⁂NP⁂' };
const WNS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const isOn = el => !!el && !/^(0|false|off)$/i.test(el.getAttributeNS(WNS, 'val') || el.getAttribute('w:val') || '');
const isOff = el => !!el && /^(0|false|off)$/i.test(el.getAttributeNS(WNS, 'val') || el.getAttribute('w:val') || '');
const kid = (el, name) => el ? [...el.children].find(c => c.localName === name) : null;
function mkRun(doc, t) {
  const r = doc.createElementNS(WNS, 'w:r'), tt = doc.createElementNS(WNS, 'w:t');
  tt.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve'); tt.textContent = t; r.appendChild(tt); return r;
}
function putFirst(doc, p, text) { const pPr = kid(p, 'pPr'); const r = mkRun(doc, text); pPr ? pPr.after(r) : p.insertBefore(r, p.firstChild); }
/* reemplaza el resultado de los campos PAGE y NUMPAGES por marcas */
function markFields(doc) {
  for (const fs of [...doc.getElementsByTagNameNS(WNS, 'fldSimple')]) {
    const ins = (fs.getAttributeNS(WNS, 'instr') || fs.getAttribute('w:instr') || '').trim().split(/\s+/)[0].toUpperCase();
    if (ins === 'PAGE' || ins === 'NUMPAGES' || ins === 'SECTIONPAGES') { const r = mkRun(doc, ins === 'PAGE' ? MK.pg : MK.np); fs.replaceWith(r); }
  }
  for (const p of [...doc.getElementsByTagNameNS(WNS, 'p')]) {
    let state = 0, code = '', result = [];
    for (const r of [...p.getElementsByTagNameNS(WNS, 'r')]) {
      const fc = kid(r, 'fldChar'); const it = kid(r, 'instrText');
      if (fc) {
        const t = fc.getAttributeNS(WNS, 'fldCharType') || fc.getAttribute('w:fldCharType');
        if (t === 'begin') { state = 1; code = ''; result = []; }
        else if (t === 'separate') state = 2;
        else if (t === 'end') {
          const c = code.trim().split(/\s+/)[0].toUpperCase();
          if ((c === 'PAGE' || c === 'NUMPAGES' || c === 'SECTIONPAGES') && result.length) {
            const tt = result[0].getElementsByTagNameNS(WNS, 't')[0];
            if (tt) { tt.textContent = c === 'PAGE' ? MK.pg : MK.np; result.slice(1).forEach(x => x.remove()); }
          }
          state = 0;
        }
      } else if (state === 1 && it) code += it.textContent;
      else if (state === 2 && kid(r, 't')) result.push(r);
    }
  }
}
async function prepDocx(buf) {
  const info = { shapes: 0, diagrams: 0, charts: 0 };
  let zip;
  try { zip = await window.JSZip.loadAsync(buf); } catch (e) { return { buf, info }; }
  const parse = async name => { const f = zip.file(name); if (!f) return null; const d = new DOMParser().parseFromString(await f.async('string'), 'application/xml'); return d.getElementsByTagName('parsererror').length ? null : d; };
  const doc = await parse('word/document.xml'); if (!doc) return { buf, info };
  const kn = new Set(), pbb = new Set();
  const sx = await parse('word/styles.xml');
  if (sx) {
    const all = {}; for (const st of sx.getElementsByTagNameNS(WNS, 'style')) all[st.getAttributeNS(WNS, 'styleId') || st.getAttribute('w:styleId')] = st;
    const look = (id, prop, d = 0) => { const st = all[id]; if (!st || d > 8) return false; const pPr = kid(st, 'pPr'); const el = kid(pPr, prop); if (el) return isOn(el); const b = kid(st, 'basedOn'); return b ? look(b.getAttributeNS(WNS, 'val') || b.getAttribute('w:val'), prop, d + 1) : false; };
    for (const id of Object.keys(all)) { if (look(id, 'keepNext')) kn.add(id); if (look(id, 'pageBreakBefore')) pbb.add(id); }
  }
  for (const br of [...doc.getElementsByTagNameNS(WNS, 'br')]) {
    if ((br.getAttributeNS(WNS, 'type') || br.getAttribute('w:type')) === 'page') { const t = doc.createElementNS(WNS, 'w:t'); t.textContent = MK.pb; br.replaceWith(t); }
  }
  for (const p of [...doc.getElementsByTagNameNS(WNS, 'p')]) {
    if (p.parentNode && p.parentNode.localName === 'tc') { /* dentro de tablas no paginamos por párrafo */ }
    const pPr = kid(p, 'pPr'); const ps = kid(pPr, 'pStyle'); const sty = ps ? (ps.getAttributeNS(WNS, 'val') || ps.getAttribute('w:val')) : 'Normal';
    let m = '';
    const dPbb = kid(pPr, 'pageBreakBefore'), dKn = kid(pPr, 'keepNext');
    if (isOn(dPbb) || (!isOff(dPbb) && !dPbb && pbb.has(sty))) m += MK.pbb;
    if (isOn(dKn) || (!isOff(dKn) && !dKn && kn.has(sty))) m += MK.kn;
    if (m && p.parentNode && p.parentNode.localName === 'body') putFirst(doc, p, m);
  }
  for (const tr of [...doc.getElementsByTagNameNS(WNS, 'tr')]) {
    if (isOn(kid(kid(tr, 'trPr'), 'tblHeader'))) { const p = tr.getElementsByTagNameNS(WNS, 'p')[0]; if (p) putFirst(doc, p, MK.th); }
  }
  const WPS = 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape', WPG = 'http://schemas.microsoft.com/office/word/2010/wordprocessingGroup';
  const inGroup = el => { for (let x = el.parentNode; x; x = x.parentNode) if (x.localName === 'wgp') return true; return false; };
  info.shapes = [...doc.getElementsByTagNameNS(WPS, 'wsp')].filter(x => !inGroup(x)).length + doc.getElementsByTagNameNS(WPG, 'wgp').length;
  for (const gd of doc.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/main', 'graphicData')) {
    const u = gd.getAttribute('uri') || '';
    if (/diagram/.test(u)) info.diagrams++; else if (/chart/.test(u)) info.charts++;
  }
  zip.file('word/document.xml', new XMLSerializer().serializeToString(doc));
  /* viñetas de Symbol/Wingdings (caracteres privados) → equivalentes Unicode con fuente común */
  const nx = await parse('word/numbering.xml');
  if (nx) {
    const MAP = { '\uF0B7': '•', '\uF0A7': '▪', '\uF0FC': '✓', '\uF0D8': '➢', '\uF076': '❖', '\uF0A8': '◆', '\uF06E': '■', '\uF071': '❑', '\uF0E0': '➔', '\uF0F0': '⇨', '\uF0D2': '•', '\uF09F': '•', '\uF0B2': '○' };
    let n = 0;
    for (const lt of nx.getElementsByTagNameNS(WNS, 'lvlText')) {
      const v = lt.getAttributeNS(WNS, 'val') || lt.getAttribute('w:val') || '';
      const lvl = lt.parentNode; const rPr = kid(lvl, 'rPr'); const rf = kid(rPr, 'rFonts');
      const face = rf ? (rf.getAttributeNS(WNS, 'ascii') || rf.getAttribute('w:ascii') || '') : '';
      let nv = [...v].map(c => MAP[c] || c).join('');
      if (/symbol|wingdings/i.test(face) && nv === v && v.length === 1 && v.charCodeAt(0) < 256) nv = { '·': '•', '§': '▪', 'ü': '✓', 'Ø': '➢', 'v': '❖', 'n': '■', 'q': '❑', 'o': '○' }[v] || '•';
      if (nv !== v) { lt.setAttributeNS(WNS, 'w:val', nv); if (rf) for (const at of ['ascii', 'hAnsi', 'cs', 'eastAsia']) if (rf.hasAttributeNS(WNS, at) || rf.hasAttribute('w:' + at)) rf.setAttributeNS(WNS, 'w:' + at, 'Arial'); n++; }
    }
    if (n) zip.file('word/numbering.xml', new XMLSerializer().serializeToString(nx));
  }
  for (const name of Object.keys(zip.files).filter(n => /^word\/(header|footer)\d*\.xml$/.test(n))) {
    const d = await parse(name); if (!d) continue; markFields(d); zip.file(name, new XMLSerializer().serializeToString(d));
  }
  return { buf: await zip.generateAsync({ type: 'arraybuffer' }), info };
}

/* convierte las marcas del texto en atributos de los bloques */
function applyMarks(root) {
  const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => n.nodeValue.includes('⁂') ? 1 : 2 });
  const nodes = []; while (tw.nextNode()) nodes.push(tw.currentNode);
  for (const n of nodes) {
    const el = n.parentElement; const block = el.closest('article > *');
    const inCell = !!el.closest('td,th');
    let v = n.nodeValue;
    if (v.includes(MK.th)) { const tr = el.closest('tr'); if (tr) tr.dataset.th = '1'; v = v.split(MK.th).join(''); }
    if (v.includes(MK.pg) || v.includes(MK.np)) {
      const frag = document.createDocumentFragment();
      v.split(/(⁂PG⁂|⁂NP⁂)/).forEach(part => {
        if (part === MK.pg || part === MK.np) { const sp = document.createElement('span'); sp.className = part === MK.pg ? 'pxPgN' : 'pxPgT'; sp.textContent = '1'; frag.appendChild(sp); }
        else if (part) frag.appendChild(document.createTextNode(part));
      });
      n.replaceWith(frag); continue;
    }
    if (block && !inCell) {
      if (v.includes(MK.pbb)) block.dataset.pbBefore = '1';
      if (v.includes(MK.kn)) block.dataset.kn = '1';
      if (v.includes(MK.pb)) {
        const idx = block.textContent.indexOf(MK.pb);
        const before = block.textContent.slice(0, idx).replace(/⁂[A-Z]+⁂/g, '').trim();
        const imgBefore = !!block.querySelector('img');
        if (!before && !imgBefore) block.dataset.pbBefore = '1'; else block.dataset.pbAfter = '1';
      }
    }
    v = v.replace(/⁂[A-Z]+⁂/g, '');
    if (v) n.nodeValue = v; else { const p = n.parentElement; n.remove(); if (p && !p.textContent && !p.querySelector('img,svg,br') && p.tagName === 'SPAN') p.remove(); }
  }
}

/* encoge lo que se sale de la hoja (tablas e imágenes anchas) */
function fitWidth(sec) {
  const sr = sec.getBoundingClientRect(); const maxR = sr.right - 4;
  const parts = [...sec.querySelectorAll(':scope > header > *, :scope > footer > *, :scope > article > *')];
  for (const b of parts) {
    const r = b.getBoundingClientRect(); const wide = Math.max(r.width, b.scrollWidth);
    const right = r.left + wide;
    if (right <= maxR + 1 || r.left >= maxR) continue;
    const k = (maxR - Math.max(r.left, sr.left + 4)) / wide;
    if (k > 0.985) continue;
    const wrap = document.createElement('div'); wrap.className = 'pxFit';
    for (const key of Object.keys(b.dataset)) wrap.dataset[key] = b.dataset[key];
    b.before(wrap); wrap.appendChild(b);
    b.style.transformOrigin = '0 0'; b.style.transform = `scale(${k})`; b.style.width = wide + 'px'; b.style.maxWidth = 'none';
    wrap.dataset.k = k; wrap.style.height = (b.offsetHeight * k) + 'px';
  }
}

function contentH(a) {
  const top = a.getBoundingClientRect().top; let bottom = top;
  for (const c of a.children) {
    const r = c.getBoundingClientRect(); const mb = parseFloat(getComputedStyle(c).marginBottom) || 0;
    bottom = Math.max(bottom, r.bottom + mb);
  }
  return bottom - top;
}

/* reparte el contenido de una sección de Word en hojas reales */
function paginate(S) {
  const cs = getComputedStyle(S);
  const H = Math.round(parseFloat(cs.minHeight) || S.offsetHeight);
  const CH = H - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - 2;
  const header = S.querySelector(':scope > header'), footer = S.querySelector(':scope > footer');
  const art = S.querySelector(':scope > article');
  const blocks = art ? [...art.children] : [];
  const pages = [];
  const newPage = () => {
    const p = S.cloneNode(false);
    p.style.height = H + 'px'; p.style.minHeight = H + 'px'; p.style.overflow = 'hidden'; p.style.marginBottom = '0';
    if (header) p.appendChild(header.cloneNode(true));
    const a = (art || document.createElement('article')).cloneNode(false); a.style.minHeight = CH + 'px';
    p.appendChild(a);
    if (footer) p.appendChild(footer.cloneNode(true));
    S.before(p); pages.push(p); return a;
  };
  let a = newPage();
  const tableOf = b => b.tagName === 'TABLE' ? b : (b.classList.contains('pxFit') && b.firstElementChild && b.firstElementChild.tagName === 'TABLE' ? b.firstElementChild : null);
  const relayout = b => { if (b.classList.contains('pxFit')) b.style.height = (b.firstElementChild.offsetHeight * +b.dataset.k) + 'px'; };
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.dataset.pbBefore && a.children.length) a = newPage();
    a.appendChild(b); relayout(b);
    if (contentH(a) > CH) {
      const t = tableOf(b);
      const rows = t ? [...t.rows] : [];
      if (t && rows.length > 1) {
        /* tabla: pasa filas a la hoja siguiente y repite la fila de títulos */
        const heads = rows.filter(r => r.dataset.th);
        const tb = t.tBodies[0] || t;
        const body = rows.filter(r => !r.dataset.th);
        body.forEach(r => r.remove()); relayout(b);
        let curT = t, curB = b, curBody = tb;
        if (contentH(a) > CH && a.children.length > 1) { b.remove(); a = newPage(); a.appendChild(b); }
        for (const r of body) {
          curBody.appendChild(r); relayout(curB);
          const onlyHead = curBody.querySelectorAll(':scope > tr').length - curT.querySelectorAll('tr[data-th]').length <= 1;
          if (contentH(a) > CH && !onlyHead) {
            r.remove(); relayout(curB);
            a = newPage();
            const nt = curT.cloneNode(false);
            for (const c of curT.children) if (c.tagName === 'COLGROUP' || c.tagName === 'CAPTION') nt.appendChild(c.cloneNode(true));
            const nb = curT.tBodies[0] ? document.createElement('tbody') : nt; if (nb !== nt) nt.appendChild(nb);
            heads.forEach(h => nb.appendChild(h.cloneNode(true)));
            nb.appendChild(r);
            if (curB !== curT) { const w = curB.cloneNode(false); w.appendChild(nt); a.appendChild(w); curB = w; }
            else { a.appendChild(nt); curB = nt; }
            curT = nt; curBody = nb; relayout(curB);
          }
        }
      } else if (a.children.length > 1) {
        /* bloque que no cabe: va a la hoja siguiente, con su título si está "conservado con el siguiente" */
        b.remove(); const carry = [b];
        while (a.children.length > 1 && a.lastElementChild.dataset.kn && carry.length < 4) carry.unshift(a.lastElementChild);
        a = newPage(); carry.forEach(x => a.appendChild(x));
        if (contentH(a) > CH) shrinkTall(b, a, CH);
      } else shrinkTall(b, a, CH);
    }
    if (b.dataset.pbAfter && i < blocks.length - 1) a = newPage();
  }
  /* quita una hoja final vacía */
  const last = pages[pages.length - 1];
  if (pages.length > 1 && last && !last.querySelector(':scope > article').textContent.trim() && !last.querySelector('article img, article svg, article table')) { last.remove(); pages.pop(); }
  S.remove();
  return pages;
}
/* un solo bloque más alto que la hoja: achica sus imágenes; si es texto, lo reduce */
function shrinkTall(b, a, CH) {
  const over = contentH(a) - CH; if (over <= 0) return;
  const imgs = [...b.querySelectorAll('img')];
  if (imgs.length) {
    const big = imgs.sort((x, y) => y.offsetHeight - x.offsetHeight)[0];
    const h = big.offsetHeight; const nh = Math.max(40, h - over - 4);
    big.style.height = nh + 'px'; big.style.width = 'auto'; big.style.maxWidth = '100%';
    if (contentH(a) <= CH) return;
  }
  const H = b.offsetHeight; const k = Math.max(0.5, (H - (contentH(a) - CH)) / H);
  const wrap = document.createElement('div'); wrap.className = 'pxFit'; b.before(wrap); wrap.appendChild(b);
  b.style.transformOrigin = '0 0'; b.style.transform = `scale(${k})`; b.style.width = (100 / k) + '%'; wrap.style.height = (H * k) + 'px';
}

/* fija en píxeles el ancho real de tablas y celdas: la captura vuelve a maquetar
   el documento y, sin esto, algunas tablas de cabecera se encogían */
function freeze(root) {
  /* primero mide todo, luego aplica: medir después de tocar una tabla cambia las demás */
  const plan = [...root.querySelectorAll('table')].map(t => {
    const tr = t.getBoundingClientRect(), pr = t.parentElement.getBoundingClientRect();
    const pcs = getComputedStyle(t.parentElement);
    const ref = [...t.rows].find(r => [...r.cells].every(c => c.colSpan === 1) && r.cells.length) ;
    const maxCols = Math.max(0, ...[...t.rows].map(r => [...r.cells].reduce((a, c) => a + c.colSpan, 0)));
    const cols = ref && ref.cells.length === maxCols ? [...ref.cells].map(c => c.getBoundingClientRect().width) : null;
    return { t, w: tr.width, ml: tr.left - pr.left - (parseFloat(pcs.paddingLeft) || 0) - (parseFloat(pcs.borderLeftWidth) || 0), cols, inFit: !!t.closest('.pxFit') };
  });
  for (const { t, w, ml, cols, inFit } of plan) {
    t.style.width = w + 'px'; t.style.minWidth = w + 'px'; t.style.maxWidth = w + 'px';
    if (!inFit) { t.style.marginLeft = ml + 'px'; t.style.marginRight = '0'; }
    if (cols) {
      t.querySelectorAll(':scope > colgroup').forEach(g => g.remove());
      const g = document.createElement('colgroup');
      cols.forEach(cw => { const c = document.createElement('col'); c.style.width = cw + 'px'; g.appendChild(c); });
      t.insertBefore(g, t.firstChild); t.style.tableLayout = 'fixed';
    }
  }
}
async function wordToPdf(file, opts, prog) {
  const docx = await need.docx(); officeFonts();
  prog('preparando el documento');
  const { buf, info } = await prepDocx(await file.arrayBuffer());
  const st = stage(); st.style.width = 'auto';
  st.insertAdjacentHTML('beforeend', '<style>#pxStage .docx-wrapper{background:#fff!important;padding:0!important;display:block!important}#pxStage section.docx{margin:0 0 20px!important;box-shadow:none!important}#pxStage section.docx article img{max-width:100%;height:auto}#pxStage .pxFit{position:relative;overflow:visible}</style>');
  const host = document.createElement('div'); st.appendChild(host);
  await docx.renderAsync(buf, host, null, {
    className: 'docx', inWrapper: true, breakPages: false, ignoreLastRenderedPageBreak: true,
    renderHeaders: true, renderFooters: true, renderFootnotes: true, renderEndnotes: true,
    useBase64URL: true, experimental: true, ignoreWidth: false, ignoreHeight: false
  });
  prog('cargando fuentes');
  await Promise.all([...host.querySelectorAll('img')].map(i => i.decode ? i.decode().catch(() => {}) : 0));
  await document.fonts.ready; await sleep(80);
  applyMarks(host);
  const vec = await fixVectorImages(host);
  await document.fonts.ready; await sleep(40);
  const secs = [...host.querySelectorAll('section.docx')];
  if (!secs.length) throw new Error('El Word no tiene páginas legibles');
  prog('armando las hojas');
  let pages = [];
  for (const S of secs) { fitWidth(S); pages = pages.concat(paginate(S)); }
  /* número de página y total en cabeceras y pies */
  pages.forEach((p, i) => { p.querySelectorAll('.pxPgN').forEach(x => x.textContent = i + 1); p.querySelectorAll('.pxPgT').forEach(x => x.textContent = pages.length); });
  const out = [];
  for (let i = 0; i < pages.length; i++) {
    prog(`hoja ${i + 1} de ${pages.length}`);
    const pg = pages[i]; freeze(pg);
    const c = await snap(pg, 2); c.pw = pg.offsetWidth * 0.75; c.ph = pg.offsetHeight * 0.75; out.push(c);
  }
  if (!window.__pxKeep) clearStage();
  const bytes = await canvasesToPdf(out, opts, 'doc');
  const notes = [];
  if (info.diagrams) notes.push(`${info.diagrams} SmartArt`);
  if (info.charts) notes.push(`${info.charts} gráfico${info.charts > 1 ? 's' : ''} de Word`);
  if (info.shapes) notes.push(`${info.shapes} forma${info.shapes > 1 ? 's' : ''} o cuadro${info.shapes > 1 ? 's' : ''} de texto`);
  if (notes.length) lastWarn.push(`${file.name}: tiene ${notes.join(', ')} que el motor del celular no dibuja. En Word, cópialos y pégalos como imagen (Pegado especial → Imagen) antes de convertir.`);
  if (vec) lastWarn.push(`${file.name}: convertí ${vec} imagen${vec > 1 ? 'es' : ''} EMF/WMF.`);
  return bytes;
}
let lastWarn = [];

/* PowerPoint guarda tamaños, fuentes y viñetas en el patrón y el diseño de diapositiva.
   El visor solo lee lo que está en cada diapositiva, así que copiamos esa herencia adentro. */
async function flattenPptx(buf) {
  const A = 'http://schemas.openxmlformats.org/drawingml/2006/main', PNS = 'http://schemas.openxmlformats.org/presentationml/2006/main';
  let z; try { z = await window.JSZip.loadAsync(buf); } catch (e) { return buf; }
  const P = new DOMParser(), S = new XMLSerializer();
  const xml = async n => { const f = z.file(n); if (!f) return null; const d = P.parseFromString(await f.async('string'), 'application/xml'); return d.getElementsByTagName('parsererror').length ? null : d; };
  const relsOf = async n => { const d = await xml(n.replace(/([^/]+)$/, '_rels/$1.rels')); const m = {}; if (d) for (const r of d.getElementsByTagName('Relationship')) m[r.getAttribute('Type').split('/').pop()] = r.getAttribute('Target'); return m; };
  const join = (base, t) => { const parts = base.split('/').slice(0, -1); for (const seg of t.split('/')) { if (seg === '..') parts.pop(); else if (seg !== '.') parts.push(seg); } return parts.join('/'); };
  const ch = (el, name, ns = A) => el ? [...el.children].find(c => c.localName === name && c.namespaceURI === ns) : null;
  const phOf = sp => { const nv = [...sp.children].find(c => /^nv/.test(c.localName)); const nvPr = nv && ch(nv, 'nvPr', PNS); const ph = nvPr && ch(nvPr, 'ph', PNS); return ph ? { type: ph.getAttribute('type') || 'obj', idx: ph.getAttribute('idx') } : null; };
  const findPh = (doc, ph) => {
    if (!doc) return null; const sps = [...doc.getElementsByTagNameNS(PNS, 'sp')];
    const same = t => t === ph.type || ((t === 'body' || t === 'obj') && (ph.type === 'body' || ph.type === 'obj')) || (t === 'title' && ph.type === 'ctrTitle') || (t === 'ctrTitle' && ph.type === 'title');
    return sps.find(sp => { const q = phOf(sp); return q && ph.idx && q.idx === ph.idx; }) || sps.find(sp => { const q = phOf(sp); return q && same(q.type); }) || null;
  };
  const lvlOf = (lst, n) => lst ? ch(lst, `lvl${n}pPr`) : null;
  const cache = {}; let fixed = 0;
  for (const name of Object.keys(z.files).filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n))) {
    const sd = await xml(name); if (!sd) continue;
    const sr = await relsOf(name); const lp = sr.slideLayout && join(name, sr.slideLayout);
    const ld = lp ? (cache[lp] = cache[lp] || await xml(lp)) : null;
    const lr = lp ? await relsOf(lp) : {}; const mp = lr.slideMaster && join(lp, lr.slideMaster);
    const md = mp ? (cache[mp] = cache[mp] || await xml(mp)) : null;
    const mr = mp ? await relsOf(mp) : {}; const tp = mr.theme && join(mp, mr.theme);
    const td = tp ? (cache[tp] = cache[tp] || await xml(tp)) : null;
    const font = k => { if (!td) return null; const f = td.getElementsByTagNameNS(A, k === 'mj' ? 'majorFont' : 'minorFont')[0]; const l = f && ch(f, 'latin'); return l ? l.getAttribute('typeface') : null; };
    const txStyles = md && md.getElementsByTagNameNS(PNS, 'txStyles')[0];
    for (const sp of [...sd.getElementsByTagNameNS(PNS, 'sp')]) {
      const ph = phOf(sp); const tx = ch(sp, 'txBody', PNS); if (!ph || !tx) continue;
      const kind = /title|ctrTitle/i.test(ph.type) ? 'titleStyle' : /dt|ftr|sldNum|hdr/.test(ph.type) ? 'otherStyle' : 'bodyStyle';
      const base = txStyles && ch(txStyles, kind, PNS);
      const lPh = findPh(ld, ph), mPh = findPh(md, ph);
      const lists = [base, mPh && ch(ch(mPh, 'txBody', PNS), 'lstStyle'), lPh && ch(ch(lPh, 'txBody', PNS), 'lstStyle'), ch(tx, 'lstStyle')];
      const bp = ch(tx, 'bodyPr');
      /* anclaje vertical y márgenes internos del cuadro, heredados del diseño o del patrón */
      if (bp) for (const src of [mPh, lPh]) { const sb = src && ch(ch(src, 'txBody', PNS), 'bodyPr'); if (sb) for (const at of ['anchor', 'lIns', 'tIns', 'rIns', 'bIns', 'wrap']) if (!bp.hasAttribute(at) && sb.hasAttribute(at)) bp.setAttribute(at, sb.getAttribute(at)); }
      if (bp && !bp.hasAttribute('anchor') && kind === 'bodyStyle') bp.setAttribute('anchor', 't');
      const fit = bp && ch(bp, 'normAutofit'); const scale = fit && fit.getAttribute('fontScale') ? +fit.getAttribute('fontScale') / 100000 : 1;
      for (const p of [...tx.getElementsByTagNameNS(A, 'p')]) {
        let pPr = ch(p, 'pPr'); const lvl = (pPr && +pPr.getAttribute('lvl') || 0) + 1;
        const inh = lists.map(l => lvlOf(l, lvl)).filter(Boolean);
        if (!inh.length) continue;
        const pick = (fn) => { let v = null; for (const x of inh) { const r = fn(x); if (r !== null && r !== undefined) v = r; } return v; };
        if (!pPr) { pPr = sd.createElementNS(A, 'a:pPr'); p.insertBefore(pPr, p.firstChild); }
        for (const at of ['marL', 'indent', 'algn']) if (!pPr.hasAttribute(at)) { const v = pick(x => x.getAttribute(at)); if (v !== null) pPr.setAttribute(at, v); }
        if (!['buNone', 'buChar', 'buAutoNum', 'buBlip'].some(n => ch(pPr, n))) {
          const src = pick(x => ['buNone', 'buChar', 'buAutoNum'].some(n => ch(x, n)) ? x : null);
          if (src) for (const n of ['buClr', 'buSzPct', 'buFont', 'buNone', 'buChar', 'buAutoNum']) { const e = ch(src, n); if (e) pPr.appendChild(sd.importNode(e, true)); }
        }
        const def = { sz: pick(x => { const d = ch(x, 'defRPr'); return d && d.getAttribute('sz'); }), b: pick(x => { const d = ch(x, 'defRPr'); return d && d.getAttribute('b'); }),
          latin: pick(x => { const d = ch(x, 'defRPr'); const l = d && ch(d, 'latin'); return l && l.getAttribute('typeface'); }),
          fill: pick(x => { const d = ch(x, 'defRPr'); return d && ch(d, 'solidFill'); }) };
        let face = def.latin || (kind === 'titleStyle' ? '+mj-lt' : '+mn-lt');
        if (/^\+mj/.test(face)) face = font('mj'); else if (/^\+mn/.test(face)) face = font('mn');
        for (const rp of [...p.children].filter(c => (c.localName === 'r' || c.localName === 'fld') && c.namespaceURI === A).map(r => { let x = ch(r, 'rPr'); if (!x) { x = sd.createElementNS(A, 'a:rPr'); r.insertBefore(x, r.firstChild); } return x; }).concat(ch(p, 'endParaRPr') ? [ch(p, 'endParaRPr')] : [])) {
          if (!rp.hasAttribute('sz') && def.sz) rp.setAttribute('sz', Math.round(+def.sz * scale));
          else if (rp.hasAttribute('sz') && scale < 1) rp.setAttribute('sz', Math.round(+rp.getAttribute('sz') * scale));
          if (!rp.hasAttribute('b') && def.b) rp.setAttribute('b', def.b);
          if (!ch(rp, 'solidFill') && def.fill) rp.insertBefore(sd.importNode(def.fill, true), rp.firstChild);
          const lat = ch(rp, 'latin');
          if (!lat && face) { const l = sd.createElementNS(A, 'a:latin'); l.setAttribute('typeface', face); rp.appendChild(l); }
          else if (lat && /^\+m/.test(lat.getAttribute('typeface') || '')) lat.setAttribute('typeface', font(/^\+mj/.test(lat.getAttribute('typeface')) ? 'mj' : 'mn') || 'Calibri');
          fixed++;
        }
      }
    }
    z.file(name, S.serializeToString(sd));
  }
  return fixed ? z.generateAsync({ type: 'arraybuffer' }) : buf;
}

async function pptToPdf(file, opts, prog) {
  const pp = await need.pptx(); officeFonts();
  const buf = await file.arrayBuffer();
  /* tamaño real de la diapositiva (16:9, 4:3, A4…) leído de presentation.xml */
  let cx = 12192000, cy = 6858000;
  try {
    await loadScript(V + 'jszip.min.js');
    const z = await window.JSZip.loadAsync(buf); const x = z.file('ppt/presentation.xml');
    if (x) { const m = (await x.async('string')).match(/<p:sldSz[^>]*cx="(\d+)"[^>]*cy="(\d+)"/); if (m) { cx = +m[1]; cy = +m[2]; } }
  } catch (e) { /* usa 16:9 */ }
  const st = stage();
  const box = document.createElement('div'); st.appendChild(box);
  const W = 1280, H = Math.round(W * cy / cx);
  const viewer = pp.init(box, { width: W, height: H, mode: 'list' });
  let flat = buf; try { flat = await flattenPptx(buf); } catch (e) { console.warn('herencia de estilos PPT', e); }
  await viewer.preview(flat);
  await Promise.all([...box.querySelectorAll('img')].map(i => i.decode ? i.decode().catch(() => {}) : 0));
  await fixVectorImages(box);
  await document.fonts.ready; await sleep(300);
  let slides = [...box.querySelectorAll('.pptx-preview-slide-wrapper')];
  if (!slides.length) slides = [...box.querySelectorAll('[class*="slide-wrapper"],[class*="slide"]')].filter(el => el.offsetWidth >= W * 0.9 && el.offsetHeight > 100 && !el.parentElement.closest('[class*="slide-wrapper"]'));
  if (!slides.length) throw new Error('No pude leer las diapositivas');
  const pages = []; const pw = cx / 12700, ph = cy / 12700;
  for (let i = 0; i < slides.length; i++) {
    prog(`diapositiva ${i + 1} de ${slides.length}`);
    const el = slides[i]; const c = await snap(el, 2);
    c.pw = pw; c.ph = pw * el.offsetHeight / el.offsetWidth || ph; pages.push(c);
  }
  try { viewer.destroy(); } catch (e) {}
  if (!window.__pxKeep) clearStage();
  return canvasesToPdf(pages, opts, 'doc');
}

/* =========================================================
   EXCEL CON FORMATO (xlsx/xlsm): colores, bordes, celdas
   combinadas, anchos, alturas, logos, área de impresión,
   orientación, títulos repetidos y ajuste al ancho
   ========================================================= */
const XL_THEME = ['FFFFFF', '000000', 'E7E6E6', '44546A', '4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47', '0563C1', '954F72'];
const XL_INDEXED = ['000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF', '000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF', '800000', '008000', '000080', '808000', '800080', '008080', 'C0C0C0', '808080', '9999FF', '993366', 'FFFFCC', 'CCFFFF', '660066', 'FF8080', '0066CC', 'CCCCFF', '000080', 'FF00FF', 'FFFF00', '00FFFF', '800080', '800000', '008080', '0000FF', '00CCFF', 'CCFFFF', 'CCFFCC', 'FFFF99', '99CCFF', 'FF99CC', 'CC99FF', 'FFCC99', '3366FF', '33CCCC', '99CC00', 'FFCC00', 'FF9900', 'FF6600', '666699', '969696', '003366', '339966', '003300', '333300', '993300', '993366', '333399', '333333'];
function xlColor(c, theme) {
  if (!c) return null;
  let hex = null;
  if (c.argb) hex = c.argb.length === 8 ? c.argb.slice(2) : c.argb;
  else if (c.theme !== undefined) hex = theme[c.theme] || XL_THEME[c.theme];
  else if (c.indexed !== undefined) hex = c.indexed === 64 ? null : XL_INDEXED[c.indexed];
  if (!hex || !/^[0-9a-f]{6}$/i.test(hex)) return null;
  let [r, g, b] = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
  const t = c.tint || 0;
  if (t) { const f = v => Math.round(t < 0 ? v * (1 + t) : v + (255 - v) * t); r = f(r); g = f(g); b = f(b); }
  return `rgb(${r},${g},${b})`;
}
async function xlTheme(buf) {
  try {
    const z = await window.JSZip.loadAsync(buf); const f = z.file('xl/theme/theme1.xml'); if (!f) return XL_THEME;
    const x = await f.async('string');
    const get = n => { const m = x.match(new RegExp(`<a:${n}>[\\s\\S]*?(?:srgbClr val="([0-9A-Fa-f]{6})"|lastClr="([0-9A-Fa-f]{6})")`)); return m ? (m[1] || m[2]) : null; };
    const t = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'].map(get);
    return t.map((v, i) => v || XL_THEME[i]);
  } catch (e) { return XL_THEME; }
}
const colNum = s => s.toUpperCase().split('').reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0);
function xlRange(ref) {
  const m = String(ref || '').replace(/\$/g, '').replace(/^.*!/, '').split(',')[0].match(/^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/i);
  return m ? { c1: colNum(m[1]), r1: +m[2], c2: colNum(m[3] || m[1]), r2: +(m[4] || m[2]) } : null;
}
function xlText(cell) {
  let v = cell.value;
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if (v.richText) return v.richText.map(t => t.text).join('');
    if ('result' in v) v = v.result; else if (v.text !== undefined) return String(v.text); else if (v.error) return v.error;
  }
  if (v === null || v === undefined) return '';
  const fmt = cell.numFmt || '';
  if (v instanceof Date) {
    const d = new Date(v.getTime() + v.getTimezoneOffset() * 60000);
    const p2 = n => String(n).padStart(2, '0');
    if (/h/i.test(fmt) && !/[dy]/i.test(fmt)) return `${p2(d.getHours())}:${p2(d.getMinutes())}`;
    const base = `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`;
    return /h/i.test(fmt) ? `${base} ${p2(d.getHours())}:${p2(d.getMinutes())}` : base;
  }
  if (typeof v === 'number') {
    const dec = (fmt.match(/\.(0+)/) || [, ''])[1].length;
    if (/%/.test(fmt)) return (v * 100).toFixed(dec) + '%';
    if (/[#0]/.test(fmt)) {
      const sym = (fmt.match(/"([^"]+)"/) || fmt.match(/\[\$([^\]-]+)/) || [, ''])[1];
      const n = v.toLocaleString('es-PE', { minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: /,/.test(fmt) });
      return (sym && fmt.indexOf(sym) < fmt.indexOf('0') ? sym + ' ' : '') + n + (sym && fmt.indexOf(sym) > fmt.indexOf('0') ? ' ' + sym : '');
    }
    return Number.isInteger(v) ? String(v) : String(+v.toFixed(10));
  }
  if (typeof v === 'boolean') return v ? 'VERDADERO' : 'FALSO';
  return String(v);
}
const XL_BORDER = { thin: '1px solid', hair: '1px dotted', dotted: '1px dotted', dashed: '1px dashed', dashDot: '1px dashed', dashDotDot: '1px dashed', medium: '2px solid', mediumDashed: '2px dashed', mediumDashDot: '2px dashed', mediumDashDotDot: '2px dashed', slantDashDot: '2px dashed', thick: '3px solid', double: '3px double' };

/* lee los dibujos (logos, firmas) de cada hoja y los quita del archivo que abre ExcelJS */
async function xlDrawings(raw) {
  const pics = {};
  try {
    const z = await window.JSZip.loadAsync(raw);
    const P = new DOMParser(); const xml = async n => { const f = z.file(n); return f ? P.parseFromString(await f.async('string'), 'application/xml') : null; };
    const rels = async n => { const d = await xml(n); const m = {}; if (d) for (const r of d.getElementsByTagName('Relationship')) m[r.getAttribute('Id')] = { t: r.getAttribute('Target'), type: r.getAttribute('Type') || '' }; return m; };
    const join = (base, t) => { if (t.startsWith('/')) return t.slice(1); const parts = base.split('/').slice(0, -1); for (const seg of t.split('/')) { if (seg === '..') parts.pop(); else if (seg !== '.') parts.push(seg); } return parts.join('/'); };
    const wbx = await xml('xl/workbook.xml'); const wbr = await rels('xl/_rels/workbook.xml.rels');
    if (!wbx) return { buf: raw, pics };
    const sheets = [...wbx.getElementsByTagName('sheet')];
    for (let i = 0; i < sheets.length; i++) {
      const rid = sheets[i].getAttribute('r:id') || sheets[i].getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
      const sp = wbr[rid] && join('xl/workbook.xml', wbr[rid].t); if (!sp) continue;
      const relName = sp.replace(/([^/]+)$/, '_rels/$1.rels'); const sr = await rels(relName);
      const list = [];
      for (const [id, r] of Object.entries(sr)) {
        if (!/\/drawing$/.test(r.type)) continue;
        const dp = join(sp, r.t); const d = await xml(dp); const dr = await rels(dp.replace(/([^/]+)$/, '_rels/$1.rels'));
        if (!d) continue;
        const anchors = [...d.documentElement.children].filter(a => /Anchor$/.test(a.localName));
        for (const a of anchors) {
          const blip = a.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/main', 'blip')[0]; if (!blip) continue;
          const emb = blip.getAttribute('r:embed') || blip.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed');
          const mp = dr[emb] && join(dp, dr[emb].t); const mf = mp && z.file(mp); if (!mf) continue;
          const ext = mp.split('.').pop().toLowerCase();
          const b64 = await mf.async('base64');
          const pos = tag => { const el = [...a.children].find(c => c.localName === tag); if (!el) return null; const g = n => +([...el.children].find(c => c.localName === n) || { textContent: 0 }).textContent; return { col: g('col'), colOff: g('colOff'), row: g('row'), rowOff: g('rowOff') }; };
          const xt = [...a.children].find(c => c.localName === 'ext');
          list.push({ src: `data:image/${ext === 'jpg' ? 'jpeg' : ext === 'emf' ? 'x-emf' : ext};base64,${b64}`, from: pos('from') || { col: 0, colOff: 0, row: 0, rowOff: 0 }, to: pos('to'), cx: xt ? +xt.getAttribute('cx') : 0, cy: xt ? +xt.getAttribute('cy') : 0 });
        }
        delete sr[id]; z.remove(dp); z.remove(dp.replace(/([^/]+)$/, '_rels/$1.rels'));
      }
      if (list.length) {
        pics[i] = list;
        const sx = await xml(sp);
        if (sx) { [...sx.getElementsByTagName('drawing')].forEach(e => e.remove()); z.file(sp, new XMLSerializer().serializeToString(sx)); }
        const rd = await xml(relName);
        if (rd) { [...rd.getElementsByTagName('Relationship')].filter(r => /\/drawing$/.test(r.getAttribute('Type') || '')).forEach(r => r.remove()); z.file(relName, new XMLSerializer().serializeToString(rd)); }
      }
    }
    return { buf: await z.generateAsync({ type: 'arraybuffer' }), pics };
  } catch (e) { console.warn('dibujos de Excel', e); return { buf: raw, pics }; }
}

async function xlsxStyledToPdf(file, opts, prog) {
  await loadScript(V + 'jszip.min.js'); await loadScript(V + 'exceljs.min.js');
  officeFonts();
  const raw = await file.arrayBuffer();
  /* las imágenes las leemos nosotros (ExcelJS falla con dibujos de algunos programas) */
  const { buf, pics } = await xlDrawings(raw);
  const wb = new window.ExcelJS.Workbook(); await wb.xlsx.load(buf);
  const theme = await xlTheme(raw);
  const st = stage(); st.style.width = 'auto';
  const pages = [];
  for (const ws of wb.worksheets) {
    if (ws.state && ws.state !== 'visible') continue;
    /* área: la de impresión si existe; si no, hasta la última celda con contenido o formato visible */
    let A = xlRange(ws.pageSetup && ws.pageSetup.printArea);
    if (!A) {
      let r2 = 0, c2 = 0;
      ws.eachRow({ includeEmpty: false }, (row, r) => row.eachCell({ includeEmpty: false }, (cell, c) => {
        const has = xlText(cell) !== '' || (cell.fill && cell.fill.type === 'pattern' && cell.fill.pattern === 'solid') || (cell.border && Object.keys(cell.border).length);
        if (has) { r2 = Math.max(r2, r); c2 = Math.max(c2, c); }
      }));
      (ws.model.merges || []).forEach(m => { const g = xlRange(m); if (g) { r2 = Math.max(r2, g.r2); c2 = Math.max(c2, g.c2); } });
      if (!r2) continue;
      A = { r1: 1, c1: 1, r2, c2 };
    }
    prog(`${ws.name}: preparando`);
    /* combinadas */
    const master = {}, covered = new Set();
    for (const m of ws.model.merges || []) {
      const g = xlRange(m); if (!g) continue;
      master[g.r1 + ':' + g.c1] = g;
      for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) if (r !== g.r1 || c !== g.c1) covered.add(r + ':' + c);
    }
    const cols = []; for (let c = A.c1; c <= A.c2; c++) { const col = ws.getColumn(c); if (col.hidden) continue; const w = col.width || ws.properties.defaultColWidth || 8.43; cols.push({ c, px: Math.round(w * 7 + 5) }); }
    const rows = []; for (let r = A.r1; r <= A.r2; r++) { const row = ws.getRow(r); if (row.hidden) continue; rows.push({ r, px: Math.round((row.height || ws.properties.defaultRowHeight || 15) * 96 / 72) }); }
    if (!cols.length || !rows.length) continue;
    const colIdx = new Map(cols.map((c, i) => [c.c, i])); const visCols = new Set(cols.map(c => c.c));
    const grid = ws.pageSetup && ws.pageSetup.showGridLines;
    const cellHtml = (r, c, pageRows) => {
      const key = r + ':' + c; const g = master[key];
      const cell = ws.getRow(r).getCell(c);
      let rs = 1, cs = 1;
      if (g) {
        cs = 0; for (let x = g.c1; x <= g.c2; x++) if (visCols.has(x)) cs++;
        rs = pageRows.filter(pr => pr >= g.r1 && pr <= g.r2).length || 1;
      }
      const s = cell.style || {}; const f = s.font || {}; const al = s.alignment || {}; const b = s.border || {};
      const css = [`font-family:'${(f.name || 'Calibri').replace(/['"<>]/g, '')}',Calibri,sans-serif`, `font-size:${f.size || 11}pt`];
      if (f.bold) css.push('font-weight:700'); if (f.italic) css.push('font-style:italic');
      if (f.underline) css.push('text-decoration:underline'); if (f.strike) css.push('text-decoration:line-through');
      const fc = xlColor(f.color, theme); if (fc) css.push('color:' + fc);
      if (s.fill && s.fill.type === 'pattern' && s.fill.pattern && s.fill.pattern !== 'none') { const bg = xlColor(s.fill.fgColor, theme) || xlColor(s.fill.bgColor, theme); if (bg) css.push('background:' + bg); }
      for (const side of ['top', 'right', 'bottom', 'left']) {
        const bs = b[side]; if (bs && bs.style && XL_BORDER[bs.style]) css.push(`border-${side}:${XL_BORDER[bs.style]} ${xlColor(bs.color, theme) || '#000'}`);
        else if (grid) css.push(`border-${side}:1px solid #d4d4d4`);
      }
      const txt = xlText(cell);
      const isNum = typeof (cell.value && cell.value.result !== undefined ? cell.value.result : cell.value) === 'number' || cell.value instanceof Date;
      const h = al.horizontal === 'centerContinuous' ? 'center' : al.horizontal === 'distributed' || al.horizontal === 'justify' ? 'justify' : al.horizontal === 'fill' ? 'left' : (al.horizontal || (isNum ? 'right' : 'left'));
      css.push('text-align:' + h, 'vertical-align:' + ({ top: 'top', middle: 'middle', center: 'middle' }[al.vertical] || 'bottom'));
      /* como en Excel: el texto sin ajuste invade la celda vecina si está vacía */
      const nextEmpty = !g && c < A.c2 && !covered.has(r + ':' + (c + 1)) && xlText(ws.getRow(r).getCell(c + 1)) === '';
      css.push(al.wrapText || g ? 'white-space:pre-wrap;overflow-wrap:anywhere' : nextEmpty && h !== 'right' ? 'white-space:pre;overflow:visible;position:relative;z-index:1' : 'white-space:pre;overflow:hidden');
      if (al.indent) css.push(`padding-left:${al.indent * 9 + 3}px`);
      let inner = esc(txt);
      if (cell.value && cell.value.richText) inner = cell.value.richText.map(t => { const ff = t.font || {}; const sc = []; if (ff.bold) sc.push('font-weight:700'); if (ff.italic) sc.push('font-style:italic'); const cc = xlColor(ff.color, theme); if (cc) sc.push('color:' + cc); if (ff.size) sc.push(`font-size:${ff.size}pt`); return `<span style="${sc.join(';')}">${esc(t.text)}</span>`; }).join('');
      if (al.textRotation === 90 || al.textRotation === 'vertical' || al.textRotation === 180) inner = `<div style="writing-mode:vertical-rl;transform:rotate(180deg);margin:auto">${inner}</div>`;
      return `<td${rs > 1 ? ` rowspan="${rs}"` : ''}${cs > 1 ? ` colspan="${cs}"` : ''} style="${css.join(';')}">${inner}</td>`;
    };
    const tableHtml = pageRows => {
      let h = `<table class="pxXl" style="width:${cols.reduce((a, c) => a + c.px, 0)}px"><colgroup>${cols.map(c => `<col style="width:${c.px}px">`).join('')}</colgroup><tbody>`;
      const set = new Set(pageRows);
      for (const r of pageRows) {
        const ro = rows.find(x => x.r === r);
        h += `<tr style="height:${ro.px}px">`;
        for (const { c } of cols) {
          const k = r + ':' + c;
          if (covered.has(k)) {
            /* celda tapada: si el bloque combinado empezó en otra hoja, esta fila hace de inicio */
            const g = Object.values(master).find(m => r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2);
            const firstHere = g && !set.has(g.r1) && r === pageRows.find(pr => pr >= g.r1 && pr <= g.r2);
            if (firstHere && c === [...visCols].find(x => x >= g.c1 && x <= g.c2)) {
              const cell = cellHtml(g.r1, g.c1, pageRows);
              h += cell.replace(/rowspan="\d+"/, '').replace('<td', `<td rowspan="${pageRows.filter(pr => pr >= r && pr <= g.r2).length}"`);
            }
            continue;
          }
          h += cellHtml(r, c, pageRows);
        }
        h += '</tr>';
      }
      return h + '</tbody></table>';
    };
    /* hoja de impresión */
    const ps = ws.pageSetup || {};
    const paper = { 1: [612, 792], 5: [612, 1008], 9: [595.28, 841.89] }[ps.paperSize] || (opts.size === 'carta' ? [612, 792] : opts.size === 'oficio' ? [612, 1008] : [595.28, 841.89]);
    const land = ps.orientation ? ps.orientation === 'landscape' : !opts.excelPortrait;
    const [PW, PH] = land ? [paper[1], paper[0]] : paper;
    const mg = ps.margins || {}; const inch = 72;
    const ML = (mg.left ?? 0.7) * inch, MR = (mg.right ?? 0.7) * inch, MT = (mg.top ?? 0.75) * inch, MB = (mg.bottom ?? 0.75) * inch;
    const cw = (PW - ML - MR) / 0.75, ch = (PH - MT - MB) / 0.75;
    const tw = cols.reduce((a, c) => a + c.px, 0);
    let k = ps.scale && !ps.fitToPage ? ps.scale / 100 : 1;
    if (ps.fitToPage || tw * k > cw) k = Math.min(k, cw / tw);
    k = Math.max(0.25, Math.min(k, 1.6));
    /* filas de títulos repetidas */
    const tr = String(ps.printTitlesRow || '').replace(/\$/g, '').match(/^(\d+):(\d+)$/);
    const titles = tr ? rows.filter(x => x.r >= +tr[1] && x.r <= +tr[2]).map(x => x.r) : [];
    /* reparte filas en hojas según su alto real */
    st.innerHTML = `<div class="pxXlWrap">${tableHtml(rows.map(x => x.r))}</div>`;
    const real = {}; [...st.querySelectorAll('tr')].forEach((t, i) => real[rows[i].r] = t.getBoundingClientRect().height);
    const th = titles.reduce((a, r) => a + (real[r] || 0), 0);
    const groups = []; let cur = [], hsum = 0;
    for (const { r } of rows) {
      if (titles.includes(r) && groups.length === 0 && cur.length === titles.indexOf(r)) { cur.push(r); hsum += real[r]; continue; }
      const hh = real[r] || 20;
      if (cur.length && (hsum + hh) * k > ch) { groups.push(cur); cur = [...titles]; hsum = th; }
      cur.push(r); hsum += hh;
    }
    if (cur.length) groups.push(cur);
    /* imágenes (logos, firmas) ancladas a celdas */
    const imgs = pics[ws.orderNo !== undefined ? ws.orderNo : wb.worksheets.indexOf(ws)] || pics[ws.name] || [];
    const colX = c0 => { let x = 0; for (const c of cols) { if (c.c - 1 >= c0) break; x += c.px; } return x; };
    for (let gi = 0; gi < groups.length; gi++) {
      prog(`${ws.name}: hoja ${gi + 1} de ${groups.length}`);
      const pr = groups[gi];
      const page = document.createElement('div'); page.className = 'pxXlPage';
      page.style.cssText = `position:relative;width:${PW / 0.75}px;height:${PH / 0.75}px;background:#fff;overflow:hidden`;
      const box = document.createElement('div'); box.style.cssText = `position:absolute;left:${ML / 0.75}px;top:${MT / 0.75}px;transform:scale(${k});transform-origin:0 0`;
      box.innerHTML = tableHtml(pr);
      page.appendChild(box); st.innerHTML = ''; st.appendChild(page);
      const trs = [...box.querySelectorAll('tr')];
      const rowY = r => { const i = pr.indexOf(r); if (i < 0) return null; let y = 0; for (let j = 0; j < i; j++) y += trs[j].getBoundingClientRect().height / k; return y; };
      for (const im of imgs) {
        const y0 = rowY(im.from.row + 1); if (y0 === null) continue;
        const x0 = colX(im.from.col) + im.from.colOff / 9525;
        const yy = y0 + im.from.rowOff / 9525;
        let w = im.cx ? im.cx / 9525 : 0, h = im.cy ? im.cy / 9525 : 0;
        if (im.to) { const x1 = colX(im.to.col) + im.to.colOff / 9525; const y1 = rowY(im.to.row + 1); w = x1 - x0; if (y1 !== null) h = y1 + im.to.rowOff / 9525 - yy; }
        const el = document.createElement('img'); el.src = im.src; el.style.cssText = `position:absolute;left:${x0}px;top:${yy}px;width:${w || 120}px;height:${h || 'auto'}${h ? 'px' : ''}`;
        box.appendChild(el);
      }
      await Promise.all([...box.querySelectorAll('img')].map(i => i.decode ? i.decode().catch(() => {}) : 0));
      await document.fonts.ready;
      const c = await snap(page, 2); c.pw = PW; c.ph = PH; pages.push(c);
      if (pages.length > 400) throw new Error('El Excel es demasiado grande (más de 400 hojas de impresión)');
    }
  }
  if (!window.__pxKeep) clearStage();
  if (!pages.length) throw new Error('El Excel está vacío');
  return canvasesToPdf(pages, opts, 'doc');
}

async function excelToPdf(file, opts, prog) {
  if (['xlsx', 'xlsm', 'xltx'].includes(extOf(file))) {
    try { return await xlsxStyledToPdf(file, opts, prog); }
    catch (e) { console.warn('Excel con formato falló, uso el modo simple', e); lastWarn.push(`${file.name}: lo convertí en modo simple (sin colores) porque el formato avanzado falló.`); }
  }
  const X = await need.xlsx();
  // CSV y TSV como texto: así se respetan las tildes y la ñ (UTF-8)
  const plain = ['csv', 'tsv'].includes(extOf(file));
  const wb = plain ? X.read(await file.text(), { type: 'string', cellDates: true, raw: false })
                   : X.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
  const st = stage(); st.style.width = 'auto';
  const portrait = opts.excelPortrait;
  const [PW, PH] = portrait ? SIZES[opts.size === 'carta' ? 'carta' : 'a4'] : [...(SIZES[opts.size === 'carta' ? 'carta' : 'a4'])].reverse();
  const M = 24, cw = (PW - 2 * M) / 0.75, ch = (PH - 2 * M) / 0.75; // área útil en px CSS
  const pages = [];
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name]; if (!ws || !ws['!ref']) continue;
    st.innerHTML = `<div class="pxSheet"><div class="pxSheetName">${esc(name)}</div>${X.utils.sheet_to_html(ws, { header: '', footer: '' }).replace(/^[\s\S]*?(<table)/i, '$1').replace(/<\/table>[\s\S]*$/i, '</table>')}</div>`;
    const tbl = st.querySelector('table'); if (!tbl) continue;
    const rows = [...tbl.rows]; if (!rows.length) continue;
    const scale = Math.min(1.45, cw / tbl.offsetWidth); // agranda tablas angostas para que se lean
    const limit = ch / scale - 30;
    const groups = []; let cur = [], hsum = 0;
    rows.forEach((r, i) => {
      const h = r.offsetHeight;
      if (cur.length && hsum + h > limit) { groups.push(cur); cur = []; hsum = rows[0].offsetHeight; }
      cur.push(i); hsum += h;
    });
    if (cur.length) groups.push(cur);
    for (let g = 0; g < groups.length; g++) {
      prog(`${name}: hoja ${g + 1} de ${groups.length}`);
      const t2 = tbl.cloneNode(false); const body = document.createElement('tbody'); t2.appendChild(body);
      if (g > 0) body.appendChild(rows[0].cloneNode(true)); // repite la fila de títulos
      groups[g].forEach(i => body.appendChild(rows[i].cloneNode(true)));
      const wrap = document.createElement('div'); wrap.className = 'pxSheet';
      wrap.innerHTML = `<div class="pxSheetName">${esc(name)}${groups.length > 1 ? ` · ${g + 1}/${groups.length}` : ''}</div>`;
      wrap.appendChild(t2); st.appendChild(wrap);
      const c = await snap(wrap, 2);
      wrap.remove();
      const page = whiteCanvas(Math.round(PW / 0.75 * 2), Math.round(PH / 0.75 * 2));
      const k = scale * 1; // el snap ya va a escala 2, igual que la hoja
      page.getContext('2d').drawImage(c, M / 0.75 * 2, M / 0.75 * 2, c.width * k, c.height * k);
      page.pw = PW; page.ph = PH; pages.push(page);
      if (pages.length > 400) throw new Error('El Excel es demasiado grande (más de 400 hojas de impresión)');
    }
  }
  clearStage();
  if (!pages.length) throw new Error('El Excel está vacío');
  return canvasesToPdf(pages, opts, 'doc');
}

async function textToPdf(file, opts) {
  const { PDFDocument, StandardFonts, rgb } = await need.lib();
  let txt = await file.text();
  if (/html?$/.test(extOf(file))) { const d = new DOMParser().parseFromString(txt, 'text/html'); txt = d.body ? d.body.innerText || d.body.textContent : txt; }
  txt = winAnsi(txt.replace(/\r\n?/g, '\n').replace(/\t/g, '    '));
  const pdf = await PDFDocument.create(); const font = await pdf.embedFont(StandardFonts.Courier);
  const [PW, PH] = SIZES[opts.size === 'carta' ? 'carta' : 'a4']; const M = 48, fs = 10, lh = 13;
  const maxChars = Math.floor((PW - 2 * M) / font.widthOfTextAtSize('M', fs));
  const lines = [];
  for (const raw of txt.split('\n')) { if (!raw) { lines.push(''); continue; } for (let i = 0; i < raw.length; i += maxChars) lines.push(raw.slice(i, i + maxChars)); }
  const per = Math.floor((PH - 2 * M) / lh);
  for (let i = 0; i < Math.max(1, lines.length); i += per) {
    const p = pdf.addPage([PW, PH]);
    lines.slice(i, i + per).forEach((l, j) => l && p.drawText(l, { x: M, y: PH - M - fs - j * lh, size: fs, font, color: rgb(0.1, 0.1, 0.1) }));
  }
  return pdf.save();
}

/* CloudConvert (opcional, alta fidelidad): usa la API key del usuario */
async function cloudToPdf(file, prog) {
  const key = (ctx.getS().pdfCloudKey || '').trim();
  if (!key) throw new Error(`.${extOf(file)} necesita CloudConvert: agrega tu API key en Opciones avanzadas, o guarda el archivo como .docx/.pptx o PDF desde Office`);
  const H = { authorization: 'Bearer ' + key, 'content-type': 'application/json' };
  prog('subiendo a CloudConvert');
  let r = await fetch('https://api.cloudconvert.com/v2/jobs', { method: 'POST', headers: H, body: JSON.stringify({ tasks: {
    subir: { operation: 'import/upload' },
    convertir: { operation: 'convert', input: 'subir', output_format: 'pdf' },
    bajar: { operation: 'export/url', input: 'convertir' } } }) });
  if (!r.ok) throw new Error('CloudConvert ' + r.status + ': ' + (await r.text()).slice(0, 160));
  const job = (await r.json()).data;
  const up = job.tasks.find(t => t.name === 'subir');
  const fd = new FormData();
  Object.entries(up.result.form.parameters).forEach(([k, v]) => fd.append(k, v));
  fd.append('file', file, file.name);
  r = await fetch(up.result.form.url, { method: 'POST', body: fd });
  if (!r.ok && r.status !== 201 && r.status !== 204) throw new Error('CloudConvert no aceptó el archivo (' + r.status + ')');
  prog('convirtiendo en CloudConvert');
  for (let i = 0; i < 90; i++) {
    await sleep(2000);
    const j = (await (await fetch('https://api.cloudconvert.com/v2/jobs/' + job.id, { headers: H })).json()).data;
    if (j.status === 'error') { const bad = j.tasks.find(t => t.status === 'error'); throw new Error('CloudConvert: ' + (bad && bad.message || 'error')); }
    if (j.status === 'finished') {
      const out = j.tasks.find(t => t.name === 'bajar'); const url = out.result.files[0].url;
      prog('descargando PDF'); return new Uint8Array(await (await fetch(url)).arrayBuffer());
    }
  }
  throw new Error('CloudConvert tardó demasiado');
}

async function fileToPdf(file, opts, prog) {
  const k = kindOf(file);
  const useCloud = opts.cloud && (ctx.getS().pdfCloudKey || '').trim() && (k === 'word' || k === 'ppt' || k === 'excel');
  if (k === 'cloud' || useCloud) return cloudToPdf(file, prog);
  if (k === 'pdf') return new Uint8Array(await file.arrayBuffer());
  if (k === 'img') {
    let cs = await imageCanvases(file);
    if (opts.scan && opts.scan !== 'none') {
      const out = [];
      for (const [i, c] of cs.entries()) {
        prog && prog(cs.length > 1 ? `escaneando ${i + 1} de ${cs.length}…` : 'escaneando…'); await sleep(16);
        out.push(scanCanvas(c, { efecto: opts.scan, recorte: opts.crop !== false, quad: i === 0 ? opts.quad : undefined }));
        c.width = c.height = 0;
      }
      return canvasesToPdf(out, { ...opts, fit: 'fill' }, 'image');   // como escáner: la hoja llena la página
    }
    return canvasesToPdf(cs, opts, 'image');
  }
  if (k === 'word') return wordToPdf(file, opts, prog);
  if (k === 'ppt') return pptToPdf(file, opts, prog);
  if (k === 'excel') return excelToPdf(file, opts, prog);
  if (k === 'text') return textToPdf(file, opts);
  throw new Error(`No sé convertir .${extOf(file) || '?'} todavía`);
}

async function mergePdfs(list) {
  const { PDFDocument } = await need.lib();
  const out = await PDFDocument.create();
  for (const b of list) {
    const src = await PDFDocument.load(b, { ignoreEncryption: true });
    (await out.copyPages(src, src.getPageIndices())).forEach(p => out.addPage(p));
  }
  return out.save();
}

/* texto compatible con las fuentes estándar del PDF (WinAnsi: tildes y ñ incluidas) */
function winAnsi(t) {
  return String(t).replace(/[‘’‚′]/g, "'").replace(/[“”„″]/g, '"').replace(/[–—―]/g, '-').replace(/…/g, '...').replace(/•/g, '-')
    .replace(/[^\n\x20-\x7E\xA0-\xFF€]/g, '');
}

/* =========================================================
   INTERFAZ
   ========================================================= */
const CSS = `
#pdfView{position:fixed;inset:0;z-index:30;background:var(--bg);display:none;flex-direction:column;color:var(--txt);
  padding:var(--sat) var(--sar) 0 var(--sal)}
#pdfView.open{display:flex}
.pxHead{display:flex;align-items:center;gap:8px;padding:8px 12px}
.pxHead h2{flex:1;margin:0;font-size:19px;font-weight:720;letter-spacing:-.015em;color:var(--txt);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pxTabs{display:flex;gap:3px;background:var(--s3);border-radius:10px;padding:3px;margin:2px 14px 12px}
.pxTabs button{flex:1;border:0;background:transparent;color:var(--mut);border-radius:7px;min-height:42px;padding:0 6px;font-size:15px;font-weight:550}
.pxTabs button.on{background:var(--bg);color:var(--txt);font-weight:680;box-shadow:0 1px 3px rgba(0,0,0,.3)}
.pxBody{flex:1;overflow-y:auto;overscroll-behavior:contain;padding:4px 16px calc(16px + var(--sab))}
.pxDrop{display:grid;place-items:center;text-align:center;gap:6px;border:2px dashed var(--line2);border-radius:4px;padding:32px 14px;color:var(--mut);cursor:pointer}
.pxDrop b{color:var(--txt);font-size:17.5px;font-weight:680}
.pxDrop.over{border-color:var(--amber);background:var(--accglow)}
.pxList{margin-top:10px}
.pxItem{display:flex;align-items:center;gap:11px;padding:12px 0;border-bottom:1px solid var(--line)}
.pxItem .tag{font-size:13px;font-weight:650;padding:3px 8px;border-radius:4px;background:var(--s3);color:var(--acct);flex:none}
.pxItem .tag.bad{color:var(--etxt);background:var(--ebg)}
.pxItem .nm{flex:1;min-width:0}
.pxItem .nm b{display:block;font-size:15.5px;font-weight:620;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pxItem .nm span{font-size:14px;color:var(--mut)}
.pxItem .nm span.err{color:var(--bad)}
.pxMini{width:38px;height:38px;border-radius:8px;border:0;background:transparent;display:grid;place-items:center;flex:none;padding:0;color:var(--txt)}
.pxMini svg{width:17px;height:17px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.pxOpts{margin-top:14px;border:1px solid var(--line);border-radius:4px;padding:4px 14px 14px;background:var(--s1)}
.pxOpts label{display:block;font-size:14.5px;color:var(--mut);margin:10px 0 5px}
.pxOpts input[type=text],.pxOpts input[type=password],.pxField{width:100%;background:var(--bg);border:1px solid var(--line);border-radius:10px;padding:10px 12px;outline:none;color:var(--txt);font-size:15px}
.pxSeg{display:flex;gap:6px;flex-wrap:wrap}
.pxSeg button{flex:1;min-width:74px;min-height:42px;border:1px solid var(--line2);background:transparent;color:var(--txt);border-radius:8px;padding:4px 8px;font-size:14.5px}
.pxSeg button.on{border-color:var(--acc);background:var(--accs);font-weight:680}
.pxRow{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
.pxRow .btn{flex:1;min-width:120px}
.pxBar{position:sticky;bottom:calc(-16px - var(--sab));margin:0 -16px;padding:14px 16px calc(14px + var(--sab));background:linear-gradient(transparent,var(--bg) 14px)}
.pxBody.vacio .pxOpts,.pxBody.vacio .pxBar{display:none}
.pxOtros{display:none;margin-top:10px}
.pxBody.vacio .pxOtros{display:block}
.pxOtros button{display:flex;align-items:center;gap:15px;width:100%;text-align:left;border:0;border-bottom:1px solid var(--line);background:transparent;color:var(--txt);padding:15px 4px;font:inherit}
.pxOtros svg{width:24px;height:24px;flex:none;stroke:var(--acct);fill:none;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
.pxOtros b{display:block;font-size:16.5px;font-weight:640}
.pxOtros small{display:block;font-size:14.5px;color:var(--mut);margin-top:2px}
.pxBar .btn{width:100%;min-height:54px;font-size:17px}
.pxProg{height:6px;border-radius:9px;background:var(--line);overflow:hidden;margin-top:8px;display:none}
.pxProg i{display:block;height:100%;width:0;background:var(--amber);transition:width .3s}
.pxEmpty{color:var(--mut);text-align:center;padding:30px 10px;font-size:14px}
.pxCheck{width:22px;height:22px;accent-color:var(--amber);flex:none}
details.pxAdv{margin-top:10px}
details.pxAdv summary{color:var(--mut);font-size:14.5px;cursor:pointer;padding:8px 0}
.pxHint{font-size:14px;line-height:1.4;color:var(--mut);margin-top:5px}
.pxDlgWide .box{width:min(760px,100%)}
.pxSortRow{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:0 0 8px;font-size:13px;color:var(--mut)}
.pxSortRow button{border:1px solid var(--line2);background:transparent;color:var(--txt);border-radius:8px;min-height:36px;padding:0 11px;font-size:14px}
.pxSortRow button.on{background:var(--acc);border-color:var(--acc);color:var(--onacc);font-weight:680}
.pxGrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:8px;max-height:58vh;overflow-y:auto;padding:2px}
.pxTile{position:relative;background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:5px;display:flex;flex-direction:column;gap:4px;min-width:0}
.pxTile.off{opacity:.4}
.pxTile .num{position:absolute;left:8px;top:8px;z-index:1;background:var(--acc);color:var(--onacc);border-radius:3px;font-weight:700;min-width:22px;height:22px;display:grid;place-items:center;font-size:12px}
.pxTile .im{aspect-ratio:3/4;display:grid;place-items:center;background:#fff;border-radius:6px;overflow:hidden;cursor:pointer}
.pxTile .im img{max-width:100%;max-height:100%;display:block}
.pxTile .tb{display:flex;gap:3px}
.pxTile .tb button{flex:1;min-width:0;height:34px;border-radius:6px;border:1px solid var(--line2);background:transparent;color:var(--txt);font-size:15px;padding:0}
.pxTile .tb button:disabled{opacity:.35}
.pxTile small{font-size:10.5px;color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pxSpin{width:22px;height:22px;border-radius:50%;border:3px solid #ddd;border-top-color:var(--amber);animation:pxspin .8s linear infinite}
@keyframes pxspin{to{transform:rotate(360deg)}}
.pxCropWrap{position:relative;margin:4px auto 0;overflow:auto;touch-action:pan-x pan-y;-webkit-overflow-scrolling:touch;border-radius:8px;background:#111;max-width:100%}
.pxCrop{position:relative;user-select:none;-webkit-user-select:none}
.pxDlgTall .box{max-height:96vh;position:relative}
.pxZoom{display:flex;align-items:center;gap:6px;justify-content:center;margin:0 0 6px}
.pxZoom button{min-width:42px;height:38px;border-radius:8px;border:1px solid var(--line2);background:transparent;color:var(--txt);font-size:17px;padding:0 10px}
.pxZoom button[data-zm=fit]{font-size:13px}
.pxZoom span{min-width:56px;text-align:center;font-size:14.5px;font-variant-numeric:tabular-nums;color:var(--mut)}
.pxViewer{position:fixed;inset:0;z-index:95;background:#1b1b1f;display:flex;flex-direction:column}
.pxVHead{display:flex;align-items:center;gap:8px;padding:calc(8px + var(--sat,0px)) 10px 8px;background:var(--bg2);border-bottom:1px solid var(--line)}
.pxVHead b{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--txt);font-size:16px}
.pxVHead .pxZoom{margin:0}
.pxVHead .ib{width:42px;height:42px;border-radius:10px;border:0;background:transparent;display:grid;place-items:center;flex:none}
.pxVHead .ib svg{width:20px;height:20px;stroke:var(--txt);fill:none;stroke-width:2.2;stroke-linecap:round}
.pxVScroll{flex:1;overflow:auto;touch-action:pan-x pan-y;-webkit-overflow-scrolling:touch;padding:8px 8px calc(16px + var(--sab,0px))}
.pxVPages{display:flex;flex-direction:column;align-items:flex-start;gap:10px;width:max-content;min-width:100%}
.pxVPages .pg{position:relative;background:#fff;box-shadow:0 2px 10px rgba(0,0,0,.5);margin:0 auto}
.pxVPages .pg canvas,.pxVPages .pg img{display:block;width:100%;height:100%}
.pxVPages .pg span{position:absolute;right:6px;bottom:6px;background:rgba(0,0,0,.68);color:#fff;font-size:12.5px;font-variant-numeric:tabular-nums;padding:2px 7px;border-radius:4px}
.pxItem .nm{cursor:pointer}
.pxCrop canvas{display:block;width:100%;height:100%;border-radius:8px}
.pxCrop svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.pxCrop svg polygon{fill:rgba(255,170,40,.14);stroke:var(--amber);stroke-width:2;vector-effect:non-scaling-stroke}
.pxCrop i{position:absolute;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;border:3px solid var(--amber);background:rgba(0,0,0,.25);touch-action:none;cursor:grab}
.pxCrop i::after{content:"";position:absolute;inset:11px;border-radius:50%;background:var(--amber)}
.pxCrop.prev i,.pxCrop.prev svg{display:none}
.pxLoupe{position:absolute;width:96px;height:96px;border-radius:50%;border:2px solid var(--amber);overflow:hidden;pointer-events:none;display:none;box-shadow:0 4px 14px rgba(0,0,0,.5);background:#000}
.pxLoupe canvas{width:100%;height:100%;border-radius:0}
.pxHint a{color:var(--cyan2)}
/* editor de páginas */
#pxEd{position:fixed;inset:0;z-index:31;background:var(--bg);display:none;flex-direction:column;padding:var(--sat) var(--sar) 0 var(--sal)}
#pxEd.open{display:flex}
.pxTools{display:flex;gap:6px;overflow-x:auto;padding:0 12px 8px;scrollbar-width:none}
.pxTools::-webkit-scrollbar{display:none}
.pxTools button{flex:none;display:flex;flex-direction:column;align-items:center;gap:5px;border:0;background:transparent;color:var(--txt);
  border-radius:8px;padding:8px 9px;font-size:13px;min-width:66px}
.pxTools button:active{background:var(--s3)}
.pxTools button svg{width:19px;height:19px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.pxTools button:disabled{opacity:.35}
.pxSelInfo{padding:0 16px 8px;font-size:14.5px;color:var(--mut)}
.pxGrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:10px}
.pxPg{position:relative;border:2px solid var(--line);border-radius:4px;background:var(--panel);padding:6px 6px 22px;cursor:pointer;user-select:none}
.pxPg.sel{border-color:var(--amber);box-shadow:0 0 0 2px var(--accring)}
.pxPg .th{aspect-ratio:1/1.3;display:grid;place-items:center;overflow:hidden;background:#fff;border-radius:5px}
.pxPg .th canvas{max-width:100%;max-height:100%;transition:transform .25s;box-shadow:0 1px 4px rgba(0,0,0,.3)}
.pxPg .n{position:absolute;left:0;right:0;bottom:3px;text-align:center;font-size:13.5px;color:var(--mut)}
.pxPg .dot{position:absolute;top:4px;right:4px;width:22px;height:22px;border-radius:3px;background:var(--acc);color:var(--onacc);font-size:13px;font-weight:700;display:none;place-items:center}
.pxPg.sel .dot{display:grid}
.pxPg .ann{position:absolute;top:4px;left:4px;font-size:12px;font-weight:650;background:var(--acc);color:var(--onacc);padding:1px 5px;border-radius:6px}
/* diálogos */
.pxDlg{position:fixed;inset:0;z-index:80;background:var(--scrim);display:grid;place-items:end center}
@media(min-width:720px){.pxDlg{place-items:center}}
.pxDlg .box{width:min(560px,100%);background:var(--bg2);border:1px solid var(--line);border-radius:18px 18px 0 0;padding:16px calc(16px + var(--sar)) calc(18px + var(--sab)) calc(16px + var(--sal));max-height:90vh;overflow-y:auto}
@media(min-width:720px){.pxDlg .box{border-radius:18px}}
.pxDlg h3{margin:0 0 10px;color:var(--txt);font-size:20px;font-weight:720;letter-spacing:-.015em}
.pxDlg p{margin:0 0 12px;color:var(--mut);font-size:15px;line-height:1.45}
.pxDlg label{display:block;font-size:14.5px;color:var(--mut);margin:10px 0 5px}
.pxMenu button{display:flex;align-items:center;gap:12px;width:100%;min-height:52px;text-align:left;border:0;border-bottom:1px solid var(--line);background:transparent;color:var(--txt);padding:8px 4px;font-size:16px;line-height:1.25}
.pxMenu.dos{display:grid;grid-template-columns:1fr 1fr;column-gap:14px}
.pxMenu.dos button{font-size:15px}
.pxMenu svg{width:21px;height:21px;flex:none;stroke:var(--acct);fill:none;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
.pxMenu button.danger{color:var(--bad)}
.pxMenu button.danger svg{stroke:var(--bad)}
/* anotador */
#pxAnn{position:fixed;inset:0;z-index:35;background:#17191e;display:none;flex-direction:column;padding:var(--sat) var(--sar) 0 var(--sal)}
#pxAnn.open{display:flex}
#pxAnn .pxHead h2{color:#fff}
#pxAnn .wrapC{flex:1;overflow:auto;display:flex;justify-content:center;align-items:flex-start;padding:10px;touch-action:none}
#pxAnn .wrapC.pan{touch-action:pan-x pan-y}
#pxAnn .layer{position:relative;box-shadow:0 2px 14px rgba(0,0,0,.6)}
#pxAnn canvas{display:block}
#pxAnn canvas.ov{position:absolute;inset:0}
.pxAnnBar{background:#000;border-top:1px solid #2b2f38;padding:8px 10px calc(10px + var(--sab));display:flex;flex-direction:column;gap:8px}
.pxAnnBar .r{display:flex;gap:6px;overflow-x:auto;align-items:center}
.pxAnnBar button{flex:none;border:1px solid #3a3f4a;background:transparent;color:#eef1f5;border-radius:8px;min-height:40px;padding:0 13px;font-size:14.5px}
.pxAnnBar button.on{background:var(--acc);border-color:var(--acc);color:var(--onacc);font-weight:680}
.pxAnnBar .col{width:32px;height:32px;min-height:32px;padding:0;border-radius:4px}
.pxAnnBar .col.on{outline:3px solid #fff;outline-offset:2px}
/* render oculto de Office */
#pxStage{position:absolute;left:0;top:0;z-index:-5;pointer-events:none;background:#fff;color:#000;font:11pt/normal Calibri,Carlito,Arial,sans-serif;text-align:left;letter-spacing:normal}
#pxStage header,#pxStage footer{display:block!important;padding:0!important;gap:0!important;align-items:normal!important;justify-content:normal!important;background:none!important;flex:none!important;position:relative}
#pxStage .pptx-preview-slide-wrapper span{letter-spacing:normal!important}
#pxStage .pxXl{border-collapse:collapse;table-layout:fixed;background:#fff}
#pxStage .pxXl td{padding:1px 3px;line-height:1.15;color:#000;overflow:hidden}
#pxStage .docx{line-height:normal;hyphens:manual!important;-webkit-hyphens:manual!important}
#pxStage .docx span{overflow-wrap:normal!important;word-break:normal!important}
#pxStage .pxSheet{display:inline-block;background:#fff;padding:6px;font:12px Arial,Helvetica,sans-serif;color:#000}
#pxStage .pxSheetName{font:bold 13px Arial,Helvetica,sans-serif;margin:0 0 6px;color:#333}
#pxStage .pxSheet table{border-collapse:collapse}
#pxStage .pxSheet td,#pxStage .pxSheet th{border:1px solid #b9b9b9;padding:3px 7px;white-space:nowrap;vertical-align:top;font:13px Arial,Helvetica,sans-serif;color:#000;background:#fff}
#pxStage .pxSheet tr:first-child td{background:#eef2f7;font-weight:bold}
`;

const I = {
  back: '<svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>',
  crop: '<svg viewBox="0 0 24 24"><path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/></svg>',
  up: '<svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M12 5v14M6 13l6 6 6-6"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  dots: '<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="12" cy="19" r="1.4"/></svg>',
  open: '<svg viewBox="0 0 24 24"><path d="M4 20h16M7 16l9.5-9.5a2.1 2.1 0 0 0-3-3L4 13v3z"/></svg>',
  all: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>',
  rot: '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>',
  left: '<svg viewBox="0 0 24 24"><path d="M14 6l-6 6 6 6"/><path d="M20 6v12"/></svg>',
  right: '<svg viewBox="0 0 24 24"><path d="M10 6l6 6-6 6"/><path d="M4 6v12"/></svg>',
  dup: '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>',
  del: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  cut: '<svg viewBox="0 0 24 24"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12"/></svg>',
  ext: '<svg viewBox="0 0 24 24"><path d="M14 3h7v7M21 3l-9 9"/><path d="M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5"/></svg>',
  ins: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
  undo: '<svg viewBox="0 0 24 24"><path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/></svg>',
  save: '<svg viewBox="0 0 24 24"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8M7 3v5h8"/></svg>',
  share: '<svg viewBox="0 0 24 24"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>'
};

let ui = { tab: 'conv', queue: [], opts: { size: 'a4', orient: 'auto', fit: null, margin: false, merge: true, name: '', cloud: false, excelPortrait: false, scan: null, crop: true } };
const FIT_HINT = {
  fill: 'La foto cubre toda la hoja sin deformarse. Si la proporción no coincide, se recorta un borde fino.',
  whole: 'Se ve la foto entera, sin márgenes; pueden quedar franjas blancas si su forma no es la de la hoja.',
  margin: 'La foto entera con un marco blanco alrededor.'
};
const SCAN_HINT = {
  none: 'La foto entra tal cual, sin recortar ni enderezar.',
  original: 'Si la foto es de un documento, recorta la hoja y la endereza (sin trapecio) con sus colores reales. Si no hay documento, la foto queda igual.',
  bn: 'Fondo blanco sin sombras y texto negro bien definido. Ideal para recibos, contratos y texto.',
  mejorado: 'Fondo limpio con los colores vivos: firmas en tinta azul, sellos y gráficos. Se ve como escáner de oficina.'
};

function build() {
  if ($p('#pdfView')) return;
  ensureCss();
  const v = document.createElement('div'); v.id = 'pdfView';
  v.innerHTML = `
    <div class="pxHead"><button class="ib" id="pxClose" aria-label="Volver al chat">${I.back}</button><h2>Herramientas PDF</h2></div>
    <div class="pxTabs"><button data-t="conv" class="on">Convertir a PDF</button><button data-t="lib">Mis PDF</button></div>
    <div class="pxBody" id="pxBody"></div>
    <input type="file" id="pxIn" multiple hidden>
    <input type="file" id="pxInPdf" multiple hidden>`;
  document.body.appendChild(v);
  const ed = document.createElement('div'); ed.id = 'pxEd'; document.body.appendChild(ed);
  const an = document.createElement('div'); an.id = 'pxAnn'; document.body.appendChild(an);
  $p('#pxClose').onclick = () => { buzz(); close(); };
  $$p('.pxTabs button').forEach(b => b.onclick = () => { buzz(); setTab(b.dataset.t); });
  $p('#pxIn').onchange = e => { addFiles([...e.target.files]); e.target.value = ''; };
  $p('#pxInPdf').onchange = async e => { const fs = [...e.target.files]; e.target.value = ''; await importPdfs(fs); };
}

function setTab(t) {
  ui.tab = t;
  $$p('.pxTabs button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
  t === 'conv' ? renderConv() : renderLib();
}

/* ---------- pestaña Convertir ---------- */
function renderConv() {
  const o = ui.opts; const S = ctx.getS();
  if (!o.scan) o.scan = DEF_SCAN();
  if (!o.fit) o.fit = FIT_HINT[S.pdfFit] ? S.pdfFit : 'fill';
  const body = $p('#pxBody');
  body.innerHTML = `
    <div class="pxDrop" id="pxDrop"><b>Elegir archivos</b>
      <span>Word, PowerPoint, Excel, imágenes (JPG, PNG, HEIC, WEBP, TIFF, SVG…), texto o PDF</span></div>
    <div class="pxOtros" id="pxOtros"><button data-o="cam">${I.crop}<span><b>Escanear con la cámara</b><small>Endereza la hoja y le quita las sombras</small></span></button><button data-o="lib">${I.all}<span><b>Unir, dividir o firmar</b><small>Desde Mis PDF, tocando cualquier archivo</small></span></button></div>
    <div class="pxList" id="pxQ"></div>
    <div class="pxOpts">
      <label for="pxName">Nombre del PDF</label>
      <input type="text" id="pxName" placeholder="${esc(ui.queue[0] ? baseName(ui.queue[0].file.name) : 'documento')}" value="${esc(o.name)}" autocomplete="off">
      <div data-si="varios"><label>Resultado</label>
      <div class="pxSeg" data-k="merge"><button data-v="1">Un solo PDF</button><button data-v="0">Un PDF por archivo</button></div></div>
      <div data-si="img text"><label>Tamaño de hoja</label>
      <div class="pxSeg" data-k="size"><button data-v="a4">A4</button><button data-v="carta">Carta</button><button data-v="oficio">Oficio</button><button data-v="auto">Igual a la imagen</button></div></div>
      <div data-si="img"><label>Foto en la hoja</label>
      <div class="pxSeg" data-k="fit"><button data-v="fill">Llenar la hoja</button><button data-v="whole">Completa, sin recortar</button><button data-v="margin">Con margen blanco</button></div>
      <div class="pxHint" id="pxFitHint"></div></div>
      <div data-si="excel"><label>Hojas de Excel</label>
      <div class="pxSeg" data-k="excelPortrait"><button data-v="0">Horizontal</button><button data-v="1">Vertical</button></div></div>
      <div data-si="img"><label>Orientación de la hoja</label>
      <div class="pxSeg" data-k="orient"><button data-v="auto">Según cada foto</button><button data-v="v">Siempre vertical</button><button data-v="h">Siempre horizontal</button></div>
      <label>Efecto de escaneo (fotos de documentos)</label>
      <div class="pxSeg" data-k="scan"><button data-v="original">Original</button><button data-v="bn">Blanco y negro</button><button data-v="mejorado">Mejorado</button><button data-v="none">Foto tal cual</button></div>
      <div class="pxHint" id="pxScanHint"></div>
      <div class="sw" id="pxRevRow" style="border:0;display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:8px"><span style="font-size:15px">Revisar los bordes de cada hoja antes de convertir</span><input type="checkbox" id="pxRev" class="pxCheck"${ctx.getS().pdfReview !== false ? ' checked' : ''}></div>
      <div class="sw" id="pxCropRow" style="border:0;display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:8px"><span style="font-size:15px">Recortar la hoja y enderezarla sola (con el botón de bordes la ajustas a mano)</span><input type="checkbox" id="pxCrop" class="pxCheck"${o.crop !== false ? ' checked' : ''}></div></div>
      <div class="sw" style="border:0;display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:12px"><span style="font-size:15px">Si pesa más de 2 MB, entregar el PDF optimizado por debajo de 1 MB</span><input type="checkbox" id="pxAuto" class="pxCheck"${ctx.getS().pdfAuto !== false ? ' checked' : ''}></div>
      <details class="pxAdv"><summary>Opciones avanzadas: alta fidelidad con CloudConvert</summary>
        <div class="pxHint">Convierte en los servidores de CloudConvert, con el mismo motor de Office. Sirve para .doc, .ppt, .odt, .rtf y otros formatos antiguos, y para que Word y PowerPoint salgan idénticos. Plan gratis con cupo diario limitado. Tus archivos se suben a sus servidores: no lo uses con documentos confidenciales.</div>
        <label for="pxCK">API key de CloudConvert</label>
        <input type="password" id="pxCK" value="${esc(S.pdfCloudKey || '')}" placeholder="Pega tu key" autocomplete="off">
        <div class="pxHint">La creas en <a href="https://cloudconvert.com/dashboard/api/v2/keys" target="_blank" rel="noopener">cloudconvert.com/dashboard/api/v2/keys</a> con permisos task.read y task.write.</div>
        <div class="sw" style="border:0"><span>Usar CloudConvert también para Word, PowerPoint y Excel</span><input type="checkbox" id="pxCloud" class="pxCheck"${o.cloud ? ' checked' : ''}></div>
      </details>
    </div>
    <div class="pxBar"><button class="btn pri" id="pxGo">Convertir a PDF</button><div class="pxProg" id="pxProg"><i></i></div></div>`;
  drawQueue();
  $$p('#pxOtros button').forEach(b => b.onclick = () => { buzz(); if (b.dataset.o === 'lib') setTab('lib'); else { close(); ctx.camara && ctx.camara(); } });
  const drop = $p('#pxDrop');
  drop.onclick = () => { buzz(); $p('#pxIn').click(); };
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); addFiles([...e.dataTransfer.files]); };
  $$p('.pxOpts .pxSeg').forEach(seg => {
    const k = seg.dataset.k;
    const cur = typeof o[k] === 'boolean' ? (o[k] ? '1' : '0') : o[k];
    seg.querySelectorAll('button').forEach(b => {
      b.classList.toggle('on', b.dataset.v === cur);
      b.onclick = () => { buzz(); o[k] = typeof o[k] === 'boolean' ? b.dataset.v === '1' : b.dataset.v; if (k === 'scan') { ctx.setS('pdfScan', o.scan); drawQueue(); } if (k === 'fit') ctx.setS('pdfFit', o.fit); renderConvOpts(); };
    });
  });
  $p('#pxName').oninput = e => { o.name = e.target.value; };
  $p('#pxCK').oninput = e => ctx.setS('pdfCloudKey', e.target.value.trim());
  $p('#pxCloud').onchange = e => { o.cloud = e.target.checked; };
  $p('#pxAuto').onchange = e => { buzz(); ctx.setS('pdfAuto', e.target.checked); };
  $p('#pxCrop').onchange = e => { buzz(); o.crop = e.target.checked; drawQueue(); renderConvOpts(); };
  $p('#pxRev').onchange = e => { buzz(); ctx.setS('pdfReview', e.target.checked); };
  renderConvOpts();
  $p('#pxGo').onclick = convertQueue;
}
function renderConvOpts() {
  const o = ui.opts;
  const h = $p('#pxScanHint'); if (h) h.textContent = SCAN_HINT[o.scan || 'none'];
  const fh = $p('#pxFitHint'); if (fh) fh.textContent = o.size === 'auto' ? 'Con "Igual a la imagen" la hoja toma la forma de la foto: no hay bordes ni recortes.' : FIT_HINT[o.fit || 'fill'];
  const cr = $p('#pxCropRow'); if (cr) cr.style.display = o.scan && o.scan !== 'none' ? 'flex' : 'none';
  const rv = $p('#pxRevRow'); if (rv) rv.style.display = o.scan && o.scan !== 'none' && o.crop !== false ? 'flex' : 'none';
  $$p('.pxOpts .pxSeg').forEach(seg => {
    const k = seg.dataset.k; const cur = typeof o[k] === 'boolean' ? (o[k] ? '1' : '0') : o[k];
    seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === cur));
  });
}
function addFiles(files) {
  if (!files.length) return;
  files.forEach(f => ui.queue.push({ id: uid(), file: f, kind: kindOf(f), status: '' }));
  buzz(10); drawQueue();
  const n = $p('#pxName'); if (n && !ui.opts.name) n.placeholder = baseName(ui.queue[0].file.name);
}
function drawQueue() {
  const q = $p('#pxQ'); if (!q) return;
  const ks = new Set(ui.queue.map(x => x.kind)); if (ui.queue.length > 1) ks.add('varios');   // solo las opciones que le sirven a lo que elegiste
  $p('#pxBody').classList.toggle('vacio', !ui.queue.length); $$p('.pxOpts [data-si]').forEach(d => { d.hidden = !d.dataset.si.split(' ').some(k => ks.has(k)); });
  if (!ui.queue.length) { q.innerHTML = ''; return; }
  q.innerHTML = ui.queue.map((it, i) => {
    const bad = it.kind === 'unknown' || (it.kind === 'cloud' && !(ctx.getS().pdfCloudKey || '').trim());
    const canCrop = it.kind === 'img' && ui.opts.scan && ui.opts.scan !== 'none';
    const sub = it.err || it.status || (canCrop && it.quad ? (it.quad === 'full' ? 'foto completa' : 'bordes ajustados a mano') + ' · ' : '') + fmtSize(it.file.size);
    return `<div class="pxItem" data-id="${it.id}">
      <span class="tag${bad ? ' bad' : ''}">${esc(KIND_LABEL[it.kind])}</span>
      <div class="nm" data-a="view" title="Toca para ver con zoom"><b>${esc(it.file.name)}</b><span class="${it.err ? 'err' : ''}">${esc(sub)}</span></div>
      ${canCrop ? `<button class="pxMini" data-a="crop" aria-label="Ajustar bordes de la hoja">${I.crop}</button>` : ''}
      <button class="pxMini" data-a="up" aria-label="Subir"${i === 0 ? ' disabled' : ''}>${I.up}</button>
      <button class="pxMini" data-a="down" aria-label="Bajar"${i === ui.queue.length - 1 ? ' disabled' : ''}>${I.down}</button>
      <button class="pxMini" data-a="rm" aria-label="Quitar">${I.x}</button></div>`;
  }).join('');
  q.querySelectorAll('.pxItem .nm').forEach(nm => nm.onclick = () => {
    const it = ui.queue.find(x => x.id === nm.closest('.pxItem').dataset.id); if (!it) return; buzz();
    if (it.kind === 'img') imageCanvases(it.file).then(cs => viewer({ title: it.file.name, image: cs[0] })).catch(e => toast(e.message, 3000));
    else if (it.kind === 'pdf') it.file.arrayBuffer().then(b => viewer({ title: it.file.name, bytes: new Uint8Array(b) }));
    else toast('Ese archivo lo puedes ver después de convertirlo');
  });
  q.querySelectorAll('.pxItem').forEach(row => row.querySelectorAll('button').forEach(b => b.onclick = () => {
    buzz(); const i = ui.queue.findIndex(x => x.id === row.dataset.id);
    if (b.dataset.a === 'crop') { editCorners(ui.queue[i]); return; }
    if (b.dataset.a === 'rm') ui.queue.splice(i, 1);
    if (b.dataset.a === 'up' && i > 0) [ui.queue[i - 1], ui.queue[i]] = [ui.queue[i], ui.queue[i - 1]];
    if (b.dataset.a === 'down' && i < ui.queue.length - 1) [ui.queue[i + 1], ui.queue[i]] = [ui.queue[i], ui.queue[i + 1]];
    drawQueue();
  }));
}
function setRowStatus(it, s, err) {
  it.status = s; it.err = err || '';
  const row = $p(`.pxItem[data-id="${it.id}"] .nm span`);
  if (row) { row.textContent = err || s; row.className = err ? 'err' : ''; }
}
let busy = false;
async function convertQueue() {
  if (busy) return;
  if (!ui.queue.length) { toast('Primero elige los archivos'); return; }
  busy = true; buzz(15);
  const go = $p('#pxGo'); const bar = $p('#pxProg'); bar.style.display = 'block';
  go.disabled = true;
  const results = []; const o = ui.opts; let done = 0; lastWarn = [];
  if (ui.queue.every(it => it.kind === 'img')) {   // solo fotos: camino rápido
    try {
      const saved = await convertImages(ui.queue.map(it => ({ file: it.file, name: it.file.name, quad: it.quad, rot: it.rot })), o,
        { merge: o.merge, name: o.name.trim() }, (t, i, n) => { go.textContent = t + '…'; if (n) bar.firstElementChild.style.width = (i / n * 100) + '%'; });
      ui.queue = []; o.name = '';
      toast(saved.length === 1 ? `Listo: ${saved[0].name} (${saved[0].pages} págs., ${fmtSize(saved[0].size)})${autoNote(saved[0])}` : `Listo: ${saved.length} PDF guardados en Mis PDF`, 4500);
      if (saved.errors && saved.errors.length) setTimeout(() => toast('No pude leer: ' + saved.errors.join('; '), 7000), 3000);
      setTab('lib');
    } catch (e) { toast(String(e.message || e), 5000); }
    finally { busy = false; go.disabled = false; bar.style.display = 'none'; bar.firstElementChild.style.width = '0'; go.textContent = 'Convertir a PDF'; }
    return;
  }
  if (o.scan && o.scan !== 'none' && o.crop !== false && reviewOn()) {
    go.textContent = 'Revisa los bordes…';
    const ok = await reviewImages(ui.queue.filter(it => it.kind === 'img'), o.scan);
    drawQueue();
    if (!ok) { busy = false; go.disabled = false; bar.style.display = 'none'; go.textContent = 'Convertir a PDF'; toast('Revisión cancelada'); return; }
  }
  for (const it of ui.queue) {
    go.textContent = `Convirtiendo ${done + 1} de ${ui.queue.length}…`;
    try {
      setRowStatus(it, 'convirtiendo…');
      const bytes = await fileToPdf(it.file, { ...o, quad: it.quad }, s => setRowStatus(it, s));
      results.push({ it, bytes }); setRowStatus(it, 'listo');
    } catch (e) { console.error(e); setRowStatus(it, '', String(e.message || e)); }
    done++; bar.firstElementChild.style.width = (done / ui.queue.length * 100) + '%';
  }
  clearStage();
  try {
    if (!results.length) { toast('No se pudo convertir ningún archivo', 4000); return; }
    const saved = [];
    if (o.merge && results.length > 1) {
      go.textContent = 'Uniendo…';
      const name = o.name.trim() || baseName(results[0].it.file.name);
      const src = results.reduce((a, r) => a + (r.it.file.size || 0), 0);
      saved.push(await saveOut(await mergePdfs(results.map(r => r.bytes)), name, src, t => { go.textContent = t + '…'; }));
    } else {
      for (const r of results) {
        const name = results.length === 1 && o.name.trim() ? o.name.trim() : baseName(r.it.file.name);
        saved.push(await saveOut(r.bytes, name, r.it.file.size, t => { go.textContent = `${r.it.file.name}: ${t}…`; }));
      }
    }
    ui.queue = ui.queue.filter(it => it.err); o.name = '';
    toast(saved.length === 1 ? `Listo: ${saved[0].name} (${saved[0].pages} págs., ${fmtSize(saved[0].size)})${autoNote(saved[0])}` : `Listo: ${saved.length} PDF guardados en Mis PDF`, 4500);
    setTab('lib');
    if (lastWarn.length) setTimeout(() => toast(lastWarn.join(' '), 9000), 3600);
  } catch (e) { toast('Error al guardar: ' + (e.message || e), 5000); }
  finally { busy = false; go.disabled = false; go.textContent = 'Convertir a PDF'; }
}

/* ---------- pestaña Mis PDF ---------- */
const libSel = new Set();
async function renderLib() {
  await Store.open();
  const files = (await Store.all()).sort((a, b) => b.updated - a.updated);
  for (const id of [...libSel]) if (!files.find(f => f.id === id)) libSel.delete(id);
  const body = $p('#pxBody');
  body.innerHTML = `
    <div class="pxRow" style="margin-top:0">
      <button class="btn" id="pxImp">Importar PDF</button>
      <button class="btn" id="pxMerge"${libSel.size < 2 ? ' disabled' : ''}>Unir seleccionados${libSel.size > 1 ? ` (${libSel.size})` : ''}</button>
      <button class="btn" id="pxSaveAll"${files.length ? '' : ' disabled'}>${libSel.size ? `Guardar seleccionados (${libSel.size})` : 'Guardar todos en el teléfono'}</button>
    </div>
    <div class="pxList">${files.length ? files.map(f => `
      <div class="pxItem" data-id="${f.id}">
        <input type="checkbox" class="pxCheck" aria-label="Seleccionar"${libSel.has(f.id) ? ' checked' : ''}>
        <div class="nm" data-a="open"><b>${esc(f.name)}</b><span>${f.pages || '?'} págs. · ${fmtSize(f.size)} · ${new Date(f.updated).toLocaleDateString('es-PE', { day: '2-digit', month: 'short' })}</span></div>
        <button class="pxMini" data-a="open" aria-label="Abrir editor">${I.open}</button>
        <button class="pxMini" data-a="menu" aria-label="Más opciones">${I.dots}</button>
      </div>`).join('') : '<div class="pxEmpty">Aquí aparecen los PDF que conviertas, cortes o importes.</div>'}</div>`;
  $p('#pxImp').onclick = () => { buzz(); $p('#pxInPdf').click(); };
  $p('#pxSaveAll').onclick = async () => {
    buzz(); const sel = libSel.size ? files.filter(f => libSel.has(f.id)) : files; if (!sel.length) return;
    if (sel.length > 1 && !(await confirmBox('Guardar en el teléfono', `Se guardan ${sel.length} PDF. Los de Mis PDF se quedan también dentro de Colita.`, 'Guardar', true))) return;
    const n = await ctx.saveMany(sel.map(f => ({ blob: new Blob([f.bytes], { type: 'application/pdf' }), name: f.name })));
    if (n > 1) toast(`${n} PDF guardados en el teléfono`, 4000);
  };
  $p('#pxMerge').onclick = async () => {
    buzz(); const sel = files.filter(f => libSel.has(f.id)).reverse(); // en el orden en que los creaste
    const name = await ask('Unir PDF', 'Nombre del nuevo PDF', baseName(sel[0].name) + ' unido');
    if (name === null) return;
    try { const f = await saveOut(await mergePdfs(sel.map(f => f.bytes)), name, sel.reduce((a, x) => a + x.size, 0)); libSel.clear(); toast(`Listo: ${f.name} (${f.pages} págs.)${autoNote(f)}`, 4500); renderLib(); }
    catch (e) { toast('No pude unirlos: ' + e.message, 5000); }
  };
  body.querySelectorAll('.pxItem').forEach(row => {
    const id = row.dataset.id; const f = files.find(x => x.id === id);
    row.querySelector('.pxCheck').onchange = e => { buzz(); e.target.checked ? libSel.add(id) : libSel.delete(id); renderLib(); };
    row.querySelectorAll('[data-a]').forEach(b => b.onclick = () => {
      buzz();
      if (b.dataset.a === 'open') openEditor(id);
      if (b.dataset.a === 'menu') fileMenu(f);
    });
  });
}
async function importPdfs(fs) {
  let n = 0;
  for (const f of fs) {
    if (kindOf(f) !== 'pdf') { toast(`${f.name} no es PDF: usa Convertir a PDF`); continue; }
    await addToLibrary(new Uint8Array(await f.arrayBuffer()), baseName(f.name)); n++;
  }
  if (n) { toast(`${n} PDF importado${n > 1 ? 's' : ''}`); renderLib(); }
}
async function fileMenu(f) {
  const a = await menu(f.name, [['open', 'Abrir y editar páginas'], ['ren', 'Renombrar'], ['cut', 'Cortar por páginas'],
    ['view', 'Ver con zoom'], ['cmp', 'Comprimir'], ['num', 'Numerar páginas'], ['scan', 'Efecto de escaneo'],
    ['sign', 'Firmar y sellar'], ['ocr', 'Texto (OCR): buscable o extraer'], ['xls', 'Pasar tabla a Excel'],
    ['save', 'Guardar en el teléfono'], ['share', 'Compartir'], ['dup', 'Duplicar'], ['del', 'Eliminar', 'danger']]);
  if (!a) return;
  if (a === 'open') return openEditor(f.id);
  if (a === 'ren') return renameFile(f);
  if (a === 'cut') { await openEditor(f.id); return splitDialog(); }
  if (a === 'cmp') return compressFile(f);
  if (a === 'num') return numberFile(f);
  if (a === 'scan') return scanFile(f);
  if (a === 'sign') return signFile(f);
  if (a === 'ocr') return ocrFile(f);
  if (a === 'xls') return tableFile(f);
  if (a === 'view') return viewer({ title: f.name, bytes: f.bytes });
  if (a === 'save' || a === 'share') return ctx.saveBlob(new Blob([f.bytes], { type: 'application/pdf' }), f.name, a);
  if (a === 'dup') { await addToLibrary(f.bytes, baseName(f.name) + ' copia'); return renderLib(); }
  if (a === 'del') {
    if (!(await confirmBox('Eliminar PDF', `Se borra "${f.name}" de Colita.${ctx.enTodos ? ctx.enTodos() : ''} Las copias que guardaste en el teléfono no se tocan.`, 'Eliminar'))) return;
    await Store.del(f.id); toast('PDF eliminado'); renderLib();
  }
}
async function renameFile(f) {
  const n = await ask('Renombrar', 'Nuevo nombre', baseName(f.name));
  if (n === null) return null;
  f.name = cleanName(n); f.updated = Date.now(); await Store.put(f);
  toast('Nombre actualizado'); if (ui.tab === 'lib' && $p('#pdfView.open') && !$p('#pxEd.open')) renderLib();
  return f.name;
}

/* =========================================================
   COMPRIMIR Y NUMERAR (sobre un PDF de la biblioteca)
   ========================================================= */
/* guarda el resultado reemplazando el original o como copia */
async function saveResult(f, bytes, suffix, msg) {
  const w = await menu('Guardar resultado', [['copy', `Copia nueva: "${baseName(f.name)} ${suffix}"`], ['over', 'Reemplazar el original']]);
  if (!w) return null;
  let out;
  if (w === 'over') { f.bytes = new Uint8Array(bytes); f.size = f.bytes.byteLength; f.pages = await countPages(f.bytes); f.updated = Date.now(); await Store.put(f); out = f; }
  else out = await addToLibrary(bytes, baseName(f.name) + ' ' + suffix);
  toast(msg || `Listo: ${out.name}`, 4000); if (ui.tab === 'lib') renderLib();
  return out;
}

async function compressFile(f) {
  const lvl = await menu('Comprimir ' + f.name, [
    ['lite', 'Ligera: conserva el texto seleccionable'],
    ['mid', 'Media: páginas como imagen (150 ppp), ideal para correo'],
    ['high', 'Fuerte: páginas como imagen (100 ppp), máximo ahorro']]);
  if (!lvl) return;
  let bytes;
  try { bytes = await compressBytes(f.bytes, lvl, (i, n) => toast(`Comprimiendo página ${i} de ${n}…`, 60000)); }
  catch (e) { toast('No pude comprimir: ' + e.message, 5000); return; }
  const before = f.size, after = bytes.byteLength;
  if (after >= before * 0.97) { toast(`Este PDF ya está optimizado (${fmtSize(before)}). Prueba el nivel ${lvl === 'lite' ? 'Media' : 'Fuerte'}.`, 5000); return; }
  const pct = Math.round((1 - after / before) * 100);
  await saveResult(f, bytes, 'comprimido', `Listo: ${fmtSize(before)} → ${fmtSize(after)} (${pct}% menos)`);
}
async function compressBytes(src, lvl, prog = () => {}) {
  const { PDFDocument } = await need.lib();
  let bytes;
  {
    if (lvl === 'lite') {
      const doc = await PDFDocument.load(src, { ignoreEncryption: true });
      bytes = await doc.save({ useObjectStreams: true });
    } else {
      const dpi = lvl === 'mid' ? 150 : 100, q = lvl === 'mid' ? 0.72 : 0.55;
      const pj = await pdfjsDoc(src); const out = await PDFDocument.create();
      for (let i = 1; i <= pj.numPages; i++) {
        prog(i, pj.numPages);
        const page = await pj.getPage(i);
        const vp1 = page.getViewport({ scale: 1 });
        const sc = Math.min(dpi / 72, 2400 / Math.max(vp1.width, vp1.height));
        const vp = page.getViewport({ scale: sc });
        const c = whiteCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
        await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
        const img = await out.embedJpg(await canvasToJpg(c, q)); c.width = c.height = 0;
        out.addPage([vp1.width, vp1.height]).drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
        page.cleanup();
      }
      try { pj.loadingTask ? pj.loadingTask.destroy() : pj.cleanup(); } catch (e) {}
      bytes = await out.save({ useObjectStreams: true });
    }
  }
  return bytes;
}

/* =========================================================
   COMPRESIÓN AUTOMÁTICA: si el archivo pesa más de 2 MB, Colita
   entrega el PDF por debajo de 1 MB con la mejor calidad posible
   ========================================================= */
const AUTO_FROM = 2 * 1024 * 1024;   // dispara sobre 2 MB
const AUTO_MAX = 1000 * 1000;        // entrega por debajo de 1 MB
const autoOn = () => !ctx || ctx.getS().pdfAuto !== false;

async function fitUnder(src, prog = () => {}, limit = AUTO_MAX) {
  const before = src.byteLength;
  if (before <= limit) return { bytes: src, before, after: before, changed: false };
  const { PDFDocument } = await need.lib();
  /* 1) sin tocar la calidad: reorganiza el archivo (conserva el texto) */
  let lite = null;
  try { lite = await compressBytes(src, 'lite'); } catch (e) { /* sigue */ }
  if (lite && lite.byteLength <= limit) return { bytes: lite, before, after: lite.byteLength, changed: true, kept: true };
  /* 2) páginas como imagen con presupuesto por página: las páginas simples
        dejan espacio a las fotos; baja calidad y luego resolución solo lo necesario */
  const pj = await pdfjsDoc(src); const n = pj.numPages;
  let factor = 0.94, out = null, minSide = 1000;
  for (let pass = 0; pass < 3; pass++) {
    const doc = await PDFDocument.create(); let used = 0;
    for (let i = 1; i <= n; i++) {
      prog(`Optimizando página ${i} de ${n}`);
      const page = await pj.getPage(i);
      const v1 = page.getViewport({ scale: 1 });
      const budget = Math.max(12000, (limit * factor - 6000 - used) / (n - i + 1) - 1800);
      /* con presupuesto amplio usa 200 ppp para que fotos y letra pequeña se vean nítidas */
      const dpi = budget > 300000 ? 200 : 150;
      const sc = Math.min(dpi / 72, (dpi > 150 ? 2400 : 2000) / Math.max(v1.width, v1.height));
      const vp = page.getViewport({ scale: sc });
      let c = whiteCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise; page.cleanup();
      let jpg = null;
      for (let it = 0; it < 10; it++) {   // tope de vueltas: nunca se queda pegado
        for (const q of [0.86, 0.8, 0.74, 0.68, 0.62]) { jpg = await canvasToJpg(c, q); if (jpg.byteLength <= budget) break; }
        if (jpg.byteLength <= budget || Math.max(c.width, c.height) <= minSide) break;
        const k = Math.min(0.92, Math.max(0.6, Math.sqrt(budget / jpg.byteLength) * 1.05));   // siempre achica
        const sm = whiteCanvas(Math.max(1, Math.round(c.width * k)), Math.max(1, Math.round(c.height * k)));
        const g = sm.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, sm.width, sm.height);
        c.width = c.height = 0; c = sm;
      }
      if (jpg.byteLength > budget) jpg = await canvasToJpg(c, 0.55);
      c.width = c.height = 0;
      const img = await doc.embedJpg(jpg); used += jpg.byteLength;
      doc.addPage([v1.width, v1.height]).drawImage(img, { x: 0, y: 0, width: v1.width, height: v1.height });
    }
    out = await doc.save({ useObjectStreams: true });
    if (out.byteLength <= limit) break;
    factor *= 0.8; minSide = Math.max(800, minSide - 100);
  }
  try { pj.loadingTask ? pj.loadingTask.destroy() : pj.cleanup(); } catch (e) {}
  return { bytes: out, before, after: out.byteLength, changed: true, kept: false, over: out.byteLength > limit };
}
/* guarda en la biblioteca aplicando la regla de 2 MB → menos de 1 MB */
async function saveOut(bytes, name, srcSize = 0, prog, pre = null) {
  let auto = null;
  if (pre) auto = pre.squeezed ? { before: pre.src, after: bytes.byteLength, kept: false, over: pre.over } : null;
  else if (autoOn() && (srcSize > AUTO_FROM || bytes.byteLength > AUTO_FROM) && bytes.byteLength > AUTO_MAX) {
    const r = await fitUnder(bytes, prog || (t => toast(t + '…', 20000)));
    bytes = r.bytes; auto = { before: r.before, after: r.after, kept: r.kept, over: r.over };
  }
  const f = await addToLibrary(bytes, name);
  if (auto) { f.auto = auto; await Store.put(f); }
  return f;
}
const autoNote = f => f && f.auto ? ` · optimizado de ${fmtSize(f.auto.before)} a ${fmtSize(f.auto.after)}${f.auto.over ? ' (algo sobre 1 MB para que la letra se lea bien)' : ''}` : '';

/* punto visual (origen abajo a la izquierda de la hoja como se ve) → coordenadas PDF */
function placeOn(page, vx, vy) {
  const r = ((page.getRotation().angle || 0) % 360 + 360) % 360;
  const box = page.getCropBox ? page.getCropBox() : { x: 0, y: 0, ...page.getSize() };
  const w = box.width, h = box.height;
  let x, y;
  if (r === 90) { x = w - vy; y = vx; }
  else if (r === 180) { x = w - vx; y = h - vy; }
  else if (r === 270) { x = vy; y = h - vx; }
  else { x = vx; y = vy; }
  return { x: x + box.x, y: y + box.y, r, vw: r % 180 ? h : w, vh: r % 180 ? w : h };
}

function formDialog(title, fields, okText = 'Aplicar') {
  const html = `<h3>${esc(title)}</h3>` + fields.map(fd => {
    if (fd.type === 'seg') return `<label>${esc(fd.label)}</label><div class="pxSeg" data-f="${fd.k}">${fd.opts.map(([v, t]) => `<button data-v="${v}"${v === fd.v ? ' class="on"' : ''}>${esc(t)}</button>`).join('')}</div>`;
    if (fd.type === 'check') return `<div class="sw" style="border:0;display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:10px"><span style="font-size:14px">${esc(fd.label)}</span><input type="checkbox" class="pxCheck" data-f="${fd.k}"${fd.v ? ' checked' : ''}></div>`;
    return `<label>${esc(fd.label)}</label><input type="${fd.type || 'text'}" class="pxField" data-f="${fd.k}" value="${esc(fd.v)}"${fd.min !== undefined ? ` min="${fd.min}"` : ''} autocomplete="off">`;
  }).join('') + (fields.hint ? `<div class="pxHint">${esc(fields.hint)}</div>` : '') +
    `<div class="pxRow"><button class="btn" data-x>Cancelar</button><button class="btn pri" data-ok>${esc(okText)}</button></div>`;
  return dialog(html, (d, done) => {
    d.querySelectorAll('.pxSeg').forEach(sg => sg.querySelectorAll('button').forEach(b => b.onclick = () => { buzz(); sg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); }));
    d.querySelectorAll('input.pxField').forEach(i => i.onkeydown = () => buzz(4));
    d.querySelector('[data-x]').onclick = () => done(null);
    d.querySelector('[data-ok]').onclick = () => {
      buzz(); const v = {};
      fields.forEach(fd => {
        const el = d.querySelector(`[data-f="${fd.k}"]`);
        v[fd.k] = fd.type === 'seg' ? (el.querySelector('.on') || el.querySelector('button')).dataset.v : fd.type === 'check' ? el.checked : el.value;
      });
      done(v);
    };
  });
}

async function numberFile(f) {
  const fields = [
    { k: 'fmt', type: 'seg', label: 'Formato', v: 'n', opts: [['n', '1'], ['pn', 'Página 1'], ['pnt', 'Página 1 de 9'], ['nt', '1 / 9']] },
    { k: 'pos', type: 'seg', label: 'Posición', v: 'bc', opts: [['bc', 'Abajo centro'], ['br', 'Abajo derecha'], ['tr', 'Arriba derecha']] },
    { k: 'size', type: 'seg', label: 'Tamaño de letra', v: '10', opts: [['8', 'Pequeña'], ['10', 'Normal'], ['13', 'Grande']] },
    { k: 'start', type: 'number', label: 'Empezar a contar en', v: '1', min: 0 },
    { k: 'skip', type: 'check', label: 'No numerar la primera página (carátula)', v: false }
  ];
  const o = await formDialog('Numerar páginas', fields); if (!o) return;
  try { await saveResult(f, await numberBytes(f.bytes, o), 'numerado'); }
  catch (e) { toast('No pude numerar: ' + e.message, 5000); }
}
async function numberBytes(src, o) {
  o = { fmt: 'n', pos: 'bc', size: 10, start: 1, skip: false, ...o };
  {
    const { PDFDocument, StandardFonts, rgb, degrees } = await need.lib();
    const doc = await PDFDocument.load(src, { ignoreEncryption: true });
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const pages = doc.getPages(); const size = +o.size; const start = parseInt(o.start, 10) || 1;
    const total = pages.length - (o.skip ? 1 : 0) + start - 1;
    pages.forEach((pg, i) => {
      if (o.skip && i === 0) return;
      const n = i - (o.skip ? 1 : 0) + start;
      const t = { n: `${n}`, pn: `Página ${n}`, pnt: `Página ${n} de ${total}`, nt: `${n} / ${total}` }[o.fmt];
      const tw = font.widthOfTextAtSize(winAnsi(t), size);
      const probe = placeOn(pg, 0, 0); const m = 28;
      const vx = o.pos === 'bc' ? (probe.vw - tw) / 2 : probe.vw - m - tw;
      const vy = o.pos === 'tr' ? probe.vh - m : m - size / 2;
      const pt = placeOn(pg, vx, vy);
      pg.drawText(winAnsi(t), { x: pt.x, y: pt.y, size, font, color: rgb(0.15, 0.15, 0.15), rotate: degrees(pt.r) });
    });
    return doc.save();
  }
}

/* ---------- diálogos propios (funcionan igual en la APK) ---------- */
function dialog(html, onMount) {
  ensureCss();
  return new Promise(res => {
    const d = document.createElement('div'); d.className = 'pxDlg';
    d.innerHTML = `<div class="box">${html}</div>`; document.body.appendChild(d);
    const done = v => { d.remove(); res(v); };
    d.addEventListener('click', e => { if (e.target === d) done(null); });
    onMount(d, done);
  });
}
function ask(title, label, value = '') {
  return dialog(`<h3>${esc(title)}</h3><label>${esc(label)}</label><input type="text" class="pxField" value="${esc(value)}" autocomplete="off">
    <div class="pxRow"><button class="btn" data-x>Cancelar</button><button class="btn pri" data-ok>Aceptar</button></div>`, (d, done) => {
    const inp = d.querySelector('input'); setTimeout(() => { inp.focus(); inp.select(); }, 60);
    inp.onkeydown = e => { buzz(4); if (e.key === 'Enter') done(inp.value.trim() || value); };
    d.querySelector('[data-x]').onclick = () => done(null);
    d.querySelector('[data-ok]').onclick = () => { buzz(); done(inp.value.trim() || value); };
  });
}
function confirmBox(title, msg, ok = 'Aceptar', safe = false) {
  return dialog(`<h3>${esc(title)}</h3><p>${esc(msg)}</p><div class="pxRow"><button class="btn" data-x>Cancelar</button><button class="btn ${safe ? 'pri' : 'danger'}" data-ok>${esc(ok)}</button></div>`, (d, done) => {
    d.querySelector('[data-x]').onclick = () => done(false);
    d.querySelector('[data-ok]').onclick = () => { buzz(); done(true); };
  }).then(v => !!v);
}
const MIC = { open: 'pencil', ren: 'type', cut: I.cut, view: 'search', cmp: 'minimize-2', num: 'list-ordered', scan: 'scan-line', sign: 'clipboard-pen', ocr: 'scan-search', xls: 'table', save: 'download', share: 'share-2', dup: 'copy', del: 'trash-2' };
const mic = k => !MIC[k] ? '' : MIC[k][0] === '<' ? MIC[k] : `<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-${MIC[k]}"/></svg>`;   // los mismos dibujos de la app
function menu(title, items) {
  return dialog(`<h3>${esc(title)}</h3><div class="pxMenu${items.length > 6 ? ' dos' : ''}">${items.map(([k, t, c]) => `<button data-k="${k}" class="${c || ''}">${items.length > 6 ? mic(k) : ''}<span>${esc(t)}</span></button>`).join('')}</div>`, (d, done) => {
    d.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { buzz(); done(b.dataset.k); });
  });
}

/* =========================================================
   EDITOR DE PÁGINAS
   ========================================================= */
let ED = null;
const snapPages = () => JSON.stringify(ED.pages);
function pushUndo() { ED.undo.push(snapPages()); if (ED.undo.length > 40) ED.undo.shift(); ED.dirty = true; }

async function openEditor(id) {
  await Store.open();
  const f = await Store.get(id); if (!f) return;
  let pj;
  try { pj = await pdfjsDoc(f.bytes); }
  catch (e) { toast(/password/i.test(e.name + e.message) ? 'Ese PDF tiene contraseña: no lo puedo editar' : 'No pude abrir el PDF: ' + e.message, 5000); return; }
  ED = { file: f, sources: { main: f.bytes }, pj: { main: pj }, pages: [], sel: new Set(), undo: [], dirty: false, thumbs: {} };
  for (let i = 0; i < pj.numPages; i++) ED.pages.push({ k: uid(), src: 'main', idx: i, rot: 0, ann: [] });
  const ed = $p('#pxEd');
  ed.innerHTML = `
    <div class="pxHead"><button class="ib" id="pxEdBack" aria-label="Volver">${I.back}</button>
      <h2 id="pxEdName" title="Toca para renombrar">${esc(f.name)}</h2>
      <button class="btn pri" id="pxEdSave" style="padding:8px 14px">Guardar</button></div>
    <div class="pxTools" id="pxTools">
      <button data-a="all">${I.all}Todas</button>
      <button data-a="rot" data-need="1">${I.rot}Rotar</button>
      <button data-a="left" data-need="1">${I.left}Mover</button>
      <button data-a="right" data-need="1">${I.right}Mover</button>
      <button data-a="cut">${I.cut}Cortar</button>
      <button data-a="ext" data-need="1">${I.ext}Extraer</button>
      <button data-a="edit" data-need="one">${I.edit}Editar</button>
      <button data-a="dup" data-need="1">${I.dup}Duplicar</button>
      <button data-a="ins">${I.ins}Insertar</button>
      <button data-a="del" data-need="1">${I.del}Eliminar</button>
      <button data-a="undo" id="pxUndo">${I.undo}Deshacer</button>
    </div>
    <div class="pxSelInfo" id="pxSelInfo"></div>
    <div class="pxBody"><div class="pxGrid" id="pxGrid"></div></div>
    <input type="file" id="pxInsIn" multiple hidden>`;
  ed.classList.add('open');
  $p('#pxEdBack').onclick = async () => {
    buzz();
    if (ED.dirty && !(await confirmBox('Salir sin guardar', 'Tienes cambios sin guardar en este PDF.', 'Salir'))) return;
    closeEditor();
  };
  $p('#pxEdName').onclick = async () => { buzz(); const n = await renameFile(ED.file); if (n) $p('#pxEdName').textContent = n; };
  $p('#pxEdSave').onclick = () => { buzz(); saveEditor(); };
  $p('#pxInsIn').onchange = async e => { const fs = [...e.target.files]; e.target.value = ''; await insertFiles(fs); };
  $$p('#pxTools button').forEach(b => b.onclick = () => { buzz(); tool(b.dataset.a); });
  drawGrid();
}
function closeEditor() {
  $p('#pxEd').classList.remove('open'); $p('#pxEd').innerHTML = '';
  if (ED) Object.values(ED.pj).forEach(d => { try { d.destroy(); } catch (e) {} });
  ED = null; if (ui.tab === 'lib') renderLib();
}
function selInfo() {
  const n = ED.sel.size;
  $p('#pxSelInfo').textContent = `${ED.pages.length} páginas · ${n ? n + ' seleccionada' + (n > 1 ? 's' : '') : 'toca las páginas para seleccionarlas'}`;
  $$p('#pxTools button[data-need]').forEach(b => b.disabled = b.dataset.need === 'one' ? n !== 1 : n < 1);
  $p('#pxUndo').disabled = !ED.undo.length;
}
let thumbObs = null;
function drawGrid() {
  const g = $p('#pxGrid');
  g.innerHTML = ED.pages.map((p, i) => `<div class="pxPg${ED.sel.has(p.k) ? ' sel' : ''}" data-k="${p.k}">
      <div class="th"><canvas data-k="${p.k}"></canvas></div><span class="n">${i + 1}</span>
      <span class="dot">${ED.sel.has(p.k) ? [...ED.sel].indexOf(p.k) + 1 : ''}</span>${p.ann.length ? '<span class="ann">editada</span>' : ''}</div>`).join('');
  if (thumbObs) thumbObs.disconnect();
  thumbObs = new IntersectionObserver(ents => ents.forEach(en => { if (en.isIntersecting) { thumbObs.unobserve(en.target); paintThumb(en.target); } }), { root: g.parentElement, rootMargin: '300px' });
  g.querySelectorAll('canvas').forEach(c => thumbObs.observe(c));
  g.querySelectorAll('.pxPg').forEach(el => {
    el.onclick = () => {
      buzz(6); const k = el.dataset.k;
      ED.sel.has(k) ? ED.sel.delete(k) : ED.sel.add(k);
      el.classList.toggle('sel', ED.sel.has(k));
      g.querySelectorAll('.pxPg').forEach(x => x.querySelector('.dot').textContent = ED.sel.has(x.dataset.k) ? [...ED.sel].indexOf(x.dataset.k) + 1 : '');
      selInfo();
    };
    el.ondblclick = () => { ED.sel = new Set([el.dataset.k]); annotate(el.dataset.k); };
  });
  selInfo();
}
async function paintThumb(cv) {
  const p = ED && ED.pages.find(x => x.k === cv.dataset.k); if (!p) return;
  const key = p.src + ':' + p.idx;
  try {
    if (!ED.thumbs[key]) {
      const page = await ED.pj[p.src].getPage(p.idx + 1);
      const vp0 = page.getViewport({ scale: 1 }); const vp = page.getViewport({ scale: 220 / Math.max(vp0.width, vp0.height) });
      const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      ED.thumbs[key] = c;
    }
    const src = ED.thumbs[key]; cv.width = src.width; cv.height = src.height; cv.getContext('2d').drawImage(src, 0, 0);
    cv.style.transform = p.rot ? `rotate(${p.rot}deg)${p.rot % 180 ? ` scale(${Math.min(src.width, src.height) / Math.max(src.width, src.height)})` : ''}` : '';
  } catch (e) { /* miniatura opcional */ }
}
const selIdx = () => ED.pages.map((p, i) => ED.sel.has(p.k) ? i : -1).filter(i => i >= 0);

async function tool(a) {
  if (!ED) return;
  const idx = selIdx();
  if (a === 'all') { ED.sel = ED.sel.size === ED.pages.length ? new Set() : new Set(ED.pages.map(p => p.k)); return drawGrid(); }
  if (a === 'rot') { pushUndo(); idx.forEach(i => ED.pages[i].rot = (ED.pages[i].rot + 90) % 360); return drawGrid(); }
  if (a === 'left' || a === 'right') {
    pushUndo(); const d = a === 'left' ? -1 : 1;
    const order = d < 0 ? idx : [...idx].reverse();
    for (const i of order) { const j = i + d; if (j < 0 || j >= ED.pages.length || ED.sel.has(ED.pages[j].k)) continue; [ED.pages[i], ED.pages[j]] = [ED.pages[j], ED.pages[i]]; }
    return drawGrid();
  }
  if (a === 'dup') {
    pushUndo();
    for (const i of [...idx].reverse()) { const c = JSON.parse(JSON.stringify(ED.pages[i])); c.k = uid(); ED.pages.splice(i + 1, 0, c); }
    return drawGrid();
  }
  if (a === 'del') {
    if (idx.length === ED.pages.length) { toast('No puedes eliminar todas las páginas'); return; }
    pushUndo(); ED.pages = ED.pages.filter(p => !ED.sel.has(p.k)); ED.sel.clear(); toast(`${idx.length} página${idx.length > 1 ? 's' : ''} eliminada${idx.length > 1 ? 's' : ''}`); return drawGrid();
  }
  if (a === 'undo') { if (!ED.undo.length) return; ED.pages = JSON.parse(ED.undo.pop()); ED.sel.clear(); return drawGrid(); }
  if (a === 'ext') {
    const name = await ask('Extraer páginas', `Nombre del nuevo PDF con ${idx.length} página${idx.length > 1 ? 's' : ''}`, baseName(ED.file.name) + ' págs ' + compactRanges(idx.map(i => i + 1)));
    if (name === null) return;
    const f = await saveOut(await buildPdf(idx.map(i => ED.pages[i])), name, ED.file.size);
    return toast(`Listo: ${f.name} en Mis PDF`, 3500);
  }
  if (a === 'cut') return splitDialog();
  if (a === 'edit') return annotate(ED.pages[idx[0]].k);
  if (a === 'ins') {
    const w = await menu('Insertar', [['files', 'Archivos (PDF, imágenes, Word, Excel…)'], ['blank', 'Página en blanco']]);
    if (w === 'files') $p('#pxInsIn').click();
    if (w === 'blank') await insertBlank();
  }
}
function insertAt() { const idx = selIdx(); return idx.length ? Math.max(...idx) + 1 : ED.pages.length; }
async function addSource(bytes) {
  const key = 's' + uid(); ED.sources[key] = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  ED.pj[key] = await pdfjsDoc(ED.sources[key]); return key;
}
async function insertFiles(fs) {
  let at = insertAt(); let n = 0;
  toast('Preparando archivos…', 6000);
  for (const f of fs) {
    try {
      const bytes = await fileToPdf(f, ui.opts, () => {});
      const key = await addSource(bytes);
      if (!n) pushUndo();
      for (let i = 0; i < ED.pj[key].numPages; i++) { ED.pages.splice(at++, 0, { k: uid(), src: key, idx: i, rot: 0, ann: [] }); n++; }
    } catch (e) { toast(`${f.name}: ${e.message}`, 5000); }
  }
  clearStage();
  if (n) { toast(`${n} página${n > 1 ? 's' : ''} insertada${n > 1 ? 's' : ''}`); drawGrid(); }
}
async function insertBlank() {
  const { PDFDocument } = await need.lib();
  const ref = ED.pages[Math.max(0, insertAt() - 1)];
  let size = SIZES.a4;
  try { const pg = await ED.pj[ref.src].getPage(ref.idx + 1); const vp = pg.getViewport({ scale: 1, rotation: 0 }); size = [vp.width, vp.height]; } catch (e) {}
  const d = await PDFDocument.create(); d.addPage(size);
  const key = await addSource(await d.save());
  pushUndo(); ED.pages.splice(insertAt(), 0, { k: uid(), src: key, idx: 0, rot: 0, ann: [] }); drawGrid();
}

/* rangos tipo "1-3, 5, 8-10" */
function parseRanges(txt, max) {
  const out = []; const bad = [];
  String(txt).replace(/\s+/g, '').split(/[,;]+/).filter(Boolean).forEach(part => {
    const m = part.match(/^(\d+)(?:-(\d+|fin|final|end))?$/i);
    if (!m) { bad.push(part); return; }
    const a = +m[1]; const b = m[2] === undefined ? a : /\d/.test(m[2]) ? +m[2] : max;
    if (a < 1 || b < 1 || a > max || b > max) { bad.push(part); return; }
    const r = []; for (let i = a; a <= b ? i <= b : i >= b; i += a <= b ? 1 : -1) r.push(i - 1);
    out.push({ label: part, idx: r });
  });
  return { out, bad };
}
function compactRanges(nums) {
  const s = [...nums].sort((a, b) => a - b); const out = [];
  for (let i = 0; i < s.length; i++) { let j = i; while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++; out.push(i === j ? `${s[i]}` : `${s[i]}-${s[j]}`); i = j; }
  return out.join(',');
}
async function splitDialog() {
  if (!ED) return;
  const total = ED.pages.length; const pre = selIdx().length ? compactRanges(selIdx().map(i => i + 1)) : '';
  const res = await dialog(`<h3>Cortar PDF por páginas</h3>
    <p>${total} páginas en "${esc(ED.file.name)}". Escribe las páginas que quieres separar.</p>
    <label>Páginas</label><input type="text" class="pxField" id="pxRg" value="${esc(pre)}" placeholder="Ej.: 1-3, 5, 8-${total}" inputmode="text" autocomplete="off">
    <div class="pxHint">Usa guiones para rangos y comas para separar. "7-fin" llega hasta la última página.</div>
    <label>Cómo cortar</label>
    <div class="pxSeg" id="pxMode"><button data-v="one" class="on">Un PDF con esas páginas</button><button data-v="ranges">Un PDF por rango</button><button data-v="each">Cada página aparte</button><button data-v="every">Cada N páginas</button></div>
    <div id="pxEvery" style="display:none"><label>Páginas por archivo</label><input type="text" class="pxField" id="pxN" value="2" inputmode="numeric"></div>
    <label>Nombre base</label><input type="text" class="pxField" id="pxBase" value="${esc(baseName(ED.file.name))}" autocomplete="off">
    <div class="pxHint" id="pxRgInfo"></div>
    <div class="pxRow"><button class="btn" data-x>Cancelar</button><button class="btn pri" data-ok>Cortar</button></div>`, (d, done) => {
    let mode = 'one';
    const info = () => {
      if (mode === 'every') { const n = Math.max(1, parseInt(d.querySelector('#pxN').value) || 1); d.querySelector('#pxRgInfo').textContent = `Saldrán ${Math.ceil(total / n)} PDF de hasta ${n} páginas.`; return; }
      const { out, bad } = parseRanges(d.querySelector('#pxRg').value, total);
      const pages = out.reduce((s, r) => s + r.idx.length, 0);
      const files = mode === 'one' ? (pages ? 1 : 0) : mode === 'ranges' ? out.length : pages;
      d.querySelector('#pxRgInfo').textContent = bad.length ? `No entiendo: ${bad.join(', ')} (el PDF tiene ${total} páginas)` : pages ? `${pages} página${pages > 1 ? 's' : ''} → ${files} PDF` : '';
    };
    d.querySelectorAll('#pxMode button').forEach(b => b.onclick = () => {
      buzz(); mode = b.dataset.v; d.querySelectorAll('#pxMode button').forEach(x => x.classList.toggle('on', x === b));
      d.querySelector('#pxEvery').style.display = mode === 'every' ? 'block' : 'none';
      d.querySelector('#pxRg').disabled = mode === 'every'; info();
    });
    d.querySelector('#pxRg').oninput = info; d.querySelector('#pxN').oninput = info; info();
    setTimeout(() => d.querySelector('#pxRg').focus(), 80);
    d.querySelector('[data-x]').onclick = () => done(null);
    d.querySelector('[data-ok]').onclick = () => { buzz(); done({ mode, rg: d.querySelector('#pxRg').value, n: parseInt(d.querySelector('#pxN').value) || 1, base: d.querySelector('#pxBase').value.trim() || baseName(ED.file.name) }); };
  });
  if (!res) return;
  let groups = [];
  if (res.mode === 'every') { const n = Math.max(1, res.n); for (let i = 0; i < total; i += n) { const r = []; for (let j = i; j < Math.min(total, i + n); j++) r.push(j); groups.push({ label: compactRanges(r.map(x => x + 1)), idx: r }); } }
  else {
    const { out, bad } = parseRanges(res.rg, total);
    if (bad.length || !out.length) { toast(bad.length ? 'Revisa las páginas: ' + bad.join(', ') : 'Escribe qué páginas quieres', 4000); return; }
    if (res.mode === 'one') groups = [{ label: compactRanges(out.flatMap(r => r.idx).map(x => x + 1)), idx: out.flatMap(r => r.idx) }];
    if (res.mode === 'ranges') groups = out;
    if (res.mode === 'each') groups = out.flatMap(r => r.idx).map(i => ({ label: String(i + 1), idx: [i] }));
  }
  if (groups.length > 300) { toast('Son demasiados archivos (máximo 300)'); return; }
  toast(`Cortando en ${groups.length} PDF…`, 8000);
  try {
    for (const g of groups) await saveOut(await buildPdf(g.idx.map(i => ED.pages[i])), `${res.base} (${groups.length === 1 && res.mode === 'one' ? 'págs ' : 'p'}${g.label})`, ED.file.size);
    toast(`Listo: ${groups.length} PDF nuevo${groups.length > 1 ? 's' : ''} en Mis PDF`, 4000);
  } catch (e) { toast('No pude cortar: ' + e.message, 5000); }
}

/* arma un PDF con páginas del editor (rotaciones y anotaciones incluidas) */
async function buildPdf(pages) {
  const { PDFDocument, degrees, rgb, StandardFonts, LineCapStyle } = await need.lib();
  const out = await PDFDocument.create();
  const libs = {};
  let font = null; const fonts = {};
  for (const p of pages) {
    if (!libs[p.src]) libs[p.src] = await PDFDocument.load(ED.sources[p.src], { ignoreEncryption: true });
    const [cp] = await out.copyPages(libs[p.src], [p.idx]);
    out.addPage(cp);
    const base = cp.getRotation().angle || 0;
    cp.setRotation(degrees(((base + p.rot) % 360 + 360) % 360));
    for (const a of p.ann) {
      const col = hexRgb(a.color, rgb);
      if (a.t === 'pen') for (let i = 1; i < a.pts.length; i++) cp.drawLine({ start: { x: a.pts[i - 1][0], y: a.pts[i - 1][1] }, end: { x: a.pts[i][0], y: a.pts[i][1] }, thickness: a.w, color: col, lineCap: LineCapStyle.Round });
      if (a.t === 'rect' || a.t === 'hl') {
        const x = Math.min(a.a[0], a.b[0]), y = Math.min(a.a[1], a.b[1]);
        cp.drawRectangle({ x, y, width: Math.abs(a.a[0] - a.b[0]), height: Math.abs(a.a[1] - a.b[1]), color: col, opacity: a.t === 'hl' ? 0.35 : 1 });
      }
      if (a.t === 'retext') {
        cp.drawRectangle({ x: a.box[0], y: a.box[1], width: a.box[2], height: a.box[3], color: hexRgb(a.bg, rgb) });
        const fk = a.bold ? 'bold' : 'reg';
        if (!fonts[fk]) fonts[fk] = await out.embedFont(a.bold ? StandardFonts.HelveticaBold : StandardFonts.Helvetica);
        if (a.text) cp.drawText(winAnsi(a.text), { x: a.at[0], y: a.at[1], size: a.size, font: fonts[fk], color: col, rotate: degrees(a.angle || 0) });
      }
      if (a.t === 'text') {
        if (!font) font = await out.embedFont(StandardFonts.Helvetica);
        winAnsi(a.text).split('\n').forEach((line, i) => {
          const pt = a.lines[i] || a.lines[a.lines.length - 1];
          if (line) cp.drawText(line, { x: pt[0], y: pt[1], size: a.size, font, color: col, rotate: degrees(a.rot) });
        });
      }
    }
  }
  return out.save();
}
function hexRgb(h, rgb) { const n = parseInt(h.slice(1), 16); return rgb((n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255); }

async function saveEditor() {
  const ask1 = await menu('Guardar cambios', [['over', 'Reemplazar este PDF'], ['copy', 'Guardar como copia nueva']]);
  if (!ask1) return;
  try {
    toast('Guardando…', 8000);
    const bytes = await buildPdf(ED.pages);
    if (ask1 === 'over') {
      const f = ED.file; f.bytes = bytes; f.size = bytes.byteLength; f.pages = ED.pages.length; f.updated = Date.now(); await Store.put(f);
      toast('PDF actualizado'); ED.dirty = false; closeEditor();
    } else {
      const n = await ask('Guardar copia', 'Nombre', baseName(ED.file.name) + ' editado'); if (n === null) return;
      const f = await saveOut(bytes, n, ED.file.size); toast(`Listo: ${f.name}${autoNote(f)}`, 4500); ED.dirty = false; closeEditor();
    }
  } catch (e) { toast('No pude guardar: ' + e.message, 5000); }
}

/* =========================================================
   ANOTADOR: texto, firma a mano, tapar y resaltar
   ========================================================= */
async function annotate(k) {
  const p = ED.pages.find(x => x.k === k); if (!p) return;
  const page = await ED.pj[p.src].getPage(p.idx + 1);
  const rot = ((page.rotate || 0) + p.rot) % 360;
  const an = $p('#pxAnn');
  an.innerHTML = `<div class="pxHead"><button class="ib" id="pxAnX" aria-label="Cancelar">${I.x}</button><h2>Editar página ${ED.pages.indexOf(p) + 1}</h2>
      <button class="btn pri" id="pxAnOk" style="padding:8px 14px">Listo</button></div>
    <div class="wrapC" id="pxWrap"><div class="layer" id="pxLayer"><canvas id="pxBase"></canvas><canvas class="ov" id="pxOv"></canvas></div></div>
    <div class="pxAnnBar">
      <div class="r" id="pxAT"><button data-t="retext">Cambiar texto</button><button data-t="text" class="on">Texto</button><button data-t="pen">Firma / lápiz</button><button data-t="rect">Tapar</button><button data-t="hl">Resaltar</button><button data-t="pan">Mover hoja</button><button id="pxAU">Deshacer</button></div>
      <div class="r" id="pxAC"><button class="col on" data-c="#111111" style="background:#111"></button><button class="col" data-c="#1d4ed8" style="background:#1d4ed8"></button><button class="col" data-c="#dc2626" style="background:#dc2626"></button><button class="col" data-c="#16a34a" style="background:#16a34a"></button><button class="col" data-c="#ffffff" style="background:#fff"></button>
        <button data-s="s">Fino</button><button data-s="m" class="on">Medio</button><button data-s="l">Grueso</button></div>
    </div>`;
  an.classList.add('open');
  const wrap = $p('#pxWrap');
  const availW = Math.min(wrap.clientWidth - 20, 1000);
  const vp0 = page.getViewport({ scale: 1, rotation: rot });
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const scale = availW / vp0.width;
  const vp = page.getViewport({ scale, rotation: rot });
  const base = $p('#pxBase'), ov = $p('#pxOv');
  [base, ov].forEach(c => { c.width = Math.round(vp.width * dpr); c.height = Math.round(vp.height * dpr); c.style.width = vp.width + 'px'; c.style.height = vp.height + 'px'; });
  await page.render({ canvasContext: base.getContext('2d'), viewport: page.getViewport({ scale: scale * dpr, rotation: rot }) }).promise;

  const ann = JSON.parse(JSON.stringify(p.ann));
  let tool = 'text', color = '#111111', sz = 'm', cur = null;
  const toPdf = (x, y) => vp.convertToPdfPoint(x, y);
  const toView = (x, y) => vp.convertToViewportPoint(x, y);
  const sizes = { s: { pen: 1.2, text: 11 }, m: { pen: 2.2, text: 16 }, l: { pen: 4, text: 26 } };
  const g = ov.getContext('2d');
  /* líneas de texto existentes (solo PDF con texto real) */
  let lines = null;
  const vbox = b => { const [x1, y1] = toView(b[0], b[1]), [x2, y2] = toView(b[0] + b[2], b[1] + b[3]); return [Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)]; };
  async function loadLines() {
    if (lines) return lines;
    const tc = await page.getTextContent();
    const items = tc.items.filter(it => it.str && it.str.trim() && it.transform);
    const out = [];
    for (const it of items) {
      const [a, b, c, d, e, f] = it.transform;
      const size = Math.hypot(c, d) || it.height || 10; const angle = Math.round(Math.atan2(b, a) * 180 / Math.PI);
      const last = out[out.length - 1];
      const gap = last ? e - (last.x + last.w) : 0;
      if (last && last.angle === angle && Math.abs(last.y - f) < size * 0.3 && Math.abs(last.size - size) < 1 && gap > -size * 0.5 && gap < size * 0.8) {
        last.str += (gap > size * 0.15 && !/\s$/.test(last.str) && !/^\s/.test(it.str) ? ' ' : '') + it.str;
        last.w = Math.max(last.w, e + it.width - last.x);
      } else out.push({ str: it.str, x: e, y: f, w: it.width, size, angle });
    }
    lines = out.map(l => ({ ...l, str: l.str.replace(/\s+/g, ' ').trim(), box: [l.x - 1, l.y - l.size * 0.28, l.w + 2, l.size * 1.22] }));
    return lines;
  }
  function sample(b) {
    /* color de fondo (borde de la caja) y color del texto (pixel más distinto al fondo) */
    const [x, y, w, h] = vbox(b).map(v => Math.round(v * dpr));
    const W = base.width, H = base.height, bx = Math.max(0, x - 3), by = Math.max(0, y - 3);
    const bw = Math.min(W - bx, w + 6), bh = Math.min(H - by, h + 6);
    if (bw < 2 || bh < 2) return { bg: '#ffffff', fg: '#111111' };
    const d = base.getContext('2d').getImageData(bx, by, bw, bh).data;
    let r = 0, gg = 0, bl = 0, n = 0;
    const px = (i, j) => (j * bw + i) * 4;
    for (let i = 0; i < bw; i++) for (const j of [0, bh - 1]) { const k = px(i, j); r += d[k]; gg += d[k + 1]; bl += d[k + 2]; n++; }
    for (let j = 0; j < bh; j++) for (const i of [0, bw - 1]) { const k = px(i, j); r += d[k]; gg += d[k + 1]; bl += d[k + 2]; n++; }
    r /= n; gg /= n; bl /= n;
    let best = 0, fg = [17, 17, 17];
    for (let k = 0; k < d.length; k += 4) { const dist = Math.abs(d[k] - r) + Math.abs(d[k + 1] - gg) + Math.abs(d[k + 2] - bl); if (dist > best) { best = dist; fg = [d[k], d[k + 1], d[k + 2]]; } }
    const hex = a => '#' + a.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
    return { bg: hex([r, gg, bl]), fg: best > 60 ? hex(fg) : '#111111' };
  }
  const meas = document.createElement('canvas').getContext('2d');
  const textW = (t, size, bold) => { meas.font = `${bold ? 'bold ' : ''}${size}px Helvetica, Arial, sans-serif`; return meas.measureText(t).width; };

  function paint() {
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, vp.width, vp.height);
    if (tool === 'retext' && lines) {
      g.strokeStyle = 'rgba(6,182,212,.75)'; g.lineWidth = 1; g.setLineDash([3, 2]);
      lines.forEach(l => { const [x, y, w, h] = vbox(l.box); g.strokeRect(x, y, w, h); }); g.setLineDash([]);
    }
    for (const a of [...ann, ...(cur ? [cur] : [])]) {
      if (a.t === 'pen') {
        g.strokeStyle = a.color; g.lineWidth = a.w * scale; g.lineCap = g.lineJoin = 'round'; g.beginPath();
        a.pts.forEach((pt, i) => { const [x, y] = toView(pt[0], pt[1]); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke();
      }
      if (a.t === 'rect' || a.t === 'hl') {
        const [x1, y1] = toView(...a.a), [x2, y2] = toView(...a.b);
        g.globalAlpha = a.t === 'hl' ? 0.35 : 1; g.fillStyle = a.color;
        g.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)); g.globalAlpha = 1;
        if (a.t === 'rect' && a.color === '#ffffff') { g.strokeStyle = 'rgba(245,158,11,.6)'; g.setLineDash([4, 3]); g.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)); g.setLineDash([]); }
      }
      if (a.t === 'retext') {
        const [x, y, w, h] = vbox(a.box); g.fillStyle = a.bg; g.fillRect(x, y, w, h);
        g.fillStyle = a.color; g.font = `${a.bold ? 'bold ' : ''}${a.size * scale}px Helvetica, Arial, sans-serif`; g.textBaseline = 'alphabetic';
        const [tx, ty] = toView(...a.at); g.fillText(a.text, tx, ty);
      }
      if (a.t === 'text') {
        g.fillStyle = a.color; g.font = `${a.size * scale}px Helvetica, Arial, sans-serif`; g.textBaseline = 'alphabetic';
        a.text.split('\n').forEach((line, i) => { const [x, y] = toView(...(a.lines[i] || a.lines[0])); g.fillText(line, x, y); });
      }
    }
  }
  paint();
  const pos = e => { const r = ov.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  ov.onpointerdown = async e => {
    if (tool === 'pan') return;
    e.preventDefault(); const [x, y] = pos(e);
    if (tool === 'retext') {
      const ls = await loadLines();
      const hit = ls.filter(l => { const [bx, by, bw, bh] = vbox(l.box); return x >= bx - 4 && x <= bx + bw + 4 && y >= by - 4 && y <= by + bh + 4; })
        .sort((a, b) => vbox(a.box)[2] * vbox(a.box)[3] - vbox(b.box)[2] * vbox(b.box)[3])[0];
      if (!hit) { toast(ls.length ? 'Toca dentro de un recuadro celeste' : 'Esta página no tiene texto editable (es imagen o escaneo). Usa Tapar y luego Texto.', 3500); return; }
      const prev = ann.find(a => a.t === 'retext' && a.src === hit.box.join());
      const r = await askRetext(prev ? prev.text : hit.str, prev ? prev.bold : false); if (r === null) return;
      const col = sample(hit.box);
      /* mantiene el tamaño original; solo achica si el texto se saldría de la hoja */
      let size = hit.size; const w0 = textW(r.text, size, r.bold);
      const maxW = Math.max(hit.w, (page.view[2] - page.view[0]) - (hit.x - page.view[0]) - 24);
      if (w0 > maxW) size = Math.max(hit.size * 0.6, hit.size * maxW / w0);
      const wNew = textW(r.text, size, r.bold);
      const item = { t: 'retext', src: hit.box.join(), text: r.text, bold: r.bold, size, angle: hit.angle, color: col.fg, bg: col.bg,
        at: [hit.x, hit.y], box: [hit.box[0], hit.box[1], Math.max(hit.box[2], wNew + 2), hit.box[3]] };
      if (prev) ann.splice(ann.indexOf(prev), 1, item); else ann.push(item);
      buzz(); paint(); return;
    }
    if (tool === 'text') {
      const t = await askText(); if (!t) return;
      const s = sizes[sz].text; const lines = t.split('\n').map((_, i) => toPdf(x, y + s * scale * (1 + i * 1.25)));
      ann.push({ t: 'text', text: t, size: s, color, rot, lines }); buzz(); paint(); return;
    }
    ov.setPointerCapture(e.pointerId);
    if (tool === 'pen') cur = { t: 'pen', color, w: sizes[sz].pen, pts: [toPdf(x, y)] };
    else cur = { t: tool, color: tool === 'hl' ? '#facc15' : (tool === 'rect' && color === '#111111' ? '#ffffff' : color), a: toPdf(x, y), b: toPdf(x, y) };
    paint();
  };
  ov.onpointermove = e => {
    if (!cur) return; const [x, y] = pos(e);
    if (cur.t === 'pen') cur.pts.push(toPdf(x, y)); else cur.b = toPdf(x, y);
    paint();
  };
  ov.onpointerup = ov.onpointercancel = () => {
    if (!cur) return;
    const tiny = cur.t !== 'pen' && Math.abs(cur.a[0] - cur.b[0]) < 2 && Math.abs(cur.a[1] - cur.b[1]) < 2;
    if (!tiny) ann.push(cur); cur = null; paint();
  };
  $$p('#pxAT button[data-t]').forEach(b => b.onclick = async () => {
    buzz(); tool = b.dataset.t; $$p('#pxAT button[data-t]').forEach(x => x.classList.toggle('on', x === b));
    if (tool === 'retext') {
      try { const ls = await loadLines(); toast(ls.length ? 'Toca una línea marcada en celeste para cambiar su texto' : 'Esta página no tiene texto editable (es imagen o escaneo). Usa Tapar y luego Texto.', 4000); }
      catch (e) { toast('No pude leer el texto de esta página'); }
      paint();
    } else paint();
    wrap.classList.toggle('pan', tool === 'pan'); ov.style.pointerEvents = tool === 'pan' ? 'none' : 'auto';
    if (tool === 'rect') toast('Tapar usa blanco: arrastra sobre lo que quieres ocultar');
  });
  $$p('#pxAC .col').forEach(b => b.onclick = () => { buzz(); color = b.dataset.c; $$p('#pxAC .col').forEach(x => x.classList.toggle('on', x === b)); });
  $$p('#pxAC button[data-s]').forEach(b => b.onclick = () => { buzz(); sz = b.dataset.s; $$p('#pxAC button[data-s]').forEach(x => x.classList.toggle('on', x === b)); });
  $p('#pxAU').onclick = () => { buzz(); ann.pop(); paint(); };
  $p('#pxAnX').onclick = () => { buzz(); an.classList.remove('open'); an.innerHTML = ''; };
  $p('#pxAnOk').onclick = () => {
    buzz(); if (JSON.stringify(ann) !== JSON.stringify(p.ann)) { pushUndo(); p.ann = ann; }
    an.classList.remove('open'); an.innerHTML = ''; drawGrid();
    if (p.ann.length) toast('Cambios listos: toca Guardar para crear el PDF');
  };
}
function askRetext(cur, bold) {
  return dialog(`<h3>Cambiar texto</h3><textarea class="pxField" rows="3">${esc(cur)}</textarea>
    <div class="sw" style="border:0;display:flex;align-items:center;justify-content:space-between;margin-top:8px"><span style="font-size:14px">Negrita</span><input type="checkbox" class="pxCheck" id="pxRB"${bold ? ' checked' : ''}></div>
    <div class="pxHint">Colita tapa el texto original con el color de fondo y escribe el nuevo en Helvetica. Si el texto nuevo es más largo, achica la letra para que quepa. Para borrar la línea, deja el campo vacío. El texto original queda oculto debajo: si es un dato sensible, después usa Comprimir Media o Fuerte para que desaparezca del todo.</div>
    <div class="pxRow"><button class="btn" data-x>Cancelar</button><button class="btn pri" data-ok>Cambiar</button></div>`, (d, done) => {
    const t = d.querySelector('textarea'); setTimeout(() => { t.focus(); t.select(); }, 60); t.onkeydown = () => buzz(4);
    d.querySelector('[data-x]').onclick = () => done(null);
    d.querySelector('[data-ok]').onclick = () => { buzz(); done({ text: t.value.replace(/\s+/g, ' ').trim(), bold: d.querySelector('#pxRB').checked }); };
  });
}
function askText() {
  return dialog(`<h3>Agregar texto</h3><textarea class="pxField" rows="3" placeholder="Escribe aquí"></textarea>
    <div class="pxHint">Se escribe con fuente Helvetica. Tildes y ñ funcionan; los emojis no.</div>
    <div class="pxRow"><button class="btn" data-x>Cancelar</button><button class="btn pri" data-ok>Colocar</button></div>`, (d, done) => {
    const t = d.querySelector('textarea'); setTimeout(() => t.focus(), 60); t.onkeydown = () => buzz(4);
    d.querySelector('[data-x]').onclick = () => done(null);
    d.querySelector('[data-ok]').onclick = () => done(t.value.replace(/\s+$/, ''));
  });
}


/* =========================================================
   OPERACIONES PARA EL CHAT (sin interfaz): Colita las ejecuta
   cuando le pides algo en la conversación
   ========================================================= */
/* =========================================================
   ESCÁNER: bordes a mano y efecto sobre PDF existentes
   ========================================================= */
/* ---------- zoom con pellizco, doble toque y botones ----------
   wrap: contenedor con scroll; apply(z): redimensiona el contenido a base*z */
function zoomer(wrap, apply, label, { min = 1, max = 6 } = {}) {
  let z = 1, pinch = null, lastTap = 0, settle = 0;
  const setZ = (nz, cx, cy, quiet) => {
    nz = Math.max(min, Math.min(max, nz)); if (Math.abs(nz - z) < 0.001) return;
    const r = wrap.getBoundingClientRect();
    const px = (cx == null ? r.left + r.width / 2 : cx) - r.left, py = (cy == null ? r.top + r.height / 2 : cy) - r.top;
    const fx = (wrap.scrollLeft + px) / z, fy = (wrap.scrollTop + py) / z;
    z = nz; apply(z, false);
    wrap.scrollLeft = fx * z - px; wrap.scrollTop = fy * z - py;
    if (label) label.textContent = Math.round(z * 100) + ' %';
    clearTimeout(settle); settle = setTimeout(() => apply(z, true), quiet ? 0 : 260);   // nitidez al terminar
  };
  const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  wrap.addEventListener('touchstart', e => { if (e.touches.length === 2) { pinch = { d: dist(e.touches), z }; e.preventDefault(); } }, { passive: false });
  wrap.addEventListener('touchmove', e => {
    if (e.touches.length === 2 && pinch) { e.preventDefault(); setZ(pinch.z * dist(e.touches) / pinch.d, (e.touches[0].clientX + e.touches[1].clientX) / 2, (e.touches[0].clientY + e.touches[1].clientY) / 2); }
  }, { passive: false });
  wrap.addEventListener('touchend', e => { if (e.touches.length < 2) pinch = null; });
  wrap.addEventListener('pointerup', e => {   // doble toque: acerca o vuelve a ajustar
    if (e.target.closest('i,button')) return;
    const now = Date.now(); if (now - lastTap < 320) { setZ(z > 1.4 ? 1 : 2.5, e.clientX, e.clientY); lastTap = 0; } else lastTap = now;
  });
  wrap.addEventListener('wheel', e => { if (!e.ctrlKey) return; e.preventDefault(); setZ(z * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX, e.clientY); }, { passive: false });
  return { get z() { return z; }, set: setZ, in: () => setZ(z * 1.5), out: () => setZ(z / 1.5), fit: () => setZ(1) };
}
const ZOOM_BAR = `<div class="pxZoom"><button data-zm="out" aria-label="Alejar">−</button><span>100 %</span><button data-zm="in" aria-label="Acercar">+</button><button data-zm="fit">Ajustar</button></div>`;
function bindZoomBar(root, zm) { root.querySelectorAll('[data-zm]').forEach(b => b.onclick = () => { buzz(); zm[b.dataset.zm](); }); }

/* editor de esquinas con zoom. Devuelve [esquinas 0..1], 'full' o null (cancelado) */
async function cornerDialog(src, start, efecto, { title = 'Bordes de la hoja', next = 'Listo', note = '' } = {}) {
  ensureCss();
  const orig = start;
  let q = (start || [{ x: .04, y: .04 }, { x: .96, y: .04 }, { x: .96, y: .96 }, { x: .04, y: .96 }]).map(p => ({ ...p }));
  let touched = false;
  return dialog(`<h3>${esc(title)}</h3>
    ${note ? `<div class="pxHint" style="margin:-4px 0 4px;color:var(--txt);font-weight:600">${esc(note)}</div>` : ''}<div class="pxHint" style="margin:0 0 8px">Arrastra los cuatro puntos a las esquinas del documento. Con dos dedos o con + haces zoom.${start ? '' : ' No encontré la hoja sola: ubícala tú.'}</div>
    ${ZOOM_BAR}
    <div class="pxCropWrap"><div class="pxCrop"><canvas></canvas><svg viewBox="0 0 1 1" preserveAspectRatio="none"><polygon/></svg><i></i><i></i><i></i><i></i></div></div>
    <div class="pxLoupe"><canvas width="192" height="192"></canvas></div>
    <div class="pxRow"><button class="btn" data-auto>Detectar</button><button class="btn" data-full>Toda la foto</button><button class="btn" data-prev>Ver resultado</button></div>
    <div class="pxRow"><button class="btn" data-x>Cancelar</button><button class="btn pri" data-ok>${esc(next)}</button></div>`, (d, done) => {
    d.classList.add('pxDlgTall');
    const wrap = d.querySelector('.pxCropWrap'), box = d.querySelector('.pxCrop'), cv = box.querySelector('canvas'), poly = box.querySelector('polygon'), hs = [...box.querySelectorAll('i')];
    const loupe = d.querySelector('.pxLoupe'), lc = loupe.querySelector('canvas').getContext('2d');
    const maxW = Math.min(window.innerWidth - 40, 520), maxH = Math.max(220, window.innerHeight * 0.46);
    let view = src, prev = false;
    const baseOf = c => { const k = Math.min(maxW / c.width, maxH / c.height); return { w: Math.round(c.width * k), h: Math.round(c.height * k) }; };
    let base = baseOf(src);
    wrap.style.height = base.h + 'px'; wrap.style.width = base.w + 'px';
    const paint = (z, sharp) => {   // dibuja a la resolución que pide el zoom
      const px = Math.min(view.width, Math.round(base.w * z * (window.devicePixelRatio || 1) * (sharp ? 1 : 0.6)), 4096);
      if (Math.abs(cv.width - px) > 4 || sharp) { cv.width = px; cv.height = Math.round(view.height * px / view.width); cv.getContext('2d').drawImage(view, 0, 0, cv.width, cv.height); }
    };
    const apply = (z, sharp) => { box.style.width = base.w * z + 'px'; box.style.height = base.h * z + 'px'; paint(z, sharp); };
    const zm = zoomer(wrap, apply, d.querySelector('.pxZoom span'));
    bindZoomBar(d, zm); apply(1, true);
    const draw = () => { hs.forEach((h, i) => { h.style.left = q[i].x * 100 + '%'; h.style.top = q[i].y * 100 + '%'; }); poly.setAttribute('points', q.map(p => p.x + ',' + p.y).join(' ')); };
    draw();
    hs.forEach((h, i) => {
      h.onpointerdown = e => { e.preventDefault(); e.stopPropagation(); h.setPointerCapture(e.pointerId); buzz(5); loupe.style.display = 'block'; };
      h.onpointermove = e => {
        if (!h.hasPointerCapture(e.pointerId)) return;
        const b = box.getBoundingClientRect(); touched = true;
        q[i] = { x: Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)), y: Math.max(0, Math.min(1, (e.clientY - b.top) / b.height)) };
        draw();
        // lupa: amplía la esquina para dejarla justo sobre el borde
        const sx = q[i].x * src.width, sy = q[i].y * src.height, R = Math.max(src.width, src.height) * 0.04 / zm.z;
        lc.fillStyle = '#000'; lc.fillRect(0, 0, 192, 192); lc.drawImage(src, sx - R, sy - R, 2 * R, 2 * R, 0, 0, 192, 192);
        lc.strokeStyle = '#ffb020'; lc.lineWidth = 2; lc.beginPath(); lc.moveTo(96, 78); lc.lineTo(96, 114); lc.moveTo(78, 96); lc.lineTo(114, 96); lc.stroke();
        const wr = wrap.getBoundingClientRect(), dr = d.querySelector('.box').getBoundingClientRect();
        loupe.style.left = ((e.clientX - wr.left) < wr.width / 2 ? wr.right - dr.left - 106 : wr.left - dr.left + 10) + 'px'; loupe.style.top = (wr.top - dr.top + 10 + d.querySelector('.box').scrollTop) + 'px';
      };
      h.onpointerup = h.onpointercancel = () => { loupe.style.display = 'none'; };
    });
    const pb = d.querySelector('[data-prev]');
    pb.onclick = () => {
      buzz(); prev = !prev; box.classList.toggle('prev', prev); pb.textContent = prev ? 'Ajustar bordes' : 'Ver resultado';
      if (prev) {
        pb.disabled = true;
        setTimeout(() => {
          view = scanCanvas(src, { efecto: efecto && efecto !== 'none' ? efecto : 'original', quad: touched ? withBorders(q) : (orig && !touched ? orig : q) });
          base = baseOf(view); wrap.style.height = base.h + 'px'; wrap.style.width = base.w + 'px'; zm.fit(); apply(1, true); pb.disabled = false;
        }, 30);
      } else { if (view !== src) { view.width = view.height = 0; } view = src; base = baseOf(src); wrap.style.height = base.h + 'px'; wrap.style.width = base.w + 'px'; zm.fit(); apply(1, true); }
    };
    d.querySelector('[data-auto]').onclick = () => { buzz(); const a = detectQuad(src); if (a) { q = a.map(p => ({ ...p })); touched = true; if (prev) pb.click(); draw(); } else toast('No distingo la hoja del fondo: ajusta los puntos a mano', 3500); };
    const fin = v => { if (view !== src) view.width = view.height = 0; cv.width = cv.height = 0; done(v); };   // libera memoria (iPhone)
    d.querySelector('[data-full]').onclick = () => { buzz(); fin('full'); };
    d.querySelector('[data-x]').onclick = () => fin(null);
    d.querySelector('[data-ok]').onclick = () => { buzz(); fin(touched || !orig ? withBorders(q) : orig); };
  });
}

/* bordes a mano de una foto de la cola de Convertir */
async function editCorners(it) {
  let src;
  try { toast('Abriendo la foto…', 1500); src = it._cv || (it._cv = (await imageCanvases(it.file))[0]); }
  catch (e) { toast(e.message, 4000); return; }
  const start = Array.isArray(it.quad) ? it.quad : it.quad === 'full' ? null : detectQuad(src);
  const r = await cornerDialog(src, start, ui.opts.scan);
  if (r !== null && r !== undefined) { it.quad = r; drawQueue(); }
}

/* antes de convertir: muestra cada foto de documento con sus bordes para confirmarlos o corregirlos.
   list: [{ file, quad? }] — escribe it.quad. Devuelve false si cancelas. */
async function reviewImages(list, efecto) {
  const todo = [];
  for (const it of list) {
    if (it.quad) continue;
    try { const src = it._cv || (it._cv = (await imageCanvases(it.file))[0]); const q = detectQuad(src); if (q) todo.push({ it, src, q }); } catch (e) { /* se convierte sin revisar */ }
  }
  for (const [i, t] of todo.entries()) {
    const r = await cornerDialog(t.src, t.q, efecto, { title: todo.length > 1 ? `Revisa la hoja ${i + 1} de ${todo.length}` : 'Revisa la hoja', next: i < todo.length - 1 ? 'Siguiente' : 'Convertir', note: t.it.file.name });
    t.src.width = t.src.height = 0; t.it._cv = null;   // la conversión vuelve a leer la foto: no se guardan dos copias en memoria
    if (r === null || r === undefined) { todo.forEach(x => { x.src.width = x.src.height = 0; x.it._cv = null; }); return false; }
    t.it.quad = r;
  }
  return true;
}
/* REVISIÓN DE VARIAS HOJAS EN CUADRÍCULA
   items: [{ file | blob, name?, quad?, rot? }]. Devuelve la lista final (en el orden que dejes, sin las quitadas) o null. */
async function batchReview(items, efecto, { title, go } = {}) {
  ensureCss();
  const ef = efecto && efecto !== 'none' ? efecto : 'original';
  const L = items.map((it, k) => ({ it, k, name: it.name || (it.file && it.file.name) || `Página ${k + 1}`, rot: it.rot || 0, quad: it.quad, work: null, thumb: '', date: '', ready: false, removed: false }));
  let order = L.slice();
  const thumbOf = (c, x) => {   // vista previa ya enderezada, con el efecto y el giro
    const { c: sm } = { c: (() => { const k = Math.min(1, 520 / Math.max(c.width, c.height)); const t = whiteCanvas(Math.round(c.width * k), Math.round(c.height * k)); t.getContext('2d').drawImage(c, 0, 0, t.width, t.height); return t; })() };
    let r = scanCanvas(sm, { efecto: ef, quad: x.quad || 'full', recorte: true }); if (r !== sm) sm.width = sm.height = 0;
    r = rotCanvas(r, x.rot); const u = r.toDataURL('image/jpeg', 0.72); r.width = r.height = 0; return u;
  };
  return dialog(`<h3>${esc(title || `Revisa las ${items.length} hojas`)}</h3>
    <div class="pxHint" style="margin:0 0 8px">Así quedará cada página. Toca una hoja para mover sus esquinas. ↻ la gira, ‹ › cambia su lugar y ✕ la quita.</div>
    <div class="pxSortRow"><span>Orden:</span><button data-s="sel" class="on">Como las elegiste</button><button data-s="name">Por nombre</button><button data-s="date">Por fecha de la foto</button></div>
    <div class="pxGrid"></div>
    <div class="pxHint pxPrep" style="margin-top:8px"></div>
    <div class="pxRow"><button class="btn" data-x>Cancelar</button><button class="btn pri" data-ok></button></div>`, (d, done) => {
    d.classList.add('pxDlgTall', 'pxDlgWide');
    const grid = d.querySelector('.pxGrid'), prep = d.querySelector('.pxPrep'), ok = d.querySelector('[data-ok]');
    const live = () => order.filter(x => !x.removed).length;
    const label = () => { const n = live(); ok.textContent = go ? go(n) : `Unir ${n} en un PDF`; ok.disabled = !n; };
    const draw = () => {
      grid.innerHTML = order.map((x, i) => `<div class="pxTile${x.removed ? ' off' : ''}" data-k="${x.k}">
        <b class="num">${x.removed ? '—' : order.slice(0, i + 1).filter(y => !y.removed).length}</b>
        <div class="im">${x.thumb ? `<img src="${x.thumb}" alt="">` : '<i class="pxSpin"></i>'}</div>
        <div class="tb"><button data-a="l" aria-label="Antes"${i === 0 ? ' disabled' : ''}>‹</button><button data-a="r" aria-label="Girar">↻</button><button data-a="d" aria-label="Después"${i === order.length - 1 ? ' disabled' : ''}>›</button><button data-a="x" aria-label="${x.removed ? 'Volver a poner' : 'Quitar'}">${x.removed ? '↺' : '✕'}</button></div>
        <small>${esc(x.name)}</small></div>`).join('');
      label();
    };
    draw();
    grid.onclick = async e => {
      const tile = e.target.closest('.pxTile'); if (!tile) return;
      const x = L.find(y => y.k === +tile.dataset.k); const i = order.indexOf(x); const a = e.target.closest('button') && e.target.closest('button').dataset.a;
      buzz();
      if (a === 'l' && i > 0) { [order[i - 1], order[i]] = [order[i], order[i - 1]]; d.querySelectorAll('.pxSortRow button').forEach(b => b.classList.remove('on')); draw(); return; }
      if (a === 'd' && i < order.length - 1) { [order[i + 1], order[i]] = [order[i], order[i + 1]]; d.querySelectorAll('.pxSortRow button').forEach(b => b.classList.remove('on')); draw(); return; }
      if (a === 'x') { x.removed = !x.removed; draw(); return; }
      if (a === 'r') {
        x.rot = (x.rot + 90) % 360;
        if (x.thumb) { const im = new Image(); im.src = x.thumb; await im.decode(); const c = whiteCanvas(im.naturalHeight, im.naturalWidth), g = c.getContext('2d'); g.translate(c.width / 2, c.height / 2); g.rotate(Math.PI / 2); g.drawImage(im, -im.naturalWidth / 2, -im.naturalHeight / 2); x.thumb = c.toDataURL('image/jpeg', 0.72); c.width = 0; }
        draw(); return;
      }
      if (a || !x.ready || x.removed) return;
      // tocar la hoja: editor de esquinas con zoom
      const src = await imageCanvases(new File([x.work], 'w.jpg', { type: 'image/jpeg' }), 1600).then(r => r[0]);
      const r = await cornerDialog(src, Array.isArray(x.quad) ? x.quad : null, ef, { title: x.name, next: 'Listo' });
      if (r !== null && r !== undefined) { x.quad = r; x.thumb = thumbOf(src, x); draw(); }
      src.width = src.height = 0;
    };
    d.querySelectorAll('.pxSortRow button').forEach(b => b.onclick = () => {
      buzz(); d.querySelectorAll('.pxSortRow button').forEach(y => y.classList.toggle('on', y === b));
      const nat = (a, c) => a.name.localeCompare(c.name, 'es', { numeric: true, sensitivity: 'base' });
      if (b.dataset.s === 'sel') order.sort((a, c) => a.k - c.k);
      if (b.dataset.s === 'name') order.sort((a, c) => nat(a, c) || a.k - c.k);
      if (b.dataset.s === 'date') { if (!L.some(x => x.date)) toast('Estas fotos no traen la fecha en que se tomaron: quedan como las elegiste', 3500); order.sort((a, c) => (a.date && c.date ? a.date.localeCompare(c.date) : 0) || a.k - c.k); }
      draw();
    });
    d.querySelector('[data-x]').onclick = () => { closed = true; done(null); };
    ok.onclick = () => { buzz(); closed = true; done(order.filter(x => !x.removed).map(x => ({ ...x.it, name: x.name, quad: x.quad, rot: x.rot }))); };
    let closed = false;
    (async () => {   // prepara cada foto de a una: detecta la hoja y arma su vista previa
      for (const [n, x] of L.entries()) {
        if (closed) return;
        prep.textContent = `Preparando ${n + 1} de ${L.length}…`;
        try {
          const f = x.it.file || new File([x.it.blob], 'p.jpg', { type: 'image/jpeg' });
          const c = (await imageCanvases(f, 1600))[0];
          if (x.quad === undefined) x.quad = detectQuad(c) || 'full';
          if (/jpe?g|jfif/i.test(f.type + extOf(f))) x.date = (await jpegInfo(f)).date;
          x.work = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9));
          x.thumb = thumbOf(c, x); c.width = c.height = 0; x.ready = true;
        } catch (e) { x.ready = false; x.name += ' (no se pudo leer)'; }
        if (!closed) draw();
        await sleep(10);
      }
      if (!closed) prep.textContent = L.some(x => x.quad === 'full') ? 'Las fotos sin hoja detectada van completas; tócalas si quieres marcar sus esquinas.' : '';
    })();
  });
}

/* varias fotos → PDF (uno solo o uno por foto), con revisión opcional */
async function convertImages(list, opts, { merge = true, name = '', review = reviewOn() } = {}, prog = () => {}) {
  if (opts.scan && opts.scan !== 'none' && opts.crop !== false && review) {
    prog('Revisa las hojas');
    if (list.length > 1) { const r = await batchReview(list, opts.scan, { go: n => merge ? `Unir ${n} en un PDF` : `Convertir ${n}` }); if (!r) throw new Error('cancelaste la revisión; no convertí nada'); list = r; }
    else if (!await reviewImages(list, opts.scan)) throw new Error('cancelaste la revisión de bordes; no convertí nada');
  }
  const out = []; let errs = [];
  if (merge || list.length === 1) {
    const b = await buildImagesPdf(list, opts, prog); errs = b.errs;
    out.push(await saveOut(b.bytes, name || baseName(list[0].name || (list[0].file && list[0].file.name) || 'fotos'), b.src, prog, b));
  } else {
    for (const it of list) { try { const b = await buildImagesPdf([it], opts, prog); out.push(await saveOut(b.bytes, baseName(it.name || it.file.name), b.src, prog, b)); } catch (e) { errs.push(`${it.name}: ${e.message}`); } }
  }
  out.errors = errs; out.warnings = []; return out;
}

const reviewOn = () => ctx.getS().pdfReview !== false;
const DEF_SCAN = () => { const v = ctx.getS().pdfScan; return ['original', 'bn', 'mejorado', 'none'].includes(v) ? v : 'original'; };

/* =========================================================
   VISOR CON ZOOM (fotos y PDF, antes y después de convertir)
   ========================================================= */
async function viewer({ title = '', bytes = null, image = null }) {
  ensureCss();
  const v = document.createElement('div'); v.className = 'pxViewer';
  v.innerHTML = `<div class="pxVHead"><button class="ib" data-close aria-label="Cerrar">${I.x}</button><b>${esc(title)}</b>${ZOOM_BAR}</div>
    <div class="pxVScroll"><div class="pxVPages"></div></div>`;
  document.body.appendChild(v); document.body.classList.add('pxViewing');
  const sc = v.querySelector('.pxVScroll'), pages = v.querySelector('.pxVPages');
  const close = () => { try { io && io.disconnect(); } catch (e) {} v.remove(); document.body.classList.remove('pxViewing'); if (url) URL.revokeObjectURL(url); try { pj && (pj.loadingTask ? pj.loadingTask.destroy() : pj.cleanup()); } catch (e) {} };
  v.querySelector('[data-close]').onclick = () => { buzz(); close(); };
  v._close = close;
  const baseW = () => Math.min(sc.clientWidth - 16, 900);
  let url = null, pj = null, io = null; const items = [];
  if (image) {
    url = image instanceof Blob ? URL.createObjectURL(image) : null;
    const img = new Image(); img.src = url || (image.toDataURL ? image.toDataURL('image/jpeg', 0.92) : image); await img.decode().catch(() => {});
    const pg = document.createElement('div'); pg.className = 'pg'; pg.appendChild(img); pages.appendChild(pg);
    items.push({ el: pg, ar: (img.naturalHeight || 1) / (img.naturalWidth || 1) });
  } else {
    try { pj = await pdfjsDoc(bytes); } catch (e) { toast('No pude abrir el PDF: ' + e.message, 4000); close(); return; }
    for (let i = 1; i <= pj.numPages; i++) {
      const page = await pj.getPage(i); const vp = page.getViewport({ scale: 1 });
      const pg = document.createElement('div'); pg.className = 'pg'; pg.dataset.n = i;
      pg.innerHTML = `<canvas></canvas><span>${i} / ${pj.numPages}</span>`; pages.appendChild(pg);
      items.push({ el: pg, page, vp, ar: vp.height / vp.width, done: 0, vis: false });
    }
  }
  let z = 1;
  const render = async it => {
    if (!it.page) return;
    const want = Math.min(4096, Math.round(baseW() * z * (window.devicePixelRatio || 1)));
    if (it.done && it.done >= want * 0.92 && it.done <= want * 1.6) return;
    const sc_ = want / it.vp.width, vp = it.page.getViewport({ scale: sc_ });
    if (vp.width * vp.height > 16e6) return;   // límite de memoria del iPhone
    const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    try { await it.page.render({ canvasContext: g, viewport: vp }).promise; } catch (e) { return; }
    const old = it.el.querySelector('canvas'); it.el.replaceChild(c, old); old.width = old.height = 0; it.done = want;
  };
  const layout = () => { const w = baseW() * z; items.forEach(it => { it.el.style.width = w + 'px'; it.el.style.height = w * it.ar + 'px'; }); };
  const apply = (nz, sharp) => { z = nz; layout(); if (sharp) items.filter(it => it.vis).forEach(render); };
  layout();
  if (items.some(it => it.page)) {
    io = new IntersectionObserver(es => es.forEach(e => { const it = items.find(x => x.el === e.target); if (!it) return; it.vis = e.isIntersecting; if (it.vis) render(it); }), { root: sc, rootMargin: '300px' });
    items.forEach(it => io.observe(it.el));
  }
  const zm = zoomer(sc, apply, v.querySelector('.pxZoom span'), { max: 6 });
  bindZoomBar(v, zm);
  window.addEventListener('resize', () => { if (v.isConnected) apply(z, true); });
  return v;
}

/* efecto de escáner sobre un PDF (páginas como imagen); recorte solo si son fotos de hojas */
async function scanPdfBytes(src, efecto, recorte, prog = () => {}) {
  const { PDFDocument } = await need.lib();
  const pj = await pdfjsDoc(src); const out = await PDFDocument.create();
  for (let i = 1; i <= pj.numPages; i++) {
    prog(i, pj.numPages); await sleep(10);
    const page = await pj.getPage(i);
    const vp1 = page.getViewport({ scale: 1 });
    const sc = Math.min(200 / 72, 2400 / Math.max(vp1.width, vp1.height));
    const vp = page.getViewport({ scale: sc });
    const c = whiteCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
    await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise; page.cleanup();
    let r;
    if (recorte) r = scanCanvas(c, { efecto, recorte: true });
    else { applyEffect(c, efecto); r = c; }
    const img = await out.embedJpg(await canvasToJpg(r, 0.86));
    let pw = vp1.width, ph = vp1.height;
    if (recorte && r !== c) { const land = r.width > r.height; [pw, ph] = land ? [841.89, 595.28] : [595.28, 841.89]; const k = Math.min(pw / r.width, ph / r.height); pw = r.width * k; ph = r.height * k; }
    out.addPage([pw, ph]).drawImage(img, { x: 0, y: 0, width: pw, height: ph });
    c.width = c.height = 0; if (r !== c) r.width = r.height = 0;
  }
  try { pj.loadingTask ? pj.loadingTask.destroy() : pj.cleanup(); } catch (e) {}
  return out.save({ useObjectStreams: true });
}
let proApi = null;
async function pro() {
  if (!proApi) {
    const m = await import('./pdf-pro.js');
    proApi = m.make({ ctx: () => ctx, need, pdfjsDoc, saveOut, dialog, menu, esc, whiteCanvas, canvasToJpg, placeOn, baseName, fmtSize, degrees: a => window.PDFLib.degrees(a) });
  }
  return proApi;
}
const progMsg = t => toast(t + '…', 600000);
async function ocrFile(f) {
  const a = await menu('Texto del PDF', [['find', 'Hacerlo buscable (conserva el PDF y agrega el texto)'], ['txt', 'Extraer el texto para copiarlo']]);
  if (!a) return;
  try {
    const P = await pro();
    if (a === 'find') {
      const r = await P.searchable(f, {}, progMsg);
      if (!r.entry) { toast(r.skipped ? 'Ese PDF ya tiene texto; no hizo falta' : 'No encontré páginas para leer', 4000); return; }
      toast(`Listo: ${r.words} palabras leídas en ${r.added} página${r.added > 1 ? 's' : ''}`, 4500); if (ui.tab === 'lib') renderLib();
    } else {
      const r = await P.pdfText(f, {}, progMsg); toast('Listo', 1500); await showText(f.name, r.text);
    }
  } catch (e) { toast('No pude leer el texto: ' + (e.message || e), 5000); }
}
function showText(title, text) {
  return dialog(`<h3>${esc(title)}</h3><textarea class="pxField" id="txOut" style="height:46vh;width:100%;box-sizing:border-box;font-size:13px;line-height:1.4"></textarea>
    <div class="pxRow" style="flex-wrap:wrap"><button class="btn" data-x>Cerrar</button><button class="btn" data-cp>Copiar</button><button class="btn" data-sv>Guardar .txt</button><button class="btn pri" data-pdf>Guardar en PDF</button></div>`, (d, done) => {
    const ta = d.querySelector('#txOut'); ta.value = text;
    d.querySelector('[data-x]').onclick = () => done(null);
    d.querySelector('[data-cp]').onclick = async () => { buzz(); try { await navigator.clipboard.writeText(ta.value); toast('Copiado'); } catch (e) { ta.select(); document.execCommand('copy'); toast('Copiado'); } };
    d.querySelector('[data-sv]').onclick = async () => { buzz(); await ctx.saveBlob(new Blob([ta.value], { type: 'text/plain' }), cleanName(baseName(title)) .replace(/\.pdf$/i, '') + '.txt', 'save'); };
    d.querySelector('[data-pdf]').onclick = async () => { buzz(); try { const P = await pro(); const e = await P.textPdf('', ta.value, baseName(title) + ' texto'); toast('Guardado en Mis PDF: ' + e.name, 3500); done(null); } catch (er) { toast('No pude crear el PDF: ' + er.message, 4000); } };
  });
}
async function signFile(f) {
  try { const P = await pro(); const r = await P.signFlow(f, { prog: progMsg }); if (r && r.entry) { toast(`Firmado: ${r.entry.name}`, 4000); if (ui.tab === 'lib') renderLib(); } }
  catch (e) { toast('No pude firmar: ' + (e.message || e), 5000); }
}
async function tableFile(f) {
  try { const P = await pro(); await P.tableFlow([f], baseName(f.name), progMsg); toast('', 1); } catch (e) { toast('No pude pasarlo a Excel: ' + (e.message || e), 5500); }
}
async function scanFile(f) {
  const ef = await menu('Efecto de escaneo', [['mejorado', 'Mejorado: fondo limpio, colores vivos'], ['bn', 'Blanco y negro: texto nítido, sin sombras'], ['original', 'Original: solo recortar y enderezar']]);
  if (!ef) return;
  let rec = ef === 'original';
  if (!rec) { const a = await menu('¿Las páginas son fotos de hojas?', [['no', 'No, solo aplica el efecto'], ['si', 'Sí, recorta y endereza cada hoja']]); if (!a) return; rec = a === 'si'; }
  let bytes;
  try { bytes = await scanPdfBytes(f.bytes, ef, rec, (i, n) => toast(`Escaneando página ${i} de ${n}…`, 60000)); }
  catch (e) { toast('No pude aplicar el efecto: ' + e.message, 5000); return; }
  const fin = autoOn() && bytes.byteLength > AUTO_FROM ? (await fitUnder(bytes)).bytes : bytes;
  await saveResult(f, fin, ef === 'bn' ? 'escaneado BN' : 'escaneado', `Listo: ${fmtSize(fin.byteLength)}`);
}
const EFECTO = v => { v = String(v || '').toLowerCase(); return /negro|b\/?n|bw|gris/.test(v) ? 'bn' : /mejor|enhan|color/.test(v) ? 'mejorado' : /orig|endere|recto/.test(v) ? 'original' : /no|sin|ningun|tal cual|none/.test(v) ? 'none' : v ? 'mejorado' : 'none'; };

export function init(c) { ctx = c; }

function pageList(spec, total) {
  let t = String(spec == null ? 'todas' : spec).toLowerCase().trim()
    .replace(/todas?|todo|all/g, '1-fin').replace(/[úu]ltima|last/g, String(total)).replace(/primera|first/g, '1')
    .replace(/\s+(y|a|al|hasta)\s+/g, m => /y/.test(m) ? ',' : '-').replace(/p[áa]g(inas?|s?\.?)/g, '')
    .replace(/(^|,)\s*(fin|final|end)\b/g, `$1${total}`);
  const { out, bad } = parseRanges(t, total);
  if (bad.length || !out.length) throw new Error(`no entendí las páginas "${spec}" (el PDF tiene ${total})`);
  return out;
}
async function loadPdf(bytes) {
  const { PDFDocument } = await need.lib();
  try { return await PDFDocument.load(bytes, { ignoreEncryption: true }); }
  catch (e) { throw new Error('no pude abrir ese PDF (¿tiene contraseña o está dañado?)'); }
}
async function copyIdx(src, idxs) {
  const { PDFDocument } = await need.lib();
  const out = await PDFDocument.create();
  (await out.copyPages(src, idxs)).forEach(p => out.addPage(p));
  return out.save();
}
const asFile = it => it instanceof Blob ? it : new File([it.bytes], it.name || 'documento.pdf', { type: 'application/pdf' });

export const ops = {
  kindOf, KIND_LABEL, fmtSize, baseName, cleanName, fitUnder, AUTO_FROM, AUTO_MAX,
  async get(id) { await Store.open(); return Store.get(id); },
  async recent(n = 8) { await Store.open(); return (await Store.all()).sort((a, b) => b.updated - a.updated).slice(0, n); },
  alCambiar(f) { Store.aviso = f; }, async metas() { await Store.open(); return Store.metas(); }, async poner(e) { await Store.open(); await Store.put(e); }, async borrar(id) { await Store.open(); await Store.del(id); },
  async importEntry(e) { await Store.open(); if (await Store.get(e.id)) return false; await Store.put(e); return true; },
  async importPdf(file) { return addToLibrary(new Uint8Array(await file.arrayBuffer()), baseName(file.name)); },

  /* items: File o entrada de la biblioteca */
  async convert(items, o = {}, prog = () => {}) {
    const S0 = ctx.getS();
    const opts = { size: 'a4', orient: 'auto', fit: FIT_HINT[S0.pdfFit] ? S0.pdfFit : 'fill', cloud: false, excelPortrait: false, ...o };
    if (o.ajuste) opts.fit = /marg/i.test(o.ajuste) ? 'margin' : /complet|enter|sin rec/i.test(o.ajuste) ? 'whole' : 'fill';
    if (o.orientacion) opts.orient = /^h/i.test(o.orientacion) ? 'h' : /^v/i.test(o.orientacion) ? 'v' : 'auto';
    // fotos de documentos: siempre se enderezan (recorte y perspectiva) con el efecto elegido; "ninguno" deja la foto tal cual
    opts.scan = o.efecto ? EFECTO(o.efecto) : DEF_SCAN(); opts.crop = o.recorte !== false;
    // solo fotos: constructor de una pasada (rápido, liviano y con revisión en cuadrícula)
    if (items.length && items.every(it => it instanceof Blob && kindOf(asFile(it)) === 'img')) {
      lastWarn = [];
      return convertImages(items.map(it => ({ file: asFile(it), name: it.name })), opts, { merge: o.merge !== false, name: o.name, review: o.revisar != null ? o.revisar : reviewOn() }, prog);
    }
    const imgs = items.filter(it => it instanceof Blob && kindOf(asFile(it)) === 'img').map(it => ({ src: it, file: asFile(it), quad: o.quads && o.quads.get ? o.quads.get(it) : undefined }));
    if (opts.scan !== 'none' && opts.crop && imgs.length && (o.revisar != null ? o.revisar : reviewOn())) {
      prog('Revisa los bordes de la hoja');
      if (!await reviewImages(imgs, opts.scan)) throw new Error('cancelaste la revisión de bordes; no convertí nada');
    }
    const quadOf = it => { const r = imgs.find(x => x.src === it); return r ? r.quad : undefined; };
    const done = [], errs = []; lastWarn = [];
    for (const [i, it] of items.entries()) {
      prog(`Convirtiendo ${i + 1} de ${items.length}: ${it.name}`);
      try { done.push({ name: it.name, size: it.size || (it.bytes && it.bytes.byteLength) || 0, bytes: it.bytes && !(it instanceof Blob) ? it.bytes : await fileToPdf(asFile(it), { ...opts, quad: quadOf(it) }, s => prog(`${it.name}: ${s}`)) }); }
      catch (e) { errs.push(`${it.name}: ${e.message || e}`); }
    }
    if (!window.__pxKeep) clearStage();
    if (!done.length) throw new Error(errs.join('; ') || 'no pude convertir nada');
    let out;
    if (o.merge !== false && done.length > 1) out = [await saveOut(await mergePdfs(done.map(d => d.bytes)), o.name || baseName(done[0].name), done.reduce((a, d) => a + (d.size || 0), 0), prog)];
    else { out = []; for (const d of done) out.push(await saveOut(d.bytes, done.length === 1 && o.name ? o.name : baseName(d.name), d.size || 0, prog)); }
    out.errors = errs; out.warnings = lastWarn.slice(); return out;
  },
  async extract(f, spec, name) {
    const src = await loadPdf(f.bytes); const rs = pageList(spec, src.getPageCount());
    const idx = rs.flatMap(r => r.idx);
    return saveOut(await copyIdx(src, idx), name || `${baseName(f.name)} pág ${compactRanges(idx.map(i => i + 1))}`, f.size);
  },
  async remove(f, spec, name) {
    const src = await loadPdf(f.bytes); const n = src.getPageCount();
    const del = new Set(pageList(spec, n).flatMap(r => r.idx));
    const keep = [...Array(n).keys()].filter(i => !del.has(i));
    if (!keep.length) throw new Error('no puedo eliminar todas las páginas');
    return saveOut(await copyIdx(src, keep), name || `${baseName(f.name)} sin pág ${compactRanges([...del].map(i => i + 1))}`, f.size);
  },
  async rotate(f, spec, deg = 90, name) {
    const { degrees } = await need.lib();
    const doc = await loadPdf(f.bytes); const pages = doc.getPages();
    const d = ((Math.round((+deg || 90) / 90) * 90) % 360 + 360) % 360;
    pageList(spec, pages.length).flatMap(r => r.idx).forEach(i => pages[i].setRotation(degrees(((pages[i].getRotation().angle || 0) + d) % 360)));
    return saveOut(await doc.save(), name || `${baseName(f.name)} rotado`, f.size);
  },
  async split(f, o = {}) {
    const src = await loadPdf(f.bytes); const n = src.getPageCount(); const base = o.nombre || baseName(f.name);
    let groups;
    if (o.cada) { const k = Math.max(1, parseInt(o.cada, 10) || 1); groups = []; for (let i = 0; i < n; i += k) groups.push([...Array(Math.min(k, n - i)).keys()].map(j => i + j)); }
    else groups = pageList(o.rangos || '1-fin', n).map(r => r.idx);
    if (groups.length > 60) throw new Error(`saldrían ${groups.length} archivos; pide grupos más grandes`);
    const out = [];
    for (const g of groups) out.push(await saveOut(await copyIdx(src, g), `${base} pág ${compactRanges(g.map(i => i + 1))}`, f.size));
    return out;
  },
  async merge(list, name) { return saveOut(await mergePdfs(list.map(f => f.bytes)), name || baseName(list[0].name) + ' unido', list.reduce((a, f) => a + f.size, 0)); },
  async compress(f, lvl, prog = () => {}) {
    if (!lvl || /auto|correo|1 ?mb/i.test(lvl)) {
      const r = await fitUnder(f.bytes, prog);
      if (!r.changed || r.after >= f.size * 0.97) return { entry: null, before: f.size, after: r.after, level: 'auto' };
      return { entry: await addToLibrary(r.bytes, baseName(f.name) + ' comprimido'), before: f.size, after: r.after, level: 'auto' };
    }
    const L = { ligera: 'lite', lite: 'lite', media: 'mid', mid: 'mid', fuerte: 'high', high: 'high' }[String(lvl).toLowerCase()] || 'mid';
    const bytes = await compressBytes(f.bytes, L, (i, n) => prog(`Comprimiendo página ${i} de ${n}`));
    if (bytes.byteLength >= f.size * 0.97) return { entry: null, before: f.size, after: bytes.byteLength, level: L };
    return { entry: await addToLibrary(bytes, baseName(f.name) + ' comprimido'), before: f.size, after: bytes.byteLength, level: L };
  },
  async number(f, o = {}) {
    const fmt = { n: 'n', pn: 'pn', pnt: 'pnt', nt: 'nt' }[o.formato] || 'pnt';
    const pos = { bc: 'bc', br: 'br', tr: 'tr' }[o.posicion] || 'bc';
    return saveOut(await numberBytes(f.bytes, { fmt, pos, skip: !!o.saltar_caratula, start: parseInt(o.inicio, 10) || 1 }), baseName(f.name) + ' numerado', f.size);
  },
  async rename(f, name) { f.name = cleanName(name); f.updated = Date.now(); await Store.put(f); return f; },
  async edit(f, page) {
    open(ctx, { tab: 'lib' }); await openEditor(f.id);
    const p = ED && ED.pages[Math.max(0, Math.min(ED.pages.length - 1, (parseInt(page, 10) || 1) - 1))];
    if (page && p) annotate(p.k);
  },
  async thumb(f, max = 180) {
    try {
      const pj = await pdfjsDoc(f.bytes); const page = await pj.getPage(1);
      const v0 = page.getViewport({ scale: 1 }); const vp = page.getViewport({ scale: max / Math.max(v0.width, v0.height) });
      const c = whiteCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      const url = c.toDataURL('image/jpeg', 0.8); try { pj.loadingTask ? pj.loadingTask.destroy() : pj.cleanup(); } catch (e) {}
      return url;
    } catch (e) { return ''; }
  },
  save(f, mode) { return ctx.saveBlob(new Blob([f.bytes], { type: 'application/pdf' }), f.name, mode); },
  /* v2.5: OCR local, firma y sello, tablas a Excel, texto a PDF */
  async ocr(f, modo = 'buscable', prog = () => {}) { const P = await pro(); if (/extra|texto|copi/i.test(modo) && !/buscable/i.test(modo)) return { text: (await P.pdfText(f, {}, prog)).text }; const r = await P.searchable(f, {}, prog); return r; },
  async imageText(file) { return (await pro()).imageText(file); },
  async pages(bytes, prog) { return (await pro()).pdfPages({ bytes }, prog); },
  async textFor(f, prog = () => {}) { return (await pro()).pdfText(f, {}, prog); },
  showText,
  async sign(f, o = {}) { return (await pro()).signFlow(f, o); },
  async table(items, name, prog = () => {}) { return (await pro()).tableFlow(items, name, prog); },
  async textPdf(title, text, name) { return (await pro()).textPdf(title, text, name); },
  async sigStatus() { return (await pro()).hasSig(); },
  async sigClear() { return (await pro()).clearSig(); },
  async sigEdit() { const P = await pro(); const u = await P.sigPad(); if (u && ctx.kv) await ctx.kv.set('signature', u); return !!u; },
  /* efecto de escáner sobre un PDF de la biblioteca */
  async scan(f, efecto, recorte = false, prog = () => {}) {
    const ef = EFECTO(efecto); if (ef === 'none') throw new Error('dime qué efecto quieres: original, blanco y negro o mejorado');
    const b = await scanPdfBytes(f.bytes, ef, recorte || ef === 'original', (i, n) => prog(`Escaneando página ${i} de ${n}`));
    return saveOut(b, `${baseName(f.name)} escaneado${ef === 'bn' ? ' BN' : ''}`, Math.max(f.size, b.byteLength), prog);
  },
  /* páginas fotografiadas con la cámara (lienzos) a un PDF escaneado */
  async scanPages(pages, efecto, name, prog = () => {}) {
    const ef = EFECTO(efecto) === 'none' ? 'original' : EFECTO(efecto);
    const b = await buildImagesPdf(pages.map((p, i) => ({ blob: p.blob, name: `Página ${i + 1}`, quad: p.quad || 'full', rot: p.rot })), { size: 'a4', orient: 'auto', fit: 'fill', scan: ef, crop: true }, t => prog('Escaneando: ' + t));
    return saveOut(b.bytes, name || `Escaneo ${new Date().toLocaleDateString('es-PE').replace(/\//g, '-')}`, b.src, prog, b);
  },
  detectQuad, scanCanvas,
  /* visor con zoom: entrada de la biblioteca, File/Blob de imagen o PDF, o lienzo */
  async view(x, title) {
    if (x && x.bytes && !(x instanceof Blob)) return viewer({ title: title || x.name, bytes: x.bytes });
    if (x instanceof Blob) {
      const f = asFile(x);
      if (kindOf(f) === 'pdf') return viewer({ title: title || f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
      return viewer({ title: title || f.name, image: (await imageCanvases(f))[0] });
    }
    return viewer({ title: title || 'Foto', image: x });
  },
  /* páginas de la cámara: revisar bordes antes de escanear (devuelve false si cancelas) */
  async reviewPages(pages, efecto) {
    if (!reviewOn()) return true;
    if (pages.length > 1) {
      const r = await batchReview(pages.map((p, i) => ({ blob: p.blob, canvas: p.canvas, name: `Página ${i + 1}`, quad: Array.isArray(p.quad) ? p.quad : (p.quad === 'full' ? 'full' : undefined), _p: p })), efecto, { title: `Revisa las ${pages.length} páginas`, go: n => `Escanear ${n} página${n > 1 ? 's' : ''}` });
      if (!r) return false;
      const sel = r.map(x => { x._p.quad = x.quad; x._p.rot = x.rot; return x._p; });
      pages.splice(0, pages.length, ...sel);
      return true;
    }
    for (const [i, p] of pages.entries()) {
      const src = p.canvas || (await imageCanvases(new File([p.blob], 'pagina.jpg', { type: 'image/jpeg' })))[0];
      const r = await cornerDialog(src, Array.isArray(p.quad) ? p.quad : null, efecto, { title: pages.length > 1 ? `Revisa la página ${i + 1} de ${pages.length}` : 'Revisa la hoja', next: i < pages.length - 1 ? 'Siguiente' : 'Escanear' });
      if (!p.canvas) src.width = src.height = 0;
      if (r === null || r === undefined) return false;
      p.quad = r;
    }
    return true;
  },
  closeViewer() { const v = document.querySelector('.pxViewer'); if (v && v._close) { v._close(); return true; } return false; },
  openLibrary() { open(ctx, { tab: 'lib' }); }
};

/* =========================================================
   API pública
   ========================================================= */
function close() { $p('#pdfView').classList.remove('open'); }
export function open(c, opts = {}) {
  ctx = c; build();
  $p('#pdfView').classList.add('open');
  setTab(opts.tab || ui.tab);
  if (opts.files && opts.files.length) { setTab('conv'); addFiles(opts.files); }
}
export const _test = { editCorners, scanPdfBytes, prepDocx, applyMarks, fixVectorImages, paginate, fitWidth, freeze, officeFonts, parseRanges, compactRanges, cleanName, kindOf, fileToPdf, mergePdfs, addToLibrary, Store, need, openEditor, buildPdf, getED: () => ED, compressFile, numberFile, placeOn };
