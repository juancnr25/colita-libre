/* Prueba de punta a punta: arranca el Worker de verdad (workerd, el mismo motor de Cloudflare) y le manda
   mensajes como si fuera Telegram. Telegram y Groq son simulados, así que no se necesita ninguna cuenta. */
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import crypto from 'node:crypto';
import { spawn } from 'node:child_process'; import { PDFDocument } from 'pdf-lib'; import JSZip from 'jszip';
import { trocear } from '../../www/biblio.js'; import { leerCodigo, aplanar, cambios, memVacia } from '../../www/sync.js';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const FIX = n => fs.readFileSync(path.join(HERE, 'fixtures', n));
const TOKEN = 'TEST:token', MOCK = 8899, WORKER = 8787, PIN = '1234';
const SECRET = crypto.createHash('sha256').update(TOKEN).digest('hex').slice(0, 32);

let bad = 0, total = 0;
const check = (n, ok, info = '') => { total++; if (!ok) bad++; console.log((ok ? '✓ ' : '✗ ') + n + (info && !ok ? '  — ' + info : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- Telegram y Groq simulados ---------- */
const cupoFuera = new Set();
const TOP = { tipo: 'condición subestándar', lugar: 'Muelle 2', actividad: 'izaje de tuberías', opciones: ['En el Muelle 2 la eslinga presentaba hilos cortados.', 'Durante el izaje se usaba una eslinga con cortes de 45 mm.', 'La eslinga del Muelle 2 no tenía color del mes.'], inmediatas: ['Se retiró la eslinga'], correctivas: [{ responsable: 'Supervisor de Izaje', accion: 'revisará todas las eslingas', plazo: '' }], regla_vida: 'Izaje seguro', foto: 'Se ven hilos cortados.', faltan: ['Código de la eslinga'] };
const AST = { trabajo: 'Izaje de spool de 6 t', lugar: 'Criogénica 3', equipos: ['Grúa de 80 t', 'Eslingas'], personal: ['Operador', '2 maniobristas'], pasos: Array.from({ length: 6 }, (_, i) => ({ paso: `Paso ${i + 1} de la maniobra`, peligros: ['Carga suspendida', 'Viento'], riesgos: ['Aplastamiento', 'Golpe'], controles: ['Zona de exclusión con barreras rígidas', 'Señalero único con radio', 'Plan de izaje firmado'], responsable: 'Rigger' })), iniciar: ['Plan de izaje aprobado'], parar: ['Viento por encima del límite', 'Política de Suspensión de Tareas'], permisos: ['PETAR de izaje'], epp: ['Casco', 'Guantes'], emergencia: 'Detener la grúa y avisar. POR CONFIRMAR la frecuencia de radio.', verificar: ['Color del mes', 'Exclusión', 'Radio'], faltan: ['Radio de giro'] };
const REP = { turno: 'día', resumen: 'Se descargaron 12 tubos en el Muelle 2.', secciones: [{ titulo: 'Actividades del día', items: ['Se descargaron 12 tubos con la grúa de 35 t.'] }, { titulo: 'Incidentes o casi incidentes', items: [] }], pendientes: ['Terminar la descarga'], faltan: [] };
const calls = []; let groqFail = 0, groqBodies = [], alarmSeen = 0;
function multipart(buf, ctype) {
  const b = '--' + /boundary=(.+)$/.exec(ctype)[1]; const parts = []; let i = buf.indexOf(b);
  while (i >= 0) { const j = buf.indexOf(b, i + b.length); if (j < 0) break; const seg = buf.subarray(i + b.length + 2, j - 2); const h = seg.indexOf('\r\n\r\n'); const head = seg.subarray(0, h).toString(); parts.push({ name: /name="([^"]+)"/.exec(head)?.[1], filename: /filename="([^"]*)"/.exec(head)?.[1], data: seg.subarray(h + 4) }); i = j; }
  return parts;
}
const mock = http.createServer((req, res) => {
  const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => {
    const body = Buffer.concat(chunks), url = req.url;
    const json = (o, st = 200) => { res.writeHead(st, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    let m;
    if ((m = /^\/bot[^/]+\/(\w+)$/.exec(url))) {
      const method = m[1];
      if (method === 'sendDocument') { const parts = multipart(body, req.headers['content-type']); const d = parts.find(p => p.name === 'document'); calls.push({ method, chat: Number(parts.find(p => p.name === 'chat_id').data.toString()), filename: d.filename, pdf: d.data, caption: parts.find(p => p.name === 'caption')?.data.toString() }); return json({ ok: true, result: {} }); }
      const b = JSON.parse(body.toString() || '{}');
      if (method === 'getFile') return json({ ok: true, result: { file_path: 'dl/' + encodeURIComponent(b.file_id) } });
      calls.push({ method, ...b }); return json({ ok: true, result: method === 'sendPoll' ? { poll: { id: 'poll' + calls.filter(c => c.method === 'sendPoll').length } } : { message_id: calls.length } });
    }
    if ((m = /^\/file\/bot[^/]+\/dl\/(.+)$/.exec(url))) { const id = decodeURIComponent(m[1]); res.writeHead(200); return res.end(id.startsWith('F:') ? FIX(id.slice(2)) : id.startsWith('BIG:') ? Buffer.alloc(100) : Buffer.from(id)); }
    if (url === '/openai/v1/chat/completions' || url === '/gem/chat/completions') {
      const b = JSON.parse(body.toString()); b._gem = url.startsWith('/gem'); groqBodies.push(b);
      if (cupoFuera.has(b.model)) return json({ error: { message: `Rate limit reached for model ${b.model} on requests per day (RPD): Limit 100, Used 100. Please try again in 14m24s.` } }, 429);
      if (groqFail > 0) { groqFail--; return json({ error: 'rate' }, 500); }
      const lc = b.messages[b.messages.length - 1].content; const last = typeof lc === 'string' ? lc : lc[0].text; const sys = String(b.messages[0].content);
      const di = c => json({ choices: [{ message: { content: c } }], usage: { prompt_tokens: 900, completion_tokens: 100, total_tokens: 1000, prompt_tokens_details: { cached_tokens: 400 } } });
      if (b.response_format) {
        if (sys.includes('redactar una TOP')) return di(JSON.stringify(TOP));
        if (sys.includes('elaborar un AST')) return di(JSON.stringify(AST));
        if (sys.includes('reporte diario HSEQ')) return di(JSON.stringify(REP));
        if (sys.includes('Eres examinador')) return di(JSON.stringify({ preguntas: [...sys.matchAll(/^\[(\d+)\]/gm)].map(m => ({ n: +m[1], pregunta: `¿Pregunta ${m[1]}?`, opciones: ['uno', 'dos', 'tres', 'la buena'], correcta: 3, porque: 'lo dice el artículo' })) }));
      }
      if (sys.includes('BIBLIOTECA DE') && last.includes('comité')) return di('Con veinte o más trabajadores [1]. Lo confirma el artículo 77 [9].');
      if (last.includes('APRENDE')) return di('Anotado.\n<memoria>{"perfil":"repara televisores LG","logro":"entendió el IPERC"}</memoria>');
      return json({ choices: [{ message: { content: last.includes('LARGO') ? ('Párrafo largo. '.repeat(40) + '\n\n').repeat(12) : `## Hola\n**Eco**: ${last}` } }] });
    }
    if (url === '/openai/v1/audio/transcriptions') { const parts = multipart(body, req.headers['content-type']); const f = parts.find(p => p.name === 'file'); return json({ text: f.data.toString().replace(/^VOZ:/, '') }); }
    res.writeHead(404); res.end();
  });
});
await new Promise(r => mock.listen(MOCK, '127.0.0.1', r));

/* ---------- el Worker ---------- */
const persist = fs.mkdtempSync(path.join(os.tmpdir(), 'colita-bot-'));
const vars = { TELEGRAM_BOT_TOKEN: TOKEN, GROQ_API_KEY: 'gsk_test', TG_API: `http://127.0.0.1:${MOCK}`, GROQ_API: `http://127.0.0.1:${MOCK}/openai/v1`, GEMINI_API_KEY: 'AIza_test', GEMINI_API: `http://127.0.0.1:${MOCK}/gem`, BOT_PIN: PIN, ALLOWED_IDS: '888' };
const args = ['wrangler', 'dev', '--local', '--port', String(WORKER), '--ip', '127.0.0.1', '--persist-to', persist, ...Object.entries(vars).flatMap(([k, v]) => ['--var', `${k}:${v}`])];
const w = spawn('npx', args, { cwd: path.join(HERE, '..'), stdio: ['ignore', 'pipe', 'pipe'], detached: true, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' } });
let wlog = ''; w.stdout.on('data', d => wlog += d); w.stderr.on('data', d => wlog += d);
const stop = () => { try { process.kill(-w.pid, 'SIGKILL'); } catch (e) { } try { mock.close(); } catch (e) { } fs.rmSync(persist, { recursive: true, force: true }); };
process.on('exit', stop);

for (let i = 0; i < 90; i++) { try { const r = await fetch(`http://127.0.0.1:${WORKER}/`); if (r.ok) break; } catch (e) { } await sleep(500); if (i === 89) { console.log(wlog.slice(-1500)); console.log('✗ el Worker no arrancó'); process.exit(1); } }

/* ---------- ayudas ---------- */
let uid = 100;
const post = (update, secret = SECRET) => fetch(`http://127.0.0.1:${WORKER}/telegram`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': secret }, body: JSON.stringify(update) });
const msg = (chat, extra, id) => ({ update_id: id ?? ++uid, message: { message_id: uid, date: 0, chat: { id: chat, type: 'private' }, from: { id: chat }, ...extra } });
const say = (chat, text) => post(msg(chat, { text }));
const photo = (chat, f, extra = {}, id) => post(msg(chat, { photo: [{ file_id: 'F:' + f, file_size: 1 }, { file_id: 'F:' + f, file_size: 2 }], ...extra }, id));
const doc = (chat, f, mime, name, extra = {}) => post(msg(chat, { document: { file_id: 'F:' + f, mime_type: mime, file_name: name || f }, ...extra }));
const voice = (chat, text) => post(msg(chat, { voice: { file_id: 'VOZ:' + text, file_size: 50, duration: 3 } }));
const waitFor = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { const r = fn(); if (r) return r; await sleep(150); } return null; };
const texts = chat => calls.filter(c => c.method === 'sendMessage' && c.chat_id === chat).map(c => c.text);
const lastText = chat => texts(chat).at(-1) || '';
const docs = chat => calls.filter(c => c.method === 'sendDocument' && c.chat === chat);
const sent = chat => texts(chat).length;
const waitMsg = async (chat, before) => waitFor(() => sent(chat) > before ? lastText(chat) : null);
const waitDoc = async (chat, before) => waitFor(() => docs(chat).length > before ? docs(chat).at(-1) : null);
const exp = async (chat, text) => { const n = sent(chat); await say(chat, text); return waitMsg(chat, n); };

try {
  /* 1. seguridad */
  let r = await post(msg(777, { text: 'hola' }), 'otro-secreto');
  check('S1 sin el secreto de Telegram responde 401', r.status === 401);
  r = await fetch(`http://127.0.0.1:${WORKER}/telegram`, { method: 'GET' });
  check('S2 GET /telegram no ejecuta nada', calls.length === 0);
  let n0 = groqBodies.length; let t = await exp(555, 'hola');
  check('S3 desconocido recibe instrucciones y su ID, y no gasta IA', /\/start/.test(t) && t.includes('555') && groqBodies.length === n0, t);
  t = await exp(555, '/start 0000');
  check('S4 PIN equivocado no entra', /Todavía no te conozco/.test(t), t);
  t = await exp(777, '/start 1234');
  check('S5 /start con el PIN correcto da la bienvenida', /ya te reconozco/.test(t) && /Armar un PDF/.test(t), t);
  n0 = groqBodies.length; t = await exp(888, 'hola');
  check('S6 un ID de ALLOWED_IDS entra sin PIN', groqBodies.length === n0 + 1 && /Eco/.test(t), t);

  /* 2. conversación */
  n0 = groqBodies.length; t = await exp(777, '¿Qué es un IPERC?');
  const b1 = groqBodies[n0];
  check('C1 responde con la personalidad de Colita y el nombre de JC', b1.messages[0].content.includes('Eres Colita') && b1.messages[0].content.includes('JC') && b1.messages[0].content.includes('tuteo peruano'), b1.messages[0].content.slice(0, 120));
  check('C2 quita el Markdown de la respuesta', t.startsWith('Hola') && !t.includes('**') && !t.includes('##') && t.includes('Eco: ¿Qué es un IPERC?'), t);
  await exp(777, 'y para qué sirve');
  const b2 = groqBodies.at(-1);
  check('C3 recuerda lo anterior', b2.messages.some(m => m.content === '¿Qué es un IPERC?') && b2.messages.at(-1).content === 'y para qué sirve');
  t = await exp(777, '/modo sst');
  await exp(777, 'cuéntame de izajes');
  check('C4 /modo sst cambia las reglas', /Seguridad|SEGURIDAD/.test(groqBodies.at(-1).messages[0].content) && /Modo SEGURIDAD/.test(groqBodies.at(-1).messages[0].content), t);
  await exp(777, '/modo tutor');
  await exp(777, '/nuevo');
  await exp(777, 'otra cosa');
  check('C5 /nuevo borra la conversación', !groqBodies.at(-1).messages.some(m => m.content === '¿Qué es un IPERC?'));
  groqFail = 1; n0 = groqBodies.length; t = await exp(777, 'prueba de respaldo');
  check('C6 si el modelo principal falla usa el de respaldo', groqBodies.length === n0 + 2 && groqBodies[n0].model !== groqBodies[n0 + 1].model && /Eco/.test(t), groqBodies.slice(n0).map(b => b.model).join(','));
  groqFail = 99; t = await exp(777, 'todo cae'); groqFail = 0;
  check('C7 si todos fallan avisa con cariño y no se rompe', /proveedor de IA no respondió/.test(t), t);
  n0 = sent(777); await say(777, 'dame algo LARGO'); await waitFor(() => sent(777) >= n0 + 2);
  check('C8 un mensaje de más de 4096 caracteres se divide', texts(777).slice(n0).length >= 2 && texts(777).slice(n0).every(x => x.length <= 4096), texts(777).slice(n0).map(x => x.length).join(','));

  /* 3. fotos a PDF */
  let ack = sent(777);
  await Promise.all([photo(777, 'a_horizontal.jpg', { media_group_id: 'g1' }), photo(777, 'b_vertical.jpg', { media_group_id: 'g1' }), photo(777, 'c_cuadrada.jpg', { media_group_id: 'g1' })]);
  t = await waitMsg(777, ack);
  check('F1 un álbum de 3 fotos llegando a la vez da UN solo aviso con la cuenta correcta', /Van 3 /.test(t), t);
  await sleep(3500);
  check('F2 y no manda avisos de más', sent(777) === ack + 1, texts(777).slice(ack).join(' | '));
  t = await exp(777, '/fotos'); check('F3 /fotos cuenta 3', /Llevo 3/.test(t), t);
  const d0 = docs(777).length; await say(777, 'listo'); let d = await waitDoc(777, d0);
  let pdf = d && await PDFDocument.load(d.pdf);
  check('F4 "listo" devuelve un PDF de 3 páginas', d && pdf.getPageCount() === 3, d && pdf.getPageCount());
  check('F5 el nombre termina en .pdf y el pie dice páginas y MB', d && /^Colita \d{4}-\d{2}-\d{2} \d{4}\.pdf$/.test(d.filename) && /3 páginas · [\d.]+ MB/.test(d.caption), d && d.filename + ' | ' + d.caption);
  const sizes = pdf ? pdf.getPages().map(p => p.getSize()).map(s => s.width > s.height ? 'H' : 'V').join('') : '';
  check('F6 horizontal→hoja horizontal, vertical→vertical, cuadrada→vertical', sizes === 'HVV', sizes);
  t = await exp(777, '/fotos'); check('F7 la cola queda vacía', /No tengo fotos/.test(t), t);

  await photo(777, 'a_horizontal.jpg'); await sleep(200);
  await doc(777, 'e.png', 'image/png', 'logo.png'); await sleep(300);
  await doc(777, 'd_exif6.jpg', 'image/jpeg', 'camara.jpg');
  t = await waitFor(() => /Van \d/.test(lastText(777)) ? lastText(777) : null);
  const d1 = docs(777).length; await say(777, 'listo, llámalo Informe: muelle/1'); d = await waitDoc(777, d1);
  pdf = d && await PDFDocument.load(d.pdf);
  check('F8 acepta foto + PNG + JPG enviado como archivo, con nombre propio saneado', d && d.filename === 'Informe muelle 1.pdf' && pdf.getPageCount() === 3, d && d.filename + ' ' + pdf.getPageCount());
  const p3 = pdf && pdf.getPage(2).getSize();
  check('F9 un JPG con EXIF girado (guardado horizontal, se ve vertical) sale en hoja vertical', p3 && p3.height > p3.width, p3 && JSON.stringify(p3));

  const nb = sent(777); await doc(777, 'a_horizontal.jpg', 'image/heic', 'IMG_1.HEIC'); t = await waitMsg(777, nb);
  check('F10 un HEIC como archivo se rechaza con la salida (mandarlo como foto)', /como foto/.test(t), t);
  await photo(777, 'a_horizontal.jpg'); await photo(777, 'b_vertical.jpg'); await sleep(3000);
  t = await exp(777, '/quitar'); check('F11 /quitar saca la última', /Quedan 1/.test(t), t);
  t = await exp(777, 'cancela'); check('F12 "cancela" borra la cola', /Borré las 1/.test(t), t);
  t = await exp(777, 'arma el pdf'); check('F13 "arma el pdf" sin fotos explica qué hacer y NO se va a la IA', /No tengo fotos en cola/.test(t), t);
  n0 = groqBodies.length; await photo(777, 'c_cuadrada.jpg'); await sleep(200); t = await exp(777, 'dame un ejemplo de ATS');
  check('F14 con fotos en cola, una pregunta normal sigue yendo a la IA y no arma el PDF', groqBodies.length === n0 + 1 && docs(777).length === d1 + 1, t);
  const d2 = docs(777).length; await photo(777, 'a_horizontal.jpg', { caption: 'listo' }); d = await waitDoc(777, d2);
  check('F15 una foto con el texto "listo" en el pie arma el PDF en el acto (2 páginas: la que quedó en cola + esta)', d && (await PDFDocument.load(d.pdf)).getPageCount() === 2);

  /* 4. voz */
  n0 = groqBodies.length; const nv = sent(777); await voice(777, 'qué hora es en Iquitos'); await waitFor(() => sent(777) >= nv + 2);
  const vt = texts(777).slice(nv);
  check('V1 una nota de voz se transcribe, se muestra lo que entendió y se responde', vt[0] === '🎙️ qué hora es en Iquitos' && /Eco: qué hora es en Iquitos/.test(vt[1] || '') && groqBodies.length === n0 + 1, vt.join(' | '));
  await photo(777, 'b_vertical.jpg'); await sleep(200); const d3 = docs(777).length; await voice(777, 'listo'); d = await waitDoc(777, d3);
  check('V2 decir "listo" por voz arma el PDF', !!d);

  /* 5. duplicados y orden */
  const nd = sent(777); const same = msg(777, { text: 'mensaje repetido' }, 90001); await post(same); await post(same); await waitMsg(777, nd); await sleep(800);
  check('D1 el mismo update_id reenviado por Telegram solo se atiende una vez', sent(777) === nd + 1, sent(777) - nd);
  r = await post({ update_id: 5, message: { message_id: 1, chat: { id: 4000, type: 'group' }, text: 'hola' } });
  check('D2 los grupos se ignoran sin error', r.status === 200 && texts(4000).length === 0);
  r = await post({ update_id: 6, edited_message: { text: 'x', chat: { id: 777, type: 'private' } } });
  check('D3 mensajes editados u otros tipos de actualización no rompen nada', r.status === 200);
  /* 6. cupo */
  cupoFuera.add('openai/gpt-oss-120b'); await exp(777, '/nuevo'); n0 = groqBodies.length; t = await exp(777, 'relevo uno');
  check('Q1 si un modelo agota su día pasa al siguiente', groqBodies.slice(n0).map(b => b.model).join() === 'openai/gpt-oss-120b,qwen/qwen3.8-27b' && /Eco/.test(t), groqBodies.slice(n0).map(b => b.model).join());
  n0 = groqBodies.length; await exp(777, 'relevo dos');
  check('Q2 y ya no vuelve a tocar el agotado', groqBodies.slice(n0).map(b => b.model).join() === 'qwen/qwen3.8-27b', groqBodies.slice(n0).map(b => b.model).join());
  for (const m of ['qwen/qwen3.8-27b', 'openai/gpt-oss-20b']) cupoFuera.add(m);
  t = await exp(777, 'relevo tres'); check('Q3 sin Groq, en modo tutor responde Gemini Flash-Lite', groqBodies.at(-1)._gem && groqBodies.at(-1).model === 'gemini-3.5-flash-lite' && /Eco/.test(t), groqBodies.at(-1).model);
  await exp(777, '/modo sst'); n0 = groqBodies.length; t = await exp(777, 'relevo cuatro');
  check('Q4 en modo SST nunca va a Gemini gratis y lo explica', !groqBodies.slice(n0).some(b => b._gem) && /cupo gratis/.test(t), t);
  t = await exp(777, '/cupo'); check('Q5 /cupo muestra los modelos y los agotados', /GPT-OSS 120B: 100 de 100/.test(t) && /Te quedan unos \d+/.test(t), t);
  cupoFuera.clear(); await exp(888, 'hola'); const q6 = groqBodies.at(-1).messages[0].content; check('Q6 lo fijo va primero y la fecha al final (caché de Groq)', q6.indexOf('Hoy es') > q6.length - 150, q6.length + ' ' + q6.indexOf('Hoy es'));

  /* 7. de campo a documento (otro chat, con cupo limpio) */
  const U = 888; const word = async d => { const z = await JSZip.loadAsync(d.pdf); return { x: (await z.file('word/document.xml').async('string')), fotos: Object.keys(z.files).filter(f => /^word\/media\/./.test(f)).length }; };
  t = await exp(U, '/top'); check('T1 /top explica qué mandar', /foto/.test(t) && /listo/.test(t), t);
  let nt = sent(U); await photo(U, 'a_horizontal.jpg', { caption: 'eslinga con cortes' }); await photo(U, 'b_vertical.jpg'); t = await waitFor(() => /Van 2 fotos para la TOP/.test(lastText(U)) ? lastText(U) : null); check('T2 las fotos se suman a la TOP con un solo aviso', !!t, lastText(U));
  nt = sent(U); await voice(U, 'en el muelle 2 vi una eslinga con hilos cortados'); await waitFor(() => sent(U) >= nt + 2); check('T3 la nota de voz queda como apunte y no va a conversar', /Anotado/.test(lastText(U)), lastText(U));
  n0 = groqBodies.length; let nd0 = docs(U).length; nt = sent(U); await say(U, 'listo'); d = await waitDoc(U, nd0); await waitFor(() => /corrige/.test(lastText(U)));
  let wd = d && await word(d); const pedTop = groqBodies[n0];
  check('T4 mira las fotos con Groq (no con Gemini) y manda las notas', pedTop && pedTop.model === 'qwen/qwen3.8-27b' && !pedTop._gem && pedTop.messages[1].content.length === 3 && /hilos cortados/.test(pedTop.messages[1].content[0].text) && /eslinga con cortes/.test(pedTop.messages[1].content[0].text), pedTop && pedTop.model);
  check('T5 llega un Word con las 2 fotos, las 3 opciones y las acciones', d && /^TOP .*\.docx$/.test(d.filename) && wd.fotos === 2 && /Opción 3/.test(wd.x) && /Revisará todas las eslingas/.test(wd.x) && /Foto 1\. eslinga con cortes/.test(wd.x), d && d.filename);
  const tt = texts(U).slice(nt).join('\n'); check('T6 el texto también llega en el chat, listo para copiar', /OPCIÓN 1/.test(tt) && /ACCIONES CORRECTIVAS/.test(tt) && /POR DEFINIR/.test(tt));
  check('T7 avisa la cifra que no estaba en las notas (45) y lo que falta', /no salen de tus notas: 45/.test(tt) && /Código de la eslinga/.test(tt), lastText(U));
  if (process.env.GUARDAR && d) fs.writeFileSync(path.join(process.env.GUARDAR, 'top.docx'), d.pdf);
  n0 = groqBodies.length; nd0 = docs(U).length; await say(U, 'corrige: fue en el Muelle 3'); d = await waitDoc(U, nd0); check('T8 "corrige…" rehace el documento con las mismas fotos', d && (await word(d)).fotos === 2 && /CORRECCIÓN: corrige: fue en el Muelle 3/.test(groqBodies[n0].messages[1].content[0].text)); await waitFor(() => /corrige/.test(lastText(U))); await sleep(300);
  nd0 = docs(U).length; await say(U, 'hazme un AST del izaje de un spool de 6 t con grúa de 80 t en Criogénica 3'); d = await waitDoc(U, nd0); wd = d && await word(d);
  check('T9 un pedido completo arma el AST de una vez, apaisado y con firmas', d && /^AST /.test(d.filename) && /w:orient="landscape"/.test(wd.x) && /Zona de exclusión/.test(wd.x) && /Elaborado por/.test(wd.x) && wd.x.includes('w:highlight'), d && d.filename);
  if (process.env.GUARDAR && d) fs.writeFileSync(path.join(process.env.GUARDAR, 'ast.docx'), d.pdf); await waitFor(() => /corrige/.test(lastText(U))); await sleep(300);
  nd0 = docs(U).length; await say(U, 'reporte: hoy descargamos 12 tubos en el muelle 2 con la grúa de 35 t, falta terminar'); d = await waitDoc(U, nd0); check('T10 reporte diario en Word, sin secciones vacías', d && /^Reporte diario HSEQ/.test(d.filename) && !/casi incidentes/.test((await word(d)).x)); await waitFor(() => /corrige/.test(lastText(U))); await sleep(300);
  check('T11 no inventa alertas cuando las cifras sí están', !/no salen de tus notas/.test(lastText(U)), lastText(U));
  if (process.env.GUARDAR && d) fs.writeFileSync(path.join(process.env.GUARDAR, 'rep.docx'), d.pdf);
  n0 = groqBodies.length; t = await exp(U, '¿qué es una TOP?'); check('T12 preguntar qué es una TOP es conversación', groqBodies.length === n0 + 1 && !groqBodies[n0].response_format, t);
  n0 = groqBodies.length; nt = sent(U); await photo(U, 'a_horizontal.jpg', { caption: '¿qué riesgo ves aquí?' }); t = await waitMsg(U, nt); check('T13 una foto con pregunta se mira y no va a la cola', Array.isArray(groqBodies[n0].messages.at(-1).content) && /Eco: ¿qué riesgo/.test(t), t);

  /* 8. recordatorios */
  t = await exp(U, 'recuérdame mañana a las 8 revisar las eslingas'); check('R1 anota con la hora de Lima', /Anotado para mañana a las 8:00/.test(t) && /Revisar las eslingas/.test(t), t);
  t = await exp(U, 'recuérdame llamar a Renzo'); const bt = calls.filter(c => c.method === 'sendMessage' && c.chat_id === U).at(-1); check('R2 sin hora ofrece botones', /¿Cuándo/.test(t) && bt.reply_markup.inline_keyboard[0].length === 3, t);
  const boton = (chat, data) => post({ update_id: ++uid, callback_query: { id: 'q' + uid, from: { id: chat }, data, message: { message_id: 1, chat: { id: chat, type: 'private' } } } });
  nt = sent(U); await boton(U, 'rt:1h'); t = await waitMsg(U, nt); check('R3 el botón "En 1 hora" lo deja anotado', /Anotado para .*Llamar a Renzo/.test(t), t);
  t = await exp(U, 'mis recordatorios'); check('R4 lista los pendientes', /Tienes 2 pendientes/.test(t), t);
  t = await exp(U, '/vincular'); const cod = leerCodigo(t); const vm = calls.filter(c => c.method === 'sendMessage' && c.chat_id === U).at(-1);
  check('E1 /vincular entrega un código que se copia con un toque', cod && cod.c === '888' && vm.entities[0].type === 'code' && leerCodigo(vm.text.substr(vm.entities[0].offset, vm.entities[0].length)).t === cod.t, t);
  const W = `http://127.0.0.1:${WORKER}`; const app = (ruta, b, tk = cod.c + ':' + cod.t) => fetch(W + ruta, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + tk }, body: JSON.stringify(b) });
  r = await app('/sync', { seq: 0, ch: {} }, '888:' + 'a'.repeat(32) + '.' + 'b'.repeat(32)); check('E2 una llave falsa no entra', r.status === 401 && r.headers.get('access-control-allow-origin') === '*', r.status);
  r = await app('/sync', { seq: 0, ch: {} }, '777:' + cod.t); check('E3 el código de un chat no abre otro', r.status === 401, r.status);
  r = await fetch(W + '/sync', { method: 'OPTIONS' }); check('E4 responde el permiso previo del navegador (CORS)', r.status === 204 && /authorization/.test(r.headers.get('access-control-allow-headers')));
  let est = { P: { name: 'JC', about: 'supervisor HSEQ', facts: ['usa Xiaomi 12'] }, M: { sst: { ...memVacia(), nivel: 'avanzado' } }, rem: [{ id: 'x1', text: 'Prueba desde la app', at: Date.now() + 2500, made: 1 }, { id: 'viejo', text: 'Vencido antes de vincular', at: Date.now() - 864e5, made: 1 }], lib: [] };
  nt = sent(U); r = await (await app('/sync', { seq: 0, ch: cambios({}, aplanar(est)) })).json();
  check('E5 la app recibe los recordatorios creados en Telegram', Object.keys(r.ch).filter(k => k.startsWith('r:')).length === 4, Object.keys(r.ch).join());
  t = await waitFor(() => texts(U).slice(nt).find(x => /⏰ Prueba desde la app/.test(x)), 9000); check('R5 un recordatorio creado en la app suena en Telegram a su hora', !!t, texts(U).slice(nt).join(' | '));
  await sleep(1500); check('R6 suena una vez y los vencidos antes de vincular no suenan', texts(U).slice(nt).filter(x => /⏰/.test(x)).length === 1, texts(U).slice(nt).join(' | '));
  await boton(U, 'rh:x1'); await sleep(900); const r2 = await (await app('/sync', { seq: r.seq, ch: {} })).json(); check('R7 marcar "Hecho" en Telegram llega a la app', r2.ch['r:x1'] && r2.ch['r:x1'][0].done === true, JSON.stringify(r2.ch));
  await exp(U, 'APRENDE esto'); const r3 = await (await app('/sync', { seq: r2.seq, ch: {} })).json(); check('E6 lo que aprende en Telegram llega a la app, y la etiqueta no se ve', r3.ch['f:repara televisores LG'] && r3.ch['m:libre:logros:entendió el IPERC'] && lastText(U) === 'Anotado.', JSON.stringify(r3.ch) + lastText(U));
  await exp(U, '/modo sst'); await exp(U, 'hola otra vez'); check('E7 el bot usa lo que sabe la app', /usa Xiaomi 12/.test(groqBodies.at(-1).messages[0].content) && /avanzado/.test(groqBodies.at(-1).messages[0].content));

  /* 9. biblioteca */
  t = await exp(U, '/biblioteca'); check('B1 vacía: explica cómo cargarla', /vacía/.test(t), t);
  const pag = [{ n: 1, text: 'TÍTULO I\nArtículo 1. Objeto de la Ley\nLa Ley promueve una cultura de prevención de riesgos laborales en el país con la participación de trabajadores, empleadores y el Estado, quienes velan por la promoción, difusión y cumplimiento de la normativa sobre la materia en todos los sectores.' }, { n: 14, text: 'Artículo 29. Comités de seguridad y salud en el trabajo en el sistema de gestión\nLos empleadores con veinte o más trabajadores a su cargo constituyen un comité de seguridad y salud en el trabajo, cuyas funciones son definidas en el reglamento, el cual está conformado en forma paritaria por igual número de representantes.\nArtículo 30. Supervisor de seguridad\nEn los centros de trabajo con menos de veinte trabajadores son los mismos trabajadores quienes nombran al supervisor de seguridad y salud en el trabajo, con las mismas facultades y obligaciones del comité.' }];
  const tr = trocear('ley', pag); est.lib = [{ id: 'ley', nombre: 'Ley 29783.pdf', corto: 'Ley 29783', n: tr.chunks.length, arts: tr.arts, pag: 2, hash: 'h1', t: 1 }];
  const data = JSON.stringify(tr.chunks), mit = Math.ceil(data.length / 2); await app('/biblio/put', { id: 'ley', hash: 'h1', i: 0, n: 2, data: data.slice(0, mit) }); await app('/biblio/put', { id: 'ley', hash: 'h1', i: 1, n: 2, data: data.slice(mit) });
  r = await (await app('/sync', { seq: r3.seq, ch: { 'b:ley': [aplanar(est)['b:ley'], Date.now()] } })).json(); check('B2 el documento queda guardado en el bot', r.docs.ley === 'h1', JSON.stringify(r.docs));
  t = await exp(U, '/biblioteca'); check('B3 aparece en la lista', /Ley 29783: 3 artículos, 2 págs/.test(t), t);
  t = await exp(U, '¿Cuántos trabajadores se necesitan para tener comité?'); const bb = groqBodies.at(-1);
  check('B4 la IA recibe el extracto del artículo correcto', /\[1\] Ley 29783, art\. 29, pág\. 14/.test(bb.messages[0].content), bb.messages[0].content.slice(-1800, -900));
  check('B5 la respuesta trae la cita armada con el índice, borra la inventada y alerta el artículo sin respaldo', /En tu biblioteca:\n\[1\] Ley 29783, art\. 29, pág\. 14/.test(t) && !/\[9\]/.test(t) && /artículo 77/.test(t.split('Ojo:')[1] || ''), t);
  nt = sent(U); await boton(U, 'f:' + tr.chunks.find(c => c.a === 'art. 29').id); t = await waitMsg(U, nt); check('B6 "Leer [1]" muestra el texto literal', /^Ley 29783, art\. 29, pág\. 14/.test(t) && /constituyen un comité/.test(t), t);
  n0 = groqBodies.length; t = await exp(U, '/buscar supervisor menos de veinte trabajadores'); check('B7 /buscar no gasta IA', groqBodies.length === n0 && /1\. Ley 29783, art\. 30/.test(t), t);
  const np = () => calls.filter(c => c.method === 'sendPoll' && c.chat_id === U); await say(U, '/examen 2'); await waitFor(() => np().length >= 2); await sleep(700); const po = np();
  check('B8 el examen llega como cuestionario nativo con el campo nuevo y la cita', po.length === 2 && po[0].type === 'quiz' && Array.isArray(po[0].correct_option_ids) && po[0].options[po[0].correct_option_ids[0]].text === 'la buena' && /Ley 29783, art/.test(po[0].explanation) && po[0].explanation.length <= 200, JSON.stringify(po[0]));
  const tot = calls.filter(c => c.method === 'sendPoll').length; const resp = (i, o) => post({ update_id: ++uid, poll_answer: { poll_id: 'poll' + (tot - 1 + i), user: { id: U }, option_ids: [o] } });
  nt = sent(U); await resp(0, po[0].correct_option_ids[0]); await sleep(300); await resp(1, (po[1].correct_option_ids[0] + 1) % 4); t = await waitMsg(U, nt); check('B9 al terminar da la nota y qué repasar', /Acertaste 1 de 2/.test(t) && /Ley 29783, art/.test(t), t);
  r = await (await app('/biblio/get', { id: 'ley', i: 1 })).json(); check('B10 otro aparato puede bajar el documento', r.n === 2 && r.data === data.slice(mit));
  await app('/sync', { seq: 0, ch: { 'b:ley': [null, Date.now() + 5] } }); t = await exp(U, '/biblioteca'); check('B11 borrarlo en la app lo borra del bot', /vacía/.test(t), t);
  await exp(U, '/desvincular'); r = await app('/sync', { seq: 0, ch: {} }); check('E8 /desvincular anula el código', r.status === 401, r.status);
} catch (e) { console.log('✗ la prueba se cortó:', e && e.stack || e); bad++; console.log(wlog.slice(-1500)); }

if (bad && process.env.DEBUG_BOT) console.log(wlog.slice(-3000)); console.log(`\n${bad ? bad + ' fallaron de ' + total : total + '/' + total + ' bien'}`);
stop(); process.exit(bad ? 1 : 0);
