import { tgClient } from './telegram.js';
import { chat, transcribe } from './llm.js';
import { buildSystem, modeKey } from './prompt.js';
import { MODES } from './modes.js';
import { buildPdf, safeName } from './pdf.js';

const MAX_COLA = 40, MAX_HIST = 24;
const LISTO = /^(?:listo|lista|ya(?:\s+est[aá])?|eso\s+es\s+todo|termin[eé]|es\s+todo|nada\s+m[aá]s)(?![A-Za-zÁ-ú])[\s.,!¡:;-]*(.*)$/i;
const ARMAR = /^(?:arma|haz|hazme|genera|crea|convierte|junta|une|pasa|p[aá]salo|dame|saca)\b[^.!?\n]*?\b(?:pdf|fotos|todo)\b[\s.,!¡:;-]*(.*)$/i;
const CANCEL = /^(?:cancela(?:r)?|borra(?:r)?(?: todo| las fotos)?|descarta(?:r)?|empieza de nuevo|olvida las fotos)\s*[.!]*$/i;

const AYUDA = `Soy Colita. Esto puedo hacer por aquí:

- Conversar y enseñar. Escríbeme o mándame una nota de voz.
- Armar un PDF: mándame las fotos (o PDF) y escribe "listo". Si quieres ponerle nombre: "listo, llámalo Informe muelle".
- /fotos cuántas llevo en cola
- /quitar saca la última foto
- /cancelar borra la cola
- /modo cambia entre tutor, sst, inglés y ciencia
- /nuevo empieza una conversación desde cero`;

/* si el texto pide armar el PDF devuelve {nombre}; si no, null */
export function pedidoPdf(t) {
  const x = String(t || '').trim();
  const m = LISTO.exec(x) || ARMAR.exec(x);
  if (!m) return null;
  const resto = (m[1] || '').replace(/^(?:a|en|como)?\s*(?:un\s+)?pdf\b[\s.,!¡:;-]*/i, '').trim();
  if (!resto) return { nombre: '' };
  const n = /^(?:ll[aá]malo|ll[aá]mala|llamado|llamada|nombre(?:\s+del\s+archivo)?|con\s+el\s+nombre|con\s+nombre|como|se\s+llama|t[ií]tulo)\s*:?\s+(.+)$/i.exec(resto);
  if (n) return { nombre: n[1] };
  return /^(gracias|porfa|por\s+favor|ahora|nom[aá]s|nomas|pues|ya)\b/i.test(resto) || resto.length <= 3 ? { nombre: '' } : null;
}

export class ChatDO {
  constructor(state, env) { this.state = state; this.st = state.storage; this.env = env; this.tg = tgClient(env); }

  async fetch(req) {
    const u = new URL(req.url);
    if (u.pathname !== '/update') return new Response('no', { status: 404 });
    const update = await req.json();
    try { await this.handle(update); }
    catch (e) { console.log('error', e && e.stack || e); try { await this.tg.sendMessage(update.message.chat.id, 'Algo me salió mal por mi lado y no pude terminar. Inténtalo otra vez en un momento.'); } catch (_) { } }
    return new Response('ok');
  }

  /* un solo aviso por tanda de fotos: se programa y cada foto nueva lo vuelve a diferir */
  async alarm() {
    const chatId = await this.st.get('ackTo'); if (!chatId) return;
    const n = ((await this.st.get('cola')) || []).length;
    if (n) await this.tg.sendMessage(chatId, `Van ${n} ${n === 1 ? 'foto o archivo' : 'fotos o archivos'}. Mándame más o escribe "listo" para armar el PDF.`);
  }

  async permitido(m, text) {
    const id = String(m.from && m.from.id || m.chat.id);
    const lista = String(this.env.ALLOWED_IDS || '').split(/[,\s]+/).filter(Boolean);
    if (lista.includes(id) || await this.st.get('auth')) return true;
    const pin = String(this.env.BOT_PIN || '').trim();
    const t = /^\/start(?:@\w+)?\s+(\S+)/i.exec(text || '');
    if (pin && t && t[1] === pin) { await this.st.put('auth', true); await this.tg.sendMessage(m.chat.id, `Listo ${this.env.USER_NAME || ''}, ya te reconozco. Mándame un mensaje, una nota de voz o fotos para armar un PDF.\n\n${AYUDA}`); return false; }
    await this.tg.sendMessage(m.chat.id, pin
      ? `Todavía no te conozco. Escribe /start seguido de tu PIN (el que pusiste en el secreto BOT_PIN).\nTu ID de Telegram es ${id}.`
      : `Este bot aún no tiene dueño. Agrega tu ID (${id}) en el secreto ALLOWED_IDS del repositorio y vuelve a desplegar.`);
    return false;
  }

