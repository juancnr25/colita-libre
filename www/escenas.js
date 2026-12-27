/* Colita · escenas de bloques (v3.0)
   Cada modo es un lugar: la ribera, el muelle, la calle, la luna y el taller. Todo se dibuja con cajas en la misma
   perspectiva que la gatita (frente plano, techo y costado hacia arriba a la derecha), así ella pertenece al lugar.
   La luz sigue la hora del teléfono. No usa imágenes: son unas pocas decenas de cajas convertidas en SVG. */

const DX = .8, DY = .6;                       // hacia dónde se va la profundidad (igual que la cabeza de Colita)
const ANCHO = 1200, ALTO = 300, PISO = 262;   // el lienzo: en el celular se ve el centro, en la laptop se ve completo

/* ---------- color ---------- */
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const hex = c => '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const mez = (a, b, k) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * k)); };
/* tema verde neón: la misma escena pasada a una rampa de verdes, como un monitor de fósforo */
const RAMPA = [[0, '#010402'], [.25, '#052511'], [.5, '#0f6a2c'], [.75, '#39d64a'], [1, '#d9ffe0']];
function verde(c) {
  const [r, g, b] = rgb(c), l = (r * .299 + g * .587 + b * .114) / 255;
  for (let i = 1; i < RAMPA.length; i++) if (l <= RAMPA[i][0]) return mez(RAMPA[i - 1][1], RAMPA[i][1], (l - RAMPA[i - 1][0]) / (RAMPA[i][0] - RAMPA[i - 1][0]));
  return RAMPA[4][1];
}

/* ---------- hora del día ---------- */
export const momento = (h = new Date().getHours()) => h >= 6 && h < 17 ? 'dia' : h === 5 || h === 17 || h === 18 ? 'tarde' : 'noche';
const LUZ = {
  dia:   { cielo: ['#4fa6de', '#68b6e6', '#86c7ec', '#a6d8f1', '#c8e8f5'], tinte: '#ffffff', k: 0, sol: '#fff3b8', bosque: ['#2f7d4b', '#3c9358'], rio: ['#3f8fb5', '#58a7c9'] },
  tarde: { cielo: ['#3a2f63', '#6e3f74', '#ad5470', '#e07a5b', '#f7b267'], tinte: '#c4486a', k: .2, sol: '#ffd27a', bosque: ['#2a3a4a', '#37485a'], rio: ['#8a5574', '#c4776b'] },
  noche: { cielo: ['#070b1f', '#0a1029', '#0e1735', '#131f43', '#1a2a54'], tinte: '#0b1540', k: .5, sol: '#e9edff', bosque: ['#0a1a2a', '#0f2435'], rio: ['#0f2447', '#1b3a66'] }
};

/* ---------- qué caja se dibuja antes: se mira desde adelante, arriba y la derecha ---------- */
function ordenar(l) {
  const n = l.length, sale = l.map(() => []), entra = new Int32Array(n), v = l.map(b => { const x = b.x + b.z * DX, y = -b.y - b.z * DY; return [x, y - b.h - b.d * DY, x + b.w + b.d * DX, y]; });
  const E = 1e-6;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const a = v[i], b = v[j]; if (a[0] >= b[2] || b[0] >= a[2] || a[1] >= b[3] || b[1] >= a[3]) continue;
    const p = l[i], q = l[j]; let r = 0;                 // r > 0: p va encima de q
    if (p.z + p.d <= q.z + E && p.z < q.z) r = 1; else if (q.z + q.d <= p.z + E && q.z < p.z) r = -1;
    else if (p.y >= q.y + q.h - E) r = 1; else if (q.y >= p.y + p.h - E) r = -1;
    else if (p.x >= q.x + q.w - E) r = 1; else if (q.x >= p.x + p.w - E) r = -1; else r = -1;
    if (r > 0) { sale[j].push(i); entra[i]++; } else { sale[i].push(j); entra[j]++; }
  }
  const out = [], cola = []; const hecho = new Uint8Array(n); for (let i = 0; i < n; i++) if (!entra[i]) cola.push(i);
  while (out.length < n) {
    let i = cola.shift(); if (i === undefined) { i = hecho.indexOf(0); }   // un ciclo es muy raro: se corta por el más antiguo
    if (hecho[i]) continue; hecho[i] = 1; out.push(l[i]); for (const j of sale[i]) if (--entra[j] === 0 && !hecho[j]) cola.push(j);
  }
  return out;
}

