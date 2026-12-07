/* Colita · escáner de documentos (todo local, sin librerías)
   - detectQuad: encuentra la hoja dentro de la foto
   - warp: corrige la perspectiva y la deja derecha
   - applyEffect: Original, Blanco y negro, Mejorado (como el modo Documentos de la cámara Xiaomi) */

const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); return c; };
const ctx2d = c => c.getContext('2d', { willReadFrequently: true });

function shrink(src, max) {
  const s = Math.min(1, max / Math.max(src.width, src.height));
  const c = mk(Math.round(src.width * s), Math.round(src.height * s));
  const g = ctx2d(c); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, c.width, c.height);
  return { c, s: c.width / src.width };
}

/* desenfoque de caja separable, r pasadas de radio rad */
function boxBlur(a, w, h, rad, passes = 2) {
  const t = new Float32Array(a.length);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) {
      let acc = 0; const o = y * w;
      for (let x = -rad; x <= rad; x++) acc += a[o + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) {
        t[o + x] = acc / (2 * rad + 1);
        acc += a[o + Math.min(w - 1, x + rad + 1)] - a[o + Math.max(0, x - rad)];
      }
    }
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let y = -rad; y <= rad; y++) acc += t[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) {
        a[y * w + x] = acc / (2 * rad + 1);
        acc += t[Math.min(h - 1, y + rad + 1) * w + x] - t[Math.max(0, y - rad) * w + x];
      }
    }
  }
  return a;
}

function otsu(v) {
  const hist = new Float64Array(256); let n = 0;
  for (const x of v) { hist[Math.max(0, Math.min(255, x | 0))]++; n++; }
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sB = 0, wB = 0, best = 0, th = 128;
  for (let i = 0; i < 256; i++) {
    wB += hist[i]; if (!wB) continue; const wF = n - wB; if (!wF) break;
    sB += i * hist[i]; const mB = sB / wB, mF = (sum - sB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) { best = between; th = i; }
  }
  return th;
}

const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
function hull(pts) {
  pts = pts.slice().sort((a, b) => a.x - b.x || a.y - b.y);
  const lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  lo.pop(); up.pop(); return lo.concat(up);
}
const polyArea = q => { let a = 0; for (let i = 0; i < q.length; i++) { const p = q[i], r = q[(i + 1) % q.length]; a += p.x * r.y - r.x * p.y; } return Math.abs(a) / 2; };
function segDist(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
  let t = L ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / L : 0; t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
/* Douglas-Peucker sobre un polígono cerrado */
function simplify(poly, eps) {
  if (poly.length <= 4) return poly;
  let far = 0, fi = 0; // parte el polígono por sus dos puntos más lejanos
  for (let i = 1; i < poly.length; i++) { const d = Math.hypot(poly[i].x - poly[0].x, poly[i].y - poly[0].y); if (d > far) { far = d; fi = i; } }
  const rdp = pts => {
    if (pts.length < 3) return pts;
    let md = 0, mi = 0; const a = pts[0], b = pts[pts.length - 1];
    for (let i = 1; i < pts.length - 1; i++) { const d = segDist(pts[i], a, b); if (d > md) { md = d; mi = i; } }
    if (md <= eps) return [a, b];
    const l = rdp(pts.slice(0, mi + 1)), r = rdp(pts.slice(mi));
    return l.slice(0, -1).concat(r);
  };
  const A = rdp(poly.slice(0, fi + 1)), B = rdp(poly.slice(fi).concat([poly[0]]));
  return A.slice(0, -1).concat(B.slice(0, -1));
}
function bestQuad(poly) {
  const n = poly.length; let best = null, ba = -1;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) {
    const q = [poly[a], poly[b], poly[c], poly[d]], ar = polyArea(q);
    if (ar > ba) { ba = ar; best = q; }
  }
  return best;
}
/* ordena: arriba-izq, arriba-der, abajo-der, abajo-izq */
export function orderQuad(q) {
  const cx = q.reduce((s, p) => s + p.x, 0) / 4, cy = q.reduce((s, p) => s + p.y, 0) / 4;
  const s = q.slice().sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  let k = 0; for (let i = 1; i < 4; i++) if (s[i].x + s[i].y < s[k].x + s[k].y) k = i;
  return [0, 1, 2, 3].map(i => s[(k + i) % 4]);
}

