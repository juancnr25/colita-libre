/* Arma el Word (.docx) con los datos y las fotos */
import { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, AlignmentType, ImageRun, PageOrientation, Footer, PageNumber, BorderStyle, ShadingType, VerticalAlign, LevelFormat, TableLayoutType } from 'docx';
import { exifOrientation } from './pdf.js';

const F = 'Calibri', AZUL = '1F3A4D', GRIS = 'E9EEF2', LINEA = '9AA7B2';
const run = (t, o = {}) => new TextRun({ text: t, font: F, size: 22, ...o });
/* POR CONFIRMAR resaltado para que no se te pase */
const runs = (t, o = {}) => String(t).split(/(POR CONFIRMAR|POR DEFINIR)/).filter(Boolean).map(x => /^POR (CONF|DEF)/.test(x) ? run(x, { ...o, bold: true, highlight: 'yellow' }) : run(x, o));
const borde = { style: BorderStyle.SINGLE, size: 4, color: LINEA }; const bordes = { top: borde, bottom: borde, left: borde, right: borde };
const celda = (v, w, o = {}) => new TableCell({ width: { size: w, type: WidthType.DXA }, borders: bordes, margins: { top: 60, bottom: 60, left: 100, right: 100 }, verticalAlign: o.centro ? VerticalAlign.CENTER : VerticalAlign.TOP, ...(o.fondo ? { shading: { type: ShadingType.CLEAR, color: 'auto', fill: o.fondo } } : {}),
  children: (Array.isArray(v) ? v : [v]).map(x => new Paragraph({ ...(Array.isArray(v) && v.length > 1 ? { numbering: { reference: 'v', level: 1 } } : {}), alignment: o.al, children: runs(x || '', { bold: o.b, color: o.color, size: o.size || 20 }) })) });

export function tamano(b) {   // ancho y alto reales de un JPG o PNG
  if (b[0] === 0x89) { const d = new DataView(b.buffer, b.byteOffset); return { w: d.getUint32(16), h: d.getUint32(20) }; }
  let i = 2; while (i < b.length - 9) { if (b[i] !== 0xFF) { i++; continue; } const m = b[i + 1]; if (m >= 0xC0 && m <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(m)) return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8] }; if (m === 0xFF || (m >= 0xD0 && m <= 0xD9)) { i += m === 0xFF ? 1 : 2; continue; } i += 2 + ((b[i + 2] << 8) | b[i + 3]); }
  return { w: 4, h: 3 };
}