/* ---------- lienzo de cajas ---------- */
function lienzo(luz, neon) {
  const cajas = [], fondo = []; const t = neon ? verde : c => c;
  const pinta = (c, claro) => t(claro ? c : luz.k ? mez(c, luz.tinte, luz.k) : c);
  const f = n => +n.toFixed(1);
  const L = {
    /* caja: x = izquierda, y = alto desde el piso, z = qué tan al fondo; w, h, d = ancho, alto y fondo */
    caja(x, y, z, w, h, d, c, o = {}) { cajas.push({ x, y, z, w, h, d, c, o, n: cajas.length }); return L; },
    /* calcomanía en la cara del frente de algo que está en z */
    cara(x, y, z, w, h, c, o = {}) { return L.caja(x, y, z - .01, w, h, 0, c, o); },
    fondo(s) { fondo.push(s); return L; },
    rect(x, y, w, h, c, claro) { fondo.push(`<path d="M${f(x)} ${f(y)}h${f(w)}v${f(h)}h${f(-w)}z" fill="${claro === undefined ? t(c) : pinta(c, claro)}"/>`); return L; },
    svg() {
      let s = fondo.join('');
      for (const b of ordenar(cajas)) {
        const x = b.x + b.z * DX, y = PISO - b.y - b.z * DY, dx = b.d * DX, dy = b.d * DY, c = pinta(b.c, b.o.luz);
        s += `<path d="M${f(x)} ${f(y - b.h)}h${f(b.w)}v${f(b.h)}h${f(-b.w)}z" fill="${c}"/>`;
        if (!b.d) continue;
        s += `<path d="M${f(x)} ${f(y - b.h)}l${f(dx)} ${f(-dy)}h${f(b.w)}l${f(-dx)} ${f(dy)}z" fill="${mez(c, '#ffffff', neon ? .1 : luz.k > .4 ? .1 : .2)}"/>`;
        s += `<path d="M${f(x + b.w)} ${f(y - b.h)}l${f(dx)} ${f(-dy)}v${f(b.h)}l${f(-dx)} ${f(dy)}z" fill="${mez(c, '#000000', .24)}"/>`;
      }
      return s;
    }
  };
  return L;
}
/* azar con semilla: la escena sale igual cada vez */
function azar(n) { return () => (n = (n * 16807) % 2147483647) / 2147483647; }

function cielo(L, luz, nombre, { estrellas = nombre === 'noche', astro = true, alto = 190 } = {}) {
  const n = luz.cielo.length, h = alto / n;
  luz.cielo.forEach((c, i) => L.rect(-60, -40 + (i ? 40 + i * h : 0), ANCHO + 120, h + (i ? 1 : 41), c));
  const r = azar(77);
  if (estrellas) for (let i = 0; i < 90; i++) { const s = r() < .2 ? 3 : 2; L.rect(r() * ANCHO, r() * alto * .72 - 6, s, s, r() < .5 ? '#ffffff' : '#9fb4ff'); }
  if (astro) {
    if (nombre === 'noche') { L.rect(742, 26, 30, 30, '#e9edff'); L.rect(742, 26, 9, 21, '#c5cdf2'); L.rect(757, 44, 7, 6, '#c5cdf2'); }
    else if (nombre === 'tarde') { L.rect(742, 120, 42, 42, '#ffd98f'); }
    else { L.rect(742, 24, 34, 34, '#fff4c2'); }
  }
  if (nombre !== 'noche') { const c = nombre === 'dia' ? '#ffffff' : '#ffc2a1', c2 = nombre === 'dia' ? '#dff1fa' : '#e79a92';
    for (const [x, y, k] of [[446, 44, 1], [930, 58, 1.3], [190, 34, 1.4], [1080, 26, .9], [640, 18, .8]]) { L.rect(x, y, 62 * k, 11 * k, c); L.rect(x + 13 * k, y - 9 * k, 30 * k, 10 * k, c); L.rect(x + 6 * k, y + 11 * k, 48 * k, 4 * k, c2); } }
}
function bosque(L, luz, base, semilla, { a = 26, v = 34, color = luz.bosque[0], paso = 18 } = {}) {
  const r = azar(semilla); for (let x = -60; x < ANCHO + 60; x += paso) { const h = a + Math.round(r() * v / 6) * 6; L.rect(x, base - h, paso + 1, h + 1, color); if (r() < .35) L.rect(x + 5, base - h - 7, paso - 9, 8, color); }
}
function rio(L, luz, y, alto) {
  L.rect(-60, y, ANCHO + 120, alto, luz.rio[0]); const r = azar(31);
  for (let i = 0; i < 46; i++) L.rect(-40 + r() * (ANCHO + 60), y + 3 + Math.floor(r() * (alto - 6) / 5) * 5, 14 + r() * 34, 2, luz.rio[1]);
}