/* ---------- detección de la hoja ----------
   1) líneas rectas fuertes (Hough guiado por la dirección del borde)
   2) se arman cuadriláteros con 2 líneas casi horizontales y 2 casi verticales
      (el borde de la foto cuenta como lado cuando la hoja se sale del encuadre)
   3) cada lado se califica: adentro debe haber papel más claro que afuera.
      Así se descartan las líneas de tablas impresas y los fondos claros. */
export let _dbg = null;

function lineAt(theta, rho) { return { c: Math.cos(theta), s: Math.sin(theta), rho, theta }; }
function cross2(l1, l2) {
  const det = l1.c * l2.s - l1.s * l2.c; if (Math.abs(det) < 1e-6) return null;
  return { x: (l1.rho * l2.s - l2.rho * l1.s) / det, y: (l1.c * l2.rho - l2.c * l1.rho) / det };
}
function houghLines(g, w, h) {
  const n = w * h, gx = new Float32Array(n), gy = new Float32Array(n), mag = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const a = g[i - w - 1], b = g[i - w], c = g[i - w + 1], d = g[i - 1], f = g[i + 1], gg = g[i + w - 1], hh = g[i + w], ii = g[i + w + 1];
    const sx = (c + 2 * f + ii) - (a + 2 * d + gg), sy = (gg + 2 * hh + ii) - (a + 2 * b + c);
    gx[i] = sx; gy[i] = sy; mag[i] = Math.hypot(sx, sy);
  }
  // umbral: el 12 % de píxeles con más borde, con un mínimo para fotos lisas
  const hist = new Uint32Array(512); for (let i = 0; i < n; i++) hist[Math.min(511, mag[i] >> 1)]++;
  let acc = 0, th = 511; for (; th > 0; th--) { acc += hist[th]; if (acc > n * 0.12) break; }
  const T = Math.max(40, th * 2);
  const NT = 180, diag = Math.ceil(Math.hypot(w, h)), NR = 2 * diag + 1, H = new Float32Array(NT * NR);
  const cosT = new Float32Array(NT), sinT = new Float32Array(NT);
  for (let t = 0; t < NT; t++) { cosT[t] = Math.cos(t * Math.PI / NT); sinT[t] = Math.sin(t * Math.PI / NT); }
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x; if (mag[i] < T) continue;
    let ang = Math.atan2(gy[i], gx[i]) * 180 / Math.PI; if (ang < 0) ang += 180; const t0 = Math.round(ang);
    for (let dt = -5; dt <= 5; dt++) {
      const t = (t0 + dt + NT) % NT; const r = Math.round(x * cosT[t] + y * sinT[t]) + diag;
      H[t * NR + r] += mag[i] / 255;
    }
  }
  const peaks = [];
  for (let t = 0; t < NT; t++) for (let r = 0; r < NR; r++) {
    const v = H[t * NR + r]; if (v < Math.min(w, h) * 0.18) continue;
    let ok = true;
    for (let dt = -4; dt <= 4 && ok; dt++) for (let dr = -7; dr <= 7; dr++) {
      if (!dt && !dr) continue; const tt = (t + dt + NT) % NT, rr = dt + t < 0 || dt + t >= NT ? NR - 1 - (r + dr) : r + dr;
      if (rr < 0 || rr >= NR) continue; if (H[tt * NR + rr] > v) { ok = false; break; }
    }
    if (ok) peaks.push({ t, r: r - diag, v });
  }
  peaks.sort((a, b) => b.v - a.v);
  const hor = [], ver = [];
  for (const pk of peaks) {
    const th = pk.t * Math.PI / NT, L = lineAt(th, pk.r); L.v = pk.v;
    if (pk.t >= 55 && pk.t <= 125) { if (hor.length < 9) hor.push(L); }
    else if (pk.t <= 35 || pk.t >= 145) { if (ver.length < 9) ver.push(L); }
    if (hor.length >= 9 && ver.length >= 9) break;
  }
  return { hor, ver };
}