/* def: { titulo, horizontal, firmas }, bloques, fotos: [{ kind, bytes, leyenda }] */
export async function armarWord(def, bloques, fotos, { fecha, autor, faltan = [] }) {
  const mg = 1000, ancho = (def.horizontal ? 16838 : 11906) - mg * 2; const hijos = [];
  const h = t => new Paragraph({ spacing: { before: 260, after: 90 }, keepNext: true, children: [run(t, { bold: true, size: 25, color: AZUL })] });
  const tabla = (filas, anchos, cab) => new Table({ width: { size: ancho, type: WidthType.DXA }, columnWidths: anchos, layout: TableLayoutType.FIXED, rows: [...(cab ? [new TableRow({ tableHeader: true, cantSplit: true, children: cab.map((c, i) => celda(c, anchos[i], { b: true, fondo: AZUL, color: 'FFFFFF', centro: true })) })] : []), ...filas] });
  hijos.push(new Paragraph({ spacing: { after: 40 }, children: [run('Logística Selva S.A.C.', { size: 20, color: '5B6B7A' })] }));
  hijos.push(new Paragraph({ spacing: { after: 40 }, children: [run(def.titulo, { bold: true, size: 32, color: AZUL })] }));
  hijos.push(new Paragraph({ spacing: { after: 160 }, children: [run(`${fecha}${autor ? ' · ' + autor : ''} · Borrador para revisar`, { size: 20, color: '5B6B7A' })] }));
  for (const b of bloques) {
    if (b.h) hijos.push(h(b.h));
    if (b.tabla) { const w = [Math.round(ancho * 0.24), ancho - Math.round(ancho * 0.24)]; hijos.push(tabla(b.tabla.map(([k, v]) => new TableRow({ cantSplit: true, children: [celda(k, w[0], { b: true, fondo: GRIS }), celda(v, w[1])] })), w)); }
    if (b.cols) { const w = b.anchos.map(x => Math.round(ancho * x / 100)); hijos.push(tabla(b.filas.map(f => new TableRow({ cantSplit: true, children: f.map((v, i) => celda(v, w[i])) })), w, b.cols)); }
    if (b.sub) hijos.push(new Paragraph({ spacing: { before: 100 }, keepNext: true, children: [run(b.sub, { bold: true })] }));
    if (b.p) hijos.push(new Paragraph({ spacing: { after: 80 }, children: runs(b.p) }));
    if (b.lista) for (const x of b.lista) hijos.push(new Paragraph({ numbering: { reference: 'v', level: 0 }, spacing: { after: 40 }, children: runs(x) }));
  }
  if (fotos.length) {
    hijos.push(h('Registro fotográfico')); const cols = fotos.length === 1 ? 1 : 2, w = Math.floor(ancho / cols), filas = [];
    const maxW = Math.min((w - 260) / 15, 470), maxH = cols === 1 ? 380 : 300;
    const una = (f, n) => {
      const g = tamano(f.bytes), o = f.kind === 'jpg' ? exifOrientation(f.bytes) : 1, gira = o === 6 ? 90 : o === 8 ? 270 : o === 3 ? 180 : 0; const lado = gira === 90 || gira === 270;
      const e = lado ? Math.min(maxW / g.h, maxH / g.w) : Math.min(maxW / g.w, maxH / g.h);
      return new TableCell({ width: { size: w, type: WidthType.DXA }, borders: bordes, margins: { top: 100, bottom: 80, left: 100, right: 100 }, children: [
        new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, children: [new ImageRun({ type: f.kind === 'png' ? 'png' : 'jpg', data: f.bytes, transformation: { width: Math.round(g.w * e), height: Math.round(g.h * e), ...(gira ? { rotation: gira } : {}) }, altText: { title: `Foto ${n}`, description: f.leyenda || `Foto ${n}`, name: `Foto ${n}` } })] }),
        new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 60 }, children: [run(`Foto ${n}${f.leyenda ? '. ' + f.leyenda : ''}`, { size: 19 })] })] });
    };
    for (let i = 0; i < fotos.length; i += cols) { const c = fotos.slice(i, i + cols).map((f, k) => una(f, i + k + 1)); while (c.length < cols) c.push(celda('', w)); filas.push(new TableRow({ cantSplit: true, children: c })); }
    hijos.push(tabla(filas, Array(cols).fill(w)));
  }
  if (faltan.length) { hijos.push(h('Falta confirmar')); for (const x of faltan) hijos.push(new Paragraph({ numbering: { reference: 'v', level: 0 }, children: runs(x) })); }
  if (def.firmas) { const w = Math.floor(ancho / def.firmas.length); hijos.push(h('Firmas')); hijos.push(tabla([new TableRow({ cantSplit: true, height: { value: 900, rule: 'atLeast' }, children: def.firmas.map(() => celda('', w)) }), new TableRow({ cantSplit: true, children: def.firmas.map(x => celda(x, w, { b: true, fondo: GRIS, al: AlignmentType.CENTER })) })], def.firmas.map(() => w))); }
  const doc = new Document({
    creator: autor || 'Colita', title: def.titulo, styles: { default: { document: { run: { font: F, size: 22 } } } },
    numbering: { config: [{ reference: 'v', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360, hanging: 240 } } } }, { level: 1, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 170, hanging: 170 } } } }] }] },
    sections: [{ properties: { page: { size: { width: 11906, height: 16838, orientation: def.horizontal ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT }, margin: { top: mg, bottom: mg, left: mg, right: mg } } },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ font: F, size: 18, color: '5B6B7A', children: ['Página ', PageNumber.CURRENT, ' de ', PageNumber.TOTAL_PAGES] })] })] }) }, children: hijos }]
  });
  return new Uint8Array(await Packer.toArrayBuffer(doc));
}
