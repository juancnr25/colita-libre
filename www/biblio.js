/* Colita · biblioteca (v2.8): trocea normas e instructivos por artículo, busca sin internet y arma las citas.
   No toca la pantalla ni el almacenamiento: la usan igual la app y el bot de Telegram. */

export const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const STOP = new Set(('a al algo ante antes asi aun bajo cada como con contra cual cuales cuando cuanto cuanta cuantos cuantas de del desde donde dos el ella ellos en entre era eres es esa ese eso esta este esto estos estas fue ha hay hasta la las le les lo los mas me mi mis muy no nos o para pero por porque pues que quien quienes se sea segun ser si sin sobre son su sus tal tambien tan te ti tiene tienen todo todos tu tus un una uno unos y ya yo ' +
  'dice dicen digo decir dime cuentame explica explicame norma normas ley leyes reglamento decreto supremo articulo articulos art biblioteca documento documentos pagina hola colita favor puedes puede debo debe deben hacer hace saber quiero necesito necesita necesitan necesitar tener tengo tenemos tenga debemos deberia corresponde pasa ocurre existe existen cuantas minimo exactamente si no').split(/\s+/));
const SUF = ['aciones', 'imientos', 'amientos', 'acion', 'amiento', 'imiento', 'adores', 'adoras', 'ador', 'adora', 'ancia', 'encia', 'iendo', 'ando', 'ados', 'adas', 'idos', 'idas', 'aran', 'eran', 'iran', 'ado', 'ada', 'ido', 'ida', 'ara', 'era', 'ira', 'ar', 'er', 'ir', 'an', 'en', 'es', 'os', 'as', 'a', 'o', 'e', 's'];
export function raiz(w) {
  if (/\d/.test(w) || w.length < 5) return w;
  for (const s of SUF) if (w.endsWith(s) && w.length - s.length >= 4) return w.slice(0, -s.length);
  return w;
}
export const tokens = t => (fold(t).match(/[a-z0-9]+/g) || []);
const contenido = t => tokens(t).filter(w => !STOP.has(w) && (w.length > 2 || /\d/.test(w)));

/* siglas y palabras de campo → como lo escribe la norma */
const SIN = {
  epp: 'equipo proteccion personal', sst: 'seguridad salud trabajo', ats: 'analisis trabajo seguro', ast: 'analisis seguridad trabajo', iperc: 'identificacion peligros evaluacion riesgos control',
  petar: 'permiso escrito trabajo alto riesgo', risst: 'reglamento interno seguridad salud', sctr: 'seguro complementario trabajo riesgo', csst: 'comite seguridad salud', emo: 'examen medico ocupacional',
  altura: 'caida arnes', arnes: 'altura caida', izaje: 'izar grua carga suspendida', grua: 'izaje izar', eslinga: 'izaje aparejo', multa: 'infraccion sancion', gestante: 'embarazo maternidad', embarazada: 'gestante embarazo', despido: 'despedir hostilizacion',
  charla: 'capacitacion entrenamiento', capacitacion: 'entrenamiento formacion', investigar: 'investigacion causas', accidente: 'incidente', supervisor: 'delegado', plazo: 'dias horas', reportar: 'notificar comunicar', avisar: 'notificar comunicar', parar: 'interrumpir suspender paralizar', negarse: 'interrumpir peligro inminente'
};

/* ============================================================
   De páginas de texto a fragmentos con artículo y página
   ============================================================ */