/* qué tanto un lado separa papel claro (adentro) de fondo (afuera): 0..1 */
function sideSupport(g, w, h, p1, p2, cx, cy, border) {
  if (border) return 0.42;   // la hoja sigue más allá de la foto: lado neutro
  const len = Math.hypot(p2.x - p1.x, p2.y - p1.y); if (len < 8) return 0;
  let nx = -(p2.y - p1.y) / len, ny = (p2.x - p1.x) / len;
  const mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2;
  if ((cx - mx) * nx + (cy - my) * ny < 0) { nx = -nx; ny = -ny; }   // la normal apunta hacia adentro
  const N = 36, d = Math.max(3, Math.round(Math.max(w, h) / 110)); let good = 0, tot = 0;
  const at = (x, y) => { x = Math.round(x); y = Math.round(y); return x < 0 || y < 0 || x >= w || y >= h ? -1 : g[y * w + x]; };
  for (let k = 0; k < N; k++) {
    const t = 0.07 + 0.86 * k / (N - 1), x = p1.x + (p2.x - p1.x) * t, y = p1.y + (p2.y - p1.y) * t;
    const vin = at(x + nx * d, y + ny * d), vout = at(x - nx * d, y - ny * d);
    if (vin < 0) continue; tot++;
    if (vout < 0) { good += 0.42; continue; }   // el borde cae fuera de la foto
    const vin2 = at(x + nx * 2 * d, y + ny * 2 * d);
    if (vin - vout > 9 && (vin2 < 0 || vin2 - vout > 6)) good++;
  }
  return tot ? good / tot : 0;
}

function quadOK(q, w, h) {
  const m = 0.03;
  for (const p of q) if (p.x < -w * m || p.x > w * (1 + m) || p.y < -h * m || p.y > h * (1 + m)) return false;
  for (let i = 0; i < 4; i++) {
    const a = q[(i + 3) % 4], b = q[i], c = q[(i + 1) % 4];
    if (cross(a, b, c) <= 0) return false;   // convexo y en orden horario (en coordenadas de pantalla)
    const v1x = a.x - b.x, v1y = a.y - b.y, v2x = c.x - b.x, v2y = c.y - b.y;
    const ang = Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y) || 1)))) * 180 / Math.PI;
    if (ang < 50 || ang > 130) return false;
  }
  return polyArea(q) >= w * h * 0.06;
}

function scoreQuad(g, w, h, q, borders) {
  const cx = q.reduce((s, p) => s + p.x, 0) / 4, cy = q.reduce((s, p) => s + p.y, 0) / 4;
  let sum = 0, real = 0, sides = [];
  for (let i = 0; i < 4; i++) {
    const sp = sideSupport(g, w, h, q[i], q[(i + 1) % 4], cx, cy, borders && borders[i]);
    sides.push(sp); sum += sp; if (!(borders && borders[i]) && sp > 0.55) real++;
  }
  return { score: sum + 0.5 * polyArea(q) / (w * h), real, sides };
}

/* método anterior por regiones claras: queda como un candidato más */
function regionQuad(v, w, h) {
  const n = w * h; const th = otsu(v);
  const m = new Uint8Array(n); for (let i = 0; i < n; i++) m[i] = v[i] > th ? 1 : 0;
  const lab = new Int32Array(n); let bestL = 0, bestN = 0, L = 0; const st = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    if (!m[i] || lab[i]) continue;
    L++; let sp = 0, cnt = 0; st[sp++] = i; lab[i] = L;
    while (sp) {
      const k = st[--sp]; cnt++; const x = k % w, y = (k / w) | 0;
      if (x > 0 && m[k - 1] && !lab[k - 1]) { lab[k - 1] = L; st[sp++] = k - 1; }
      if (x < w - 1 && m[k + 1] && !lab[k + 1]) { lab[k + 1] = L; st[sp++] = k + 1; }
      if (y > 0 && m[k - w] && !lab[k - w]) { lab[k - w] = L; st[sp++] = k - w; }
      if (y < h - 1 && m[k + w] && !lab[k + w]) { lab[k + w] = L; st[sp++] = k + w; }
    }
    if (cnt > bestN) { bestN = cnt; bestL = L; }
  }
  if (bestN < n * 0.06) return null;
  const pts = [];
  for (let y = 0; y < h; y++) {
    let l = -1, r = -1; const o = y * w;
    for (let x = 0; x < w; x++) if (lab[o + x] === bestL) { if (l < 0) l = x; r = x; }
    if (l >= 0) pts.push({ x: l, y }, { x: r + 1, y }, { x: l, y: y + 1 }, { x: r + 1, y: y + 1 });
  }
  const Hh = hull(pts); if (Hh.length < 4) return null;
  let poly = Hh, eps = Math.max(w, h) * 0.01;
  while (poly.length > 9 && eps < Math.max(w, h)) { poly = simplify(Hh, eps); eps *= 1.4; }
  if (poly.length < 4) return null;
  return orderQuad(bestQuad(poly));
}

