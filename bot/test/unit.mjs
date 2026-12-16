import { pedidoPdf } from '../src/chat.js';
import { plain } from '../src/llm.js';
import { exifOrientation, safeName } from '../src/pdf.js';
let bad = 0; const eq = (n, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); if (!ok) bad++; console.log((ok ? '✓ ' : '✗ ') + n + (ok ? '' : `  — ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`)); };
for (const t of ['listo', 'Listo.', 'ya está', 'ya', 'eso es todo', 'terminé', 'listo gracias', 'arma el pdf', 'hazme el pdf', 'genera pdf', 'pásalo a pdf', 'convierte las fotos a pdf', 'dame el pdf', 'junta todo'])
  eq('pide PDF: ' + t, !!pedidoPdf(t), true);
eq('nombre: listo, llámalo Informe muelle', pedidoPdf('listo, llámalo Informe muelle'), { nombre: 'Informe muelle' });
eq('nombre: arma el pdf llamado Ast 12', pedidoPdf('arma el pdf llamado Ast 12'), { nombre: 'Ast 12' });
eq('nombre: listo nombre: Guía de izaje', pedidoPdf('listo nombre: Guía de izaje'), { nombre: 'Guía de izaje' });
for (const t of ['ya entendí lo del izaje', 'dame un ejemplo de ATS', 'dame eso', 'hola', 'qué es un IPERC', 'listo para qué sirve esto', 'haz un resumen', 'convierte 5 metros a pies'])
  eq('NO pide PDF: ' + t, pedidoPdf(t), null);
eq('plain quita markdown', plain('## Título\n**Hola** *mundo* `x`\n- uno\n* dos\n\n\n\nfin'), 'Título\nHola mundo x\n• uno\n• dos\n\nfin');
eq('plain quita <think>', plain('<think>hmm</think>Hola'), 'Hola');
eq('safeName limpia', safeName('Informe/muelle: "ok"?.pdf', 'x'), 'Informe muelle ok.pdf');
eq('safeName vacío usa el de respaldo', safeName('   ', 'Colita 2026'), 'Colita 2026.pdf');
eq('exif: no es JPEG', exifOrientation(new Uint8Array([1, 2, 3])), 1);
console.log(`\n${bad ? bad + ' fallaron' : 'unitarias bien'}`); process.exit(bad ? 1 : 0);