/* ---------- las escenas ---------- */
const ESC = {
  /* la ribera: el rincón de Colita, a orillas del río */
  ribera(L, luz, m) {
    cielo(L, luz, m); bosque(L, luz, 186, 5, { a: 38, v: 44, color: luz.bosque[0] }); bosque(L, luz, 190, 9, { a: 18, v: 30, color: luz.bosque[1], paso: 24 }); rio(L, luz, 188, 50);
    // canoa
    L.caja(664, 6, 74, 96, 9, 14, '#a8673a').caja(654, 12, 74, 14, 7, 14, '#a8673a').caja(756, 12, 74, 16, 7, 14, '#a8673a').caja(690, 15, 76, 34, 14, 10, '#d9573c');
    // casa sobre pilotes
    const casa = (x, z, c) => { for (const k of [0, 34, 68]) L.caja(x + k, 0, z, 6, 22, 5, '#7a4a2b'); L.caja(x - 6, 22, z, 88, 5, 34, '#9b6238').caja(x, 27, z + 4, 74, 34, 26, c).cara(x + 10, 34, z + 4, 15, 14, m === 'noche' ? '#ffd36b' : '#4a2f1f', { luz: 1 }).cara(x + 44, 27, z + 4, 15, 25, '#5c3820').caja(x - 8, 61, z, 90, 7, 34, '#b98a4e').caja(x + 4, 68, z + 5, 66, 7, 24, '#c99a5b').caja(x + 18, 75, z + 9, 38, 6, 14, '#d8ab6b'); };
    casa(892, 26, '#5fa8a0'); casa(196, 30, '#d98f4e');
    // suelo de pasto
    L.caja(-80, -14, 0, ANCHO + 160, 14, 62, '#4f9e4a').caja(-80, -60, 0, ANCHO + 160, 46, 60, '#7b5233');
    const r = azar(12); for (let x = -70; x < ANCHO + 60; x += 16) { const h = r() < .5 ? 4 : 8; L.cara(x, -14 - h, 0, 16, h, '#4f9e4a'); }
    for (let i = 0; i < 26; i++) L.cara(-60 + r() * 1300, -54 + r() * 28, 0, 9 + r() * 12, 5, r() < .5 ? '#6a452a' : '#8d6240');
    // palmeras
    const palma = (x, z, h, k = 1) => { for (let i = 0; i < h; i++) L.caja(x + Math.round(i * i * .22), i * 13, z, 11, 13, 9, i % 2 ? '#8a6238' : '#7a5530'); const tx = x + Math.round(h * h * .22), ty = h * 13;
      L.caja(tx - 46 * k, ty - 2, z + 2, 48 * k, 8, 9, '#3f8f3f').caja(tx - 58 * k, ty - 11, z + 2, 16 * k, 9, 9, '#357f38').caja(tx + 8, ty - 2, z + 2, 46 * k, 8, 9, '#4aa049').caja(tx + 46 * k, ty - 11, z + 2, 16 * k, 9, 9, '#3f8f3f').caja(tx - 22 * k, ty + 6, z + 1, 58 * k, 8, 9, '#57b052').caja(tx - 6, ty + 14, z + 1, 24 * k, 8, 9, '#66c05d').caja(tx - 4, ty - 9, z - 1, 8, 8, 8, '#c2562f').caja(tx + 7, ty - 9, z - 1, 8, 8, 8, '#a94727'); };
    palma(438, 22, 8); palma(1072, 14, 9, 1.1); palma(92, 10, 10, 1.15); palma(812, 46, 6, .9);
    // flores y piedras
    for (const [x, z, c] of [[506, 10, '#ff7fa3'], [716, 8, '#ffcf4d'], [742, 30, '#ff7fa3'], [776, 14, '#ffffff'], [330, 12, '#ffcf4d'], [372, 34, '#ff7fa3'], [980, 12, '#ffffff'], [1010, 30, '#ffcf4d'], [150, 40, '#ffffff']]) L.caja(x, 0, z, 3, 8, 3, '#3a7f38').caja(x - 3, 8, z, 9, 6, 7, c);
    L.caja(752, 0, 6, 22, 9, 12, '#9aa1a6').caja(300, 0, 8, 26, 11, 14, '#9aa1a6').caja(848, 0, 8, 16, 7, 10, '#868d93');
  },

  /* el muelle: contenedores, carga izada con su zona de exclusión y el río detrás */
  muelle(L, luz, m) {
    cielo(L, luz, m); bosque(L, luz, 184, 21, { a: 30, v: 38 }); bosque(L, luz, 188, 8, { a: 14, v: 22, color: luz.bosque[1], paso: 26 }); rio(L, luz, 186, 50);
    // barcaza al fondo
    L.caja(250, 2, 92, 210, 16, 26, '#3b4654').caja(262, 18, 96, 60, 22, 18, '#c9512e').caja(326, 18, 96, 60, 22, 18, '#2f6fa8').caja(410, 18, 96, 30, 34, 18, '#e4e7ea').cara(415, 34, 96, 20, 8, m === 'noche' ? '#ffd36b' : '#35506b', { luz: 1 });
    // piso del muelle
    L.caja(-80, -12, 0, ANCHO + 160, 12, 64, '#8d9298').caja(-80, -60, 0, ANCHO + 160, 48, 62, '#565c63');
    for (let x = -84; x < ANCHO + 80; x += 28) { L.cara(x, -12, 0, 14, 12, '#ffc61a').cara(x + 14, -12, 0, 14, 12, '#1d1f22'); }
    for (let x = -40; x < ANCHO + 60; x += 118) L.cara(x, -60, 0, 20, 48, '#474d54').cara(x + 4, -34, 0, 12, 6, '#2f3439');
    // contenedores
    const cont = (x, y, z, w, c, h = 40) => { L.caja(x, y, z, w, h, 30, c); for (let k = 6; k < w - 6; k += 10) L.cara(x + k, y + 5, z, 3, h - 10, mez(c, '#000000', .2)); L.cara(x, y + h - 3, z, w, 3, mez(c, '#ffffff', .15)); };
    cont(398, 0, 20, 92, '#d9552b'); cont(410, 40, 22, 80, '#2f74b5'); cont(286, 0, 20, 100, '#2f74b5'); cont(276, 40, 22, 100, '#e0a32a'); cont(170, 0, 18, 104, '#3f8f6b');
    // grúa: torre, pluma y carga lejos de Colita
    const T = '#f2b01e'; L.caja(884, 0, 24, 46, 18, 24, '#3a4047'); for (let i = 0; i < 10; i++) L.caja(898, 18 + i * 17, 28, 18, 17, 14, i % 2 ? T : '#d99a12');
    L.caja(884, 188, 26, 46, 22, 20, T).cara(890, 195, 26, 16, 10, '#30506b').caja(766, 206, 30, 120, 9, 9, T).caja(930, 206, 30, 60, 9, 9, T).caja(966, 190, 28, 26, 16, 14, '#4b5159');
    for (let k = 772; k < 884; k += 14) L.cara(k, 208, 30, 4, 5, '#b98010');
    L.caja(790, 78, 33, 2, 128, 0, '#22262a').caja(785, 70, 32, 12, 9, 6, '#c8312b').caja(770, 58, 32, 2, 12, 0, '#22262a').caja(810, 58, 32, 2, 12, 0, '#22262a').caja(764, 34, 28, 54, 24, 20, '#7f8b96').cara(770, 40, 28, 42, 4, '#626d77').cara(770, 49, 28, 42, 4, '#626d77');
    // zona de exclusión: conos y barrera
    const cono = (x, z) => L.caja(x - 3, 0, z, 18, 3, 11, '#e2611c').caja(x, 3, z + 2, 12, 7, 7, '#ff7a2a').caja(x + 2, 10, z + 3, 8, 5, 5, '#ffffff').caja(x + 3, 15, z + 3, 6, 7, 4, '#ff7a2a');
    cono(726, 6); cono(842, 6); cono(752, 48); cono(1010, 10); cono(520, 46);
    L.caja(748, 0, 9, 4, 21, 3, '#d7dbe0').caja(828, 0, 9, 4, 21, 3, '#d7dbe0'); for (let k = 0; k < 7; k++) L.caja(744 + k * 13, 13, 8, 13, 9, 3, k % 2 ? '#ffffff' : '#d8322c');
    // tambor y paleta
    L.caja(1056, 0, 16, 64, 6, 28, '#a77a48').caja(1062, 6, 18, 22, 28, 16, '#2f74b5').caja(1090, 6, 18, 22, 28, 16, '#2f74b5'); cont(60, 0, 24, 96, '#d9552b');
  },

  /* la calle: para practicar inglés conversando */
  calle(L, luz, m) {
    cielo(L, luz, m, { alto: 210 }); const noche = m === 'noche', far = noche ? '#111c3c' : m === 'tarde' ? '#5a3f69' : '#8fb7cf', r = azar(41);
    for (let x = -60; x < ANCHO + 60; x += 44) { const h = 46 + Math.round(r() * 9) * 8; L.rect(x, 206 - h, 45, h, far); if (noche) for (let k = 0; k < 4; k++) if (r() < .6) L.rect(x + 8 + (k % 2) * 16, 214 - h + Math.floor(k / 2) * 16, 6, 7, '#ffd36b'); }
    L.rect(560, 60, 22, 146, far); L.rect(555, 74, 32, 24, far); L.rect(566, 48, 10, 13, far); L.rect(565, 80, 12, 12, noche ? '#ffe9a8' : '#f4f8fa');
    L.rect(-60, 205, ANCHO + 120, 40, noche ? '#1a2342' : '#a9b7bd');
    const casa = (x, w, h, c, z = 34) => { L.caja(x, 0, z, w, h, 20, c); L.caja(x - 3, h, z - 2, w + 6, 6, 24, mez(c, '#ffffff', .3)); const q = azar(x + 3); for (let y = 34; y < h - 20; y += 30) for (let k = 10; k < w - 16; k += 27) { L.cara(x + k - 2, y - 2, z, 18, 22, mez(c, '#ffffff', .35)); L.cara(x + k, y, z - .02, 14, 18, noche && q() < .65 ? '#ffd36b' : noche ? '#1c2848' : '#bfe3f2', { luz: 1 }); } };
    casa(356, 92, 150, '#a94f3c'); casa(452, 66, 118, '#c98a5a'); casa(250, 98, 176, '#6f7f8f'); casa(140, 102, 136, '#a94f3c'); casa(780, 96, 160, '#7a5f8f'); casa(884, 84, 126, '#a94f3c'); casa(976, 104, 172, '#c98a5a'); casa(1090, 90, 140, '#6f7f8f'); casa(30, 100, 160, '#7a5f8f');
    L.cara(376, 0, 33.9, 18, 28, '#2a3a5e').cara(806, 0, 33.9, 18, 28, '#5c2f27').cara(470, 0, 33.9, 16, 26, '#2f5a4a').cara(908, 0, 33.9, 16, 26, '#2a3a5e').cara(286, 0, 33.9, 18, 28, '#5c2f27');
    // vereda y pista
    L.caja(-80, -10, 0, ANCHO + 160, 10, 60, '#b9bec4').caja(-80, -14, -4, ANCHO + 160, 10, 4, '#d8dce0').caja(-80, -60, 0, ANCHO + 160, 46, 60, '#3b4048');
    for (let x = -60; x < ANCHO + 60; x += 92) L.cara(x, -44, 0, 46, 6, '#f1d05a'); for (let x = -60; x < ANCHO + 80; x += 58) L.cara(x, -10, 0, 2, 10, '#9aa0a7');
    // farolas
    const faro = x => L.caja(x - 4, 0, 14, 16, 6, 10, '#2d343d').caja(x, 6, 16, 7, 108, 6, '#2d343d').caja(x - 6, 114, 14, 20, 20, 12, noche || m === 'tarde' ? '#ffe08a' : '#e9eef2', { luz: 1 }).caja(x - 8, 134, 13, 24, 5, 14, '#2d343d'); faro(512); faro(1050); faro(232); faro(760);
    // cabina roja
    const R = '#d1322d'; L.caja(684, 0, 14, 46, 92, 26, R).caja(680, 92, 12, 54, 8, 30, '#b3261f').cara(690, 82, 14, 34, 7, '#fff4d6', { luz: 1 }); for (let y = 0; y < 4; y++) for (let k = 0; k < 3; k++) L.cara(690 + k * 12, 14 + y * 16, 14, 10, 13, noche ? '#ffe9b0' : '#d6eef7', { luz: 1 });
    // banca y planta
    L.caja(418, 10, 12, 62, 5, 16, '#9a6538').caja(424, 0, 14, 5, 10, 12, '#2d343d').caja(468, 0, 14, 5, 10, 12, '#2d343d').caja(418, 19, 26, 62, 13, 3, '#b07744').caja(846, 0, 10, 26, 14, 18, '#8a5a3a').caja(842, 14, 8, 34, 18, 22, '#4a9a4d').caja(850, 32, 12, 18, 9, 14, '#5cb05c');
  },

  /* la luna: ciencia y tecnología */
  luna(L, luz, m) {
    const N = LUZ.noche; L.rect(-60, -40, ANCHO + 120, 340, '#04050d'); L.rect(-60, 60, ANCHO + 120, 160, '#080a1a'); L.rect(-60, 130, ANCHO + 120, 100, '#0d1127');
    const r = azar(99); for (let i = 0; i < 190; i++) { const s = r() < .15 ? 3 : 2; L.rect(r() * ANCHO, r() * 190 - 8, s, s, ['#ffffff', '#9fb4ff', '#ffe2b0'][Math.floor(r() * 3)]); }
    // la Tierra, en bloques
    const B = 7, R = 5, cx = 742, cy = 58; for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { if (i * i + j * j > R * R + 3) continue; const n = Math.sin(i * 1.7 + j * .9) + Math.cos(j * 1.9 - i * .6), sombra = i + j > 4; let c = n > .75 ? '#5cb85c' : n < -1.15 ? '#ffffff' : '#2f86d6'; if (Math.abs(j) === R) c = '#eaf6ff'; L.rect(cx + i * B, cy + j * B, B + .4, B + .4, sombra ? mez(c, '#04050d', .55) : c); }
    // planeta con anillo para pantallas anchas
    for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) if (i * i + j * j <= 11) L.rect(1000 + i * 8, 70 + j * 8, 8.4, 8.4, j % 2 ? '#d9a066' : '#c98a4b'); for (let i = -7; i <= 7; i++) if (Math.abs(i) > 2) L.rect(1000 + i * 8, 72 - i * 2, 8.4, 4, '#e8d3a8');
    for (let x = -60, q = azar(17); x < ANCHO + 60; x += 30) { const h = 8 + Math.round(q() * 5) * 6; L.rect(x, 226 - h, 31, h + 4, '#3a3f52'); }
    L.caja(-80, -12, 0, ANCHO + 160, 12, 64, '#b9bcc7').caja(-80, -60, 0, ANCHO + 160, 48, 62, '#7d8191');
    const q = azar(23); for (let i = 0; i < 34; i++) L.cara(-60 + q() * 1300, -56 + q() * 34, 0, 10 + q() * 20, 6, q() < .5 ? '#6d7182' : '#8e92a2');
    // cráteres
    const crater = (x, z, w) => L.caja(x, 0, z, w, 1, 13, '#8b8fa0').caja(x + 5, 1, z + 3, w - 10, .6, 7, '#6e7284'); crater(470, 34, 40); crater(708, 8, 34); crater(330, 16, 52); crater(960, 34, 60); crater(1100, 12, 40); crater(120, 30, 46);
    // telescopio
    L.caja(756, 0, 18, 5, 40, 4, '#4a5168').caja(740, 0, 14, 5, 16, 4, '#4a5168').caja(772, 0, 14, 5, 16, 4, '#4a5168').caja(742, 14, 14, 33, 4, 4, '#4a5168').caja(748, 40, 16, 22, 10, 12, '#5d6580').caja(726, 50, 14, 30, 16, 14, '#e8ebf5').caja(744, 58, 14, 30, 16, 14, '#e8ebf5').caja(764, 67, 13, 24, 18, 16, '#f2a33a').cara(730, 54, 14, 8, 8, '#4bc6c0');
    // cohete
    const ro = 436; L.caja(ro - 14, 0, 26, 12, 22, 14, '#d8452f').caja(ro + 30, 0, 26, 12, 22, 14, '#d8452f').caja(ro, 10, 22, 30, 62, 24, '#f0f2f8').caja(ro + 4, 72, 24, 22, 14, 18, '#d8452f').caja(ro + 9, 86, 27, 12, 10, 11, '#d8452f').caja(ro + 12, 96, 29, 5, 10, 6, '#f0f2f8').cara(ro + 8, 44, 22, 14, 14, '#2b9bd1').cara(ro + 11, 47, 21.9, 5, 5, '#d5f2ff').cara(ro, 24, 22, 30, 5, '#d8452f').caja(ro + 6, 3, 26, 18, 7, 14, '#555c70');
    // panel y antena
    L.caja(886, 0, 22, 4, 26, 4, '#5d6580').caja(860, 26, 20, 58, 26, 3, '#2c5fb8'); for (let k = 1; k < 5; k++) L.cara(860 + k * 11.6, 26, 20, 1.6, 26, '#7fa9ec'); L.cara(860, 38, 20, 58, 1.6, '#7fa9ec');
    L.caja(232, 0, 24, 40, 24, 24, '#e2a93b').caja(224, 0, 20, 6, 10, 5, '#5d6580').caja(272, 0, 20, 6, 10, 5, '#5d6580').caja(240, 24, 28, 24, 16, 14, '#f0f2f8').caja(250, 40, 32, 3, 22, 3, '#f0f2f8').cara(238, 6, 24, 12, 12, '#2b2f3d');
    return N;
  },

  /* el taller: electrónica y reparaciones */
  taller(L, luz, m) {
    L.rect(-60, -40, ANCHO + 120, 270, '#24424a', 1); for (let y = -40; y < 226; y += 26) L.rect(-60, y, ANCHO + 120, 2, '#1d383f', 1); for (let y = 0, k = 0; y < 226; y += 26, k++) for (let x = -60 + (k % 2) * 30; x < ANCHO + 60; x += 60) L.rect(x, y - 24, 2, 24, '#1d383f', 1);
    // ventana con la hora real
    const v = LUZ[m].cielo; L.rect(566, 14, 96, 74, '#c9955a', 1); v.slice(0, 4).forEach((c, i) => L.rect(572, 20 + i * 15.5, 84, 16, c)); if (m === 'noche') { L.rect(636, 26, 10, 10, '#e9edff'); L.rect(590, 40, 2, 2, '#fff'); L.rect(612, 30, 2, 2, '#fff'); } else L.rect(632, 26, 13, 13, '#fff4c2'); L.rect(612, 20, 4, 62, '#c9955a', 1); L.rect(572, 49, 84, 4, '#c9955a', 1);
    // tablero de herramientas
    L.rect(372, 28, 150, 92, '#b98650', 1); for (let y = 36; y < 116; y += 11) for (let x = 380; x < 518; x += 11) L.rect(x, y, 2, 2, '#8f6438', 1);
    L.rect(388, 42, 8, 46, '#cfd6dc', 1); L.rect(382, 40, 20, 10, '#cfd6dc', 1); L.rect(414, 42, 6, 26, '#cfd6dc', 1); L.rect(411, 66, 12, 26, '#e0402f', 1); L.rect(438, 42, 5, 22, '#cfd6dc', 1); L.rect(435, 62, 11, 28, '#2f74b5', 1); L.rect(462, 44, 7, 24, '#8d97a0', 1); L.rect(474, 44, 7, 24, '#8d97a0', 1); L.rect(460, 66, 8, 28, '#f2b01e', 1); L.rect(475, 66, 8, 28, '#f2b01e', 1); L.rect(496, 42, 16, 16, '#30363c', 1); L.rect(500, 46, 8, 8, '#e08a3c', 1);
    // piso
    L.caja(-80, -12, 0, ANCHO + 160, 12, 64, '#5a6f75').caja(-80, -60, 0, ANCHO + 160, 48, 62, '#3b4d53'); for (let x = -80, k = 0; x < ANCHO + 80; x += 46, k++) if (k % 2) L.cara(x, -12, 0, 46, 12, '#4d6066');
    // mesa con televisor y osciloscopio
    L.caja(704, 44, 14, 176, 8, 36, '#b07a45').caja(710, 0, 16, 9, 44, 8, '#7d532c').caja(862, 0, 16, 9, 44, 8, '#7d532c').caja(716, 52, 22, 62, 48, 26, '#8a5a34').cara(722, 60, 22, 40, 33, '#10201a', { luz: 1 }).cara(766, 82, 22, 7, 6, '#ffcf4d').cara(766, 72, 22, 7, 6, '#d9dee2');
    for (const [x, y] of [[724, 72], [729, 78], [734, 84], [739, 78], [744, 70], [749, 66], [754, 73]]) L.cara(x, y, 21.9, 5, 4, '#59ff8a', { luz: 1 });
    L.caja(728, 100, 34, 3, 24, 3, '#cfd6dc').caja(748, 100, 34, 3, 30, 3, '#cfd6dc').caja(796, 52, 20, 52, 32, 22, '#d5dbe0').cara(801, 60, 20, 28, 19, '#0f2c3d', { luz: 1 }); for (let k = 0; k < 6; k++) L.cara(803 + k * 4, 67 + (k % 2 ? 5 : 0), 19.9, 4, 3, '#4fd6ff', { luz: 1 }); L.cara(834, 72, 20, 8, 6, '#e0402f').cara(834, 62, 20, 8, 6, '#2f74b5');
    // lámpara y repisa
    L.caja(856, 52, 24, 14, 4, 12, '#30363c').caja(861, 56, 28, 3, 40, 3, '#30363c').caja(838, 92, 24, 26, 12, 14, '#f2b01e').cara(842, 88, 24, 18, 4, '#fff3c4', { luz: 1 });
    L.caja(930, 0, 26, 110, 150, 26, '#7d532c'); for (const y of [8, 54, 100]) { L.cara(936, y, 26, 98, 40, '#3c2715'); const q = azar(y + 5); for (let k = 0; k < 6; k++) L.caja(940 + k * 15, y, 25, 13, 14 + Math.round(q() * 3) * 6, 3, ['#e0402f', '#2f74b5', '#f2b01e', '#4aa36b', '#d5dbe0'][Math.floor(q() * 5)]); }
    // cajas y banco a la izquierda
    L.caja(398, 0, 16, 78, 44, 32, '#c9955a').cara(404, 6, 16, 66, 32, '#b7834a').cara(428, 18, 16, 20, 8, '#8f6438').caja(410, 44, 20, 50, 28, 24, '#d5a76c').cara(424, 54, 20, 20, 7, '#a5743d').caja(250, 0, 22, 100, 70, 28, '#4c6a72').cara(256, 38, 22, 88, 26, '#3f5a61').cara(256, 7, 22, 88, 26, '#3f5a61').cara(292, 49, 22, 16, 5, '#cfd6dc').cara(292, 18, 22, 16, 5, '#cfd6dc');
  }
};
export const ESCENAS = { ribera: 'La ribera', muelle: 'El muelle', calle: 'La calle', luna: 'La luna', taller: 'El taller' };
const CIELO_ALTO = { ribera: m => LUZ[m].cielo[0], muelle: m => LUZ[m].cielo[0], calle: m => LUZ[m].cielo[0], luna: () => '#04050d', taller: () => '#24424a' };