/* Busca la hoja de papel en la foto. Devuelve 4 esquinas normalizadas (0..1) o null si no la ve clara.
   Si un lado de la hoja queda fuera de la foto, el arreglo trae .cut = true */
export function detectQuad(src) {
  const { c } = shrink(src, 420); const w = c.width, h = c.height, n = w * h;
  const d = ctx2d(c).getImageData(0, 0, w, h).data;
  const v = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {   // papel: claro y poco saturado
    const r = d[p], gg = d[p + 1], b = d[p + 2];
    v[i] = 0.299 * r + 0.587 * gg + 0.114 * b - 0.55 * (Math.max(r, gg, b) - Math.min(r, gg, b));
  }
  const g = boxBlur(new Float32Array(v), w, h, 1, 1);        // para bordes y calificación
  const vb = boxBlur(new Float32Array(v), w, h, Math.max(2, Math.round(Math.max(w, h) / 140)));   // para regiones

  const { hor, ver } = houghLines(g, w, h);
  const B = { top: lineAt(Math.PI / 2, 0), bot: lineAt(Math.PI / 2, h - 1), left: lineAt(0, 0), right: lineAt(0, w - 1) };
  B.top.border = B.bot.border = B.left.border = B.right.border = true;
  const yMid = L => (L.rho - (w / 2) * L.c) / (L.s || 1e-6), xMid = L => (L.rho - (h / 2) * L.s) / (L.c || 1e-6);
  const H2 = [...hor, B.top, B.bot].sort((a, b) => yMid(a) - yMid(b));
  const V2 = [...ver, B.left, B.right].sort((a, b) => xMid(a) - xMid(b));
  let best = null;
  const tryQ = (q, borders, src_) => {
    if (!q || !quadOK(q, w, h)) return;
    const sc = scoreQuad(g, w, h, q, borders);
    if (!best || sc.score > best.score) best = { q, borders, src: src_, ...sc };
  };
  for (let i = 0; i < H2.length; i++) for (let j = i + 1; j < H2.length; j++) {
    const T = H2[i], Bo = H2[j]; if (yMid(Bo) - yMid(T) < h * 0.25) continue;
    for (let k = 0; k < V2.length; k++) for (let l = k + 1; l < V2.length; l++) {
      const Le = V2[k], R = V2[l]; if (xMid(R) - xMid(Le) < w * 0.25) continue;
      const q = [cross2(T, Le), cross2(T, R), cross2(Bo, R), cross2(Bo, Le)];
      if (q.some(p => !p)) continue;
      tryQ(q, [!!T.border, !!R.border, !!Bo.border, !!Le.border], 'lineas');
    }
  }
  const rq = regionQuad(vb, w, h);
  if (rq) tryQ(rq, null, 'region');
  _dbg = best ? { src: best.src, score: +best.score.toFixed(2), real: best.real, sides: best.sides.map(x => +x.toFixed(2)), borders: best.borders, nh: hor.length, nv: ver.length } : { none: true, nh: hor.length, nv: ver.length };
  // hace falta al menos dos lados de hoja de verdad (no del borde de la foto) bien marcados
  if (!best || best.real < 2 || best.score < 2.1) return null;
  let q = best.q.map(p => ({ x: Math.max(0, Math.min(w, p.x)), y: Math.max(0, Math.min(h, p.y)) }));
  if (!best.borders) {   // candidato por regiones: ¿algún lado va pegado al borde de la foto?
    const ex = w * 0.015, ey = h * 0.015, on = (a, b) => (a.y < ey && b.y < ey) || (a.x > w - ex && b.x > w - ex) || (a.y > h - ey && b.y > h - ey) || (a.x < ex && b.x < ex);
    best.borders = [0, 1, 2, 3].map(i => on(q[i], q[(i + 1) % 4]));
  }
  const nb = best.borders ? best.borders.filter(Boolean).length : 0;
  if (nb >= 3) return null;   // casi toda la foto es la hoja: no hay nada que recortar
  // un pelín hacia adentro para no arrastrar el borde de la mesa (si la hoja sale de la foto, eso lo hace el recorte fino por lado)
  if (!nb) {
    const cx = q.reduce((s, p) => s + p.x, 0) / 4, cy = q.reduce((s, p) => s + p.y, 0) / 4;
    q = q.map(p => ({ x: p.x + (cx - p.x) * 0.004, y: p.y + (cy - p.y) * 0.004 }));
  }
  const out = q.map(p => ({ x: Math.max(0, Math.min(1, p.x / w)), y: Math.max(0, Math.min(1, p.y / h)) }));
  if (nb) { out.cut = true; out.borders = best.borders.slice(); }   // lados: arriba, derecha, abajo, izquierda
  return out;
}

