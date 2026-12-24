/* Colita · service worker. Sube CACHE en cada despliegue.
   v2.4: todo lo necesario para trabajar sin internet queda guardado desde la primera visita.
   v2.5: recibe archivos compartidos desde otras apps (share_target) y guarda el motor de OCR en una segunda fase. */
const CACHE = 'colita-libre-v28';
const CORE = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png', './pdf-tools.js', './scan.js', './extras.js', './pdf-pro.js', './phone.js', './cupo.js', './sync.js', './biblio.js', './biblioteca.js', './enlace.js'];
/* motor de lectura de texto (OCR): ~8 MB, se baja después de instalar para no retrasar la primera apertura */
const OCR = ['./vendor/ocr/tesseract.min.js', './vendor/ocr/worker.min.js', './vendor/ocr/tesseract-core-relaxedsimd-lstm.wasm.js', './vendor/ocr/tesseract-core-simd-lstm.wasm.js', './vendor/ocr/spa.traineddata.gz'];
/* librerías de las herramientas (Word, Excel, PowerPoint, HEIC, visor de PDF, QR…). Los mapas de caracteres
   chinos/japoneses/coreanos de pdf.js (vendor/pdfjs/cmaps) se bajan solo si algún día los necesitas. */
const EXTRA = [
  './vendor/docx-preview.min.js',
  './vendor/emf/EMFJS.bundle.min.js',
  './vendor/emf/WMFJS.bundle.min.js',
  './vendor/exceljs.min.js',
  './vendor/fonts/caladea-bold.woff2',
  './vendor/fonts/caladea-bolditalic.woff2',
  './vendor/fonts/caladea-italic.woff2',
  './vendor/fonts/caladea-regular.woff2',
  './vendor/fonts/carlito-bold.woff2',
  './vendor/fonts/carlito-bolditalic.woff2',
  './vendor/fonts/carlito-italic.woff2',
  './vendor/fonts/carlito-regular.woff2',
  './vendor/fonts/lmono-bold.woff2',
  './vendor/fonts/lmono-bolditalic.woff2',
  './vendor/fonts/lmono-italic.woff2',
  './vendor/fonts/lmono-regular.woff2',
  './vendor/fonts/lnarrow-bold.woff2',
  './vendor/fonts/lnarrow-bolditalic.woff2',
  './vendor/fonts/lnarrow-italic.woff2',
  './vendor/fonts/lnarrow-regular.woff2',
  './vendor/fonts/lsans-bold.woff2',
  './vendor/fonts/lsans-bolditalic.woff2',
  './vendor/fonts/lsans-italic.woff2',
  './vendor/fonts/lsans-regular.woff2',
  './vendor/fonts/lserif-bold.woff2',
  './vendor/fonts/lserif-bolditalic.woff2',
  './vendor/fonts/lserif-italic.woff2',
  './vendor/fonts/lserif-regular.woff2',
  './vendor/heic2any.min.js',
  './vendor/html2canvas-pro.min.js',
  './vendor/jszip.min.js',
  './vendor/pako.min.js',
  './vendor/pdf-lib.min.js',
  './vendor/pdfjs/pdf.min.mjs',
  './vendor/pdfjs/pdf.worker.min.mjs',
  './vendor/pdfjs/pdf.worker.shim.mjs',
  './vendor/pdfjs/shim.mjs',
  './vendor/pdfjs/standard_fonts/FoxitDingbats.pfb',
  './vendor/pdfjs/standard_fonts/FoxitFixed.pfb',
  './vendor/pdfjs/standard_fonts/FoxitFixedBold.pfb',
  './vendor/pdfjs/standard_fonts/FoxitFixedBoldItalic.pfb',
  './vendor/pdfjs/standard_fonts/FoxitFixedItalic.pfb',
  './vendor/pdfjs/standard_fonts/FoxitSerif.pfb',
  './vendor/pdfjs/standard_fonts/FoxitSerifBold.pfb',
  './vendor/pdfjs/standard_fonts/FoxitSerifBoldItalic.pfb',
  './vendor/pdfjs/standard_fonts/FoxitSerifItalic.pfb',
  './vendor/pdfjs/standard_fonts/FoxitSymbol.pfb',
  './vendor/pdfjs/standard_fonts/LiberationSans-Bold.ttf',
  './vendor/pdfjs/standard_fonts/LiberationSans-BoldItalic.ttf',
  './vendor/pdfjs/standard_fonts/LiberationSans-Italic.ttf',
  './vendor/pdfjs/standard_fonts/LiberationSans-Regular.ttf',
  './vendor/pptx-preview.min.js',
  './vendor/utif.js',
  './vendor/xlsx.full.min.js',
  './vendor/zxing/zxing.min.js'
];
const NAV_WAIT = 3500;   // con señal débil la red puede quedarse colgada: pasado este tiempo se abre la copia guardada

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(CORE);                                            // sin esto no hay app
    await Promise.allSettled(EXTRA.map(u => c.add(u)));              // lo demás es a mejor esfuerzo
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const ks = await caches.keys();
    await Promise.all(ks.filter(k => k !== CACHE && k !== 'colita-share').map(k => caches.delete(k)));
    await self.clients.claim();
    const c = await caches.open(CACHE);                              // segunda fase: sin prisa, a mejor esfuerzo
    for (const u of OCR) { try { if (!(await c.match(u))) await c.add(u); } catch (err) {} }
  })());
});
/* compartir desde otras apps hacia Colita (WhatsApp, Archivos, Galería…) */
async function takeShare(r) {
  let n = 0;
  try {
    const fd = await r.formData(); const sc = await caches.open('colita-share');
    for (const k of await sc.keys()) await sc.delete(k);
    for (const f of fd.getAll('files')) {
      if (!f || !f.size) continue;
      await sc.put(new Request('./shared/' + n), new Response(f, { headers: { 'x-name': encodeURIComponent(f.name || 'archivo'), 'content-type': f.type || 'application/octet-stream' } }));
      n++;
    }
  } catch (err) {}
  return Response.redirect(new URL(n ? './?shared=' + n : './', self.registration.scope).href, 303);
}
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method === 'POST' && new URL(r.url).pathname.endsWith('/share-target')) { e.respondWith(takeShare(r)); return; }
  if (r.method !== 'GET' || new URL(r.url).origin !== self.location.origin) return; // las APIs de IA van directo a la red
  if (r.mode === 'navigate') {
    e.respondWith((async () => {
      const hit = () => caches.match('./index.html');
      try {
        const res = await Promise.race([fetch(r), new Promise((_, no) => setTimeout(() => no(new Error('lenta')), NAV_WAIT))]);
        if (res && res.ok) { const cp = res.clone(); caches.open(CACHE).then(c => c.put('./index.html', cp)); }
        return res;
      } catch (err) { return (await hit()) || Response.error(); }
    })());
    return;
  }
  e.respondWith(caches.match(r).then(hit => hit || fetch(r).then(res => {
    if (res.ok) { const cp = res.clone(); caches.open(CACHE).then(c => c.put(r, cp)); }
    return res;
  })));
});
