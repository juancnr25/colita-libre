/* Pruebas de los módulos compartidos (biblioteca, cupo, memoria). Uso: node tests/js/modulos.mjs */
process.env.TZ = 'UTC';
import * as B from '../../www/biblio.js'; import * as C from '../../www/cupo.js'; import * as S from '../../www/sync.js'; import { LEY, PROC } from './corpus.mjs';
let bad = 0, n = 0; const ok = (t, c, i = '') => { n++; if (!c) bad++; console.log((c ? '✓ ' : '✗ ') + t + (!c && i !== '' ? '  — ' + (typeof i === 'string' ? i : JSON.stringify(i)) : '')); };
const lin = LEY.split('\n'); const pag = []; for (let i = 0; i < lin.length; i += 12) pag.push({ n: pag.length + 1, text: ['Diario de Prueba ' + (pag.length + 1), ...lin.slice(i, i + 12), 'Pág. ' + (pag.length + 1)].join('\n') });
const L = B.trocear('ley', pag), I = B.trocear('ins', [{ n: 1, text: PROC }]);
ok('trocea cada artículo', L.arts === 20, L.arts);
ok('quita encabezados y pies repetidos', !L.chunks.some(c => /Diario de Prueba|Pág\. \d/.test(c.x)));
ok('guarda la página donde empieza', L.chunks.find(c => c.a === 'art. 29').p === 1 + Math.floor(lin.findIndex(l => l.startsWith('Artículo 29')) / 12), L.chunks.find(c => c.a === 'art. 29'));
ok('un instructivo se cita por numeral', I.chunks.some(c => c.a === '4.2' && c.t === 'Condiciones de viento'), I.chunks.map(c => c.a));
ok('las disposiciones complementarias no se mezclan con el último artículo', L.chunks.some(c => c.a === 'disp. primera'));
const largo = B.trocear('x', [{ n: 1, text: 'Artículo 1. Uno\n' + 'La empresa cumple con la medida de control indicada. '.repeat(20).replace(/(.{80,95}) /g, '$1\n') }, { n: 2, text: 'Sigue el mismo artículo en otra hoja. '.repeat(25) + '\nArtículo 2. Dos\nCorto pero suficiente.\nArtículo 3. Tres\nCorto pero suficiente.' }]);
ok('un artículo largo se parte y conserva número y página', largo.chunks.filter(c => c.a === 'art. 1').length >= 2 && largo.chunks.filter(c => c.a === 'art. 1').at(-1).q === 2 && largo.chunks.every(c => c.x.length < 1700), largo.chunks.map(c => [c.a, c.p, c.q, c.x.length]));
for (const [t, e] of [['Artículo 6°.- Encargar', '6'], ['Artículo 1º.- Apruébese', '1'], ['Artículo 23.- Comité', '23'], ['ARTÍCULO 12: Título', '12'], ['Artículo 49', '49'], ['"Artículo 13. Objeto', '13'], ['Artículo 26-A.- Nuevo', '26-A'], ['Artículo 1* El presente', '1']]) { const r = B.trocear('z', [{ n: 1, text: `${t}\nContenido de prueba suficiente\nArtículo 901. a\ntexto de relleno uno\nArtículo 902. b\ntexto de relleno dos\nArtículo 903. c\ntexto` }]); ok(`reconoce «${t}»`, r.chunks[0].a === 'art. ' + e, r.chunks[0].a); }
ok('una mención en medio del párrafo no abre artículo', B.trocear('z', [{ n: 1, text: 'Artículo 1. Uno\nde acuerdo con el\nartículo 88 de la norma y el\nartículo 90 también.\nArtículo 2. Dos\ntexto suficiente\nArtículo 3. Tres\ntexto suficiente' }]).arts === 3);