/* esquinas ajustadas a mano: ¿algún lado quedó pegado al borde de la foto? (la hoja sigue fuera del encuadre) */
export function withBorders(q) {
  const e = 0.012, on = (a, b) => (a.y < e && b.y < e) || (a.x > 1 - e && b.x > 1 - e) || (a.y > 1 - e && b.y > 1 - e) || (a.x < e && b.x < e);
  const out = q.map(p => ({ x: p.x, y: p.y }));
  const bd = [0, 1, 2, 3].map(i => on(q[i], q[(i + 1) % 4]));
  if (bd.some(Boolean)) { out.cut = true; out.borders = bd; }
  return out;
}

/* foto pegada con márgenes blancos (p. ej. una página de PDF): busca la hoja dentro de lo que no es blanco */
function detectInside(src) {
  const { c } = shrink(src, 500); const w = c.width, h = c.height, d = ctx2d(c).getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = (y * w + x) * 4; if (d[p] < 238 || d[p + 1] < 238 || d[p + 2] < 238) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
  if (x1 < 0 || (x1 - x0) * (y1 - y0) > w * h * 0.9 || (x1 - x0) < w * 0.2) return null;
  const sx = x0 / w, sy = y0 / h, sw = (x1 - x0 + 1) / w, sh = (y1 - y0 + 1) / h;
  const sub = mk(Math.round(sw * src.width), Math.round(sh * src.height));
  ctx2d(sub).drawImage(src, sx * src.width, sy * src.height, sub.width, sub.height, 0, 0, sub.width, sub.height);
  const q = detectQuad(sub); sub.width = sub.height = 0;
  return q ? q.map(p => ({ x: sx + p.x * sw, y: sy + p.y * sh })) : null;
}

/* homografía que lleva el rectángulo destino a la hoja de la foto */
function homography(from, to) {
  const A = [], B = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = from[i], { x: u, y: v } = to[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); B.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); B.push(v);
  }
  for (let c = 0; c < 8; c++) {   // Gauss con pivoteo
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [B[c], B[p]] = [B[p], B[c]];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue; const f = A[r][c] / A[c][c];
      for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k]; B[r] -= f * B[c];
    }
  }
  return B.map((b, i) => b / A[i][i]);
}

const RATIOS = [Math.SQRT2, 11 / 8.5, 14 / 8.5];   // A4, carta, oficio
/* proporción alto/ancho real de un rectángulo fotografiado en perspectiva
   (método de Zhang y He, con el centro de la foto como eje óptico) */