const hechas = new Map();
/* devuelve el dibujo como texto SVG; se guarda para no rehacerlo */
export function escena(nombre, { hora = momento(), neon = false, clase = 'escena' } = {}) {
  if (!ESC[nombre]) nombre = 'ribera'; const k = nombre + hora + (neon ? 'n' : '');
  if (!hechas.has(k)) { const luz = nombre === 'luna' ? { ...LUZ.dia, k: 0 } : nombre === 'taller' ? { ...LUZ.dia, k: hora === 'noche' ? .16 : 0, tinte: '#0b1540' } : LUZ[hora]; const L = lienzo(luz, neon); ESC[nombre](L, nombre === 'luna' || nombre === 'taller' ? luz : LUZ[hora], hora); hechas.set(k, L.svg()); }
  return `<svg class="${clase}" viewBox="0 0 ${ANCHO} ${ALTO}" preserveAspectRatio="xMidYMax slice" aria-hidden="true" shape-rendering="crispEdges">${hechas.get(k)}</svg>`;
}
/* color de arriba del todo, para pintar la barra de estado del teléfono */
export const colorCielo = (nombre, hora = momento(), neon = false) => { const c = (CIELO_ALTO[nombre] || CIELO_ALTO.ribera)(hora); return neon ? verde(c) : c; };