const DOBLE = `NORMAS LEGALES ACTUALIZADAS
Ley N° 29783
REGLAMENTO DE LA LEY Nº 29783
Decreto Supremo Nº 005-2012-TR
LEY Nº 29783
EL PRESIDENTE DE LA REPÚBLICA
Artículo 1. Objeto de la Ley
La Ley tiene como objetivo promover una cultura de prevención.
Artículo 2. Ámbito de aplicación
Es aplicable a todos los sectores. (*) Artículo modificado por el
Artículo 2
de la Ley N° 30222.
Artículo 29. Comités de seguridad y salud en el trabajo en el Sistema de Gestión de la Seguridad y
Salud en el Trabajo
Los empleadores con veinte o más trabajadores constituyen un comité.
REGLAMENTO DE LA LEY Nº 29783, LEY DE SEGURIDAD Y SALUD EN EL TRABAJO
DECRETO SUPREMO Nº 005-2012-TR
DECRETA:
Artículo 1.- Apruébese el Reglamento de la Ley.
Artículo 2.- Deróguense las normas anteriores al respecto.
REGLAMENTO DE LA LEY Nº 29783, LEY DE SEGURIDAD Y SALUD EN EL TRABAJO
Artículo 1.- El presente Reglamento desarrolla la Ley Nº 29783.
Artículo 29.- Los programas de capacitación deben hacerse extensivos a todos los trabajadores,
atendiendo a sus riesgos.`; const D = B.trocear('dob', [{ n: 1, text: DOBLE }]); const LD = [{ id: 'dob', corto: 'Ley 29783 y D.S. 005-2012-TR', chunks: D.chunks }];
ok('un PDF con la Ley y su Reglamento separa a cuál pertenece cada artículo', D.normas.join() === 'Ley 29783,D.S. 005-2012-TR' && B.etiqueta(B.buscar(LD, 'artículo 29 de la ley 29783').hits[0]) === 'Ley 29783, art. 29, pág. 1' && B.etiqueta(B.buscar(LD, 'artículo 29 del ds 005').hits[0]) === 'D.S. 005-2012-TR, art. 29, pág. 1', D.chunks.map(c => [c.d, c.a, c.t]));
ok('una nota "(*) modificado por el / Artículo 2 / de la Ley 30222" no abre artículo', D.chunks.filter(c => c.d === 'Ley 29783' && c.a === 'art. 2').length === 1 && /30222/.test(D.chunks.find(c => c.d === 'Ley 29783' && c.a === 'art. 2').x), D.chunks.map(c => [c.d, c.a]));
ok('con ".-" el texto no se toma como título', D.chunks.find(c => c.d === 'D.S. 005-2012-TR' && c.a === 'art. 29').t === '');
ok('sección de Word sin numeral se cita por su título', (() => { const w = B.trocear('w', [{ n: null, text: '§§ Zona de exclusión\nSe delimita con barreras rígidas de colores.' }]).chunks[0]; return B.etiqueta({ ...w, corto: 'Instructivo' }); })() === 'Instructivo, «Zona de exclusión»');
const libs = [{ id: 'ley', corto: 'Ley 29783', chunks: L.chunks }, { id: 'ins', corto: 'Instructivo de izaje', chunks: I.chunks }];
const Q = [['¿desde cuántos trabajadores es obligatorio el comité?', 'art. 29'], ['quién nombra al supervisor si somos 12', 'art. 30'], ['cuántas charlas de capacitación al año exige la ley', 'art. 35'], ['cada cuánto se hacen los exámenes médicos', 'art. 49'],
  ['plazo para avisar un accidente mortal', 'art. 82'], ['cuánto tiempo guardo el registro de accidentes', 'art. 87'], ['quién paga los epp', 'art. 60'], ['puedo parar el trabajo si hay peligro inminente', 'art. 63'], ['trabajadora embarazada en puesto de riesgo', 'art. 66'],
  ['responsabilidad con las contratistas', 'art. 68'], ['cada cuánto se actualiza el iperc', 'art. 57'], ['licencia para miembros del comité', 'art. 32'], ['qué dice el artículo 43', 'art. 43'], ['art 79 de la 29783', 'art. 79'], ['obligaciones del trabajador', 'art. 79'], ['auditores independientes', 'art. 43'],
  ['velocidad de viento para detener la grúa', '4.2'], ['radio de la zona de exclusión', '4.1'], ['cuándo retiro una eslinga', '4.3'], ['mapa de riesgos dónde se pone', 'art. 35']];