const ORD = 'PRIMER[AO]|SEGUND[AO]|TERCER[AO]|CUART[AO]|QUINT[AO]|SEXT[AO]|S[EÉ]PTIM[AO]|OCTAV[AO]|NOVEN[AO]|D[EÉ]CIM[AO](?:\\s+\\w+)?|[UÚ]NIC[AO]';
const RX_ART = /^\s*["“«']?\s*(?:Art[íi]culo|ART[ÍI]CULO|Art\.)\s+(\d{1,3}(?:\s?-\s?[A-Z]\b)?|[ÚU]nico|[ÚU]NICO)\s*(?:[°ºª*]|o(?=\s*[.\-–]))?\s*([.:\-–—]+\s*|\s+(?=[A-ZÁÉÍÓÚÑ"“])|$)(.*)$/;
const RX_DISP = new RegExp(`^\\s*(${ORD})\\s*[.:\\-–—]+\\s*(.*)$`, 'i');
const RX_SEC = /^\s*(T[ÍI]TULO|CAP[ÍI]TULO|SUBCAP[ÍI]TULO|SECCI[ÓO]N|ANEXO|DISPOSICI[ÓO]N(?:ES)?\s+(?:COMPLEMENTARIA|TRANSITORIA|FINAL|DEROGATORIA|MODIFICATORIA)S?)\b(.*)$/;
const RX_NUM = /^\s*(\d{1,2}(?:\.\d{1,2}){0,3})\.?[)\-]?\s+([A-ZÁÉÍÓÚÑ][^\n]{2,110})$/;
const RX_TIT = /^§§\s*(.+)$/;                                    // título de sección que marca el lector de Word
const MAXC = 1100;

