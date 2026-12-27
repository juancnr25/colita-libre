/* v3.0: repaso espaciado, progreso, reuniones, buscador, exportar, escenas y coherencia de los archivos que se publican */
import fs from 'fs'; import path from 'path'; import os from 'os'; import { createRequire } from 'module'; import { fileURLToPath, pathToFileURL } from 'url';
const AQUI = path.dirname(fileURLToPath(import.meta.url)), W = path.join(AQUI, '../../www'), T = fs.mkdtempSync(path.join(os.tmpdir(), 'v30-')), req = createRequire(import.meta.url), lee = f => fs.readFileSync(path.join(W, f), 'utf8');
fs.writeFileSync(path.join(T, 'package.json'), '{"type":"module"}');
for (const f of fs.readdirSync(W).filter(f => f.endsWith('.js') && !['app.js', 'sw.js'].includes(f))) fs.writeFileSync(path.join(T, f), lee(f).replace(/(from '\.\/[\w-]+\.js)\?v=\d+/g, '$1'));
const M = f => import(pathToFileURL(path.join(T, f)).href);
let ok = 0, mal = 0; const c = (n, v, d) => { if (v) ok++; else { mal++; console.log('✗', n, d === undefined ? '' : JSON.stringify(d).slice(0, 400)); } };
const DIA = 864e5;

/* ---------- repaso espaciado ---------- */
const TA = await M('tarjetas.js'), hoy = new Date(2026, 11, 26, 10, 0).getTime();
{ let x = { f: 'a', r: 'b', iv: 0, e: 2.5, n: 0, l: 0 }; const iv = []; let t = hoy; for (let i = 0; i < 7; i++) { x = TA.siguiente(x, 2, t); iv.push(x.iv); t = x.v + 6 * 36e5; } c('«bien» espacia cada vez más', iv.every((v, i) => !i || v > iv[i - 1]) && iv[0] === 2 && iv[6] > 60, iv); c('nunca pasa de un año', iv.every(v => v <= 365)); }
{ const a = TA.siguiente({ iv: 20, e: 2.5, n: 4 }, 0, hoy); c('«otra vez» vuelve en 10 minutos y baja la facilidad', a.v - hoy === 6e5 && a.n === 0 && a.e < 2.5 && a.l === 1, a); }
{ const b = { iv: 10, e: 2.5, n: 3 }, d = [1, 2, 3].map(n => TA.siguiente(b, n, hoy).iv); c('difícil < bien < fácil', d[0] < d[1] && d[1] < d[2], d); }
{ const a = TA.siguiente({ iv: 0, e: 2.5, n: 0 }, 1, new Date(2026, 11, 26, 23, 50).getTime()); c('lo de anoche toca en la madrugada siguiente, no 24 h después', new Date(a.v).getDate() === 27 && new Date(a.v).getHours() === 4, new Date(a.v).toString()); }
c('los plazos se leen', TA.plazo({ iv: 0, n: 0 }, 0) === '10 min' && TA.plazo({ iv: 0, n: 0 }, 1) === '1 día' && TA.plazo({ iv: 0, n: 0 }, 3) === '5 días' && TA.plazo({ iv: 60, e: 2.5, n: 5 }, 2) === '5 meses', [0, 1, 2, 3].map(n => TA.plazo({ iv: 0, n: 0 }, n)).concat(TA.plazo({ iv: 60, e: 2.5, n: 5 }, 2)));
{ const l = TA.leerTarjetas('<think>[1]</think>Aquí van:\n[{"p":"¿Qué viento detiene el izaje?","r":"32 km/h","c":"o antes"},{"p":"¿Qué viento detiene el izaje?","r":"x"},{"p":"no","r":"x"},{"pregunta":"¿Quién da la señal?","respuesta":"El señalero"},]'); c('lee el JSON de la IA aunque traiga ruido, repetidas y una coma de más', l.length === 2 && l[0].q === 'o antes' && l[1].r === 'El señalero', l); c('si la IA no manda JSON no se cae', TA.leerTarjetas('no pude').length === 0); }
c('CSV para Anki con comillas y saltos', TA.aCsv([{ f: 'a "b"', r: 'c', q: 'd' }]) === '\ufeff"a ""b""";"c\n(d)"', TA.aCsv([{ f: 'a "b"', r: 'c', q: 'd' }]));

/* ---------- progreso ---------- */
const PR = await M('progreso.js'), dk = n => { const d = new Date(hoy - n * DIA); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
{ const d = { [dk(1)]: { mensajes: 3 }, [dk(2)]: { tarjetas: 5 }, [dk(3)]: { documentos: 1 }, [dk(6)]: { mensajes: 1 } }; c('la racha de ayer sigue viva hasta que acabe el día', PR.racha(d, new Date(hoy)) === 3, PR.racha(d, new Date(hoy))); d[dk(0)] = { mensajes: 1 }; c('hoy suma a la racha', PR.racha(d, new Date(hoy)) === 4); c('mejor racha', PR.mejorRacha(d) === 4, PR.mejorRacha(d)); c('un día vacío no cuenta', PR.racha({ [dk(0)]: {}, [dk(1)]: {} }, new Date(hoy)) === 0); c('suma por semana', PR.sumar(d, hoy - 7 * DIA, hoy + DIA, 'mensajes') === 5 && PR.sumar(d, hoy - 7 * DIA, hoy + DIA, 'dias') === 5, [PR.sumar(d, hoy - 7 * DIA, hoy + DIA, 'mensajes'), PR.sumar(d, hoy - 7 * DIA, hoy + DIA, 'dias')]); }
c('niveles del mapa de actividad', [0, 3, 10, 30, 99].map(PR.nivel).join() === '0,1,2,3,4');

/* ---------- reuniones ---------- */
const MI = await M('minutas.js');
c('reloj', MI.mmss(65) === '1:05' && MI.mmss(3725) === '1:02:05' && MI.mmss(-3) === '0:00', [MI.mmss(65), MI.mmss(3725)]);
{ const s = [{ start: 0, end: 4, text: ' Buenos días a todos.' }, { start: 4, end: 9, text: ' Vamos con el izaje.' }, { start: 9, end: 12, text: ' Vamos con el izaje.' }, { start: 50, end: 55, text: ' Renzo revisa las eslingas.' }, { start: 56, end: 60, text: ' Subtítulos realizados por la comunidad de Amara.org' }, { start: 60, end: 62, text: ' ¡Suscríbete!' }], t = MI.componer(s, 300); c('une los tramos con su hora real', t === '[5:00] Buenos días a todos. Vamos con el izaje.\n\n[5:50] Renzo revisa las eslingas.', t); }
c('quita el silencio inventado', MI.componer([{ start: 0, end: 3, text: 'hola qué tal', no_speech_prob: .95, avg_logprob: -1.2 }]) === '');
{ const t = Array.from({ length: 40 }, (_, i) => `Párrafo ${i} con algo de texto para llenar.`).join('\n\n'), p = MI.partir(t, 400); c('parte lo largo sin perder nada', p.length > 3 && p.every(x => x.length <= 560) && p.join('\n\n') === t, p.length); c('un párrafo gigante también se parte', MI.partir('Frase corta. '.repeat(200), 500).every(x => x.length <= 700)); }
c('hay cuatro tipos de acta', Object.keys(MI.TIPOS).join() === 'reunion,charla,entrevista,nota');

/* ---------- buscador ---------- */
const BU = await M('buscador.js'); const esc = s => s.replace(/[&<>"]/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[x]));
c('busca sin tildes ni mayúsculas', BU.halla(BU.plegar('Inspección de Eslingas'), ['inspeccion', 'eslinga']) === 0 && BU.halla(BU.plegar('Inspección'), ['casco']) === -1);
c('resalta en el texto original', BU.resalta('Inspección <b> de eslingas', ['inspeccion', 'eslinga'], esc) === '<mark>Inspección</mark> &lt;b&gt; de <mark>eslinga</mark>s', BU.resalta('Inspección <b> de eslingas', ['inspeccion', 'eslinga'], esc));
c('recorta alrededor de lo hallado', /^….*izaje/.test(BU.trozo('x '.repeat(80) + 'el izaje con viento ' + 'y '.repeat(200), 163)) && BU.trozo('corto', 0) === 'corto');

/* ---------- exportar ---------- */
const EX = await M('exportar.js'), JSZip = req(path.join(W, 'vendor/jszip.min.js')), PDFLib = req(path.join(W, 'vendor/pdf-lib.min.js'));
const md = '## Pasos\n\n1. **Aislar** la zona\n2. Izar\n\n| Peligro | Control |\n|---|---|\n| Carga suspendida | Zona de exclusión |\n| Viento > 32 km/h | Parar |\n\n- [ ] Radios\n- [x] Plan\n\n> Nota con «comillas» & signos <raros>\n\n$$P = \\frac{V^2}{R}$$\n\n```\nx < 1 && y\n```';
{ const z = await JSZip.loadAsync(await (await EX.docx({ titulo: 'AST: izaje', md, memb: { emp: 'Logística Selva', autor: 'JC', cargo: 'Supervisor' } }, JSZip)).arrayBuffer()), x = await z.file('word/document.xml').async('string'); const abre = (x.match(/<w:(p|tbl|tr|tc|r|sdt)[ >]/g) || []).length, cierra = (x.match(/<\/w:(p|tbl|tr|tc|r|sdt)>/g) || []).length; c('Word: XML balanceado y escapado', abre === cierra && x.includes('Viento &gt; 32 km/h') && x.includes('&lt;raros&gt;') && !/<raros>/.test(x), [abre, cierra]); c('Word: casillas que se tocan', (x.match(/<w14:checkbox>/g) || []).length === 2); c('Word: membrete en el encabezado', Object.keys(z.files).some(f => /header\d*\.xml/.test(f)) && (await z.file(Object.keys(z.files).find(f => /header\d*\.xml/.test(f))).async('string')).includes('Logística Selva')); c('Word: la fórmula queda legible', x.includes('V²') || x.includes('V^2'), x.match(/P = [^<]*/)); }
{ const b = await EX.pdf({ titulo: 'AST: izaje', md: md + ('\n\nPárrafo largo de relleno para pasar de página. '.repeat(120)), memb: { emp: 'Logística Selva' } }, PDFLib), d = await PDFLib.PDFDocument.load(b); c('PDF: varias páginas A4', d.getPageCount() >= 2 && Math.round(d.getPage(0).getWidth()) === 595, [d.getPageCount(), d.getPage(0).getWidth()]); }
{ const b = await EX.pdf({ titulo: 'Emojis 🐱 y → flechas ✓ «ñ» 日本', md: 'Texto 🐱 con → símbolos ≥ raros ✓ y tablas\n\n| a 🐱 | b |\n|--|--|\n| ≤ 5 | ✔ |', memb: {} }, PDFLib); c('PDF: no se cae con símbolos que la letra no tiene', b.length > 900); }
c('nombre de archivo sin signos raros', EX.nombreArchivo('AST: izaje / "spool" #3 & más?') === 'AST izaje spool 3 más', EX.nombreArchivo('AST: izaje / "spool" #3 & más?')); c('nombre vacío', EX.nombreArchivo('???') === 'Documento');

/* ---------- escenas ---------- */
const ES = await M('escenas.js');
c('de día, de tarde y de noche', ES.momento(10) === 'dia' && ES.momento(17) === 'tarde' && ES.momento(5) === 'tarde' && ES.momento(23) === 'noche');
for (const k of Object.keys(ES.ESCENAS)) for (const hora of ['dia', 'tarde', 'noche']) { const s = ES.escena(k, { hora }); c(`escena ${k} ${hora}`, /^<svg/.test(s) && s.length > 2000 && !/NaN|undefined/.test(s), s.slice(0, 80)); }
{ const s = ES.escena('muelle', { neon: true }), cs = [...new Set(s.match(/#[0-9a-f]{6}\b/gi) || [])]; c('en neón todo queda en verdes', cs.length > 4 && cs.every(h => { const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); return g >= r && g >= b; }), cs.slice(0, 12)); }

/* ---------- lo que se publica calza entre sí ---------- */
const app = lee('app.js'), sw = lee('sw.js'), idx = lee('index.html'), pkg = JSON.parse(fs.readFileSync(path.join(W, '../package.json'), 'utf8')); globalThis.self = { addEventListener() {} };
const L = (0, eval)(`(() => { ${sw}; return { CORE, EXTRA, OCR, V, CACHE }; })()`), VER = /const VER = '([^']+)'/.exec(app)[1], APPV = /APP_VERSION = '([^']+)'/.exec(app)[1];
c('versión igual en todos lados', APPV === pkg.version && L.V === VER && L.CACHE === 'colita-libre-v' + pkg.version.replace(/\./g, '') && VER === '?v=' + pkg.version.replace(/\./g, ''), [APPV, pkg.version, L.V, VER, L.CACHE]);
{ const todo = fs.readdirSync(W).filter(f => /\.(js|html|css)$/.test(f)).flatMap(f => (lee(f).match(/\?v=\d+/g) || []).map(v => f + v)); c('ningún archivo pide otra versión', todo.every(x => x.endsWith(VER)), todo.filter(x => !x.endsWith(VER))); }
{ const pide = new Set(); for (const f of fs.readdirSync(W).filter(f => f.endsWith('.js') && f !== 'sw.js')) { const s = lee(f); for (const m of s.matchAll(/import\('\.\/([\w-]+\.js)'(\s*\+\s*(?:ctx\.)?VER)?\)/g)) pide.add('./' + m[1] + (m[2] ? VER : '')); for (const m of s.matchAll(/from '(\.\/[\w-]+\.js(?:\?v=\d+)?)'/g)) pide.add(m[1]); } for (const m of (app + lee('minutas.js') + lee('documentos.js') + lee('tarjetas.js') + lee('buscador.js')).matchAll(/mod\('([\w-]+)'\)/g)) pide.add('./' + m[1] + '.js' + VER); for (const m of idx.matchAll(/(?:src|href)="((?:app|estilo)[^"]+)"/g)) pide.add('./' + m[1]);
  const falta = [...pide].filter(u => !L.CORE.includes(u)); c('todo módulo que se abre está guardado para usarse sin internet', pide.size > 14 && !falta.length, falta); }
{ const no = [...L.CORE, ...L.EXTRA, ...L.OCR].filter(u => u !== './' && !fs.existsSync(path.join(W, u.replace(/\?.*$/, '')))); c('todo lo que se guarda existe', !no.length, no); c('sin repetidos en la lista', new Set([...L.CORE, ...L.EXTRA]).size === L.CORE.length + L.EXTRA.length); }
{ const css = lee('estilo.css'), f = [...css.matchAll(/url\((fonts\/[^)]+)\)/g)].map(m => './' + m[1]); c('las letras de la app también', f.length === 3 && f.every(x => L.CORE.includes(x)), f); }
{ const man = JSON.parse(lee('manifest.webmanifest')), at = /const k = \{([^}]+)\}\[q\]/.exec(app)[1], ir = man.shortcuts.map(s => new URL(s.url, 'https://x/').searchParams.get('ir')); c('los atajos del ícono existen en la app', ir.length === 4 && ir.every(k => at.includes(k + ':')), [ir, at]); const py = fs.readFileSync(path.join(W, '../scripts/patch_android.py'), 'utf8'), ap = [...py.matchAll(/^\s{4}\('(\w+)', '/gm)].map(m => m[1]); c('Android ofrece los mismos atajos', ap.join() === ir.join(), ap); c('los íconos de atajo existen', man.shortcuts.every(s => fs.existsSync(path.join(W, s.icons[0].src)))); }
/* iPhone 8 se queda en iOS 16: estas cosas lo rompen */
{ const propios = fs.readdirSync(W).filter(f => f.endsWith('.js')), v = propios.filter(f => /\(\?<[=!]/.test(lee(f))); c('sin expresiones que iOS 16 no entiende', !v.length, v); const css = lee('estilo.css').replace(/\/\*[\s\S]*?\*\//g, ''); const pilaS = [], pila = () => pilaS[pilaS.length - 1] || ''; let p = 0, anid = 0; for (const m of css.matchAll(/([^{}]*)([{}])/g)) { if (m[2] === '{') { if (p && !/^\s*(from|to|[\d.]+%)/.test(m[1].trim()) && !pila().startsWith('@')) anid++; pilaS.push(m[1].trim()); p++; } else { pilaS.pop(); p--; } } c('CSS sin reglas anidadas', p === 0 && anid === 0, [p, anid]); }
/* íconos */
{ const hay = new Set([...idx.matchAll(/<symbol id="i-([\w-]+)"/g)].map(m => m[1])), usa = new Set(); for (const f of fs.readdirSync(W).filter(f => f.endsWith('.js'))) for (const m of lee(f).matchAll(/\bic\('([\w-]+)'|\bic: '([\w-]+)'|#i-([\w-]+)["']/g)) usa.add(m[1] || m[2] || m[3]); for (const m of idx.matchAll(/href="#i-([\w-]+)"/g)) usa.add(m[1]); const falta = [...usa].filter(x => !hay.has(x)); c('ningún ícono queda en blanco', !falta.length, falta); }
{ const ids = new Set(); const rep = []; for (const m of idx.matchAll(/\sid="([\w-]+)"/g)) { if (ids.has(m[1])) rep.push(m[1]); ids.add(m[1]); } c('sin identificadores repetidos', !rep.length, rep); }
console.log(`v30: ${ok}/${ok + mal}`); process.exit(mal ? 1 : 0);