  async handle(update) {
    const m = update.message; if (!m || !m.chat || m.chat.type !== 'private') return;
    // Telegram reintenta y puede entregar en paralelo: se recuerdan los últimos update_id (solo lecturas y escrituras de almacenamiento, sin esperas de red, para que sea atómico)
    const vistos = (await this.st.get('vistos')) || [];
    if (vistos.includes(update.update_id)) return;
    vistos.push(update.update_id); await this.st.put('vistos', vistos.slice(-60));

    const chatId = m.chat.id, text = typeof m.text === 'string' ? m.text : '';
    if (!(await this.permitido(m, text))) return;

    if (m.photo && m.photo.length) { const p = m.photo[m.photo.length - 1]; return this.agregar(chatId, { kind: 'jpg', id: p.file_id, mid: m.message_id || 0 }, m.caption); }
    if (m.document) return this.documento(chatId, m);
    if (m.voice || m.audio || m.video_note) return this.voz(chatId, m);
    if (text) return this.texto(chatId, text);
  }

  async cola() { return (await this.st.get('cola')) || []; }

  async agregar(chatId, item, caption) {
    // lectura y escritura seguidas, sin esperas de red entre ellas
    const q = await this.cola();
    if (q.length >= MAX_COLA) { await this.tg.sendMessage(chatId, `Ya tengo ${MAX_COLA} en cola, que es mi máximo por PDF. Escribe "listo" para armarlo y seguimos con otro.`); return; }
    // las fotos de un álbum llegan en paralelo y en cualquier orden: se ordenan por el número de mensaje que les puso Telegram
    q.push(item); q.sort((a, b) => (a.mid || 0) - (b.mid || 0)); await this.st.put('cola', q);
    const pide = caption && pedidoPdf(caption);
    if (pide) return this.armar(chatId, pide.nombre);
    await this.st.put('ackTo', chatId); await this.st.setAlarm(Date.now() + 2500);
  }

  async documento(chatId, m) {
    const d = m.document, mime = String(d.mime_type || '').toLowerCase(), nombre = String(d.file_name || '');
    if (/jpe?g/.test(mime)) return this.agregar(chatId, { kind: 'jpg', id: d.file_id, mid: m.message_id || 0 }, m.caption);
    if (/png/.test(mime)) return this.agregar(chatId, { kind: 'png', id: d.file_id, mid: m.message_id || 0 }, m.caption);
    if (/pdf/.test(mime) || /\.pdf$/i.test(nombre)) return this.agregar(chatId, { kind: 'pdf', id: d.file_id, mid: m.message_id || 0 }, m.caption);
    if (/heic|heif|webp|gif|tiff?/.test(mime) || /\.(heic|heif|webp)$/i.test(nombre)) return this.tg.sendMessage(chatId, 'Ese formato no lo puedo leer como archivo. Mándalo como foto (sin marcar "archivo") y Telegram lo convierte a JPG.');
    return this.tg.sendMessage(chatId, 'De archivos solo leo fotos JPG o PNG y PDF. Mándame la foto y armo el PDF.');
  }

  async voz(chatId, m) {
    const f = m.voice || m.audio || m.video_note;
    if (f.file_size && f.file_size > 19 * 1024 * 1024) return this.tg.sendMessage(chatId, 'Ese audio pesa demasiado para mí (máximo 20 MB). Mándalo más corto.');
    await this.tg.typing(chatId);
    let t = '';
    try { const { bytes } = await this.tg.getFile(f.file_id); t = await transcribe(this.env, bytes, m.video_note ? 'nota.mp4' : 'nota.ogg'); }
    catch (e) { console.log('voz', e.message); return this.tg.sendMessage(chatId, 'No pude entender esa nota de voz. ¿Me la escribes o la repites?'); }
    if (!t) return this.tg.sendMessage(chatId, 'No te escuché bien. ¿La repites un poquito más cerca del micrófono?');
    await this.tg.sendMessage(chatId, `🎙️ ${t}`);
    return this.texto(chatId, t);
  }

  async texto(chatId, raw) {
    const t = raw.trim();
    if (t.startsWith('/')) return this.comando(chatId, t);
    const q = await this.cola();
    if (q.length) {
      if (CANCEL.test(t)) return this.cancelar(chatId);
    }
    // con la cola vacía, "listo" o "ya" suelto es conversación normal; solo "arma el pdf…" explica qué falta
    const pide = pedidoPdf(t); if (pide && (q.length || /pdf|fotos/i.test(t))) return this.armar(chatId, pide.nombre);
    return this.conversar(chatId, t);
  }