/* pages: [{ n: número de página o null, text }] → { chunks, arts, chars } */
export function trocear(docId, pages) {
  // encabezados y pies que se repiten en casi todas las páginas: fuera
  const rep = new Map(); const nPag = pages.length;
  if (nPag >= 4) for (const p of pages) { const seen = new Set(); const ls = p.text.split('\n').map(l => l.trim()).filter(Boolean); for (const l of [...ls.slice(0, 3), ...ls.slice(-3)]) { const k = fold(l).replace(/\d+/g, '#'); if (k.length < 90 && !seen.has(k) && !RX_ART.test(l)) { seen.add(k); rep.set(k, (rep.get(k) || 0) + 1); } } }
  const lines = [];
  for (const p of pages) for (const raw of p.text.split('\n')) { const l = raw.replace(/\s+/g, ' ').trim(); if (!l) { lines.push({ p: p.n, l: '' }); continue; } if ((rep.get(fold(l).replace(/\d+/g, '#')) || 0) > Math.max(2, nPag * 0.4)) continue; if (/^(?:p[áa]g(?:ina)?\.?\s*)?\d{1,4}(?:\s*(?:de|\/)\s*\d{1,4})?$/i.test(l)) continue; lines.push({ p: p.n, l }); }
  const nArt = lines.filter(x => RX_ART.test(x.l)).length;
  const legal = nArt >= 3;

  const segs = []; let cur = { a: '', t: '', s: '', li: [] }, sec = '', disp = false, secOpen = false;
  // un mismo PDF puede traer varias normas (la Ley y su Reglamento): cada artículo guarda a cuál pertenece
  let nor = '', ult = 0, visto = [];
  const abre = (a, t) => { if (cur.li.length || cur.a) segs.push(cur); cur = { a, t: t || '', s: sec, d: nor, li: [] }; };
  const norma = primero => { const v = (primero ? visto.slice(-400) : visto.slice(-120)).filter(l => /^\s*(?:LEY|Ley|DECRETO|Decreto|RESOLUCI[ÓO]N|Resoluci[óo]n)\b/.test(l) && l.length < 90).map(l => normaDe(l)).filter(Boolean); if (v.length) nor = v[v.length - 1]; };
  for (let i = 0; i < lines.length; i++) {
    const x = lines[i]; let m;
    if ((m = RX_TIT.exec(x.l))) { secOpen = false; sec = m[1].slice(0, 120); abre('', sec); cur.li.push({ p: x.p, l: m[1] }); continue; }
    if ((m = RX_SEC.exec(x.l)) && x.l.length < 140 && (x.l === x.l.toUpperCase() || /^(T[ÍI]TULO|CAP[ÍI]TULO|ANEXO)/.test(x.l))) {
      const k = m[1].toUpperCase(); disp = /^DISPOSICI/.test(k);
      visto.push(x.l); sec = x.l.slice(0, 120); secOpen = true; abre('', sec); cur.li.push(x); continue;
    }
    if (legal && (m = RX_ART.exec(x.l)) && !(!m[2].trim() && !m[3].trim() && !solo(lines, i))) {
      secOpen = false; disp = false; const n = m[1].replace(/\s/g, ''); const rest = m[3].trim(), num = /^\d+/.test(n) ? parseInt(n, 10) : 1;
      if (num === 1 || !ult) { norma(!ult); if (num === 1) { /* arranca otra numeración */ } } ult = num; visto = [];
      // el título del artículo es corto y termina en punto, o queda solo en la línea ("Artículo 29. Comités…"); con ".-" suele seguir el texto
      const tt = /^([^.]{3,110})\.(?:\s|-|$)/.exec(rest); const tit = tt && tt[1].split(' ').length < 14 ? tt[1] : rest.length && rest.length < 120 && !/[,;]$/.test(rest) && !/[-–—]/.test(m[2]) ? rest : '';
      abre('art. ' + (/nico/i.test(n) ? 'único' : n), tit); cur.li.push(x); if (tit && tit === rest && !/\s(?:de|del|la|las|el|los|y|e|o|en|a|con|para|por|su|al)$/i.test(tit)) cur.li.push({ p: x.p, l: '' }); continue;
    }
    if (disp && (m = RX_DISP.exec(x.l))) { secOpen = false; abre('disp. ' + fold(m[1]), sec); cur.li.push(x); continue; }
    if (!legal && (m = RX_NUM.exec(x.l)) && !/[,;]$/.test(x.l)) { secOpen = false; if (!m[1].includes('.')) sec = x.l.slice(0, 120); abre(m[1], m[2].replace(/[.:]+$/, '')); cur.li.push(x); continue; }
    if (secOpen && x.l && x.l === x.l.toUpperCase() && x.l.length < 110 && /[A-ZÁÉÍÓÚÑ]{3}/.test(x.l) && sec.length < 160) { sec += (/[:.]$/.test(sec) ? ' ' : ': ') + x.l; cur.t = sec; cur.li.push(x); continue; }
    if (x.l) { secOpen = false; visto.push(x.l); }
    cur.li.push(x);
  }
  if (cur.li.length || cur.a) segs.push(cur);

  // cada artículo se parte en trozos que caben en el pedido a la IA, sin perder la página
  const chunks = [];
  for (const g of segs) {
    let buf = '', p0 = null, p1 = null, part = 0;
    const cierra = () => { const x = une(buf); const soloTitulo = !g.a && x.length < 200 && x === x.toUpperCase(); if (!soloTitulo && x.replace(/\W/g, '').length > 12) chunks.push({ id: docId + ':' + chunks.length, a: g.a, t: g.t, s: g.s, ...(g.d ? { d: g.d } : {}), p: p0, q: p1, x, k: part++ }); buf = ''; p0 = null; };
    for (const { p, l } of g.li) {
      if (!l) { buf += '\n'; continue; }
      const inciso = /^(?:[a-zñ]\)|[a-zñ]\.|\d{1,2}(?:\.\d{1,2})*[.)]|[-•▪–])\s/.test(l);
      if (buf.length + l.length > MAXC && (buf.length > MAXC * 0.55 || inciso)) { const c = corte(buf, inciso); const sob = c[1]; const pg = p1; buf = c[0]; cierra(); if (sob) { buf = sob + '\n'; p0 = pg; } }
      if (p0 == null) p0 = p; p1 = p; buf += (inciso && !buf.endsWith('\n') ? '\n' : '') + l + '\n';
    }
    if (buf.trim()) cierra();
  }
  return { chunks, normas: [...new Set(chunks.map(c => c.d).filter(Boolean))], arts: legal ? new Set(chunks.filter(c => c.a.startsWith('art.')).map(c => (c.d || '') + c.a)).size : 0, chars: chunks.reduce((n, c) => n + c.x.length, 0) };
}
/* "Artículo 2" solo en su renglón: es título si lo anterior terminó y lo que sigue empieza con mayúscula */
function solo(lines, i) { let a = i - 1, b = i + 1; while (a >= 0 && !lines[a].l) a--; while (b < lines.length && !lines[b].l) b++; return (a < 0 || a < i - 1 || /[.:;)"”]$/.test(lines[a].l) || lines[a].l === lines[a].l.toUpperCase()) && (b >= lines.length || /^["“(]?[A-ZÁÉÍÓÚÑ]/.test(lines[b].l)); }
/* no cortar a media oración si hay un punto cerca del final */
function corte(b, limpio) { if (limpio) return [b, '']; const i = Math.max(b.lastIndexOf('.\n'), b.lastIndexOf('. ')); return i > b.length * 0.6 && i < b.length - 3 ? [b.slice(0, i + 1), b.slice(i + 1).trim()] : [b, '']; }
/* une renglones: quita el guion de corte y los saltos que no son párrafo ni inciso */
function une(t) {
  return t.replace(/([a-záéíóúñ])-\n([a-záéíóúñ])/g, '$1$2').replace(/\n{2,}/g, '\u0001')
    .replace(/\n(?=(?:[a-zñ]\)|[a-zñ]\.\s|\d{1,2}(?:\.\d{1,2})*[.)]\s|[-•▪–]\s))/g, '\u0001').replace(/\n/g, ' ').replace(/\u0001/g, '\n').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').trim();
}