let t1 = 0, t3 = 0; const mal = []; for (const [q, e] of Q) { const h = B.buscar(libs, q).hits.map(x => x.a); if (h[0] === e) t1++; if (h.slice(0, 5).includes(e)) t3++; if (h[0] !== e) mal.push(`${q} → ${h.slice(0, 3)} (era ${e})`); }
console.log(`  primera: ${t1}/${Q.length} · entre las 5 que lee la IA: ${t3}/${Q.length}\n  ${mal.join('\n  ')}`);
ok('la búsqueda trae el artículo correcto entre los que lee la IA', t3 === Q.length); ok('y casi siempre de primero', t1 >= Q.length * 0.8, t1);
const neg = ['cuántos días de vacaciones me tocan', 'receta de juane', 'cómo reparo un televisor LG', 'gratificación de diciembre', 'altura máxima de un andamio multidireccional']; const fp = neg.filter(q => B.buscar(libs, q).seguro); ok('lo que no está en la biblioteca no se da por encontrado', fp.length === 0, fp);
ok('pedir un artículo exacto con la norma lo trae de primero', B.buscar(libs, 'artículo 60 de la ley 29783').hits[0].a === 'art. 60' && B.buscar(libs, 'artículo 60 de la ley 29783').seguro);

const H = B.buscar(libs, 'comité').hits; const c = B.revisarCitas('Con veinte trabajadores [1]. Dura dos años 【2†L1】. Inventado [8]. Según el artículo 145.', H);
ok('citas: conserva las válidas, borra las que no existen, alerta el artículo sin respaldo', c.usados.join() === '0,1' && !c.texto.includes('[8]') && c.raros.join() === '145', c);
ok('citas: agrupa [1, 2]', B.revisarCitas('Dato [1, 2].', H).usados.length === 2);
ok('el contexto cabe en el cupo por minuto de Groq', B.contexto(Array(9).fill(H[0]).map(h => ({ ...h, x: 'x'.repeat(1500) }))).length < 7000);
const fr = B.elegirParaExamen(libs, 4); ok('examen: elige artículos distintos y con contenido', fr.length === 4 && new Set(fr.map(f => f.id)).size === 4 && fr.every(f => f.a && f.x.length > 220));
ok('examen: descarta preguntas mal formadas y baraja sin perder la correcta', (() => { const r = B.leerExamen('```json\n' + JSON.stringify({ preguntas: [{ n: 1, pregunta: 'a', opciones: ['A) w', 'B) x', 'C) y', 'D) z'], correcta: 2, porque: 'p' }, { n: 9, pregunta: 'b', opciones: ['1', '2', '3', '4'], correcta: 0 }, { n: 2, pregunta: 'c', opciones: ['1', '1', '3', '4'], correcta: 0 }] }) + '\n```', fr); return r.length === 1 && r[0].opciones[r[0].correcta] === 'y'; })());
let ve = 0; const fa = { [libs[0].chunks.find(x => x.a === 'art. 82').id]: 3 }; for (let i = 0; i < 300; i++) if (B.elegirParaExamen(libs, 3, fa).some(f => f.a === 'art. 82')) ve++; ok('examen: lo que fallaste sale más seguido', ve > 130, ve);
for (const [a, b] of [['ds_005-2012-tr.pdf', 'D.S. 005-2012-TR'], ['Ley N° 30222 Modificatoria.pdf', 'Ley 30222'], ['DS 024 2016 EM.pdf', 'D.S. 024-2016-EM'], ['Instructivo_embarcaciones Rev02.docx', 'Instructivo embarcaciones Rev02'], ['Decreto Supremo N.° 043-2007-EM.pdf', 'D.S. 043-2007-EM']]) ok(`nombre corto de ${a}`, B.nombreCorto(a) === b, B.nombreCorto(a));
ok('nombre corto: si el archivo no lo dice, usa las normas que trae', B.nombreCorto('Normas de SST.pdf', ['Ley 29783', 'D.S. 005-2012-TR']) === 'Ley 29783 y D.S. 005-2012-TR');