  async comando(chatId, t) {
    const [cmdRaw, ...rest] = t.split(/\s+/); const cmd = cmdRaw.replace(/@\w+$/, '').toLowerCase(), arg = rest.join(' ').trim();
    switch (cmd) {
      case '/start': case '/ayuda': case '/help': return this.tg.sendMessage(chatId, AYUDA);
      case '/id': return this.tg.sendMessage(chatId, `Tu ID de Telegram es ${chatId}.`);
      case '/pdf': case '/listo': return this.armar(chatId, arg);
      case '/fotos': { const n = (await this.cola()).length; return this.tg.sendMessage(chatId, n ? `Llevo ${n} en cola. Escribe "listo" para armar el PDF o /cancelar para borrarlas.` : 'No tengo fotos en cola. Mándamelas y escribe "listo".'); }
      case '/quitar': { const q = await this.cola(); if (!q.length) return this.tg.sendMessage(chatId, 'No hay nada en cola.'); q.pop(); await this.st.put('cola', q); return this.tg.sendMessage(chatId, `Quité la última. Quedan ${q.length}.`); }
      case '/cancelar': return this.cancelar(chatId);
      case '/nuevo': await this.st.delete('hist'); return this.tg.sendMessage(chatId, 'Listo, empezamos de cero. ¿De qué hablamos?');
      case '/modo': {
        const k = modeKey(arg), actual = (await this.st.get('modo')) || 'libre';
        if (!k) return this.tg.sendMessage(chatId, `Modo actual: ${MODES[actual].label}.\nElige uno: /modo tutor, /modo sst, /modo inglés, /modo ciencia`);
        await this.st.put('modo', k); return this.tg.sendMessage(chatId, `Cambié al modo ${MODES[k].label}.`);
      }
      default: return this.tg.sendMessage(chatId, 'Ese comando no lo conozco. Escribe /ayuda para ver lo que sé hacer.');
    }
  }

  async cancelar(chatId) { const n = (await this.cola()).length; await this.st.put('cola', []); return this.tg.sendMessage(chatId, n ? `Borré las ${n} de la cola.` : 'No había nada en cola.'); }

  async conversar(chatId, texto) {
    await this.tg.typing(chatId);
    const hist = (await this.st.get('hist')) || [];
    const modo = (await this.st.get('modo')) || 'libre';
    const msgs = [{ role: 'system', content: buildSystem(this.env, modo) }, ...hist, { role: 'user', content: texto.slice(0, 4000) }];
    let r;
    try { r = await chat(this.env, msgs); }
    catch (e) { console.log('llm', e.message); return this.tg.sendMessage(chatId, 'No pude pensar la respuesta ahora (el proveedor de IA no respondió). Prueba en un minuto.'); }
    hist.push({ role: 'user', content: texto.slice(0, 2000) }, { role: 'assistant', content: r.slice(0, 2000) });
    await this.st.put('hist', hist.slice(-MAX_HIST));
    return this.tg.sendMessage(chatId, r);
  }

  async armar(chatId, nombre) {
    const q = await this.cola();
    if (!q.length) return this.tg.sendMessage(chatId, 'No tengo fotos en cola. Mándamelas y luego escribe "listo".');
    await this.st.setAlarm(Date.now() + 86400000); // el aviso pendiente ya no hace falta
    await this.tg.uploading(chatId);
    const items = [];
    try {
      for (const it of q) { const { bytes } = await this.tg.getFile(it.id); items.push({ kind: it.kind, bytes }); }
    } catch (e) { console.log('descarga', e.message); return this.tg.sendMessage(chatId, 'No pude bajar una de las fotos (Telegram solo me deja leer hasta 20 MB por archivo). Revisa con /fotos, usa /quitar y vuelve a escribir "listo".'); }
    let pdf;
    try { pdf = await buildPdf(items); }
    catch (e) { console.log('pdf', e.message); return this.tg.sendMessage(chatId, 'No pude armar el PDF con lo que me mandaste (puede haber un archivo dañado). Tus fotos siguen en cola: usa /quitar para sacar la última o /cancelar.'); }
    if (pdf.bytes.length > 49 * 1024 * 1024) return this.tg.sendMessage(chatId, 'El PDF pasa de 49 MB y Telegram no me deja enviarlo. Escribe /cancelar y mándame menos fotos por PDF.');
    const hoy = new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ').replace(':', '');
    const file = safeName(nombre, `Colita ${hoy}`);
    try { await this.tg.sendDocument(chatId, pdf.bytes, file, `${pdf.pages} ${pdf.pages === 1 ? 'página' : 'páginas'} · ${(pdf.bytes.length / 1048576).toFixed(1)} MB`); }
    catch (e) { console.log('envío', e.message); return this.tg.sendMessage(chatId, 'Armé el PDF pero Telegram no me dejó enviarlo. Tus fotos siguen en cola, prueba "listo" otra vez.'); }
    await this.st.put('cola', []);
  }
}
