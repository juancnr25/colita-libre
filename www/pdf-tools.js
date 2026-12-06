/* =========================================================
   Colita · Herramientas PDF
   Convierte Word, PowerPoint, Excel, imágenes y texto a PDF,
   y permite cortar, unir, reordenar, rotar, anotar, cambiar texto,
   comprimir, numerar y renombrar.
   Todo corre en el celular; CloudConvert es opcional.
   Se carga a pedido desde index.html: import('./pdf-tools.js')
   ========================================================= */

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
      pdfjsMod = await import(V + 'pdfjs/pdf.min.mjs');
      pdfjsMod.GlobalWorkerOptions.workerSrc = new URL(V + 'pdfjs/pdf.worker.min.mjs', location.href).href;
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
  put: f => Store.tx('readwrite', s => s.put(f)),
  del: id => Store.tx('readwrite', s => s.delete(id))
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
  const info = { o: 1, w: 0, h: 0 };
  try {
    const b = new DataView(await file.slice(0, 262144).arrayBuffer());
    if (b.getUint16(0) !== 0xFFD8) return info;
    let o = 2;
    while (o < b.byteLength - 9) {
      const m = b.getUint16(o); if ((m & 0xFF00) !== 0xFF00) break;
      const len = b.getUint16(o + 2);
      if (m === 0xFFE1 && b.getUint32(o + 4) === 0x45786966) {
        const t = o + 10, le = b.getUint16(t) === 0x4949, ifd = t + b.getUint32(t + 4, le), n = b.getUint16(ifd, le);
        for (let i = 0; i < n; i++) { const e = ifd + 2 + i * 12; if (b.getUint16(e, le) === 0x0112) { info.o = b.getUint16(e + 8, le); break; } }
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
async function imageCanvases(file) {
  const e = extOf(file);
  if (e === 'heic' || e === 'heif' || /hei[cf]/.test(file.type)) {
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
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    let c = fitCanvas(bmp); const bw = bmp.width, bh = bmp.height; bmp.close && bmp.close();
    c = await fixExif(file, c, bw, bh);
    return [c];
  } catch (err) {
    const url = URL.createObjectURL(file);
    try { const img = new Image(); img.src = url; await img.decode(); return [fitCanvas(img)]; }
    catch (e2) { throw new Error('No pude leer la imagen ' + file.name); }
    finally { URL.revokeObjectURL(url); }
  }
}

/* pinta lienzos (páginas rasterizadas) dentro de un PDF nuevo */
async function canvasesToPdf(canvases, opts, mode = 'image') {
  const { PDFDocument } = await need.lib();
  const pdf = await PDFDocument.create();
  for (const c of canvases) {
    const jpg = await pdf.embedJpg(await canvasToJpg(c, mode === 'image' ? 0.9 : 0.88));
    if (mode === 'doc') { // páginas de documento: el lienzo ya trae su tamaño de hoja
      const p = pdf.addPage([c.pw, c.ph]); p.drawImage(jpg, { x: 0, y: 0, width: c.pw, height: c.ph }); continue;
    }
    const iw = c.width * 0.75, ih = c.height * 0.75;
    const [pw, ph] = pageFor(opts, iw, ih);
    const m = opts.size === 'auto' ? 0 : (opts.margin ? 28 : 0);
    const s = Math.min((pw - 2 * m) / iw, (ph - 2 * m) / ih, opts.size === 'auto' ? 1 : 99);
    const w = iw * s, h = ih * s;
    const p = pdf.addPage([pw, ph]);
    p.drawImage(jpg, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
  }
  return pdf.save();
}

/* zona de render oculta para Word, PowerPoint y Excel */
function stage() {
  let s = $p('#pxStage');
  if (!s) { s = document.createElement('div'); s.id = 'pxStage'; document.documentElement.appendChild(s); }
  s.innerHTML = ''; return s;
}
const clearStage = () => { const s = $p('#pxStage'); if (s) s.innerHTML = ''; };

async function snap(el, scale = 2) {
  const h2c = await need.h2c();
  return h2c(el, { scale, backgroundColor: '#ffffff', useCORS: true, logging: false, windowWidth: Math.max(el.scrollWidth, 1200) });
}

async function wordToPdf(file, opts, prog) {
  const docx = await need.docx(); const st = stage();
  st.style.width = 'auto';
  await docx.renderAsync(await file.arrayBuffer(), st, null, {
    className: 'docx', inWrapper: true, breakPages: true, ignoreLastRenderedPageBreak: false,
    renderHeaders: true, renderFooters: true, renderFootnotes: true, useBase64URL: true, experimental: true
  });
  await document.fonts.ready; await sleep(60);
  const secs = [...st.querySelectorAll('section.docx')];
  if (!secs.length) throw new Error('El Word no tiene páginas legibles');
  const pages = [];
  for (let i = 0; i < secs.length; i++) {
    prog(`página ${i + 1} de ${secs.length}`);
    const c = await snap(secs[i]); c.pw = secs[i].offsetWidth * 0.75; c.ph = secs[i].offsetHeight * 0.75; pages.push(c);
  }
  clearStage();
  return canvasesToPdf(pages, opts, 'doc');
}

async function pptToPdf(file, opts, prog) {
  const pp = await need.pptx(); const st = stage();
  const box = document.createElement('div'); st.appendChild(box);
  const W = 1280, H = 720;
  const viewer = pp.init(box, { width: W, height: H, mode: 'list' });
  await viewer.preview(await file.arrayBuffer());
  await document.fonts.ready; await sleep(300);
  // cada diapositiva es un hijo directo del contenedor de la lista
  let slides = [...box.querySelectorAll('.pptx-preview-slide-wrapper')];
  if (!slides.length) slides = [...box.querySelectorAll('[class*="slide-wrapper"],[class*="slide"]')].filter(el => el.offsetWidth >= W * 0.9 && el.offsetHeight > 100 && !el.parentElement.closest('[class*="slide-wrapper"]'));
  if (!slides.length) throw new Error('No pude leer las diapositivas');
  const pages = [];
  for (let i = 0; i < slides.length; i++) {
    prog(`diapositiva ${i + 1} de ${slides.length}`);
    const el = slides[i]; const c = await snap(el, 1.6);
    c.pw = 792; c.ph = 792 * el.offsetHeight / el.offsetWidth; pages.push(c);
  }
  try { viewer.destroy(); } catch (e) {}
  clearStage();
  return canvasesToPdf(pages, opts, 'doc');
}

async function excelToPdf(file, opts, prog) {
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
  if (k === 'img') return canvasesToPdf(await imageCanvases(file), opts, 'image');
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
.pxHead h2{flex:1;margin:0;font-size:18px;color:var(--amber2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pxTabs{display:flex;gap:6px;padding:0 12px 8px}
.pxTabs button{flex:1;border:1px solid var(--line);background:var(--panel);color:var(--mut);border-radius:12px;padding:9px;font-size:14px}
.pxTabs button.on{background:var(--amber);border-color:var(--amber);color:var(--onacc);font-weight:700}
.pxBody{flex:1;overflow-y:auto;overscroll-behavior:contain;padding:4px 12px calc(16px + var(--sab))}
.pxDrop{display:grid;place-items:center;text-align:center;gap:6px;border:2px dashed var(--line);border-radius:16px;padding:22px 12px;color:var(--mut);cursor:pointer}
.pxDrop b{color:var(--amber2);font-size:16px}
.pxDrop.over{border-color:var(--amber);background:var(--accglow)}
.pxList{margin-top:10px}
.pxItem{display:flex;align-items:center;gap:10px;padding:9px 10px;border:1px solid var(--line);border-radius:12px;background:var(--panel);margin-bottom:7px}
.pxItem .tag{font:11px var(--mono);padding:3px 7px;border-radius:7px;background:var(--code);color:var(--cyan2);flex:none}
.pxItem .tag.bad{color:var(--etxt);background:var(--ebg)}
.pxItem .nm{flex:1;min-width:0}
.pxItem .nm b{display:block;font-size:14px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pxItem .nm span{font:12px var(--mono);color:var(--mut)}
.pxItem .nm span.err{color:var(--bad)}
.pxMini{width:34px;height:34px;border-radius:10px;border:1px solid var(--line);background:var(--bg2);display:grid;place-items:center;flex:none;padding:0;color:var(--txt)}
.pxMini svg{width:17px;height:17px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.pxOpts{margin-top:12px;border:1px solid var(--line);border-radius:14px;padding:4px 12px 12px;background:var(--panel)}
.pxOpts label{display:block;font-size:13px;color:var(--mut);margin:10px 0 5px}
.pxOpts input[type=text],.pxOpts input[type=password],.pxField{width:100%;background:var(--bg);border:1px solid var(--line);border-radius:10px;padding:10px 12px;outline:none;color:var(--txt);font-size:15px}
.pxSeg{display:flex;gap:6px;flex-wrap:wrap}
.pxSeg button{flex:1;min-width:70px;border:1px solid var(--line);background:var(--bg2);color:var(--mut);border-radius:10px;padding:8px 6px;font-size:13px}
.pxSeg button.on{border-color:var(--amber);color:var(--amber2);font-weight:700;box-shadow:0 0 0 1px var(--amber) inset}
.pxRow{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
.pxRow .btn{flex:1;min-width:120px}
.pxBar{position:sticky;bottom:0;padding:10px 0 0;background:linear-gradient(transparent,var(--bg) 30%)}
.pxBar .btn{width:100%;padding:13px;font-size:16px}
.pxProg{height:6px;border-radius:9px;background:var(--line);overflow:hidden;margin-top:8px;display:none}
.pxProg i{display:block;height:100%;width:0;background:var(--amber);transition:width .3s}
.pxEmpty{color:var(--mut);text-align:center;padding:30px 10px;font-size:14px}
.pxCheck{width:22px;height:22px;accent-color:var(--amber);flex:none}
details.pxAdv{margin-top:10px}
details.pxAdv summary{color:var(--mut);font-size:13px;cursor:pointer;padding:6px 0}
.pxHint{font-size:12px;color:var(--mut);margin-top:5px}
.pxHint a{color:var(--cyan2)}
/* editor de páginas */
#pxEd{position:fixed;inset:0;z-index:31;background:var(--bg);display:none;flex-direction:column;padding:var(--sat) var(--sar) 0 var(--sal)}
#pxEd.open{display:flex}
.pxTools{display:flex;gap:6px;overflow-x:auto;padding:0 12px 8px;scrollbar-width:none}
.pxTools::-webkit-scrollbar{display:none}
.pxTools button{flex:none;display:flex;flex-direction:column;align-items:center;gap:3px;border:1px solid var(--line);background:var(--panel);color:var(--txt);
  border-radius:12px;padding:7px 9px;font-size:11px;min-width:62px}
.pxTools button svg{width:19px;height:19px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.pxTools button:disabled{opacity:.35}
.pxSelInfo{padding:0 14px 6px;font:12px var(--mono);color:var(--mut)}
.pxGrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:10px}
.pxPg{position:relative;border:2px solid var(--line);border-radius:10px;background:var(--panel);padding:6px 6px 22px;cursor:pointer;user-select:none}
.pxPg.sel{border-color:var(--amber);box-shadow:0 0 0 2px var(--accring)}
.pxPg .th{aspect-ratio:1/1.3;display:grid;place-items:center;overflow:hidden;background:#fff;border-radius:5px}
.pxPg .th canvas{max-width:100%;max-height:100%;transition:transform .25s;box-shadow:0 1px 4px rgba(0,0,0,.3)}
.pxPg .n{position:absolute;left:0;right:0;bottom:3px;text-align:center;font:12px var(--mono);color:var(--mut)}
.pxPg .dot{position:absolute;top:4px;right:4px;width:22px;height:22px;border-radius:50%;background:var(--amber);color:var(--onacc);font:700 12px var(--mono);display:none;place-items:center}
.pxPg.sel .dot{display:grid}
.pxPg .ann{position:absolute;top:4px;left:4px;font:10px var(--mono);background:var(--cyan);color:#001;padding:1px 5px;border-radius:6px}
/* diálogos */
.pxDlg{position:fixed;inset:0;z-index:40;background:var(--scrim);display:grid;place-items:end center}
@media(min-width:720px){.pxDlg{place-items:center}}
.pxDlg .box{width:min(560px,100%);background:var(--bg2);border:1px solid var(--line);border-radius:18px 18px 0 0;padding:16px calc(16px + var(--sar)) calc(18px + var(--sab)) calc(16px + var(--sal));max-height:90vh;overflow-y:auto}
@media(min-width:720px){.pxDlg .box{border-radius:18px}}
.pxDlg h3{margin:0 0 10px;color:var(--amber2);font-size:17px}
.pxDlg p{margin:0 0 10px;color:var(--mut);font-size:14px}
.pxDlg label{display:block;font-size:13px;color:var(--mut);margin:10px 0 5px}
.pxMenu button{display:block;width:100%;text-align:left;border:0;border-bottom:1px solid var(--line);background:transparent;color:var(--txt);padding:13px 4px;font-size:15px}
.pxMenu button.danger{color:var(--bad)}
/* anotador */
#pxAnn{position:fixed;inset:0;z-index:35;background:#1b1b1b;display:none;flex-direction:column;padding:var(--sat) var(--sar) 0 var(--sal)}
#pxAnn.open{display:flex}
#pxAnn .pxHead h2{color:#fbbf24}
#pxAnn .wrapC{flex:1;overflow:auto;display:flex;justify-content:center;align-items:flex-start;padding:10px;touch-action:none}
#pxAnn .wrapC.pan{touch-action:pan-x pan-y}
#pxAnn .layer{position:relative;box-shadow:0 2px 14px rgba(0,0,0,.6)}
#pxAnn canvas{display:block}
#pxAnn canvas.ov{position:absolute;inset:0}
.pxAnnBar{background:#0d0d0d;border-top:1px solid #333;padding:8px 10px calc(10px + var(--sab));display:flex;flex-direction:column;gap:8px}
.pxAnnBar .r{display:flex;gap:6px;overflow-x:auto;align-items:center}
.pxAnnBar button{flex:none;border:1px solid #333;background:#181818;color:#eee;border-radius:10px;padding:8px 11px;font-size:13px}
.pxAnnBar button.on{border-color:#f59e0b;color:#fbbf24;box-shadow:0 0 0 1px #f59e0b inset}
.pxAnnBar .col{width:28px;height:28px;padding:0;border-radius:50%}
.pxAnnBar .col.on{outline:3px solid #fbbf24;outline-offset:2px}
/* render oculto de Office */
#pxStage{position:absolute;left:0;top:0;z-index:-5;pointer-events:none;background:#fff;color:#000}
#pxStage .pxSheet{display:inline-block;background:#fff;padding:6px;font:12px Arial,Helvetica,sans-serif;color:#000}
#pxStage .pxSheetName{font:bold 13px Arial,Helvetica,sans-serif;margin:0 0 6px;color:#333}
#pxStage table{border-collapse:collapse}
#pxStage td,#pxStage th{border:1px solid #b9b9b9;padding:3px 7px;white-space:nowrap;vertical-align:top;font:13px Arial,Helvetica,sans-serif;color:#000;background:#fff}
#pxStage tr:first-child td{background:#eef2f7;font-weight:bold}
`;

const I = {
  back: '<svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>',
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

let ui = { tab: 'conv', queue: [], opts: { size: 'a4', orient: 'auto', margin: true, merge: true, name: '', cloud: false, excelPortrait: false } };

function build() {
  if ($p('#pdfView')) return;
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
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
  const body = $p('#pxBody');
  body.innerHTML = `
    <div class="pxDrop" id="pxDrop"><b>Elegir archivos</b>
      <span>Word, PowerPoint, Excel, imágenes (JPG, PNG, HEIC, WEBP, TIFF, SVG…), texto o PDF</span></div>
    <div class="pxList" id="pxQ">${ui.queue.length ? '' : ''}</div>
    <div class="pxOpts">
      <label for="pxName">Nombre del PDF</label>
      <input type="text" id="pxName" placeholder="${esc(ui.queue[0] ? baseName(ui.queue[0].file.name) : 'documento')}" value="${esc(o.name)}" autocomplete="off">
      <label>Resultado</label>
      <div class="pxSeg" data-k="merge"><button data-v="1">Un solo PDF</button><button data-v="0">Un PDF por archivo</button></div>
      <label>Tamaño de hoja (imágenes y texto)</label>
      <div class="pxSeg" data-k="size"><button data-v="a4">A4</button><button data-v="carta">Carta</button><button data-v="oficio">Oficio</button><button data-v="auto">Igual a la imagen</button></div>
      <label>Margen en imágenes</label>
      <div class="pxSeg" data-k="margin"><button data-v="1">Con margen</button><button data-v="0">Sin margen</button></div>
      <label>Hojas de Excel</label>
      <div class="pxSeg" data-k="excelPortrait"><button data-v="0">Horizontal</button><button data-v="1">Vertical</button></div>
      <label>Orientación de la hoja (fotos e imágenes)</label>
      <div class="pxSeg" data-k="orient"><button data-v="auto">Según cada foto</button><button data-v="v">Siempre vertical</button><button data-v="h">Siempre horizontal</button></div>
      <div class="sw" style="border:0;display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:12px"><span style="font-size:14px">Si pesa más de 2 MB, entregar el PDF optimizado por debajo de 1 MB</span><input type="checkbox" id="pxAuto" class="pxCheck"${ctx.getS().pdfAuto !== false ? ' checked' : ''}></div>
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
      b.onclick = () => { buzz(); o[k] = typeof o[k] === 'boolean' ? b.dataset.v === '1' : b.dataset.v; renderConvOpts(); };
    });
  });
  $p('#pxName').oninput = e => { o.name = e.target.value; };
  $p('#pxCK').oninput = e => ctx.setS('pdfCloudKey', e.target.value.trim());
  $p('#pxCloud').onchange = e => { o.cloud = e.target.checked; };
  $p('#pxAuto').onchange = e => { buzz(); ctx.setS('pdfAuto', e.target.checked); };
  $p('#pxGo').onclick = convertQueue;
}
function renderConvOpts() {
  const o = ui.opts;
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
  if (!ui.queue.length) { q.innerHTML = ''; return; }
  q.innerHTML = ui.queue.map((it, i) => {
    const bad = it.kind === 'unknown' || (it.kind === 'cloud' && !(ctx.getS().pdfCloudKey || '').trim());
    return `<div class="pxItem" data-id="${it.id}">
      <span class="tag${bad ? ' bad' : ''}">${esc(KIND_LABEL[it.kind])}</span>
      <div class="nm"><b>${esc(it.file.name)}</b><span class="${it.err ? 'err' : ''}">${esc(it.err || it.status || fmtSize(it.file.size))}</span></div>
      <button class="pxMini" data-a="up" aria-label="Subir"${i === 0 ? ' disabled' : ''}>${I.up}</button>
      <button class="pxMini" data-a="down" aria-label="Bajar"${i === ui.queue.length - 1 ? ' disabled' : ''}>${I.down}</button>
      <button class="pxMini" data-a="rm" aria-label="Quitar">${I.x}</button></div>`;
  }).join('');
  q.querySelectorAll('.pxItem').forEach(row => row.querySelectorAll('button').forEach(b => b.onclick = () => {
    buzz(); const i = ui.queue.findIndex(x => x.id === row.dataset.id);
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
  const results = []; const o = ui.opts; let done = 0;
  for (const it of ui.queue) {
    go.textContent = `Convirtiendo ${done + 1} de ${ui.queue.length}…`;
    try {
      setRowStatus(it, 'convirtiendo…');
      const bytes = await fileToPdf(it.file, o, s => setRowStatus(it, s));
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
    </div>
    <div class="pxList">${files.length ? files.map(f => `
      <div class="pxItem" data-id="${f.id}">
        <input type="checkbox" class="pxCheck" aria-label="Seleccionar"${libSel.has(f.id) ? ' checked' : ''}>
        <div class="nm" data-a="open"><b>${esc(f.name)}</b><span>${f.pages || '?'} págs. · ${fmtSize(f.size)} · ${new Date(f.updated).toLocaleDateString('es-PE', { day: '2-digit', month: 'short' })}</span></div>
        <button class="pxMini" data-a="open" aria-label="Abrir editor">${I.open}</button>
        <button class="pxMini" data-a="menu" aria-label="Más opciones">${I.dots}</button>
      </div>`).join('') : '<div class="pxEmpty">Aquí aparecen los PDF que conviertas, cortes o importes.</div>'}</div>`;
  $p('#pxImp').onclick = () => { buzz(); $p('#pxInPdf').click(); };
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
    ['cmp', 'Comprimir'], ['num', 'Numerar páginas'],
    ['save', 'Guardar en el teléfono'], ['share', 'Compartir'], ['dup', 'Duplicar'], ['del', 'Eliminar', 'danger']]);
  if (!a) return;
  if (a === 'open') return openEditor(f.id);
  if (a === 'ren') return renameFile(f);
  if (a === 'cut') { await openEditor(f.id); return splitDialog(); }
  if (a === 'cmp') return compressFile(f);
  if (a === 'num') return numberFile(f);
  if (a === 'save' || a === 'share') return ctx.saveBlob(new Blob([f.bytes], { type: 'application/pdf' }), f.name, a);
  if (a === 'dup') { await addToLibrary(f.bytes, baseName(f.name) + ' copia'); return renderLib(); }
  if (a === 'del') {
    if (!(await confirmBox('Eliminar PDF', `Se borra "${f.name}" de Colita. Las copias que guardaste en el teléfono no se tocan.`, 'Eliminar'))) return;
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
      for (;;) {
        for (const q of [0.86, 0.8, 0.74, 0.68, 0.62]) { jpg = await canvasToJpg(c, q); if (jpg.byteLength <= budget) break; }
        if (jpg.byteLength <= budget || Math.max(c.width, c.height) <= minSide) break;
        const k = Math.max(0.6, Math.sqrt(budget / jpg.byteLength) * 1.05);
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
async function saveOut(bytes, name, srcSize = 0, prog) {
  let auto = null;
  if (autoOn() && (srcSize > AUTO_FROM || bytes.byteLength > AUTO_FROM) && bytes.byteLength > AUTO_MAX) {
    const r = await fitUnder(bytes, prog || (t => toast(t + '…', 20000)));
    bytes = r.bytes; auto = { before: r.before, after: r.after, kept: r.kept, over: r.over };
  }
  const f = await addToLibrary(bytes, name);
  if (auto) { f.auto = auto; await Store.put(f); }
  return f;
}
const autoNote = f => f && f.auto ? ` · optimizado de ${fmtSize(f.auto.before)} a ${fmtSize(f.auto.after)}` : '';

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
function confirmBox(title, msg, ok = 'Aceptar') {
  return dialog(`<h3>${esc(title)}</h3><p>${esc(msg)}</p><div class="pxRow"><button class="btn" data-x>Cancelar</button><button class="btn danger" data-ok>${esc(ok)}</button></div>`, (d, done) => {
    d.querySelector('[data-x]').onclick = () => done(false);
    d.querySelector('[data-ok]').onclick = () => { buzz(); done(true); };
  }).then(v => !!v);
}
function menu(title, items) {
  return dialog(`<h3>${esc(title)}</h3><div class="pxMenu">${items.map(([k, t, c]) => `<button data-k="${k}" class="${c || ''}">${esc(t)}</button>`).join('')}</div>`, (d, done) => {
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
  async importPdf(file) { return addToLibrary(new Uint8Array(await file.arrayBuffer()), baseName(file.name)); },

  /* items: File o entrada de la biblioteca */
  async convert(items, o = {}, prog = () => {}) {
    const opts = { size: 'a4', orient: 'auto', margin: true, cloud: false, excelPortrait: false, ...o };
    if (o.orientacion) opts.orient = /^h/i.test(o.orientacion) ? 'h' : /^v/i.test(o.orientacion) ? 'v' : 'auto';
    const done = [], errs = [];
    for (const [i, it] of items.entries()) {
      prog(`Convirtiendo ${i + 1} de ${items.length}: ${it.name}`);
      try { done.push({ name: it.name, size: it.size || (it.bytes && it.bytes.byteLength) || 0, bytes: it.bytes && !(it instanceof Blob) ? it.bytes : await fileToPdf(asFile(it), opts, s => prog(`${it.name}: ${s}`)) }); }
      catch (e) { errs.push(`${it.name}: ${e.message || e}`); }
    }
    clearStage();
    if (!done.length) throw new Error(errs.join('; ') || 'no pude convertir nada');
    let out;
    if (o.merge !== false && done.length > 1) out = [await saveOut(await mergePdfs(done.map(d => d.bytes)), o.name || baseName(done[0].name), done.reduce((a, d) => a + (d.size || 0), 0), prog)];
    else { out = []; for (const d of done) out.push(await saveOut(d.bytes, done.length === 1 && o.name ? o.name : baseName(d.name), d.size || 0, prog)); }
    out.errors = errs; return out;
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
export const _test = { parseRanges, compactRanges, cleanName, kindOf, fileToPdf, mergePdfs, addToLibrary, Store, need, openEditor, buildPdf, getED: () => ED, compressFile, numberFile, placeOn };
