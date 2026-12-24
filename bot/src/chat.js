import { tgClient } from './telegram.js';
import { pensar, leerJson, transcribe } from './llm.js';
import { buildSystem, modeKey } from './prompt.js';
import { MODES } from './modes.js';
import { buildPdf, safeName } from './pdf.js';
import { TIPOS, pedidoDoc, cifrasSinRespaldo, faltan } from './docs.js';
import { armarWord } from './word.js';
import { firmar, azar } from './llaves.js';
import { parseReminder, fmtWhen, TRIGGER } from '../../www/extras.js';
import { vacio, resumen } from '../../www/cupo.js';
import { regVacio, recibir, desde, vista, limpiar, aplanar, cambios, aplicarMemoria, hacerCodigo } from '../../www/sync.js';
import { buscar, contexto, revisarCitas, sinCitas, etiqueta, RX_NORMA, pideBiblio, elegirParaExamen, promptExamen, leerExamen, tokens, fold } from '../../www/biblio.js';

const MAX_COLA = 40, MAX_HIST = 24;
const LISTO = /^(?:listo|lista|ya(?:\s+est[aá])?|eso\s+es\s+todo|termin[eé]|es\s+todo|nada\s+m[aá]s)(?![A-Za-zÁ-ú])[\s.,!¡:;-]*(.*)$/i;
const ARMAR = /^(?:arma|haz|hazme|genera|crea|convierte|junta|une|pasa|p[aá]salo|dame|saca)\b[^.!?\n]*?\b(?:pdf|fotos|todo)\b[\s.,!¡:;-]*(.*)$/i;
const PREGUNTA_FOTO = /[?¿]|^(?:qu[eé] (?:ves|es|dice|hay|riesgo)|identif|trad[uú]c|describ|l[eé]eme|revisa|anal[ií]za)/i;
const CORREGIR = /^(?:corr[ií]ge(?:lo|la)?|cambia|agr[eé]ga(?:le)?|a[ñn][aá]de(?:le)?|qu[ií]ta(?:le)?|ajusta)(?![A-Za-zÁ-ú])(?!.*\bmodo\b)/i;
const CANCEL = /^(?:cancela(?:r)?|borra(?:r)?(?: todo| las fotos)?|descarta(?:r)?|empieza de nuevo|olvida las fotos)\s*[.!]*$/i;

const AYUDA = `Soy Colita. Esto puedo hacer por aquí:

- Conversar y enseñar. Escríbeme o mándame una nota de voz.
- Hacer documentos de campo en Word con tus fotos: /top, /ast o /reporte. Me cuentas por voz lo que viste y escribes "listo".
- Armar un PDF: mándame las fotos (o PDF) y escribe "listo". Con nombre: "listo, llámalo Informe muelle".
- Mirar una foto: mándala con una pregunta escrita en el pie.
- Recordarte cosas: "recuérdame mañana a las 8 revisar las eslingas". /recordatorios los muestra.
- Responder con tu biblioteca de normas y citar artículo y página. /biblioteca la muestra, /buscar busca sin IA y /examen te toma preguntas.

Otros: /fotos, /quitar y /cancelar para la cola de fotos; /modo cambia entre tutor, sst, inglés y ciencia; /cupo muestra cuánta IA gratis te queda; /vincular conecta la app; /nuevo empieza de cero.`;

const LIMA = 5 * 3600e3;                                         // Perú no cambia de hora
const ahoraLima = () => new Date(Date.now() - LIMA);             // el motor corre en UTC: se trabaja con la hora corrida
const cuando = at => fmtWhen(new Date(at - LIMA), ahoraLima());
const corta = (t, n) => { t = String(t || ''); return t.length > n ? t.slice(0, n - 1).trim() + '…' : t; };

