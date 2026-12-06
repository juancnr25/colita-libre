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

/* Busca la hoja de papel en la foto. Devuelve 4 esquinas normalizadas (0..1) o null si no la ve clara. */
export function detectQuad(src) {
  const { c } = shrink(src, 420); const w = c.width, h = c.height, n = w * h;
  const d = ctx2d(c).getImageData(0, 0, w, h).data;
  const v = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {   // papel: claro y poco saturado
    const r = d[p], g = d[p + 1], b = d[p + 2];
    v[i] = 0.299 * r + 0.587 * g + 0.114 * b - 0.55 * (Math.max(r, g, b) - Math.min(r, g, b));
  }
  boxBlur(v, w, h, Math.max(2, Math.round(Math.max(w, h) / 140)));
  const th = otsu(v);
  const m = new Uint8Array(n); for (let i = 0; i < n; i++) m[i] = v[i] > th ? 1 : 0;
  // componente clara más grande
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
  // contraste papel / fondo
  let si = 0, so = 0, ni = 0, no = 0;
  for (let i = 0; i < n; i++) if (lab[i] === bestL) { si += v[i]; ni++; } else { so += v[i]; no++; }
  if (no > n * 0.03 && si / ni - so / no < 18) return null;
  // histéresis: la hoja sigue en las zonas en sombra que quedaron justo bajo el umbral
  if (no > n * 0.03) {
    const lowT = th - 0.45 * (th - so / no); let sp = 0;
    for (let i = 0; i < n; i++) if (lab[i] === bestL) st[sp++] = i;
    while (sp) {
      const k = st[--sp]; const x = k % w, y = (k / w) | 0;
      const nb = [x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1, y > 0 ? k - w : -1, y < h - 1 ? k + w : -1];
      for (const j of nb) if (j >= 0 && lab[j] !== bestL && v[j] > lowT) { lab[j] = bestL; st[sp++] = j; }
    }
  }
  // borde: extremos izquierdo y derecho de cada fila
  const pts = [];
  for (let y = 0; y < h; y++) {
    let l = -1, r = -1; const o = y * w;
    for (let x = 0; x < w; x++) if (lab[o + x] === bestL) { if (l < 0) l = x; r = x; }
    if (l >= 0) pts.push({ x: l, y }, { x: r + 1, y }, { x: l, y: y + 1 }, { x: r + 1, y: y + 1 });
  }
  const H = hull(pts); if (H.length < 4) return null;
  let poly = H, eps = Math.max(w, h) * 0.01;
  while (poly.length > 9 && eps < Math.max(w, h)) { poly = simplify(H, eps); eps *= 1.4; }
  if (poly.length < 4) return null;
  let q = orderQuad(bestQuad(poly));
  const area = polyArea(q) / n;
  if (area < 0.08) return null;
  // ¿la hoja ocupa toda la foto? entonces no hay nada que recortar
  const edge = q.every(p => p.x < w * 0.03 || p.x > w * 0.97) && q.every(p => p.y < h * 0.03 || p.y > h * 0.97);
  if (edge || area > 0.96) return null;
  // ángulos interiores razonables (descarta formas raras)
  for (let i = 0; i < 4; i++) {
    const a = q[(i + 3) % 4], b = q[i], cc = q[(i + 1) % 4];
    const v1x = a.x - b.x, v1y = a.y - b.y, v2x = cc.x - b.x, v2y = cc.y - b.y;
    const ang = Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y) || 1)))) * 180 / Math.PI;
    if (ang < 45 || ang > 135) return null;
  }
  // un pelín hacia adentro para no arrastrar el borde de la mesa
  const cx = q.reduce((s, p) => s + p.x, 0) / 4, cy = q.reduce((s, p) => s + p.y, 0) / 4;
  q = q.map(p => ({ x: p.x + (cx - p.x) * 0.004, y: p.y + (cy - p.y) * 0.004 }));
  return q.map(p => ({ x: Math.max(0, Math.min(1, p.x / w)), y: Math.max(0, Math.min(1, p.y / h)) }));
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
  const real = trueRatio(q, sw / 2, sh / 2);   // proporción real de la hoja, corrigiendo la perspectiva
  if (real) { const area = W * H; W = Math.sqrt(area / real); H = W * real; }
  const r = H / W;   // si se parece a una hoja estándar, toma su proporción exacta
  for (const R of RATIOS) {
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
  // recorte fino del borde, como un escáner: se lleva la franja de mesa que pudo quedar
  const tx = Math.round(W * 0.009), ty = Math.round(H * 0.009);
  const fin = mk(W - 2 * tx, H - 2 * ty); ctx2d(fin).drawImage(out, -tx, -ty);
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