/* cupo */
const T = Date.parse('2026-12-24T03:00:00Z'), e = C.vacio();
ok('cupo: suma y resta lo de otros aparatos', (() => { for (let i = 0; i < 40; i++) C.sumar(e, 'groq', 'openai/gpt-oss-120b', { tokens: 1500 }, T); return C.quedan(e, 'groq', 'openai/gpt-oss-120b', [{ 'groq|openai/gpt-oss-120b': { d: '2026-12-24', r: 30, t: 45000 } }], T).libres; })() === 30, C.quedan(e, 'groq', 'openai/gpt-oss-120b', [], T));
ok('cupo: los tokens también cuentan', (() => { const x = C.vacio(); for (let i = 0; i < 40; i++) C.sumar(x, 'groq', 'openai/gpt-oss-120b', { tokens: 4500 }, T); return C.quedan(x, 'groq', 'openai/gpt-oss-120b', [], T).libres; })() === 4);
ok('cupo: al día siguiente empieza de cero', C.quedan(e, 'groq', 'openai/gpt-oss-120b', [], T + 864e5).usados === 0);
ok('cupo: aprende el límite real de tu cuenta', (() => { const x = C.vacio(); C.sumar(x, 'groq', 'openai/gpt-oss-120b', { limite: '14400', quedan: '14390' }, T); const q = C.quedan(x, 'groq', 'openai/gpt-oss-120b', [], T); return q.limite === 14400 && q.usados === 10; })());
ok('cupo: un modelo retirado se aparta', C.anotarError(e, 'groq', 'viejo', 404, 'model_not_found', T) === 'retirado' && !C.disponible(e, 'groq', 'viejo', [], T));
ok('cupo: un error de internet no aparta a nadie', C.anotarError(e, 'groq', 'openai/gpt-oss-20b', 0, 'Failed to fetch', T) === null && C.disponible(e, 'groq', 'openai/gpt-oss-20b', [], T));
ok('cupo: el día de Gemini cambia a medianoche del Pacífico', C.dia('gemini', Date.parse('2026-12-24T07:00:00Z')) === '2026-12-23' && C.dia('groq', Date.parse('2026-12-24T07:00:00Z')) === '2026-12-24');

/* memoria compartida */
const A = { P: { name: 'JC', about: '', facts: ['usa: Xiaomi'] }, M: { sst: { ...S.memVacia(), logros: ['a'] } }, rem: [{ id: '1', text: 't', at: 9e12, made: 1 }], lib: [] }; const reg = S.regVacio();
S.recibir(reg, S.cambios({}, S.aplanar(A), T), T); const B2 = structuredClone(A); B2.P.facts.push('nuevo'); S.recibir(reg, S.cambios(S.aplanar(A), S.aplanar(B2), T + 10), T + 10); const v = S.vista(reg);
ok('memoria: dos aparatos agregan sin pisarse y se conserva el orden', v.P.facts.join() === 'usa: Xiaomi,nuevo' && v.M.sst.logros[0] === 'a');
S.recibir(reg, { 'r:1': [{ text: 'viejo', at: 1 }, T - 5000] }, T + 20); ok('memoria: un cambio más antiguo no pisa al nuevo', S.vista(reg).rem[0].text === 't');
S.recibir(reg, { 'r:1': [null, T + 30] }, T + 30); ok('memoria: borrar se propaga', S.vista(reg).rem.length === 0 && S.desde(reg, 5)['r:1'][0] === null, S.desde(reg, 0));
S.recibir(reg, { 'zz:1': [1, T], 'f:x': 'roto' }, T); ok('memoria: ignora claves raras', !reg.map['zz:1'] && !reg.map['f:x']);
const cod = S.hacerCodigo({ u: 'https://a.b.workers.dev', c: 888, t: 'aa.bb' }); ok('código de vínculo: se lee suelto, dentro del mensaje o partido en dos', [cod, `Toca\n\n${cod}\n\nSirve en`, cod.slice(0, 30) + '\n ' + cod.slice(30)].every(x => (S.leerCodigo(x) || {}).c === '888') && !S.leerCodigo('hola'));
console.log(bad ? `\n${bad} fallaron de ${n}` : `\n${n}/${n} bien`); process.exit(bad ? 1 : 0);