const SIN_BIBLIO = 'Tu biblioteca está vacía por aquí. Cárgala desde la app Colita: Ajustes > Biblioteca, agrega el PDF de la norma o tu instructivo. Después usa /vincular para que yo también la lea.';
const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };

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
    if (u.pathname !== '/update') return this.app(req, u.pathname);
    const update = await req.json(); this.base = req.headers.get('x-base') || '';
    try {
      if (update.callback_query) await this.boton(update.callback_query);
      else if (update.poll_answer) await this.respuestaExamen(update.poll_answer);
      else await this.handle(update);
    } catch (e) { console.log('error', e && e.stack || e); const c = (update.message || (update.callback_query || {}).message || {}).chat; if (c) try { await this.tg.sendMessage(c.id, 'Algo me salió mal por mi lado y no pude terminar. Inténtalo otra vez en un momento.'); } catch (_) { } }
    return new Response('ok');
  }

  /* ---------- un solo despertador para el aviso de fotos y los recordatorios ---------- */
  async despertador() {
    const ack = await this.st.get('ackAt'), avis = (await this.st.get('avis')) || {}; let t = ack || 0;
    for (const r of vista(await this.reg()).rem) if (!r.done && avis[r.id] !== r.at && (!t || r.at < t)) t = r.at;
    if (t) await this.st.setAlarm(Math.max(Date.now() + 50, t)); else await this.st.deleteAlarm();
  }
  async alarm() {
    const now = Date.now(), chatId = await this.st.get('chat'); if (!chatId) return;
    const ack = await this.st.get('ackAt');
    if (ack && ack <= now + 100) {
      await this.st.delete('ackAt'); const n = (await this.cola()).length, doc = await this.st.get('doc');
      if (n) await this.tg.sendMessage(chatId, doc ? `Van ${n} ${n === 1 ? 'foto' : 'fotos'} para ${doc.tipo === 'top' ? 'la' : 'el'} ${TIPOS[doc.tipo].nombre}. ${doc.notas.length ? 'Escribe "listo" cuando termines.' : TIPOS[doc.tipo].guia}`
        : `Van ${n} ${n === 1 ? 'foto o archivo' : 'fotos o archivos'}. Mándame más o escribe "listo" para armar el PDF.`);
    }
    const avis = (await this.st.get('avis')) || {}; const toca = vista(await this.reg()).rem.filter(r => !r.done && r.at <= now + 500 && avis[r.id] !== r.at);
    for (const r of toca) {   // se marca después de enviar: si Telegram falla, Cloudflare reintenta y no se pierde el aviso
      const tarde = now - r.at > 10 * 60e3;
      await this.tg.sendMessage(chatId, `⏰ ${r.text}${tarde ? `\n(era para ${cuando(r.at)})` : ''}`, { botones: [[{ t: 'Hecho', d: 'rh:' + r.id }, { t: 'En 1 hora', d: 'rp:' + r.id }, { t: 'Mañana', d: 'rm:' + r.id }]] });
      const a = (await this.st.get('avis')) || {}; a[r.id] = r.at; await this.st.put('avis', a);
    }
    await this.despertador();
  }

  /* ---------- datos compartidos con la app ---------- */
  async reg() { return (await this.st.get('reg')) || regVacio(); }
  /* cambia recordatorios, perfil o memoria: fn recibe el estado y lo modifica (sin esperas de red adentro) */
  async editar(fn) {
    const reg = await this.reg(); const v = vista(reg), antes = aplanar(v); const r = fn(v);
    if (recibir(reg, cambios(antes, aplanar(v)))) await this.st.put('reg', reg); return r;
  }
  async cupo() { return (await this.st.get('cupo')) || vacio(); }
  async otros() { const m = (await this.reg()).map; return Object.keys(m).filter(k => k.startsWith('c:') && k !== 'c:bot' && m[k].v).map(k => m[k].v); }
  async guardarCupo(e) { await this.st.put('cupo', e); const reg = await this.reg(); recibir(reg, { 'c:bot': [e.uso, Date.now()] }); await this.st.put('reg', reg); }
  async pensar(msgs, o = {}) {
    const e = await this.cupo(), otros = await this.otros();
    try { return await pensar(this.env, e, msgs, { ...o, otros }); } finally { await this.guardarCupo(e); }
  }

  async app(req, ruta) {
    const J = (o, status = 200) => new Response(JSON.stringify(o), { status });
    if (!(await this.st.get('tok')) || req.headers.get('x-llave') !== await this.st.get('tok')) return J({ error: 'vinculo' }, 401);
    let b; try { b = await req.json(); } catch (e) { return J({ error: 'json' }, 400); }
    if (ruta === '/sync') {
      const reg = await this.reg(); const n = recibir(reg, b.ch); limpiar(reg);
      const avis = (await this.st.get('avis')) || {}; let toco = false;   // lo que ya venció antes de vincular no vuelve a sonar
      for (const k in b.ch || {}) if (k.startsWith('r:') && b.ch[k][0] && b.ch[k][0].at < Date.now() - 600e3) { avis[k.slice(2)] = b.ch[k][0].at; toco = true; }
      if (toco) await this.st.put('avis', avis);
      if (n) await this.st.put('reg', reg);
      for (const k in b.ch || {}) if (k.startsWith('b:') && b.ch[k][0] === null) await this.borrarDoc(k.slice(2));
      if (n) await this.despertador();
      const tengo = [...(await this.st.list({ prefix: 'bd:' })).entries()].map(([k, v]) => [k.slice(3), v.hash]);
      return J({ seq: reg.seq, ch: desde(reg, +b.seq || 0), docs: Object.fromEntries(tengo) });
    }
    if (ruta === '/biblio/put') {
      const { id, hash, i, n, data } = b; if (!/^[\w-]{1,40}$/.test(id || '') || !(n > 0 && n <= 30) || !(i >= 0 && i < n) || typeof data !== 'string') return J({ error: 'datos' }, 400);
      await this.st.put(`bp:${id}:${i}`, data); if (i === n - 1) { await this.st.put('bd:' + id, { n, hash }); this.libs = null; } return J({ ok: true });
    }
    if (ruta === '/biblio/get') { const d = await this.st.get('bd:' + b.id); if (!d) return J({ error: 'no está' }, 404); return J({ ...d, i: b.i, data: await this.st.get(`bp:${b.id}:${b.i}`) }); }
    return J({ error: 'ruta' }, 404);
  }
  async borrarDoc(id) { const d = await this.st.get('bd:' + id); if (d) for (let i = 0; i < d.n; i++) await this.st.delete(`bp:${id}:${i}`); await this.st.delete('bd:' + id); this.libs = null; }
  async biblioteca() {
    if (this.libs) return this.libs; const out = [];
    for (const d of vista(await this.reg()).lib) { const m = await this.st.get('bd:' + d.id); if (!m) continue; let t = ''; for (let i = 0; i < m.n; i++) t += (await this.st.get(`bp:${d.id}:${i}`)) || ''; try { out.push({ ...d, hash: m.hash, chunks: JSON.parse(t) }); } catch (e) { console.log('doc', d.id, e.message); } }
    return (this.libs = out);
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
    if (!(await this.st.get('chat'))) await this.st.put('chat', chatId);

    if (m.photo && m.photo.length) {
      const p = m.photo[m.photo.length - 1];
      if (PREGUNTA_FOTO.test(m.caption || '') && !pedidoPdf(m.caption) && !pedidoDoc(m.caption) && !(await this.st.get('doc'))) return this.mirar(chatId, p.file_id, m.caption);
      return this.agregar(chatId, { kind: 'jpg', id: p.file_id, mid: m.message_id || 0 }, m.caption);
    }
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
    const pide = caption && pedidoPdf(caption), docu = caption && !pide && pedidoDoc(caption); let doc = await this.st.get('doc');
    if (docu && !doc) { doc = { tipo: docu.tipo, notas: [], t: Date.now() }; if (docu.resto) doc.notas.push(docu.resto); await this.st.put('doc', doc); }
    else if (doc && caption && !pide) { item.ley = corta(caption, 160); doc.notas.push('(En una foto) ' + caption); await this.st.put('doc', doc); }
    q.push(item); q.sort((a, b) => (a.mid || 0) - (b.mid || 0)); await this.st.put('cola', q);
    if (pide) return doc ? this.documentar(chatId) : this.armar(chatId, pide.nombre);
    await this.st.put('ackAt', Date.now() + 2500); await this.despertador();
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
    const t = raw.trim(); const dc = pedidoDoc(t); if (dc) return this.empezarDoc(chatId, dc);
    if (t.startsWith('/')) return this.comando(chatId, t);
    const f = fold(t), pend = await this.st.get('remPend');
    if (pend || TRIGGER.test(f)) { if (await this.recordar(chatId, t, pend)) return; }
    if (/^(?:mis recordatorios|que tengo pendiente|que recordatorios tengo|muestrame (?:mis|los) recordatorios)\W*$/.test(f.replace(/^[¿?\s]+/, ''))) return this.verRecordatorios(chatId);
    const doc = await this.st.get('doc'), q = await this.cola(), pide = pedidoPdf(t);
    if (doc) {
      if (CANCEL.test(t)) { await this.st.delete('doc'); await this.st.put('cola', []); return this.tg.sendMessage(chatId, `Dejé ${doc.tipo === 'top' ? 'la' : 'el'} ${TIPOS[doc.tipo].nombre}. Borré las notas y las fotos.`); }
      if (pide) return this.documentar(chatId);
      doc.notas.push(t); await this.st.put('doc', doc);
      return this.tg.sendMessage(chatId, doc.notas.length === 1 ? 'Anotado. Sigue contándome, manda más fotos o escribe "listo".' : 'Anotado.');
    }
    if (q.length && CANCEL.test(t)) return this.cancelar(chatId);
    // con la cola vacía, "listo" o "ya" suelto es conversación normal; solo "arma el pdf…" explica qué falta
    if (pide && (q.length || /pdf|fotos/i.test(t))) return this.armar(chatId, pide.nombre);
    if (CORREGIR.test(t)) { const u = await this.st.get('ultimoDoc'); if (u && Date.now() - u.t < 6 * 3600e3) return this.documentar(chatId, { ...u, notas: [...u.notas, 'CORRECCIÓN: ' + t] }); }
    if (/^(?:colita[,\s]+)?(?:tomame|hazme|ponme|quiero)\s+(?:un\s+)?examen/.test(f)) return this.examen(chatId, t);
    return this.conversar(chatId, t);
  }

  /* ---------- recordatorios ---------- */
  async recordar(chatId, t, pend) {
    const now = ahoraLima(); let r = parseReminder(t, now);
    if (!r && pend) { const r2 = parseReminder('recuerdame ' + t, now); if (r2 && r2.when) r = { ...r2, text: pend }; }
    if (pend) await this.st.delete('remPend'); if (!r) return false;
    if (!r.text) { await this.tg.sendMessage(chatId, '¿Qué quieres que te recuerde y cuándo? Dímelo en una frase: "recuérdame mañana a las 8 revisar las eslingas".'); return true; }
    if (!r.when) { await this.st.put('remPend', r.text); await this.tg.sendMessage(chatId, `¿Cuándo te aviso de «${r.text}»?`, { botones: [[{ t: 'En 1 hora', d: 'rt:1h' }, { t: 'Hoy 6 p. m.', d: 'rt:18' }, { t: 'Mañana 8 a. m.', d: 'rt:m8' }]] }); return true; }
    await this.anotar(chatId, r.text, r.when.getTime() + LIMA, r.assumed && r.assumed.hora ? ' Como no dijiste la hora, la puse a las 8:00 a. m.' : ''); return true;
  }
  async anotar(chatId, text, at, extra = '') {
    const id = Date.now().toString(36) + azar().slice(0, 5);
    await this.editar(v => { v.rem.push({ id, text: corta(text, 200), at, done: false, made: Date.now() }); }); await this.despertador();
    return this.tg.sendMessage(chatId, `Anotado para ${cuando(at)}: «${corta(text, 200)}».${extra}`, { botones: [[{ t: 'Borrar', d: 'rb:' + id }]] });
  }
  async verRecordatorios(chatId) {
    const l = vista(await this.reg()).rem.filter(r => !r.done).sort((a, b) => a.at - b.at); if (!l.length) return this.tg.sendMessage(chatId, 'No tienes recordatorios pendientes. Escríbeme "recuérdame mañana a las 8…".');
    const m = l.slice(0, 12); return this.tg.sendMessage(chatId, `Tienes ${l.length} ${l.length === 1 ? 'pendiente' : 'pendientes'}:\n\n` + m.map((r, i) => `${i + 1}. ${r.text}\n    ${r.at < Date.now() ? 'Vencido: ' : ''}${cuando(r.at)}`).join('\n') + '\n\nToca el número para marcarlo como hecho.', { botones: [m.slice(0, 6), m.slice(6)].filter(x => x.length).map((f, k) => f.map((r, i) => ({ t: '✓ ' + (k * 6 + i + 1), d: 'rh:' + r.id }))) });
  }

  /* ---------- botones ---------- */
  async boton(cq) {
    const chatId = cq.message.chat.id; if (!(await this.permitido({ from: cq.from, chat: cq.message.chat }, ''))) return this.tg.answer(cq.id);
    const [k, ...r] = String(cq.data || '').split(':'), id = r.join(':'); const hoyA = (h, d = 0) => { const x = ahoraLima(); x.setHours(h, 0, 0, 0); x.setDate(x.getDate() + d); return x.getTime() + LIMA; };
    if (['rh', 'rp', 'rm', 'rb'].includes(k)) {
      const x = await this.editar(v => { const i = v.rem.findIndex(q => q.id === id); if (i < 0) return null; const q = v.rem[i]; if (k === 'rb') v.rem.splice(i, 1); else if (k === 'rh') q.done = true; else { q.done = false; q.at = k === 'rp' ? Date.now() + 3600e3 : hoyA(new Date(q.at - LIMA).getHours(), 1); } return { ...q }; });
      await this.despertador(); await this.tg.sinBotones(chatId, cq.message.message_id);
      return this.tg.answer(cq.id, !x ? 'Ese ya no está' : k === 'rh' ? `Hecho: ${corta(x.text, 60)}` : k === 'rb' ? 'Borrado' : `Te aviso ${cuando(x.at)}`);
    }
    await this.tg.answer(cq.id);
    if (k === 'rt') { const p = await this.st.get('remPend'); await this.tg.sinBotones(chatId, cq.message.message_id); if (!p) return; await this.st.delete('remPend'); let at = id === '1h' ? Date.now() + 3600e3 : id === 'm8' ? hoyA(8, 1) : hoyA(18); if (at < Date.now()) at += 864e5; return this.anotar(chatId, p, at); }
    if (k === 'f') { for (const l of await this.biblioteca()) { const c = l.chunks.find(x => x.id === id); if (c) return this.tg.sendMessage(chatId, `${etiqueta({ ...c, corto: l.corto })}\n\n${c.x}`); } return this.tg.sendMessage(chatId, 'Ese extracto ya no está en tu biblioteca.'); }
  }

  /* ---------- de campo a documento ---------- */
  async empezarDoc(chatId, { tipo, resto }) {
    const T = TIPOS[tipo], q = await this.cola(); await this.st.put('doc', { tipo, notas: resto ? [resto] : [], t: Date.now() });
    if (resto.length >= 40 || (resto.length >= 15 && q.length)) return this.documentar(chatId);
    return this.tg.sendMessage(chatId, `Vamos con ${tipo === 'top' ? 'la' : 'el'} ${T.nombre}. ${T.guia}${q.length ? ` Ya tengo ${q.length} ${q.length === 1 ? 'foto' : 'fotos'}.` : ''}\n\nEscribe "listo" cuando termines o "cancela" para dejarlo.`);
  }
  async documentar(chatId, previo) {
    const doc = previo || await this.st.get('doc'); if (!doc) return; const T = TIPOS[doc.tipo], notas = doc.notas.join('\n');
    if (!notas.trim()) return this.tg.sendMessage(chatId, `Me falta que me cuentes. ${T.guia}`);
    const q = previo ? previo.cola : await this.cola(); await this.st.delete('ackAt'); await this.despertador();
    await this.tg.uploading(chatId); const fotos = []; let pdfs = 0, malas = 0;
    for (const it of q) { if (it.kind === 'pdf') { pdfs++; continue; } try { fotos.push({ kind: it.kind, leyenda: it.ley || '', bytes: (await this.tg.getFile(it.id)).bytes }); } catch (e) { malas++; } }
    const v = vista(await this.reg()), hoy = ahoraLima().toLocaleDateString('es-PE', { day: 'numeric', month: 'long', year: 'numeric' });
    const pedido = `Fecha de hoy: ${hoy}.\nNotas de campo:\n${notas.slice(0, 9000)}`;
    // las fotos solo se miran en la TOP y solo con Groq: son evidencia del trabajo y no van a proveedores que entrenan con ellas
    const ver = T.fotos ? fotos.filter(f => f.bytes.length < 2.5e6).slice(0, 2) : []; let r = null, miro = false;
    if (ver.length) try { r = await this.pensar([{ role: 'system', content: T.prompt }, { role: 'user', content: [{ type: 'text', text: pedido }, ...ver.map(f => ({ type: 'image_url', image_url: { url: `data:image/${f.kind === 'png' ? 'png' : 'jpeg'};base64,${b64(f.bytes)}` } }))] }], { privado: true, fotos: true, json: true, max: T.max }); miro = true; } catch (e) { console.log('visión', e.message); }
    let j = r && leerJson(r.raw);
    if (!j || !T.ok(j)) { miro = false; for (let i = 0; i < 2 && (!j || !T.ok(j)); i++) { try { r = await this.pensar([{ role: 'system', content: T.prompt }, { role: 'user', content: pedido }], { privado: true, json: true, max: T.max }); j = leerJson(r.raw); } catch (e) { console.log('doc', e.message); if (e.cupo) break; } } }
    if (!j || !T.ok(j)) return this.tg.sendMessage(chatId, 'No pude redactarlo ahora (la IA no respondió bien o se acabó el cupo; mira /cupo). Tus notas y fotos siguen guardadas: escribe "listo" para intentar otra vez.');
    if (!miro) j.foto = '';
    const texto = T.texto(j), falta = faltan(j); const raras = T.cifras || doc.tipo === 'top' ? cifrasSinRespaldo(texto.replace(/OPCIÓN \d/g, ''), pedido) : [];
    const bytes = await armarWord(T, T.bloques(j), fotos, { fecha: hoy, autor: v.P.name || this.env.USER_NAME || '', faltan: falta });
    await this.tg.sendMessage(chatId, texto);
    const sello = ahoraLima().toISOString().slice(0, 16).replace('T', ' ').replace(':', '');
    await this.tg.sendDocument(chatId, bytes, `${T.archivo} ${sello}.docx`, `Borrador en Word${fotos.length ? ` con ${fotos.length} ${fotos.length === 1 ? 'foto' : 'fotos'}` : ''}. Revísalo antes de firmar o enviar.`, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    const av = []; if (raras.length) av.push(`Revisa estas cifras, no salen de tus notas: ${raras.slice(0, 8).join(', ')}.`); if (falta.length) av.push('Falta confirmar:\n' + falta.map(x => '- ' + x).join('\n'));
    if (fotos.length && T.fotos && !miro) av.push('Pegué las fotos, pero no pude mirarlas: redacté solo con tus notas.'); if (pdfs) av.push('Los PDF no se pegan en el Word, solo las fotos.'); if (malas) av.push(`No pude bajar ${malas} ${malas === 1 ? 'foto' : 'fotos'}.`);
    av.push('Para cambiar algo escribe, por ejemplo, "corrige: fue en el Muelle 3".'); await this.tg.sendMessage(chatId, av.join('\n\n'));
    await this.st.put('ultimoDoc', { tipo: doc.tipo, notas: doc.notas, cola: q, t: Date.now() }); if (!previo) { await this.st.delete('doc'); await this.st.put('cola', []); }
  }

  /* ---------- mirar una foto con una pregunta ---------- */
  async mirar(chatId, fileId, pregunta) {
    await this.tg.typing(chatId); const modo = (await this.st.get('modo')) || 'libre';
    try {
      const { bytes } = await this.tg.getFile(fileId);
      const r = await this.pensar([{ role: 'system', content: buildSystem(this.env, modo, vista(await this.reg()), 'Te mandan una foto. Responde lo que preguntan sobre ella. Si ves un riesgo de seguridad, dilo aunque no lo pregunten. No inventes lo que no se distingue: pide otra foto con una indicación concreta.') }, { role: 'user', content: [{ type: 'text', text: pregunta }, { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${b64(bytes)}` } }] }], { fotos: true, privado: modo === 'sst' });
      await this.historia('[Mandó una foto] ' + pregunta, r.text); return this.tg.sendMessage(chatId, r.text);
    } catch (e) { console.log('mirar', e.message); return this.tg.sendMessage(chatId, 'No pude mirar la foto ahora. Prueba en un minuto o cuéntame qué se ve.'); }
  }

  /* ---------- examen con cuestionarios de Telegram ---------- */
  async examen(chatId, arg = '') {
    const libs = await this.biblioteca(); if (!libs.length) return this.tg.sendMessage(chatId, SIN_BIBLIO);
    const n = Math.min(10, Math.max(1, +(/\b(\d{1,2})\b/.exec(arg) || [])[1] || 5)); const sel = buscar(libs, arg.replace(/\b\d{1,2}\b/, ''), { k: 1 }).nombra || [];
    const de = sel.length ? libs.filter(l => sel.includes(l.id)) : libs; const frags = elegirParaExamen(de, n, (await this.st.get('fallos')) || {});
    if (!frags.length) return this.tg.sendMessage(chatId, 'No encontré artículos con suficiente texto para preguntarte.');
    await this.tg.sendMessage(chatId, `Preparo ${frags.length} preguntas de ${sel.length ? de.map(l => l.corto).join(' y ') : 'tu biblioteca'}.`); await this.tg.typing(chatId);
    let ps = []; try { ps = leerExamen((await this.pensar([{ role: 'user', content: promptExamen(frags) }], { json: true, privado: true, max: 2200 })).raw, frags); } catch (e) { console.log('examen', e.message); }
    if (!ps.length) return this.tg.sendMessage(chatId, 'No pude armar el examen ahora. Prueba en un minuto o mira /cupo.');
    const ex = { t: Date.now(), total: ps.length, polls: {} };
    for (const p of ps) { const cita = etiqueta({ ...p.frag, x: '' }); const m = await this.tg.quiz(chatId, { ...p, explica: corta(`${cita}. ${p.porque}`, 200) }); ex.polls[m.poll.id] = { c: p.correcta, f: p.frag.id, cita }; }
    await this.st.put('examen', ex);
  }
  async respuestaExamen(a) {
    const ex = await this.st.get('examen'); const p = ex && ex.polls[a.poll_id]; if (!p || p.r != null || !(a.option_ids || []).length) return;
    p.r = a.option_ids[0] === p.c ? 1 : 0; await this.st.put('examen', ex);
    const fa = (await this.st.get('fallos')) || {}; if (p.r) { if (fa[p.f]) fa[p.f]--; if (!fa[p.f]) delete fa[p.f]; } else fa[p.f] = (fa[p.f] || 0) + 1; await this.st.put('fallos', fa);
    const l = Object.values(ex.polls); if (l.some(x => x.r == null)) return; const bien = l.filter(x => x.r).length, mal = l.filter(x => !x.r);
    await this.tg.sendMessage(a.user.id, `Acertaste ${bien} de ${l.length}.${mal.length ? ` Repasa:\n${mal.map(x => '- ' + x.cita).join('\n')}\n\nEsas te saldrán más seguido en el próximo /examen.` : ' Dominaste este bloque.'}`, mal.length ? { botones: [mal.slice(0, 5).map((x, i) => ({ t: 'Leer ' + (i + 1), d: 'f:' + x.f }))] } : {});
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
      case '/recordatorios': return this.verRecordatorios(chatId);
      case '/examen': return this.examen(chatId, arg);
      case '/biblioteca': { const l = await this.biblioteca(); return this.tg.sendMessage(chatId, l.length ? `Tu biblioteca:\n\n${l.map(d => `- ${d.corto}${d.nombre && fold(d.nombre).replace(/\.[a-z]+$/, '') !== fold(d.corto) ? ` (${corta(d.nombre, 50)})` : ''}: ${d.arts ? d.arts + ' artículos' : d.n + ' secciones'}${d.pag ? `, ${d.pag} ${d.pag === 1 ? "pág." : "págs."}` : ''}`).join('\n')}\n\nPregúntame algo, usa /buscar seguido de palabras o /examen.` : SIN_BIBLIO); }
      case '/buscar': {
        const l = await this.biblioteca(); if (!l.length) return this.tg.sendMessage(chatId, SIN_BIBLIO); if (!arg) return this.tg.sendMessage(chatId, 'Escribe qué buscas: /buscar plazo para reportar accidente mortal');
        const { hits } = buscar(l, arg, { k: 4 }); return this.tg.sendMessage(chatId, hits.length ? hits.map((h, i) => `${i + 1}. ${etiqueta(h)}\n${corta(h.x, 420)}`).join('\n\n') : 'No encontré eso en tu biblioteca.', hits.length ? { botones: [hits.map((h, i) => ({ t: 'Leer ' + (i + 1), d: 'f:' + h.id }))] } : {});
      }
      case '/cupo': {
        const e = await this.cupo(), r = resumen(e, ['groq', ...(this.env.GEMINI_API_KEY ? ['gemini'] : [])], await this.otros());
        return this.tg.sendMessage(chatId, `Cupo gratis de hoy (sumando la app, si está vinculada):\n\n${r.filas.map(f => `- ${f.nombre}: ${f.usados} de ${f.limite}${f.limiteTok && f.tokens ? `, ${Math.round(f.tokens / f.limiteTok * 100)} % de los tokens` : ''}${f.pausa ? ' (en pausa)' : ''}`).join('\n')}\n\nTe quedan unos ${r.libres} mensajes.`);
      }
      case '/vincular': {
        if (!/^https:/.test(this.base) && !this.env.TG_API) return this.tg.sendMessage(chatId, 'No pude leer mi propia dirección. Prueba otra vez.');
        const llave = (await this.st.get('tok')) || azar(); await this.st.put('tok', llave); const cod = hacerCodigo({ u: this.base, c: chatId, t: `${llave}.${await firmar(this.env.TELEGRAM_BOT_TOKEN, chatId + ':' + llave)}` });
        return this.tg.sendMessage(chatId, `Toca el código para copiarlo y pégalo en la app: Ajustes > Vincular con Telegram.\n\n${cod}\n\nSirve en todos tus aparatos. Quien lo tenga puede leer tu memoria y tus recordatorios: no lo compartas. /desvincular lo anula.`, { codigo: cod });
      }
      case '/desvincular': await this.st.delete('tok'); return this.tg.sendMessage(chatId, 'Anulé el código. Ningún aparato puede sincronizar hasta que uses /vincular otra vez.');
      case '/nuevo': await this.st.delete('hist'); return this.tg.sendMessage(chatId, 'Listo, empezamos de cero. ¿De qué hablamos?');
      case '/modo': {
        const k = modeKey(arg), actual = (await this.st.get('modo')) || 'libre';
        if (!k) return this.tg.sendMessage(chatId, `Modo actual: ${MODES[actual].label}.\nElige uno: /modo tutor, /modo sst, /modo inglés, /modo ciencia`);
        await this.st.put('modo', k); return this.tg.sendMessage(chatId, `Cambié al modo ${MODES[k].label}.`);
      }
      default: return this.tg.sendMessage(chatId, 'Ese comando no lo conozco. Escribe /ayuda para ver lo que sé hacer.');
    }
  }

  async cancelar(chatId) { const n = (await this.cola()).length; await this.st.put('cola', []); await this.st.delete('doc'); return this.tg.sendMessage(chatId, n ? `Borré las ${n} de la cola.` : 'No había nada en cola.'); }

  async historia(u, r) {
    const hist = (await this.st.get('hist')) || []; hist.push({ role: 'user', content: u.slice(0, 2000) }, { role: 'assistant', content: sinCitas(r).slice(0, 2000) }); await this.st.put('hist', hist.slice(-MAX_HIST));
  }

  async conversar(chatId, texto) {
    await this.tg.typing(chatId);
    const hist = ((await this.st.get('hist')) || []).slice(-12), modo = (await this.st.get('modo')) || 'libre', pide = pideBiblio(texto);
    let extra = '', hits = [];
    if (modo === 'sst' || pide || RX_NORMA.test(texto)) {
      const libs = await this.biblioteca();
      if (libs.length) {
        const ant = [...hist].reverse().find(h => h.role === 'user'); let b = buscar(libs, texto);
        if (ant && tokens(texto).length < 7 && !b.seguro) { const b2 = buscar(libs, ant.content.slice(0, 300) + ' ' + texto); if (b2.seguro) b = b2; }   // "¿y en cuántos días?" sigue el tema anterior
        if (b.hits.length && (b.seguro || pide || RX_NORMA.test(texto) || (modo === 'sst' && b.cob >= 0.34))) { hits = b.hits; extra = contexto(hits, { seguro: b.seguro, nombre: this.env.USER_NAME || 'JC' }); }
      } else if (pide) return this.tg.sendMessage(chatId, SIN_BIBLIO);
    }
    const msgs = [{ role: 'system', content: buildSystem(this.env, modo, vista(await this.reg()), extra) }, ...hist, { role: 'user', content: texto.slice(0, 4000) }];
    let r;
    try { r = await this.pensar(msgs, { privado: modo === 'sst' || !!hits.length, esfuerzo: hits.length ? 'medium' : 'low' }); }
    catch (e) { console.log('llm', e.message); return this.tg.sendMessage(chatId, e.cupo ? 'Se acabó el cupo gratis de IA por ahora. Los recordatorios, el PDF y /buscar en tu biblioteca siguen funcionando. Mira /cupo.' : 'No pude pensar la respuesta ahora (el proveedor de IA no respondió). Prueba en un minuto.'); }
    await this.editar(v => aplicarMemoria(r.raw, v.P, v.M[modo]));
    let out = r.text, op = {};
    if (hits.length) {
      const c = revisarCitas(r.text, hits); out = c.texto;
      if (c.usados.length) { out += '\n\nEn tu biblioteca:\n' + c.usados.map(i => `[${i + 1}] ${etiqueta(hits[i])}`).join('\n'); op.botones = [c.usados.slice(0, 5).map(i => ({ t: `Leer [${i + 1}]`, d: 'f:' + hits[i].id }))]; }
      if (c.raros.length) out += `\n\nOjo: mencioné ${c.raros.length === 1 ? 'el artículo' : 'los artículos'} ${c.raros.join(', ')} y no ${c.raros.length === 1 ? 'está' : 'están'} en los extractos. Verifícalo antes de usarlo.`;
    }
    await this.historia(texto, r.text);
    return this.tg.sendMessage(chatId, out, op);
  }

  async armar(chatId, nombre) {
    const q = await this.cola();
    if (!q.length) return this.tg.sendMessage(chatId, 'No tengo fotos en cola. Mándamelas y luego escribe "listo".');
    await this.st.delete('ackAt'); await this.despertador(); // el aviso pendiente ya no hace falta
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
