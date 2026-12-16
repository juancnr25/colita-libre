import { PDFDocument, degrees } from 'pdf-lib';

const A4 = [595.28, 841.89], MARGEN = 14;

/* Orientación EXIF de un JPEG (las fotos enviadas como "archivo" la conservan; las fotos normales de Telegram ya vienen giradas) */
export function exifOrientation(u8) {
  try {
    if (u8[0] !== 0xFF || u8[1] !== 0xD8) return 1;
    let p = 2;
    while (p + 4 < u8.length) {
      if (u8[p] !== 0xFF) { p++; continue; }
      const mk = u8[p + 1]; if (mk === 0xD8 || (mk >= 0xD0 && mk <= 0xD7) || mk === 0x01) { p += 2; continue; }
      const len = (u8[p + 2] << 8) | u8[p + 3];
      if (mk === 0xE1 && u8[p + 4] === 0x45 && u8[p + 5] === 0x78 && u8[p + 6] === 0x69 && u8[p + 7] === 0x66) {
        const t = p + 10, le = u8[t] === 0x49;
        const u16 = o => le ? u8[t + o] | (u8[t + o + 1] << 8) : (u8[t + o] << 8) | u8[t + o + 1];
        const u32 = o => le ? (u8[t + o] | (u8[t + o + 1] << 8) | (u8[t + o + 2] << 16) | (u8[t + o + 3] << 24)) >>> 0 : ((u8[t + o] << 24) | (u8[t + o + 1] << 16) | (u8[t + o + 2] << 8) | u8[t + o + 3]) >>> 0;
        const ifd = u32(4), n = u16(ifd);
        for (let i = 0; i < n; i++) { const e = ifd + 2 + i * 12; if (u16(e) === 0x0112) { const v = u16(e + 8); return v >= 1 && v <= 8 ? v : 1; } }
        return 1;
      }
      if (mk === 0xDA) break;
      p += 2 + len;
    }
  } catch (e) { }
  return 1;
}

/* items: [{kind:'jpg'|'png'|'pdf', bytes}] → bytes del PDF. Una página A4 por foto, con la foto entera y centrada */
export async function buildPdf(items, title = 'Colita') {
  const doc = await PDFDocument.create();
  doc.setCreator('Colita'); doc.setProducer('Colita'); doc.setTitle(title);
  let pages = 0;
  for (const it of items) {
    if (it.kind === 'pdf') {
      const src = await PDFDocument.load(it.bytes, { ignoreEncryption: true });
      for (const pg of await doc.copyPages(src, src.getPageIndices())) { doc.addPage(pg); pages++; }
      continue;
    }
    const img = it.kind === 'png' ? await doc.embedPng(it.bytes) : await doc.embedJpg(it.bytes);
    const o = it.kind === 'jpg' ? ({ 2: 1, 4: 3, 5: 6, 7: 8 }[exifOrientation(it.bytes)] || exifOrientation(it.bytes)) : 1;
    const turned = o === 6 || o === 8;
    const iw = turned ? img.height : img.width, ih = turned ? img.width : img.height;   // medidas como se ve la foto
    const land = iw > ih;
    const [pw, ph] = land ? [A4[1], A4[0]] : A4;
    const k = Math.min((pw - 2 * MARGEN) / iw, (ph - 2 * MARGEN) / ih);
    const bw = iw * k, bh = ih * k, bx = (pw - bw) / 2, by = (ph - bh) / 2;
    const page = doc.addPage([pw, ph]); pages++;
    if (o === 6) page.drawImage(img, { x: bx, y: by + bh, width: bh, height: bw, rotate: degrees(-90) });
    else if (o === 8) page.drawImage(img, { x: bx + bw, y: by, width: bh, height: bw, rotate: degrees(90) });
    else if (o === 3) page.drawImage(img, { x: bx + bw, y: by + bh, width: bw, height: bh, rotate: degrees(180) });
    else page.drawImage(img, { x: bx, y: by, width: bw, height: bh });
  }
  const bytes = await doc.save({ useObjectStreams: false });
  return { bytes, pages };
}

export function safeName(raw, fallback) {
  let s = String(raw || '').replace(/[\\/:*?"<>|\n\r\t]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/\.pdf$/i, '');
  if (!s) s = fallback;
  return s.slice(0, 60).trim() + '.pdf';
}