function trueRatio(q, u0, v0) {
  const P = p => [p.x, p.y, 1];
  const m1 = P(q[0]), m2 = P(q[1]), m3 = P(q[3]), m4 = P(q[2]);   // arriba-izq, arriba-der, abajo-izq, abajo-der
  const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dt = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const k2 = dt(cr(m1, m4), m3) / dt(cr(m2, m4), m3), k3 = dt(cr(m1, m4), m2) / dt(cr(m3, m4), m2);
  const n2 = m2.map((v, i) => k2 * v - m1[i]), n3 = m3.map((v, i) => k3 * v - m1[i]);
  const ratioPlain = () => null;
  if (Math.abs(n2[2]) < 1e-9 || Math.abs(n3[2]) < 1e-9) return ratioPlain();   // casi de frente: basta con los lados
  const f2 = -((n2[0] * n3[0] - (n2[0] * n3[2] + n2[2] * n3[0]) * u0 + n2[2] * n3[2] * u0 * u0) +
               (n2[1] * n3[1] - (n2[1] * n3[2] + n2[2] * n3[1]) * v0 + n2[2] * n3[2] * v0 * v0)) / (n2[2] * n3[2]);
  if (!(f2 > 0) || !isFinite(f2)) return null;
  const f = Math.sqrt(f2);
  const nrm = n => { const x = (n[0] - u0 * n[2]) / f, y = (n[1] - v0 * n[2]) / f; return x * x + y * y + n[2] * n[2]; };
  const wh = Math.sqrt(nrm(n2) / nrm(n3));   // ancho / alto
  if (!(wh > 0.2 && wh < 5)) return null;
  // la cámara del celular tiene un ángulo de visión de ~50-80°: si f sale absurda, no se confía
  const diag = Math.hypot(u0, v0) * 2; if (f < diag * 0.35 || f > diag * 6) return null;
  return 1 / wh;
}
export function warp(src, qn, maxSide = 2400) {
  const sw = src.width, sh = src.height;
  const q = qn.map(p => ({ x: p.x * sw, y: p.y * sh }));
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  let W = Math.max(dist(q[0], q[1]), dist(q[3], q[2])), H = Math.max(dist(q[0], q[3]), dist(q[1], q[2]));
  const real = qn.cut ? null : trueRatio(q, sw / 2, sh / 2);   // proporción real de la hoja, corrigiendo la perspectiva
  if (real) { const area = W * H; W = Math.sqrt(area / real); H = W * real; }
  const r = H / W;   // si se parece a una hoja estándar, toma su proporción exacta
  if (!qn.cut) for (const R of RATIOS) {
    if (Math.abs(r - R) / R < 0.07) { H = W * R; break; }
    if (Math.abs(1 / r - R) / R < 0.07) { W = H * R; break; }
  }
  const k = Math.min(1.6, maxSide / Math.max(W, H)); W = Math.round(W * k); H = Math.round(H * k);
  const h = homography([[0, 0], [W, 0], [W, H], [0, H]], q);
  const sd = ctx2d(src).getImageData(0, 0, sw, sh).data;
  const out = mk(W, H); const od = ctx2d(out).createImageData(W, H); const o = od.data;
  for (let y = 0; y < H; y++) {
    let nx = h[1] * y + h[2], ny = h[4] * y + h[5], dz = h[7] * y + 1;
    let p = y * W * 4;
    for (let x = 0; x < W; x++, p += 4, nx += h[0], ny += h[3], dz += h[6]) {
      let fx = nx / dz, fy = ny / dz;
      if (fx < 0) fx = 0; else if (fx > sw - 1.001) fx = sw - 1.001;
      if (fy < 0) fy = 0; else if (fy > sh - 1.001) fy = sh - 1.001;
      const x0 = fx | 0, y0 = fy | 0, ax = fx - x0, ay = fy - y0;
      const i00 = (y0 * sw + x0) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4;
      for (let c = 0; c < 3; c++) {
        const top = sd[i00 + c] + (sd[i10 + c] - sd[i00 + c]) * ax, bot = sd[i01 + c] + (sd[i11 + c] - sd[i01 + c]) * ax;
        o[p + c] = top + (bot - top) * ay;
      }
      o[p + 3] = 255;
    }
  }
  ctx2d(out).putImageData(od, 0, 0);
  // recorte fino del borde, como un escáner: se lleva la franja de mesa que pudo quedar.
  // En los lados donde la hoja sigue fuera de la foto no hay mesa: no se recorta nada (se salva la última línea).
  const bd = qn.borders || [false, false, false, false];
  const tv = Math.round(H * 0.009), th = Math.round(W * 0.009), bt = bd[0] ? 0 : tv, br = bd[1] ? 0 : th, bb = bd[2] ? 0 : tv, bl = bd[3] ? 0 : th;
  const fin = mk(W - bl - br, H - bt - bb); ctx2d(fin).drawImage(out, -bl, -bt);
  out.width = out.height = 0;
  return fin;
}