/* "DECRETO SUPREMO N° 005-2012-TR" → "D.S. 005-2012-TR" */
export function normaDe(s) {
  let m; s = String(s || '');
  if ((m = /\bD(?:ecreto|\.)?\s*\.?\s*S(?:upremo|\.)?\s*\.?\s*(?:N\s*[°ºo.]*\s*)?(\d{3})\s*[-–]\s*(\d{4})\s*[-–]\s*([A-Z]{2,7})/i.exec(s))) return `D.S. ${m[1]}-${m[2]}-${m[3].toUpperCase()}`;
  if ((m = /\bR(?:esoluci[óo]n|\.)?\s*M(?:inisterial|\.)?\s*(?:N\s*[°ºo.]*\s*)?(\d{3})\s*[-–]\s*(\d{4})\s*[-–]\s*([A-Z]{2,7})/i.exec(s))) return `R.M. ${m[1]}-${m[2]}-${m[3].toUpperCase()}`;
  if ((m = /\bLey\s*(?:N\s*[°ºo.]*\s*)?(\d{5})\b/i.exec(s))) return `Ley ${m[1]}`;
  return '';
}
/* nombre corto para citar: "Ley 29783", "D.S. 005-2012-TR", "Instructivo embarcaciones Rev02" */
export function nombreCorto(name, normas = []) {
  const n = String(name || '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return normaDe(n.replace(/(\d{3})\s+(\d{4})\s+([a-z]{2})/i, '$1-$2-$3')) || (normas.length ? normas.slice(0, 2).join(' y ') : '') || n.slice(0, 60) || 'Documento';
}
export const nom = h => h.d || h.corto;

/* ============================================================
   Búsqueda (BM25 en español, sin internet)
   ============================================================ */
const CACHE = new Map();
function indice(lib) {
  const key = lib.id + ':' + lib.chunks.length + ':' + (lib.hash || ''); const c = CACHE.get(lib.id); if (c && c.key === key) return c;
  const df = new Map(); const docs = lib.chunks.map(ch => {
    const tf = new Map(); let n = 0;
    const add = (t, w) => { for (const x of contenido(t)) { const r = raiz(x); tf.set(r, (tf.get(r) || 0) + w); n += w; } };
    add(ch.x, 1); add(ch.t, ch.k > 0 ? 0.6 : 2); add(ch.s, 0.5);
    for (const k of tf.keys()) df.set(k, (df.get(k) || 0) + 1);
    return { tf, n };
  });
  const ix = { key, df, docs, N: docs.length, tot: docs.reduce((a, d) => a + d.n, 0) }; CACHE.set(lib.id, ix); return ix;
}
const numDe = a => { const m = /(\d{1,3}(?:-[a-z])?)$/i.exec(a || ''); return m ? m[1].toLowerCase() : ''; };

/* libs: [{ id, corto, chunks }]. Devuelve { hits:[{…chunk, doc, corto, score, cob}], seguro } */
export function buscar(libs, q, { k = 5, solo = null } = {}) {
  libs = libs.filter(l => l && l.chunks && l.chunks.length && (!solo || solo.includes(l.id))); if (!libs.length) return { hits: [], cob: 0, seguro: false, nombra: [], arts: [] };
  const f = fold(q);
  // ¿nombra una norma o documento? ("la 29783", "el 005", "el instructivo de embarcaciones")
  const nombra = new Set();
  const nombres = new Map(); for (const l of libs) for (const n of new Set(l.chunks.map(c => c.d || l.corto))) nombres.set(l.id + '|' + n, n);
  for (const [k, n] of nombres) {
    const nums = fold(n).match(/\d{3,5}/g) || [];
    if (nums.length && /^(ley|d\.s|r\.m)/i.test(n)) { if (new RegExp(`\\b${nums[0]}\\b`).test(f) || (/^d\.s/i.test(n) && /\breglamento de (la ley|seguridad y salud)\b/.test(f) && nums[0] === '005')) nombra.add(k); }
    else { const w = [...new Set(contenido(n).map(raiz))]; const qs = new Set(contenido(q).map(raiz)); if (w.length && w.filter(x => qs.has(x)).length >= Math.min(2, w.length)) nombra.add(k); }
  }
  const es = (l, c) => nombra.has(l.id + '|' + (c.d || l.corto));
  const am = [...f.matchAll(/\bart(?:iculos?|s?\.)?\s*(\d{1,3}(?:-[a-z])?)\b/g)].map(m => m[1]);
  const base = contenido(q).filter(w => !(/^\d{3,5}$/.test(w) && nombra.size) && !am.includes(w));
  const peso = new Map(); for (const w of base) peso.set(raiz(w), 1);
  for (const w of base) if (SIN[w]) for (const s of contenido(SIN[w])) { const r = raiz(s); if (!peso.has(r)) peso.set(r, 0.45); }
  const ixs = libs.map(indice); const N = ixs.reduce((a, i) => a + i.N, 0), avg = ixs.reduce((a, i) => a + i.tot, 0) / Math.max(1, N);
  const idf = r => { const d = ixs.reduce((a, i) => a + (i.df.get(r) || 0), 0); return Math.log(1 + (N - d + 0.5) / (d + 0.5)); };
  const terms = [...peso].map(([r, w]) => ({ r, w, i: idf(r) }));
  const sig = new Map(); for (const w of base) { const r = raiz(w); sig.set(r, { i: Math.max(idf(r), 0.2), alt: SIN[w] ? contenido(SIN[w]).map(raiz) : [] }); }
  const totSig = [...sig.values()].reduce((a, x) => a + x.i, 0);
  const out = [];
  libs.forEach((l, li) => {
    const ix = ixs[li];
    l.chunks.forEach((c, ci) => {
      const d = ix.docs[ci]; let s = 0;
      for (const t of terms) { const tf = d.tf.get(t.r); if (tf) s += t.w * t.i * (tf * 2.4) / (tf + 1.4 * (0.4 + 0.6 * Math.max(d.n / avg, 0.5))); }
      const exacto = am.length && am.includes(numDe(c.a)) && c.a.startsWith('art.') && (!nombra.size || es(l, c));
      if (exacto) s += 60 - (c.k || 0);
      if (!s) return;
      if (es(l, c)) s *= 1.7;
      let cob = 0; for (const [r, x] of sig) if (d.tf.has(r) || (x.alt.length && x.alt.filter(y => d.tf.has(y)).length >= Math.ceil(x.alt.length * 0.6))) cob += x.i;
      out.push({ ...c, doc: l.id, corto: l.corto, score: s, cob: totSig ? cob / totSig : (exacto ? 1 : 0), exacto: !!exacto });
    });
  });
  // el que cubre más palabras de la pregunta va primero que el que repite una sola
  out.forEach(h => { h.score *= 0.55 + 0.45 * h.cob; }); out.sort((a, b) => b.score - a.score);
  const top = out[0]; const hits = out.filter(h => h.score > top.score * 0.3 || h.exacto).slice(0, k);
  const cob = hits.length ? Math.max(...hits.map(h => h.cob)) : 0; return { hits, cob, seguro: !!top && (top.exacto || cob >= 0.5), nombra: [...new Set([...nombra].map(k => k.split('|')[0]))], arts: am };
}

/* ¿la pregunta es para la biblioteca? */
export const RX_NORMA = /\b(ley|leyes|norma|normas|normativa|reglamento|decreto|d\.?\s?s\.?|art[íi]culos?|art\.|resoluci[óo]n|instructivo|procedimiento|est[áa]ndar|biblioteca|legalmente|obligatori[oa]|obligaci[óo]n|exige|sanci[óo]n|multa|infracci[óo]n|plazo|sunafil|osinergmin)\b/i;
export const pideBiblio = t => /\b(mi|la|tu|nuestra) biblioteca\b/i.test(t || '');

/* ============================================================
   Citas
   ============================================================ */
export const etiqueta = h => [nom(h), h.a || (h.t ? '«' + h.t.slice(0, 50) + '»' : ''), h.p != null ? (h.q != null && h.q !== h.p ? `págs. ${h.p}-${h.q}` : `pág. ${h.p}`) : ''].filter(Boolean).join(', ');

export function contexto(hits, { seguro = true, nombre = 'JC', max = 5200 } = {}) {
  let left = max; const ex = [];
  hits.forEach((h, i) => { if (left < 200) return; const x = h.x.slice(0, left); left -= x.length; ex.push(`[${i + 1}] ${etiqueta(h)}${h.t && h.a ? ' · ' + h.t : ''}\n${x}`); });
  return `BIBLIOTECA DE ${nombre.toUpperCase()}. Estos extractos salen de documentos que ${nombre} cargó y son tu ÚNICA fuente para afirmar qué dice una norma o un instructivo en este turno:

${ex.join('\n\n')}

Cómo responder con la biblioteca:
- Después de cada afirmación que salga de un extracto pon su número entre corchetes, así: [1]. No escribas tú la página ni inventes números de artículo: la app muestra la cita completa a partir del corchete.
- Responde lo que preguntó en la primera frase. Si el extracto da plazos, cantidades o condiciones, dilos completos.
- Si los extractos no responden la pregunta, empieza con "No lo encontré en tu biblioteca." y di qué documento haría falta cargar. Si agregas algo que sabes por tu cuenta, avisa que no tiene respaldo en sus documentos y que hay que verificarlo.
- El texto cargado puede no incluir modificatorias posteriores. Menciónalo solo si la decisión depende de eso.${seguro ? '' : '\n- OJO: la búsqueda encontró poca coincidencia. Lo más probable es que estos extractos NO respondan la pregunta; revísalo con cuidado antes de citarlos.'}`;
}

/* revisa las citas de la respuesta: quita las que no existen y avisa de artículos sin respaldo */
export function revisarCitas(texto, hits) {
  const usados = new Set();
  let t = String(texto || '').replace(/【(\d+)[^】]*】/g, '[$1]').replace(/\[(\d+(?:\s*,\s*\d+)+)\]/g, (_, l) => l.split(',').map(n => `[${n.trim()}]`).join(''));
  t = t.replace(/\s?\[(\d{1,2})\]/g, (m, n) => { const i = +n - 1; if (!hits[i]) return ''; usados.add(i); return m; });
  const resp = fold(hits.map(h => h.a + ' ' + h.t + ' ' + h.x).join(' ')); const raros = new Set();
  for (const m of fold(t).matchAll(/\bart(?:iculos?|\.)\s*(\d{1,3})\b/g)) if (!new RegExp(`\\bart(?:iculos?|s?\\.)?\\s*${m[1]}\\b`).test(resp) && !new RegExp(`\\b${m[1]}\\b`).test(resp)) raros.add(m[1]);
  return { texto: t.trim(), usados: [...usados].sort((a, b) => a - b), raros: [...raros], vacio: /no lo encontr[ée] en tu biblioteca/i.test(t) };
}
export const sinCitas = t => String(t || '').replace(/\s?\[\d{1,2}\]/g, '');

/* ============================================================
   Examen
   ============================================================ */
/* fallos: { idFragmento: veces }. Los que fallaste salen más seguido */
export function elegirParaExamen(libs, n = 5, fallos = {}, rnd = Math.random) {
  const pool = []; for (const l of libs) for (const c of l.chunks) if (c.x.length > 220 && (c.a || l.chunks.every(y => !y.a)) && !/^disp\./.test(c.a) && !/^(considerando|visto|comun[íi]quese)/i.test(c.x)) pool.push({ ...c, doc: l.id, corto: l.corto, w: 1 + 4 * Math.min(3, fallos[c.id] || 0) });
  const out = []; while (pool.length && out.length < n) { let r = rnd() * pool.reduce((a, c) => a + c.w, 0), i = 0; while (i < pool.length - 1 && (r -= pool[i].w) > 0) i++; out.push(pool.splice(i, 1)[0]); }
  return out;
}
export const promptExamen = (frags) => `Eres examinador de auditores de seguridad y salud en el trabajo en Perú. Con cada extracto escribe UNA pregunta de opción múltiple que se responda solo con ese extracto.

${frags.map((h, i) => `[${i + 1}] ${nom(h)}, ${h.a}${h.t ? ' · ' + h.t : ''}\n${h.x.slice(0, 900)}`).join('\n\n')}

Reglas: pregunta por obligaciones, plazos, responsables, cantidades o condiciones, nunca por el número de artículo. 4 opciones creíbles y de largo parecido, una sola correcta según el extracto. Pregunta de 220 caracteres como máximo; opciones de 95 como máximo. "porque" explica la correcta en una frase de 170 caracteres como máximo. Español de Perú.
Responde solo con JSON: {"preguntas":[{"n":1,"pregunta":"…","opciones":["…","…","…","…"],"correcta":0,"porque":"…"}]}`;
export function leerExamen(raw, frags, rnd = Math.random) {
  let j; try { j = JSON.parse((String(raw).match(/\{[\s\S]*\}/) || ['{}'])[0]); } catch (e) { return []; }
  const out = [];
  for (const p of j.preguntas || []) {
    const h = frags[(+p.n || 0) - 1]; const ops = (p.opciones || []).map(o => String(o).replace(/^[a-d][).]\s*/i, '').trim()).filter(Boolean); const c = +p.correcta;
    if (!h || !p.pregunta || ops.length !== 4 || new Set(ops.map(fold)).size !== 4 || !(c >= 0 && c < 4)) continue;
    const ord = [0, 1, 2, 3]; for (let i = 3; i > 0; i--) { const k = Math.floor(rnd() * (i + 1)); [ord[i], ord[k]] = [ord[k], ord[i]]; }
    out.push({ pregunta: String(p.pregunta).slice(0, 290), opciones: ord.map(i => ops[i].slice(0, 98)), correcta: ord.indexOf(c), porque: String(p.porque || '').slice(0, 190), frag: h });
  }
  return out;
}
