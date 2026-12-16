/* Prueba de punta a punta: arranca el Worker de verdad (workerd, el mismo motor de Cloudflare) y le manda
   mensajes como si fuera Telegram. Telegram y Groq son simulados, así que no se necesita ninguna cuenta. */
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import crypto from 'node:crypto';
import { spawn } from 'node:child_process'; import { PDFDocument } from 'pdf-lib';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const FIX = n => fs.readFileSync(path.join(HERE, 'fixtures', n));
const TOKEN = 'TEST:token', MOCK = 8899, WORKER = 8787, PIN = '1234';
const SECRET = crypto.createHash('sha256').update(TOKEN).digest('hex').slice(0, 32);

let bad = 0, total = 0;
const check = (n, ok, info = '') => { total++; if (!ok) bad++; console.log((ok ? '✓ ' : '✗ ') + n + (info && !ok ? '  — ' + info : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- Telegram y Groq simulados ---------- */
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
      calls.push({ method, ...b }); return json({ ok: true, result: {} });
    }
    if ((m = /^\/file\/bot[^/]+\/dl\/(.+)$/.exec(url))) { const id = decodeURIComponent(m[1]); res.writeHead(200); return res.end(id.startsWith('F:') ? FIX(id.slice(2)) : id.startsWith('BIG:') ? Buffer.alloc(100) : Buffer.from(id)); }
    if (url === '/openai/v1/chat/completions') {
      const b = JSON.parse(body.toString()); groqBodies.push(b);
      if (groqFail > 0) { groqFail--; return json({ error: 'rate' }, 500); }
      const last = b.messages[b.messages.length - 1].content;
      return json({ choices: [{ message: { content: last.includes('LARGO') ? ('Párrafo largo. '.repeat(40) + '\n\n').repeat(12) : `## Hola\n**Eco**: ${last}` } }] });
    }
    if (url === '/openai/v1/audio/transcriptions') { const parts = multipart(body, req.headers['content-type']); const f = parts.find(p => p.name === 'file'); return json({ text: f.data.toString().replace(/^VOZ:/, '') }); }
    res.writeHead(404); res.end();
  });
});
await new Promise(r => mock.listen(MOCK, '127.0.0.1', r));

/* ---------- el Worker ---------- */
const persist = fs.mkdtempSync(path.join(os.tmpdir(), 'colita-bot-'));
const vars = { TELEGRAM_BOT_TOKEN: TOKEN, GROQ_API_KEY: 'gsk_test', TG_API: `http://127.0.0.1:${MOCK}`, GROQ_API: `http://127.0.0.1:${MOCK}/openai/v1`, BOT_PIN: PIN, ALLOWED_IDS: '888' };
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
  groqFail = 9; t = await exp(777, 'todo cae'); groqFail = 0;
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
} catch (e) { console.log('✗ la prueba se cortó:', e && e.stack || e); bad++; console.log(wlog.slice(-1500)); }

if (bad && process.env.DEBUG_BOT) console.log(wlog.slice(-3000)); console.log(`\n${bad ? bad + ' fallaron de ' + total : total + '/' + total + ' bien'}`);
stop(); process.exit(bad ? 1 : 0);