/* fondo del papel (sombras, luz amarilla): la hoja sin el texto, muy suavizada */
function paperMap(c) {
  const w = c.width, h = c.height;
  const { c: sm } = shrink(c, Math.max(48, Math.round(Math.max(w, h) / 22)));
  const sw = sm.width, shh = sm.height, d = ctx2d(sm).getImageData(0, 0, sw, shh), a = d.data;
  // dilata (máximo local) para borrar letras y firmas, y luego suaviza
  for (let it = 0; it < 2; it++) {
    const src = new Uint8ClampedArray(a);
    for (let y = 0; y < shh; y++) for (let x = 0; x < sw; x++) {
      const p = (y * sw + x) * 4;
      for (let ch = 0; ch < 3; ch++) {
        let mx = 0;
        for (let dy = -1; dy <= 1; dy++) { const yy = Math.min(shh - 1, Math.max(0, y + dy)); for (let dx = -1; dx <= 1; dx++) { const xx = Math.min(sw - 1, Math.max(0, x + dx)); const v = src[(yy * sw + xx) * 4 + ch]; if (v > mx) mx = v; } }
        a[p + ch] = mx;
      }
    }
  }
  for (let ch = 0; ch < 3; ch++) {
    const f = new Float32Array(sw * shh); for (let i = 0; i < f.length; i++) f[i] = a[i * 4 + ch];
    boxBlur(f, sw, shh, 2); for (let i = 0; i < f.length; i++) a[i * 4 + ch] = f[i];
  }
  ctx2d(sm).putImageData(d, 0, 0);
  const big = mk(w, h); const g = ctx2d(big); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(sm, 0, 0, w, h);
  return g.getImageData(0, 0, w, h).data;
}

const curve = (x, lo, hi, gam) => { x = (x - lo) / (hi - lo); x = x < 0 ? 0 : x > 1 ? 1 : x; return Math.pow(x, gam); };

/* aplica el efecto sobre el lienzo (lo modifica) y lo devuelve */
export function applyEffect(c, mode) {
  if (mode !== 'bn' && mode !== 'mejorado') return c;
  const w = c.width, h = c.height, n = w * h, g = ctx2d(c);
  const img = g.getImageData(0, 0, w, h), d = img.data;
  const bg = paperMap(c);
  if (mode === 'bn') {
    // escala de grises normalizada contra el papel: el fondo queda blanco y la sombra desaparece
    const L = new Float32Array(n);
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const l = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
      const b = Math.max(24, 0.299 * bg[p] + 0.587 * bg[p + 1] + 0.114 * bg[p + 2]);
      L[i] = Math.min(1.08, l / b);
    }
    const bl = boxBlur(new Float32Array(L), w, h, 1, 1);   // nitidez del trazo
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const s = L[i] + 0.9 * (L[i] - bl[i]);
      const v = 255 * curve(s, 0.42, 0.9, 1.45);
      d[p] = d[p + 1] = d[p + 2] = v;
    }
  } else {
    // a color: blanquea el papel, conserva tinta azul, sellos rojos y gráficos, más vivos y nítidos
    const R = new Float32Array(n), G = new Float32Array(n), B = new Float32Array(n);
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      R[i] = Math.min(1.1, d[p] / Math.max(24, bg[p]));
      G[i] = Math.min(1.1, d[p + 1] / Math.max(24, bg[p + 1]));
      B[i] = Math.min(1.1, d[p + 2] / Math.max(24, bg[p + 2]));
    }
    const bR = boxBlur(new Float32Array(R), w, h, 1, 1), bG = boxBlur(new Float32Array(G), w, h, 1, 1), bB = boxBlur(new Float32Array(B), w, h, 1, 1);
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      let r = R[i] + 0.7 * (R[i] - bR[i]), gg = G[i] + 0.7 * (G[i] - bG[i]), b = B[i] + 0.7 * (B[i] - bB[i]);
      r = curve(r, 0.1, 0.93, 1.12); gg = curve(gg, 0.1, 0.93, 1.12); b = curve(b, 0.1, 0.93, 1.12);
      const l = 0.299 * r + 0.587 * gg + 0.114 * b, sat = 1.4;
      d[p] = 255 * (l + (r - l) * sat); d[p + 1] = 255 * (l + (gg - l) * sat); d[p + 2] = 255 * (l + (b - l) * sat);
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

/* todo junto. opts: { efecto: 'original'|'bn'|'mejorado', recorte: true, quad: [4 esquinas 0..1] | 'full' } */
export function scanCanvas(src, opts = {}) {
  const ef = opts.efecto || 'original';
  let q = null;
  if (opts.recorte !== false) q = Array.isArray(opts.quad) ? opts.quad : opts.quad === 'full' ? null : detectQuad(src) || detectInside(src);
  let c;
  if (q) c = warp(src, q);
  else {
    const s = Math.min(1, 2400 / Math.max(src.width, src.height));
    c = mk(Math.round(src.width * s), Math.round(src.height * s)); ctx2d(c).drawImage(src, 0, 0, c.width, c.height);
  }
  applyEffect(c, ef);
  c.scanned = { efecto: ef, recortado: !!q };
  return c;
}
