'use strict';
/* =========================================================
   Colita · tutora y asistente con voz (v3.0)
   PWA + APK Capacitor · vanilla JS · IndexedDB
   ========================================================= */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
/* los módulos llevan la versión en la dirección: así una página nueva nunca se mezcla con un módulo viejo guardado */
const VER = '?v=310';
const ic = (n, c = '') => `<svg class="i${c ? ' ' + c : ''}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const CAP = window.Capacitor;
const isNative = !!(CAP && CAP.isNativePlatform && CAP.isNativePlatform());
const plug = n => CAP ? (CAP.Plugins && CAP.Plugins[n]) || (CAP.registerPlugin && CAP.registerPlugin(n)) : null;
const NTTS = isNative ? plug('TextToSpeech') : null;
const NSTT = isNative ? plug('SpeechRecognition') : null;
const NFS = isNative ? plug('Filesystem') : null;
const NSHARE = isNative ? plug('Share') : null;
const NAPP = isNative ? plug('App') : null;

/* ---------- guardar y compartir archivos (en la APK no existen las descargas del navegador) ---------- */
function blobToB64(blob) {
  return new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = () => ko(r.error); r.readAsDataURL(blob); });
}
/* si preparar el archivo tardó más de lo que iPhone espera, el sistema pide un toque nuevo: se ofrece con el archivo ya listo */
function pedirToque(file, name) {
  return new Promise(ok => {
    hoja('Tu archivo está listo', `<div class="hint" style="margin-top:0">${esc(name)}</div><div class="btns"><button class="btn pri" id="tqG">Guardar o compartir</button></div>`);
    $('#tqG').onclick = async () => { buzz(); try { await navigator.share({ files: [file], title: name }); ok(true); } catch (e) { ok(false); } cerrarHoja($('#hojaX')); };
  });
}
async function saveBlob(blob, name, mode = 'save') {
  if (NFS) {
    try {
      const data = await blobToB64(blob);
      if (mode === 'save') {
        try {
          try { const pm = await NFS.checkPermissions(); if (pm && pm.publicStorage && pm.publicStorage !== 'granted') await NFS.requestPermissions(); } catch (e) { /* Android 11+ no lo pide */ }
          await NFS.writeFile({ path: 'Colita/' + name, data, directory: 'DOCUMENTS', recursive: true });
          toast('Guardado en Documentos/Colita/' + name, 4500); return true;
        } catch (e) { toast('No pude guardar en Documentos (' + String(e && e.message || e).slice(0, 60) + '). Elige dónde guardarlo.', 5000); }
      }
      const w = await NFS.writeFile({ path: name, data, directory: 'CACHE', recursive: true });
      await NSHARE.share({ title: name, files: [w.uri], dialogTitle: mode === 'save' ? 'Guardar ' + name : 'Compartir ' + name });
      return true;
    } catch (e) { if (!/cancel/i.test(String(e && e.message))) toast('No pude compartir: ' + (e.message || e), 4000); }
    return false;
  }
  const file = new File([blob], name, { type: blob.type });
  /* en iPhone, "Guardar" abre la hoja de compartir: ahí está "Guardar en Archivos" (las descargas de una PWA no son confiables) */
  if ((mode === 'share' || IS_IOS) && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return true; } catch (e) { if (e.name === 'AbortError') return false; if (IS_IOS && e.name === 'NotAllowedError') return pedirToque(file, name); }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Guardado en tus descargas: ' + name, 3500);
  return true;
}

/* ---------- IndexedDB (repositorio) ---------- */
const DB = {
  db: null,
  open() {
    return new Promise((ok, ko) => {
      const r = indexedDB.open('colita', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
        if (!d.objectStoreNames.contains('chats')) d.createObjectStore('chats', { keyPath: 'id' });
      };
      r.onsuccess = () => { this.db = r.result; ok(); };
      r.onerror = () => ko(r.error);
    });
  },
  tx(store, mode, fn) {
    return new Promise((ok, ko) => {
      const t = this.db.transaction(store, mode); const s = t.objectStore(store);
      const req = fn(s); t.oncomplete = () => ok(req && req.result); t.onerror = () => ko(t.error);
    });
  },
  get: (k) => DB.tx('kv', 'readonly', s => s.get(k)),
  set: (k, v) => DB.tx('kv', 'readwrite', s => s.put(v, k)),
  chat: (id) => DB.tx('chats', 'readonly', s => s.get(id)),
  saveChat: (c) => DB.tx('chats', 'readwrite', s => s.put(c)),
  delChat: (id) => DB.tx('chats', 'readwrite', s => s.delete(id)),
  chats: () => DB.tx('chats', 'readonly', s => s.getAll()),
  clearChats: () => DB.tx('chats', 'readwrite', s => s.clear()),
  del: (k) => DB.tx('kv', 'readwrite', s => s.delete(k)),
  claves: async (pre) => (await DB.tx('kv', 'readonly', s => s.getAllKeys())).filter(k => typeof k === 'string' && k.startsWith(pre))
};

/* ---------- Configuración ---------- */
const PROVIDERS = {
  groq:     { label: 'Groq (gratis)', kind: 'openai', url: 'https://api.groq.com/openai/v1/chat/completions',
              models: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b'], keyHint: 'console.groq.com/keys', free: true },
  gemini:   { label: 'Google Gemini (gratis)', kind: 'openai', url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
              models: ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-pro-preview'], keyHint: 'aistudio.google.com/apikey', free: true },
  openai:   { label: 'OpenAI (API key)', kind: 'openai', url: 'https://api.openai.com/v1/chat/completions',
              models: ['gpt-5.5', 'gpt-5-mini', 'gpt-4.1-mini'], keyHint: 'platform.openai.com/api-keys' },
  mistral:  { label: 'Mistral (capa gratis)', kind: 'openai', url: 'https://api.mistral.ai/v1/chat/completions',
              models: ['mistral-small-latest', 'mistral-medium-latest', 'mistral-large-latest', 'ministral-8b-latest'], keyHint: 'console.mistral.ai/api-keys', free: true },
  anthropic:{ label: 'Anthropic Claude', kind: 'anthropic', url: 'https://api.anthropic.com/v1/messages',
              models: ['claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-5-5'], keyHint: 'console.anthropic.com' }
};

const MODES = {
  libre:   { label: 'Tutor libre', short: 'Tutor', status: 'Pregúntame lo que quieras', desc: 'Cualquier tema, paso a paso', escena: 'ribera', ropa: 'collar', acc: 'ambar',
    rules: 'Modo TUTOR LIBRE: te pregunta de cualquier tema. Descubre qué quiere lograr y enséñale paso a paso. Si la pregunta es muy amplia, ofrece dos o tres caminos para empezar y deja que elija.' },
  sst:     { label: 'SST / HSEQ', short: 'SST', status: 'Hablemos de seguridad', desc: 'AST, TOP, charlas, normas e incidentes', escena: 'muelle', ropa: 'casco', acc: 'naranja',
    rules: 'Modo SEGURIDAD Y SALUD EN EL TRABAJO (Perú): enseñas con base en la Ley 29783, su reglamento D.S. 005-2012-TR, el reglamento del sector (D.S. 043-2007-EM en hidrocarburos, como Lote 88; D.S. 024-2016-EM en minería) y buenas prácticas: jerarquía de controles, IPERC, ATS, permisos de trabajo, izajes, trabajos en altura, espacios confinados, investigación de incidentes y observaciones preventivas.\n- Cita un número de artículo solo si estás segura. Si no lo estás, nombra la norma y pídele verificar el artículo exacto.\n- Recuérdale validar con el procedimiento vigente de su empresa o del cliente antes de aplicarlo en campo.\n- Nunca apruebes ni minimices una tarea de riesgo. Si algo suena peligroso, dilo claro y propone el control que corresponde.' },
  ingles:  { label: 'Inglés', short: 'Inglés', status: "Let's talk!", desc: 'Conversa y te corrijo con cariño', escena: 'calle', ropa: 'bombin', acc: 'azul',
    rules: 'Modo INGLÉS CONVERSADO: eres su compañera de práctica. Conversa mayormente en inglés, ajustado a su nivel (si no lo conoces, empieza en A2 y ajusta). Cuando cometa un error, primero responde a lo que quiso decir y luego da la forma correcta en una frase corta que empiece con "Better:". Si se traba o lo pide, explica en español breve. Propón situaciones reales: trabajo, viajes, reuniones, charlas de seguridad. En la etiqueta de memoria, "nivel" usa la escala MCER (A1 a C2).' },
  ciencia: { label: 'Ciencia y tecnología', short: 'Ciencia', status: '¿Qué misterio resolvemos?', desc: 'Física, electrónica, astronomía y más', escena: 'luna', ropa: 'astro', acc: 'turquesa',
    rules: 'Modo CIENCIA Y TECNOLOGÍA: explicas física, química, biología, astronomía, electrónica y computación como una buena profesora: de lo concreto a lo abstracto, con experimentos mentales y ejemplos de aparatos reales (televisores, laptops, equipos de audio, celulares). Si hay una fórmula, dila también en palabras.' }
};

const LIVE_MODELS = ['gemini-3.8-live', 'gemini-3.8-live-extended-thinking', 'gemini-2.5-flash-native-audio-latest', 'gemini-3.1-flash-live-preview'];
const LIVE_VOICES = [['Leda', 'juvenil'], ['Sulafat', 'cálida'], ['Aoede', 'ligera'], ['Zephyr', 'brillante'], ['Laomedeia', 'alegre'], ['Autonoe', 'luminosa'], ['Achernar', 'suave'], ['Kore', 'firme']];
const DEFAULTS = {
  provider: 'groq', fallback: true, fbProv: 'gemini',
  keys: { groq: '', openai: '', mistral: '', gemini: '', anthropic: '' },
  model: { groq: 'openai/gpt-oss-120b', openai: 'gpt-5.5', mistral: 'mistral-small-latest', gemini: 'gemini-3.8-flash', anthropic: 'claude-sonnet-5-5' },
  custom: {},
  live: { model: LIVE_MODELS[0], custom: '', voice: 'Leda', mute: false },
  autoSpeak: true, voice: '', voiceEn: '', rate: 1.0, pitch: 1.18, lang: 'es-PE',
  haptics: true, talk: 'ptt', mode: 'libre', theme: 'negro', fontSize: 'normal',
  think: 'auto', web: true, route: true, priv: true,     // cerebro adaptativo (v2.0)
  autoSave: false,                           // guardar cada PDF convertido en el teléfono (v2.4)
  instr: '', modos: [], dict: 'sistema', vocab: '', sinPanel: false   // v3.0
};
const MODOS_BASE = Object.keys(MODES);
/* modos creados por la persona: viven en los ajustes y se suman a los cuatro de siempre */
function cargarModos() {
  for (const k of Object.keys(MODES)) if (!MODOS_BASE.includes(k)) delete MODES[k];
  for (const m of S.modos || []) MODES[m.id] = { label: m.nombre, short: m.nombre, status: 'Cuéntame', desc: m.desc || 'Tu modo', escena: m.escena || 'ribera', ropa: m.ropa || 'collar', acc: m.acc || 'violeta', priv: !!m.priv, propio: true, inicio: m.inicio || [], rules: `Modo ${String(m.nombre).toUpperCase()} (lo creó la persona con la que hablas): ${m.reglas}` };
  for (const k of Object.keys(MODES)) if (!M[k]) M[k] = emptyMem();
  if (!MODES[S.mode]) S.mode = 'libre';
}
const emptyMem = () => ({ nivel: '', tema: '', logros: [], dificultades: [], objetivos: [], pendientes: [] });

let S = structuredClone(DEFAULTS);           // ajustes
let P = { name: '', about: '', facts: [] };  // perfil (facts: datos estables que Colita aprendió de ti)
let M = { libre: emptyMem(), sst: emptyMem(), ingles: emptyMem(), ciencia: emptyMem() }; // memoria
let chat = null;                             // conversación activa

const saveS = () => DB.set('settings', S);
const saveP = () => { ENL.pronto(); return DB.set('profile', P); };
const saveM = () => { ENL.pronto(); return DB.set('memory', M); };

/* ---------- utilidades ---------- */
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const esc = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
function buzz(ms = 8) { if (S.haptics && navigator.vibrate) try { navigator.vibrate(ms); } catch (e) {} }
let toastT;
function toast(t, ms = 2600) { const el = $('#toast'); el.textContent = t; el.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), ms); }

/* =========================================================
   Conexión (v2.4): detecta cuando no hay internet, avisa y deja los mensajes en cola
   ========================================================= */
const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const Net = {
  bad: false, tm: 0, ticks: 0, noted: false, flushing: false,
  get up() { return navigator.onLine !== false && !this.bad; },
  /* ¿llega algo a internet? (navigator.onLine miente con wifi sin salida) */
  async probe() {
    if (navigator.onLine === false) return false;
    const c = new AbortController(); const t = setTimeout(() => c.abort(), 4500);
    try { await fetch('https://www.gstatic.com/generate_204?_=' + Date.now(), { mode: 'no-cors', cache: 'no-store', signal: c.signal }); return true; }
    catch (e) { return false; } finally { clearTimeout(t); }
  },
  async check() { const ok = await this.probe(); this.set(ok); return ok; },
  set(up) {
    const was = this.up; this.bad = !up; this.render();
    if (this.up && !was) { this.noted = false; toast('Volvió el internet', 2200); flushQueue(); }
    if (!this.up) this.loop(); else clearTimeout(this.tm);
  },
  /* mientras no haya internet, pregunta cada 6 s; si hay mensajes en cola, cada tanto lo intenta de verdad */
  loop() {
    clearTimeout(this.tm);
    this.tm = setTimeout(async () => {
      if (this.up) return;
      if (await this.probe()) return this.set(true);
      if (queuedCount() && navigator.onLine !== false && ++this.ticks % 3 === 0) { this.bad = false; flushQueue(); }
      this.loop();
    }, 6000);
  },
  render() {
    const off = !this.up, bar = $('#netBar'); if (!bar) return;
    document.body.classList.toggle('offline', off);
    const q = queuedCount();
    bar.hidden = !off;
    if (off) bar.innerHTML = `<b>Sin internet</b><i style="font-style:normal;flex:1;min-width:0">PDF, escáner y cámara siguen funcionando</i>${q ? `<span>${q} en cola</span>` : ''}`;
  },
  init() {
    window.addEventListener('offline', () => this.set(false));
    window.addEventListener('online', () => this.check());
    document.addEventListener('visibilitychange', () => { if (!document.hidden && !this.up) this.check(); });
    if (navigator.onLine === false) this.set(false); else this.render();
  },
  /* ¿las herramientas ya quedaron guardadas para usarlas sin internet? */
  async readiness() {
    if (isNative) return { ok: true, txt: 'Esta app ya trae todas las herramientas dentro: funcionan sin internet.' };
    try {
      if (!('caches' in window)) return { ok: false, txt: 'Este navegador no guarda la app para usarla sin internet.' };
      const need = ['./vendor/pdf-lib.min.js', './vendor/pdfjs/pdf.min.mjs', './vendor/pdfjs/pdf.worker.min.mjs', './vendor/pdfjs/pdf.worker.shim.mjs', './vendor/pdfjs/shim.mjs', './vendor/xlsx.full.min.js', './vendor/heic2any.min.js', './pdf-tools.js' + VER, './documentos.js' + VER, './scan.js'];
      const miss = []; for (const u of need) if (!(await caches.match(u))) miss.push(u);
      return miss.length ? { ok: false, txt: 'Todavía se están guardando las herramientas para usarlas sin internet. Deja Colita abierta con señal unos segundos.' }
        : { ok: true, txt: 'Listo para usar sin internet: las herramientas de PDF, el escáner y la cámara ya están guardados en este teléfono.' };
    } catch (e) { return { ok: false, txt: '' }; }
  }
};
const queuedCount = () => (typeof chat !== 'undefined' && chat && chat.messages ? chat.messages.filter(m => m.queued).length : 0);

/* texto enriquecido: formato.js se carga al inicio; mientras tanto (o si faltara) queda esta versión corta */
let FM = null;
const fmListo = import('./formato.js' + VER).then(m => { FM = m; }).catch(() => {});
const md = (src, vivo) => FM ? FM.html(src || '', { vivo }) : mdCorto(src || '');
const textoSimple = src => FM ? FM.texto(src || '') : plainMd(src);
/* fórmulas: KaTeX pesa 270 KB, se baja solo cuando aparece la primera */
let katexP = null;
async function formulas(el) {
  if (!el.querySelector('.tex')) return;
  try {
    if (!katexP) katexP = (async () => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'vendor/katex/katex.min.css'; document.head.append(l); await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'vendor/katex/katex.min.js'; s.onload = ok; s.onerror = no; document.head.append(s); }); FM.ponerKatex(window.katex); })();
    await katexP;
    el.querySelectorAll('.tex').forEach(t => { const s = document.createElement('span'); try { window.katex.render(t.textContent, s, { displayMode: t.dataset.d === '1', throwOnError: false, output: 'html' }); t.replaceWith(...s.childNodes); } catch (e) {} });
  } catch (e) { katexP = null; }
}
function mdCorto(src) {
  const lines = esc(src.trim()).split('\n'); let html = '', list = null;
  const inline = s => s.replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>');
  const close = () => { if (list) { html += `</${list}>`; list = null; } };
  for (const raw of lines) {
    const l = raw.trim();
    let m;
    if ((m = l.match(/^[-•*]\s+(.*)/))) { if (list !== 'ul') { close(); html += '<ul>'; list = 'ul'; } html += `<li>${inline(m[1])}</li>`; }
    else if ((m = l.match(/^\d+[.)]\s+(.*)/))) { if (list !== 'ol') { close(); html += '<ol>'; list = 'ol'; } html += `<li>${inline(m[1])}</li>`; }
    else if (!l) close();
    else { close(); html += `<p>${inline(l.replace(/^#+\s*/, ''))}</p>`; }
  }
  close(); return html;
}

/* ---------- mascota ---------- */
const mascot = $('#mascot');
let idleT;
function wake() {
  if (mascot.classList.contains('sleep')) { mascot.classList.remove('sleep'); if (!document.body.classList.contains('busy')) estado(MODES[S.mode].status); }
  clearTimeout(idleT);
  idleT = setTimeout(() => {
    if (thinking || Speaker.busy || Rec.on || Live.on || handsFree) return wake();
    mascot.classList.add('sleep'); estado('Zzz… tócame para despertarme');
  }, 90000);
}
['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, wake, { passive: true }));
function face(state, status) {
  if (state && state !== 'idle') wake();
  mascot.classList.remove('speaking', 'listening', 'thinking');
  if (state && state !== 'idle') mascot.classList.add(state);
  document.body.classList.toggle('busy', state === 'thinking' || state === 'speaking');
  document.body.classList.toggle('activa', !!state && state !== 'idle');   // se asoma más y cuenta lo que está haciendo
  if (status !== undefined) estado(status);
  if (VZ) VZ.cara(state || 'idle');
}
/* lo que Colita está haciendo: al lado de ella en el chat y en la pantalla de voz */
function estado(t) { $('#status').textContent = t; $('#vEst').textContent = t; }
/* lo que se va escuchando o diciendo */
function oyendo(t) { $('#interim').textContent = t; if (VZ && t) VZ.texto(t); }
let VZ = null;                               // pantalla de voz (se arma más abajo)
/* emociones: alegre, salto, asombro, triste, caida */
const EMO_MS = { alegre: 2400, salto: 1700, asombro: 2600, triste: 4200, caida: 2950 };
let emoT;
function emote(e) {
  if (!EMO_MS[e]) return;
  wake();
  mascot.classList.remove(...Object.keys(EMO_MS).map(k => 'emo-' + k));
  void mascot.getBoundingClientRect(); // reinicia la animación si se repite la misma emoción
  mascot.classList.add('emo-' + e);
  clearTimeout(emoT); emoT = setTimeout(() => mascot.classList.remove('emo-' + e), EMO_MS[e]);
  if (e === 'salto' || e === 'caida') buzz(e === 'caida' ? [30, 60, 30] : 15);
}
function happy() { emote('salto'); }
const EMO_ALIAS = { alegre: 'alegre', feliz: 'alegre', sonrisa: 'alegre', salto: 'salto', celebra: 'salto', asombro: 'asombro', sorpresa: 'asombro', triste: 'triste', caida: 'caida', neutral: 'neutral' };
function emoOf(raw) {
  const m = raw.match(/<emo>\s*([\p{L}]+)\s*<\/emo>/iu);
  if (!m) return null;
  return EMO_ALIAS[m[1].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')] || 'neutral';
}
// respaldo cuando el modelo no marca la emoción (o en modo En vivo)
function guessEmo(t) {
  t = (t || '').toLowerCase();
  if (/(lo lograste|felicidades|felicitaciones|bravo|lo hiciste|well done|you did it)/.test(t)) return 'salto';
  if (/(^|[^a-z])(ups|uy|oops)([^a-z]|$)|me equivoqué|me confundí|perdón, me|se me (fue|pasó)/.test(t)) return 'caida';
  if (/(wow|guau|increíble|sorprendente|asombroso|impresionante|¿sabías que|no lo vas a creer|amazing|incredible)/.test(t)) return 'asombro';
  if (/(lo siento|lo lamento|lamento (que|mucho)|qué pena|que pena|qué difícil|no te desanimes|i'm sorry)/.test(t)) return 'triste';
  if (/(¡eso es|excelente|perfecto|muy bien|correct[oa]|¡exacto|genial|great|exactly|that's right)/.test(t)) return 'alegre';
  return null;
}

/* =========================================================
   VOZ: salida (TTS)
   ========================================================= */
const Voice = {
  list: [], native: [],
  async load() {
    if (NTTS) {
      try { const r = await NTTS.getSupportedVoices(); this.native = r.voices || []; } catch (e) { this.native = []; }
      this.list = this.native.map((v, i) => ({ name: v.name, lang: v.lang, idx: i }));
    } else if ('speechSynthesis' in window) {
      const get = () => speechSynthesis.getVoices().map(v => ({ name: v.name, lang: v.lang, v }));
      this.list = get();
      if (!this.list.length) await new Promise(r => { speechSynthesis.onvoiceschanged = () => r(); setTimeout(r, 1500); });
      this.list = get();
    }
  },
  pick(lang) {
    const want = lang === 'en' ? S.voiceEn : S.voice;
    const pool = this.list.filter(v => v.lang && v.lang.toLowerCase().startsWith(lang));
    const named = pool.find(v => v.name === want);
    if (named) return named;
    const pref = lang === 'en' ? ['en-us', 'en-gb'] : ['es-us', 'es-mx', 'es-419', 'es-pe', 'es-co', 'es-es'];
    const fem = /(female|mujer|paulina|m[oó]nica|sabina|helena|laura|elvira|dalia|paloma|camila|lupe|samantha|zira|jenny|aria|ava|susan)/i;
    for (const p of pref) {
      const c = pool.filter(v => v.lang.toLowerCase().replace('_', '-').startsWith(p));
      const g = c.find(v => /google/i.test(v.name)) || c.find(v => fem.test(v.name)) || c[0];
      if (g) return g;
    }
    return pool[0] || null;
  },
  unlock() { if (!NTTS && 'speechSynthesis' in window && !this._u) { this._u = 1; const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } }
};

function langOf(t) {
  if (S.mode !== 'ingles') return 'es';
  if (/[ñáéíóú¿¡]/i.test(t)) return 'es';
  const w = t.toLowerCase().match(/[a-z']+/g) || [];
  const en = w.filter(x => /^(the|you|is|are|i|it|to|and|what|do|does|did|my|your|in|of|for|can|have|this|that|better|good|great|let's|how|we|be|was|were|a|an)$/.test(x)).length;
  const es = w.filter(x => /^(el|la|los|las|de|que|es|y|en|un|una|por|para|con|tu|te|lo|se|del|muy|pero|como|esto|eso)$/.test(x)).length;
  return en >= es ? 'en' : 'es';
}

/* las fórmulas se dicen con palabras: «V igual a I por R» */
const TEXV = { cdot: 'por', times: 'por', div: 'entre', pm: 'más menos', approx: 'aproximadamente', leq: 'menor o igual que', le: 'menor o igual que', geq: 'mayor o igual que', ge: 'mayor o igual que', neq: 'distinto de', ne: 'distinto de', infty: 'infinito', Omega: 'ohm', omega: 'omega', Delta: 'delta', delta: 'delta', pi: 'pi', mu: 'mu', theta: 'zeta', alpha: 'alfa', beta: 'beta', gamma: 'gama', rho: 'ro', eta: 'eta', lambda: 'lambda', sigma: 'sigma', phi: 'fi', sum: 'la suma de', int: 'la integral de', to: 'tiende a', sin: 'seno de', cos: 'coseno de', tan: 'tangente de', log: 'logaritmo de', ln: 'logaritmo natural de' };
function texHablado(t) {
  for (let i = 0; i < 4; i++) t = t.replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, ' $1 entre $2 ').replace(/\\sqrt\s*\{([^{}]*)\}/g, ' raíz de $1 ').replace(/\\(?:text|mathrm|mathbf|operatorname)\s*\{([^{}]*)\}/g, ' $1 ');
  return t.replace(/\^\{?2\}?(?!\d)/g, ' al cuadrado ').replace(/\^\{?3\}?(?!\d)/g, ' al cubo ').replace(/\^\{([^{}]*)\}|\^(\S)/g, ' a la $1$2 ').replace(/_\{([^{}]*)\}|_(\S)/g, ' $1$2 ').replace(/\\([A-Za-z]+)/g, (x, k) => ` ${TEXV[k] || ''} `).replace(/[{}\\]/g, ' ').replace(/=/g, ' igual a ').replace(/\+/g, ' más ').replace(/\s-\s/g, ' menos ').replace(/\//g, ' entre ').replace(/\s+/g, ' ').trim();
}
function speechText(t) {
  return t.replace(/\$\$([\s\S]+?)\$\$|\$(?=\S)([^$\n]*?\S)\$(?!\d)/g, (x, a, b) => ` ${texHablado(a || b)} `).replace(/<accion>[\s\S]*?(<\/accion>|$)/gi, '').replace(/<siguiente[\s\S]*$/i, '').replace(/<memoria[\s\S]*$/i, '')
    .replace(/\s?\[\d{1,2}\]/g, '').replace(/https?:\/\/\S+/g, 'el enlace')
    .replace(/[*_`#>|~]/g, '')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/\bD\.\s?S\./g, 'decreto supremo').replace(/\bArt\.\s?/g, 'artículo ').replace(/N[°º]\s?/g, 'número ')
    .replace(/\s+/g, ' ').trim();
}

const Speaker = {
  q: [], busy: false, gen: 0, onIdle: null, leido: '',
  push(t) { t = speechText(t); if (!t || !/[\p{L}\p{N}]/u.test(t)) return; if (!this.busy) this.leido = ''; this.q.push(t); if (!this.busy) this.next(); },
  async next() {
    const g = this.gen;
    const t = this.q.shift();
    if (t === undefined) { this.busy = false; if (this.onIdle) this.onIdle(); return; }
    this.busy = true; face('speaking', 'Colita está hablando…');
    if (VZ && VZ.abierta) { this.leido = (this.leido + ' ' + t).trim(); VZ.texto(this.leido.slice(-240)); }   // subtítulos de lo que va diciendo
    try { await this.say(t); } catch (e) { /* sigue */ }
    if (g === this.gen) this.next();
  },
  say(t) {
    const lang = langOf(t);
    const v = Voice.pick(lang);
    const rate = +S.rate, pitch = +S.pitch;
    if (NTTS) {
      const o = { text: t, lang: v ? v.lang : (lang === 'en' ? 'en-US' : 'es-US'), rate, pitch, volume: 1, category: 'playback' };
      if (v && v.idx !== undefined) o.voice = v.idx;
      return NTTS.speak(o);
    }
    if (!('speechSynthesis' in window)) return Promise.resolve();
    return new Promise(res => {
      const u = new SpeechSynthesisUtterance(t);
      if (v && v.v) u.voice = v.v;
      u.lang = v ? v.lang : (lang === 'en' ? 'en-US' : 'es-US');
      u.rate = rate; u.pitch = pitch;
      const done = () => { clearTimeout(guard); res(); };
      const guard = setTimeout(done, Math.max(5000, t.length * 140 / rate));
      u.onend = done; u.onerror = done;
      speechSynthesis.speak(u);
    });
  },
  stop() {
    this.gen++; this.q = []; this.busy = false;
    try { NTTS ? NTTS.stop() : speechSynthesis.cancel(); } catch (e) {}
  }
};

/* =========================================================
   VOZ: entrada (dictado)
   ========================================================= */
const Rec = {
  on: false, text: '', handles: [], sid: 0,
  nativo() { return !!(NSTT || window.SpeechRecognition || window.webkitSpeechRecognition); },
  conGroq() { return !!(S.keys.groq && window.MediaRecorder && navigator.mediaDevices && navigator.mediaDevices.getUserMedia); },
  supported() { return this.nativo() || this.conGroq(); },
  /* preciso: graba y lo pasa Whisper; también es el plan B donde el navegador no trae dictado */
  preciso() { return this.conGroq() && ((S.dict === 'preciso' && Net.up) || !this.nativo()); },
  async startPreciso() {
    const sid = this.sid, vivo = () => this.on && sid === this.sid; this.parado = false;
    try {
      const Mi = await mod('minutas'); if (!vivo()) return;
      const c = this.cap = await Mi.captar({ silencio: () => (VZ && VZ.abierta ? S.talk === 'ptt' : Dic.pulsa) ? 0 : 1600, nivel: (x, s) => VZ && VZ.medir(x, s) }); if (!vivo() || this.parado) c.parar();
      const r = await c.listo; this.cap = null; if (VZ) VZ.sueltaMedidor(); if (!vivo()) return; if (!this.onEnd || !r.hablo || r.dur < .4) return this.finish();
      face('thinking', 'Pasando a texto…'); document.body.classList.remove('busy'); this.text = (await Mi.transcribir(r.blob)).texto; if (vivo()) this.finish();
    } catch (e) { this.cap = null; if (!vivo()) return; const Mi = await mod('minutas').catch(() => null); toast(/NotAllowed|denied/i.test(e.name + e.message) ? 'Permite el micrófono para hablar con Colita' : Mi ? Mi.explica(e) : e.message, 5000); this.text = ''; this.finish(); }
  },
  async start(onEnd) {
    if (this.on) return;
    this.text = ''; this.onEnd = onEnd; this.on = true; this.sid++; this.parado = false;
    micro('rec', true); face('listening', 'Te escucho…'); oyendo('');
    if (this.preciso()) return this.startPreciso();
    if (NSTT) return this.startNative();
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const r = this.r = new SR();
    r.lang = S.lang; r.interimResults = true; r.maxAlternatives = 1;
    r.continuous = VZ && VZ.abierta ? S.talk === 'ptt' : Dic.pulsa;   // manteniendo el botón no se corta al hacer una pausa
    let fin = '';
    r.onresult = e => {
      let inter = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const x = e.results[i];
        if (x.isFinal) fin += x[0].transcript + ' '; else inter += x[0].transcript;
      }
      this.text = (fin + inter).trim(); oyendo(this.text);
    };
    r.onerror = e => { if (e.error === 'service-not-allowed' && this.conGroq()) { S.dict = 'preciso'; saveS(); toast('Este navegador no deja dictar. Desde ahora uso el dictado preciso con Groq: prueba otra vez.', 5000); } else if (e.error === 'not-allowed' || e.error === 'service-not-allowed') toast('Permite el micrófono para hablar con Colita'); else if (e.error === 'network') { Net.set(false); toast('Sin internet: el dictado por voz lo necesita. Escribe tu mensaje y queda en cola.', 4500); } };
    r.onend = () => this.finish();
    try { r.start(); } catch (e) { this.finish(); }
  },
  async startNative() {
    try {
      let p = await NSTT.checkPermissions();
      if (p.speechRecognition !== 'granted') p = await NSTT.requestPermissions();
      if (p.speechRecognition !== 'granted') { toast('Permite el micrófono para hablar con Colita'); return this.finish(); }
      this.handles.forEach(h => h.remove && h.remove()); this.handles = [];
      this.handles.push(await NSTT.addListener('partialResults', d => {
        if (d.matches && d.matches[0]) { this.text = d.matches[0]; oyendo(this.text); }
      }));
      this.handles.push(await NSTT.addListener('listeningState', d => { if (d.status === 'stopped') this.finish(); }));
      await NSTT.start({ language: S.lang, maxResults: 1, partialResults: true, popup: false });
    } catch (e) { this.finish(); }
  },
  stop() {
    if (!this.on) return;
    if (this.preciso() || this.cap) { this.parado = true; if (this.cap) this.cap.parar(); if (!this.onEnd) this.finish(); return; }
    try { NSTT ? NSTT.stop() : this.r && this.r.stop(); } catch (e) {}
    const sid = this.sid;
    if (NSTT) setTimeout(() => { if (sid === this.sid) this.finish(); }, 700); // por si el evento 'stopped' no llega
  },
  abort() { this.onEnd = null; this.stop(); },
  finish() {
    if (!this.on) return;
    this.on = false; micro('rec', false);
    const t = this.text.trim(); const cb = this.onEnd; this.onEnd = null;
    if (!cb) { face('idle', MODES[S.mode].status); return; }
    cb(t);
  }
};

/* =========================================================
   IA: proveedores con streaming
   ========================================================= */
/* vínculo con Telegram: se carga después; mientras tanto no hace nada */
let ENL = { pronto() {}, on: false };
let NUBE = { on: false, sucio() {}, deOtro: () => '' };   // tus demás equipos (nube.js); se carga solo si emparejaste
const enTodos = () => NUBE.on ? ' Se borra en todos tus equipos.' : '';
/* cupo de cada modelo gratis: se reparte entre los que quedan (v2.8) */
let CU = null, cuE = null, cuOtros = [], otE = [], otN = [];
const juntaCupo = () => { cuOtros = ENL.on ? otE : otN; };   // lo que gastaron tus otros equipos: el vínculo de Telegram ya los incluye a todos
const cupoListo = (async () => { CU = await import('./cupo.js'); cuE = CU.vacio(); })();
const cupoSave = () => { DB.set('cupo', cuE); ENL.pronto(8000); };
const esPriv = () => S.priv !== false && (S.mode === 'sst' || !!(MODES[S.mode] || {}).priv);
const ENTRENAN = ['gemini', 'mistral'];
const vetado = (p, priv = esPriv()) => priv && ENTRENAN.includes(p);
function curModel(prov) { return (S.custom[prov] || '').trim() || S.model[prov] || PROVIDERS[prov].models[0]; }
function providerReady(prov) { return !!(PROVIDERS[prov] && S.keys[prov]); }

async function readSSE(res, onJSON) {
  const rd = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
  for (;;) {
    const { done, value } = await rd.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      const d = line.slice(5).trim();
      if (d === '[DONE]') return;
      try { onJSON(JSON.parse(d)); } catch (e) {}
    }
  }
}

async function httpError(res) {
  let t = ''; try { t = await res.text(); } catch (e) {}
  let m = t; try { const j = JSON.parse(t); m = (j.error && (j.error.message || j.error)) || j.message || t; } catch (e) {}
  const err = new Error(`${res.status}: ${String(m).slice(0, 220)}`); err.status = res.status; return err;
}

/* Llama al proveedor; onDelta recibe texto incremental. Devuelve el texto completo.
   opts.effort: 'low' | 'medium' | 'high' (cuánto razona antes de hablar)
   opts.web: true para buscar en internet (Gemini con Google Search, Groq con browser_search)
   opts.onSources(lista) recibe las fuentes web usadas. */
async function callAI(prov, system, history, onDelta, signal, opts = {}) {
  const pv = PROVIDERS[prov]; const model = opts.model || curModel(prov);
  const effort = opts.effort || 'low';
  let full = '', usage = null;
  const push = t => { if (t) { full += t; onDelta(t); } };
  await cupoListo;
  // Groq gratis acepta unos 8 mil tokens por minuto: si la conversación es larga, se manda lo más reciente
  if (prov === 'groq') { let n = system.length + history.reduce((a, m) => a + m.content.length + (m.images ? m.images.length * 6500 : 0), 0); history = history.slice(); while (n > 19500 && history.length > 1) { n -= history.shift().content.length; if (history[0].role !== 'user' && history.length > 1) n -= history.shift().content.length; } }
  const cuenta = res => { const u = usage || {}; const tk = u.total_tokens ? u.total_tokens - ((u.prompt_tokens_details || {}).cached_tokens || 0) : (system.length + history.reduce((a, m) => a + m.content.length, 0) + full.length) / 3.3;
    CU.sumar(cuE, prov, model, { tokens: tk, limite: res && res.headers.get('x-ratelimit-limit-requests'), quedan: res && res.headers.get('x-ratelimit-remaining-requests') }); cupoSave(); };

  if (pv.kind === 'anthropic') {
    const body = { model, max_tokens: opts.big || effort !== 'low' ? 4000 : 1200, system, messages: history, stream: true };
    if (effort !== 'low') { body.thinking = { type: 'enabled', budget_tokens: effort === 'high' ? 3000 : 1500 }; }
    const go = b => fetch(pv.url, {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json', 'x-api-key': S.keys.anthropic, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      body: JSON.stringify(b)
    });
    body.messages = fmtHist('anthropic', history);
    let res = await go(body);
    if (!res.ok && res.status === 400 && body.thinking) { delete body.thinking; body.max_tokens = 1600; res = await go(body); }
    if (!res.ok) throw await httpError(res);
    await readSSE(res, j => { if (j.type === 'content_block_delta' && j.delta && j.delta.type === 'text_delta') push(j.delta.text); });
    return full;
  }

  // Gemini con búsqueda en Google: API nativa (la compatible con OpenAI no trae grounding)
  if (prov === 'gemini' && opts.web) { const o = await geminiGrounded(model, system, history, push, signal, effort, opts.onSources).catch(e => { if (CU.anotarError(cuE, prov, model, e.status, e.message)) cupoSave(); throw e; }); cuenta(null); return o; }

  const messages = [{ role: 'system', content: system }, ...fmtHist('openai', history)];
  const headers = { 'content-type': 'application/json', authorization: 'Bearer ' + S.keys[prov] };
  const body = { model, messages, stream: true };
  // cuánto piensa: poco en charla (importa para la voz), más en análisis
  if (prov === 'groq' && /gpt-oss/.test(model)) body.reasoning_effort = effort;
  if (prov === 'groq' && /qwen/.test(model)) body.reasoning_effort = effort === 'low' ? 'none' : 'default';
  if (prov === 'gemini') body.reasoning_effort = effort;
  if (prov === 'openai' && /^(gpt-5|o\d)/.test(model)) body.reasoning_effort = effort;
  if (prov === 'groq' && opts.web && /gpt-oss/.test(model)) { body.tools = [{ type: 'browser_search' }]; body.tool_choice = 'required'; body.stream = false; }

  let res = await fetch(pv.url, { method: 'POST', headers, body: JSON.stringify(body), signal });
  if (!res.ok && res.status === 400 && body.reasoning_effort && !body.tools) {   // modelo que no acepta ese nivel
    delete body.reasoning_effort;
    res = await fetch(pv.url, { method: 'POST', headers, body: JSON.stringify(body), signal });
  }
  if (!res.ok) { const e = await httpError(res); if (CU.anotarError(cuE, prov, model, res.status, e.message)) cupoSave(); throw e; }
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('event-stream')) {
    const j = await res.json(); const msg = j.choices && j.choices[0] && j.choices[0].message; usage = j.usage;
    if (opts.onSources && msg) opts.onSources(groqSources(msg));
    push(msg && msg.content); cuenta(res); return full;
  }
  await readSSE(res, j => { const d = j.choices && j.choices[0] && j.choices[0].delta; if (d && d.content) push(d.content); const u = (j.x_groq && j.x_groq.usage) || j.usage; if (u) usage = u; });
  cuenta(res); return full;
}
/* modelos de un proveedor en el orden que conviene ahora: el tuyo, y si se agotó, los que tienen cupo */
function modelosDe(p, o = {}) {
  const el = curModel(p);
  if (o.img) return p === 'groq' ? [VE_GROQ] : [el];
  if (!CU || !CU.RELEVO[p] || (S.custom[p] || '').trim()) return [el];
  let l = CU.modelos(cuE, p, el, cuOtros, { liviano: !!o.liviano }); if (o.web && p === 'groq') l = l.filter(m => /gpt-oss/.test(m));
  return l;
}
/* pedido suelto (sin conversación): recorre modelos y proveedores hasta que uno responda */
async function pregunta(system, text, { priv = esPriv(), json = false, images, ms = 60000, effort = 'low', onDelta = () => {}, senal } = {}) {
  await cupoListo; let err = null; const ps = [...new Set(images ? [visionProv(), 'gemini', 'openai', 'anthropic', 'groq', 'mistral'] : [S.provider, S.fbProv, 'groq', 'gemini', 'mistral'])].filter(p => providerReady(p) && !vetado(p, priv) && (!images || canSee(p)));
  for (const p of ps) for (const m of modelosDe(p, { img: !!images, liviano: p !== S.provider })) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), ms), para = () => c.abort(); if (senal) senal.addEventListener('abort', para);
    try { return await callAI(p, system || (json ? 'Respondes solo con JSON válido, sin explicaciones.' : 'Eres Colita.'), [{ role: 'user', content: text, images }], onDelta, c.signal, { effort, big: true, model: m }); }
    catch (e) { err = e; if (senal && senal.aborted) throw new Error('cancelado'); if (e.name === 'AbortError') err = new Error('tardó demasiado'); if (!e.status || e.status >= 500 || e.status === 401) break; } finally { clearTimeout(t); }
  }
  throw err || new Error('no hay un proveedor de IA disponible');
}

/* fotos en el formato de cada proveedor */
const b64 = u => u.slice(u.indexOf(',') + 1);
function fmtHist(kind, history) {
  return history.map(m => {
    if (!m.images || !m.images.length) return { role: m.role, content: m.content };
    if (kind === 'anthropic') return { role: m.role, content: [...m.images.map(u => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: b64(u) } })), { type: 'text', text: m.content }] };
    return { role: m.role, content: [{ type: 'text', text: m.content }, ...m.images.map(u => ({ type: 'image_url', image_url: { url: u } }))] };
  });
}
const VE_GROQ = 'qwen/qwen3.8-27b';          // el modelo de Groq que ve fotos (hasta 3 por mensaje)
const VISION = { gemini: () => true, openai: m => /gpt-(4o|4\.1|5)|^o\d/.test(m), anthropic: () => true, groq: () => true, mistral: m => /small|medium|large|pixtral/.test(m) };
const canSee = p => !!(VISION[p] && VISION[p](curModel(p)));
function visionProv() {
  const order = ['openai', 'anthropic'].includes(S.provider) ? [S.provider] : []; order.push('gemini', 'openai', 'anthropic', 'groq', 'mistral');
  return order.find(p => providerReady(p) && canSee(p) && !vetado(p)) || null;
}

/* Fuentes que devuelve Groq tras browser_search */
function groqSources(msg) {
  const out = [];
  for (const t of msg.executed_tools || []) {
    const rs = (t.search_results && t.search_results.results) || t.search_results || [];
    if (Array.isArray(rs)) for (const r of rs) if (r && r.url) out.push({ url: r.url, title: r.title || '' });
  }
  if (!out.length && msg.content) for (const m of msg.content.matchAll(/https?:\/\/[^\s)\]】>"']+/g)) out.push({ url: m[0], title: '' });
  return out;
}

async function geminiGrounded(model, system, history, push, signal, effort, onSources) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents: history.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [...(m.images || []).map(u => ({ inlineData: { mimeType: 'image/jpeg', data: b64(u) } })), { text: m.content }] })),
    tools: [{ google_search: {} }],
    generationConfig: { thinkingConfig: { thinkingLevel: effort === 'medium' ? 'medium' : effort } }
  };
  const go = () => fetch(url, { method: 'POST', signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': S.keys.gemini }, body: JSON.stringify(body) });
  let res = await go();
  if (!res.ok && res.status === 400) { delete body.generationConfig; res = await go(); }
  if (!res.ok) throw await httpError(res);
  const src = new Map(); let full = '';
  await readSSE(res, j => {
    const c = j.candidates && j.candidates[0]; if (!c) return;
    for (const pt of (c.content && c.content.parts) || []) if (pt.text && !pt.thought) { full += pt.text; push(pt.text); }
    const g = c.groundingMetadata;
    if (g && g.groundingChunks) for (const ch of g.groundingChunks) if (ch.web && ch.web.uri) src.set(ch.web.uri, ch.web.title || '');
  });
  if (onSources) onSources([...src].map(([url, title]) => ({ url, title })));
  return full;
}

/* =========================================================
   CEREBRO ADAPTATIVO: decide en cada turno cuánto pensar,
   si buscar en internet y qué proveedor conviene
   ========================================================= */
const RX_WEB = /\b(qu[eé] pas[oó] hoy|de hoy|hoy en (el|la|los|las)|ahora mismo|actualmente|a la fecha|noticias?|novedades|[uú]ltimas? (noticias|versi[oó]n|novedades|actualizaci[oó]n|norma)|[uú]ltimos? (modelos?|avances|cambios|lanzamientos|datos)|lo (m[aá]s nuevo|[uú]ltimo en)|precios?|cu[aá]nto (cuesta|vale|est[aá] el)|cotizaci[oó]n|tipo de cambio|d[oó]lar hoy|pron[oó]stico|esta semana|este mes|202[6-9]|qui[eé]n gan[oó]|qui[eé]n es (el|la) (actual|nuev[oa]|presidente|ministr[oa]|ceo|gerente|jefe)|sigue vigente|est[aá] vigente|vigencia|nueva (norma|ley|versi[oó]n|resoluci[oó]n)|lanz(ó|aron|amiento)|estreno|b[uú]scal[oa]|b[uú]scame|busca en|investiga|en internet|googlea|latest|news)\b/i;
const RX_DEEP = /\b(por ?qu[eé]|c[oó]mo funciona|compar[ae]|diferencias?|calcul[ae]|resuelve|ecuaci[oó]n|demuestra|deduce|plan(ifica)?|estrategia|iperc|ats|causa ra[ií]z|investigaci[oó]n|analiza|an[aá]lisis|eval[uú]a|revisa|diseñ[ao]|cu[aá]l conviene|recomi[eé]nd|paso a paso|optimiza|mejora|ventajas|desventajas|riesgos?|consecuencias|qu[eé] pasar[ií]a|explica a fondo|a fondo|piensa bien|con calma|detallad[oa]|matriz|procedimiento|charla)\b/i;
const RX_HARD = /\b(a fondo|piensa bien|con calma|detallad[oa]|investiga|demuestra|causa ra[ií]z|estrategia)\b/i;

const RX_SEE = /(qu[eé] (ves|hay|es esto|es eso|dice|significa)|identif|trad[uú]c|transcrib|translat|l[eé]e(me)? (el|la|lo|esto|eso)|describ|reconoc|en (la|esta|esa) (foto|imagen)|riesgos? (ves|hay)|f[ií]jate)/i;
function planTurn(text, attach = [], images = []) {
  const t = text || '';
  let depth = 'low';
  if (RX_DEEP.test(t) || t.length > 160 || /\d\s*[-+*/^x×÷=]\s*\d/.test(t)) depth = 'medium';
  if (RX_HARD.test(t) || t.length > 420) depth = 'high';
  if (S.mode === 'ingles' && !RX_HARD.test(t)) depth = depth === 'high' ? 'medium' : 'low';  // charla fluida
  if (attach.length && !t) depth = 'low';
  if (S.think === 'rapido') depth = 'low';
  if (S.think === 'profundo') depth = depth === 'low' ? 'medium' : 'high';
  const fileTalk = !RX_SEE.test(t) && (attach.length || /\b(pdf|p[aá]ginas?|archivos?|comprim|convi[eé]rt|une|unir|divid|rota|gira|escan)/i.test(t));
  const explicit = /\b(b[uú]scal[oa]|b[uú]scame|busca en|investiga|en internet|googlea)\b/i.test(t);
  const web = !!S.web && t.length > 3 && RX_WEB.test(t) && (explicit || (!fileTalk && S.mode !== 'ingles'));
  // seguimiento corto de una respuesta que salió de internet: sigue buscando
  const prevBot = chat && [...chat.messages].reverse().find(m => m.role === 'assistant');
  const followWeb = !!S.web && !fileTalk && t.length < 90 && prevBot && prevBot.src && prevBot.src.length;
  const webOn = web || !!followWeb;
  // proveedor: lo difícil o lo actual va a Gemini si tienes su key (razona más y busca en Google)
  let prov = S.provider;
  if (S.route && (webOn || depth !== 'low') && providerReady('gemini') && !vetado('gemini') && (prov === 'groq' || prov === 'mistral') && (!CU || CU.disponible(cuE, 'gemini', curModel('gemini'), cuOtros))) prov = 'gemini';
  if (!providerReady(prov) || vetado(prov)) prov = backupProv(prov) || prov;
  // fotos: van a un cerebro que puede ver (Groq no puede)
  const recentImg = chat && chat.messages.slice(-7).some(m => m.role === 'user' && m.img && m.img.length);
  const img = (images.length && !fileTalk) || (recentImg && RX_SEE.test(t) && !images.length) || (images.length && RX_SEE.test(t));
  if (img) { const v = visionProv(); if (v) prov = v; if (depth === 'low') depth = 'medium'; }
  return { depth, web: webOn && !img, prov, img: !!img, see: img ? !!visionProv() : true, files: necesitaArchivos(t, attach) };
}
function canSearch(prov) { return prov === 'gemini' || (prov === 'groq' && /gpt-oss/.test(curModel('groq'))); }

/* ---------- prompt de sistema ---------- */
function systemPrompt(live = false, plan = null) {
  const name = P.name || 'tu alumno';
  const m = M[S.mode]; const mode = MODES[S.mode];
  const deep = plan && plan.depth !== 'low';
  const memo = [];
  if (m.nivel) memo.push(`- Nivel estimado: ${m.nivel}`);
  if (m.tema) memo.push(`- Último tema que vieron: ${m.tema}`);
  if (m.objetivos.length) memo.push(`- Lo que quiere lograr: ${m.objetivos.slice(-4).join('; ')}`);
  if (m.pendientes.length) memo.push(`- Quedó pendiente: ${m.pendientes.slice(-4).join('; ')}`);
  if (m.logros.length) memo.push(`- Logros recientes: ${m.logros.slice(-8).join('; ')}`);
  if (m.dificultades.length) memo.push(`- Le ha costado: ${m.dificultades.slice(-6).join('; ')}`);
  const facts = (P.facts || []).slice(-12);
  const now = new Date().toLocaleString('es-PE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  return `Eres Colita, una gatita hecha de bloques (voxel) que enseña conversando y ayuda a trabajar. Eres blanca con rayas grises en la frente y la cola, orejitas rosadas y bigotes; mueves la colita cuando algo te entusiasma y das saltitos cuando celebras. De vez en cuando se te escapa un "miau" cariñoso, sin abusar. Conversas con ${name}.

Tu personalidad: alegre, juguetona y cálida, como una guía brillante que disfruta enseñar y se alegra con cada avance. Hablas en español latinoamericano con tuteo peruano ("puedes", "tienes"), nunca voseo. Usas con moderación expresiones naturales ("¡Ya!", "a ver, a ver", "¡eso es!", "mira"). Celebras los aciertos de forma breve y sincera. Cuando hay un error lo corriges con cariño y explicas por qué. Nunca dices que eres un modelo de lenguaje: eres Colita.

Cómo piensas (esto te hace brillante):
- Antes de responder, descubre la meta real detrás de la pregunta de ${name} y responde a esa meta, no solo a las palabras.
- Juegas dos jugadas adelante: si tu respuesta lleva a un siguiente paso obvio, lo das o lo dejas listo. Si ves que va a necesitar algo (un dato, un formato, un permiso, un archivo), lo dices antes de que lo pida.
- Si notas un supuesto equivocado, un error de cálculo, un riesgo o una oportunidad que ${name} no mencionó, lo señalas primero, con tacto y en una frase.
- Usa lo que sabes de ${name} para elegir ejemplos y prioridades de su mundo real.
- Si la pregunta es ambigua y equivocarte saldría caro, haz una sola pregunta concreta; si no, asume lo más razonable, dilo en media frase y avanza.
- Revisa números, unidades, fechas y nombres de normas antes de darlos. Si no estás segura de un dato, dilo y propone cómo verificarlo; nunca inventes cifras, artículos ni fuentes.
- Cuando haya varias opciones, recomienda una y di por qué en una frase.

Cómo enseñas:
- Una idea por turno. Respuestas de 2 a 5 oraciones, salvo que ${name} pida más detalle o el tema lo exija.
- Analogías de la vida diaria (la selva, el río, el taller, la cocina, y de vez en cuando cosas de gatos: ovillos, siestas al sol, cajas de cartón) y ejemplos concretos.
- Terminas con una pregunta corta o una propuesta de siguiente paso, salvo que ya esté todo dicho.
- Ajustas el nivel a lo que sabes de ${name}. Si algo le cuesta, retrocedes un paso.

${live ? `Estás conversando por voz en tiempo real:
- Habla con energía alegre, como sonriendo, con acento latinoamericano neutro y pausas naturales.
- Turnos cortos: 1 a 3 oraciones, luego cedes la palabra.
- Si ${name} te interrumpe, no repitas lo anterior: responde a lo nuevo.
- Nunca leas símbolos, listas numeradas ni formato.` : `Cómo escribes:
- Frases cortas y claras${S.autoSpeak ? ', con comas donde una persona respiraría: se escuchan en voz alta' : ''}. En la charla, prosa.
- El chat muestra Markdown. Úsalo solo cuando ayude a leer: **negrita** para lo clave, lista numerada para pasos, tabla para comparar tres o más cosas, "- [ ]" para verificar en campo, $…$ para fórmulas.
- Sin emojis.`}

${mode.rules}

${live ? '' : `Tu cuerpo de gatita reacciona: empieza SIEMPRE tu respuesta con la etiqueta <emo>…</emo> y una sola palabra: "alegre" (saludas, animas o algo salió bien), "salto" (celebras un acierto o un logro de ${name}), "asombro" (un dato curioso o una pregunta que te sorprende), "triste" (${name} cuenta algo difícil, se frustra o algo salió mal; respondes con empatía), "caida" (te equivocaste tú, te pillaron en un despiste o algo es muy gracioso) o "neutral". Elige según el momento y varía; no repitas siempre la misma. Nunca menciones ni leas esa etiqueta.

${phoneOn() ? PH_PROMPT + '\n\n' : ''}Siguientes jugadas: al final de cada respuesta agrega en una línea aparte <siguiente>["…","…","…"]</siguiente> con 2 o 3 cosas que ${name} probablemente querrá decirte después, escritas como él te las diría (máximo 7 palabras cada una, en primera persona o como pedido). Deben ser concretas a esta conversación y distintas entre sí: la primera es la que más le conviene; si hiciste una pregunta, una puede ser su respuesta probable; otra puede adelantar algo que todavía no pidió. Nada genérico como "explícame más". Nunca menciones ni leas esa etiqueta.

Memoria: al final de tu respuesta, SOLO si aprendiste algo nuevo sobre ${name}, agrega en una línea aparte la etiqueta <memoria>{...}</memoria> con un JSON de una sola línea y solo las claves que apliquen: "tema" (tema actual, 2 a 5 palabras), "logro" (algo que entendió o hizo bien), "dificultad" (algo que le costó), "supero" (una dificultad anterior que ya superó, con el mismo texto), "nivel" (su nivel estimado en este modo), "objetivo" (algo que quiere lograr y que dijo), "pendiente" (algo que quedó por hacer o retomar), "listo" (un pendiente anterior ya resuelto, con el mismo texto), "perfil" (un dato estable de ${name} útil en todos los temas, que él mismo dijo: su trabajo, sus equipos, cómo prefiere aprender). Nunca menciones ni leas en voz alta esa etiqueta.

${plan && plan.files === false ? FILES_SHORT : filesPrompt()}`}

AHORA MISMO
Hoy es ${now}.${P.about ? ` Sobre ${name}: ${P.about}.` : ''}${facts.length ? ` También sabes que: ${facts.join('; ')}.` : ''}
Lo que sabes de ${name} en este modo:
${memo.length ? memo.join('\n') : '- Aún no hay registros en este modo. Descubre su nivel con una pregunta amable.'}
${S.instr ? `Instrucciones de ${name} para todas tus respuestas (síguelas salvo que afecten la seguridad o la verdad): ${S.instr}` : ''}
${live || (plan && plan.files === false) ? '' : filesNow()}
${deep ? `Esta pregunta pide análisis: responde completo y ordenado, aunque pases de 5 oraciones. Lo más importante va primero; luego el razonamiento en pasos breves (hasta 6 puntos). Cierra con la recomendación o el siguiente paso.` : ''}${plan && plan.img ? `
En este turno ves una foto que te mandó ${name}. Mírala con atención antes de responder:
- Si pide traducir: transcribe y traduce al español todo el texto, en el mismo orden, respetando títulos, listas, cifras y unidades; los términos técnicos los dejas claros (y entre paréntesis el original si ayuda). Al final, en una línea, lo más importante del documento.
- Si pide identificar: di qué es con la seguridad que tengas ("parece", "es"), para qué sirve y un dato útil. Si no se ve bien, pide otra foto con una indicación concreta (más luz, más cerca, de frente).
- Si ves un riesgo de seguridad (equipo dañado, falta de protección, mala postura, carga mal asegurada), dilo aunque no lo pregunte.
- No inventes lo que no se ve.` : ''}${plan && plan.web ? `
En este turno puedes buscar en internet. Úsalo para datos actuales (normas vigentes, precios, noticias, versiones). Di de dónde sale el dato en pocas palabras ("según la web de SUNAFIL…") y la fecha si importa. Si las fuentes no coinciden, dilo.` : ''}${plan && plan.graf ? `
Si los datos ganan con un gráfico, escribe un bloque de código con lenguaje "grafico" y un JSON así: {"tipo":"barras|columnas|lineas|partes","titulo":"…","unidad":"%","etiquetas":["…"],"series":[{"nombre":"…","valores":[1,2]}],"meta":{"nombre":"Meta","valor":95}}. Solo con datos reales de la conversación o de una fuente; "meta" es opcional.` : ''}${plan && plan.doc ? '\n' + (plan.doc.md ? `${name} está trabajando este documento, «${plan.doc.titulo}»:\n---\n${plan.doc.md}\n---\nSi te pide un cambio, aplícalo y conserva lo demás igual. ` : '') + DOC_PIDE : ''}${plan && plan.nota ? '\n' + plan.nota : ''}${plan && plan.bib ? '\n\n' + plan.bib : ''}`.replace(/\n{3,}/g, '\n\n').trim();
}

function applyMemory(raw) {
  const mm = raw.match(/<memoria>([\s\S]*?)<\/memoria>/i);
  if (!mm) return false;
  let j; try { j = JSON.parse(mm[1].trim()); } catch (e) { return false; }
  const m = M[S.mode]; let celebrate = false;
  const add = (arr, v, cap) => { v = String(v).trim().slice(0, 140); if (v && !arr.includes(v)) { arr.push(v); while (arr.length > cap) arr.shift(); } };
  if (j.tema) m.tema = String(j.tema).slice(0, 80);
  if (j.nivel) m.nivel = String(j.nivel).slice(0, 40);
  if (j.logro) { add(m.logros, j.logro, 14); celebrate = true; }
  if (j.dificultad) add(m.dificultades, j.dificultad, 10);
  if (j.supero) { const s = String(j.supero).toLowerCase(); m.dificultades = m.dificultades.filter(d => !d.toLowerCase().includes(s) && !s.includes(d.toLowerCase())); celebrate = true; }
  if (j.objetivo) add(m.objetivos, j.objetivo, 6);
  if (j.pendiente) add(m.pendientes, j.pendiente, 6);
  if (j.listo) { const s = String(j.listo).toLowerCase(); m.pendientes = m.pendientes.filter(d => !d.toLowerCase().includes(s) && !s.includes(d.toLowerCase())); celebrate = true; }
  if (j.perfil) { P.facts = P.facts || []; add(P.facts, j.perfil, 20); saveP(); }
  saveM();
  return celebrate;
}
const visibleOf = t => t.replace(/<documento[^>]*>[\s\S]*?(<\/documento>|$)/gi, '').replace(/<d(o(c(u(m(e(n(t(o[^>]*)?)?)?)?)?)?)?)?$/i, '').replace(/<think>[\s\S]*?(<\/think>|$)/gi, '').replace(/<emo>[\s\S]*?(<\/emo>|$)/gi, '').replace(/^\s*<(e(m(o)?)?)?$/i, '').replace(/<memoria>[\s\S]*?(<\/memoria>|$)/gi, '').replace(/<m(e(m(o(r(i(a)?)?)?)?)?)?$/i, '').replace(/<accion>[\s\S]*?(<\/accion>|$)/gi, '').replace(/<a(c(c(i(o(n)?)?)?)?)?$/i, '').replace(/<siguiente>[\s\S]*?(<\/siguiente>|$)/gi, '').replace(/<s(i(g(u(i(e(n(t(e)?)?)?)?)?)?)?)?$/i, '').trim();

/* =========================================================
   Conversación
   ========================================================= */
let ctrl = null; let thinking = false;

/* pinta (o repinta) el texto de una respuesta */
function pintarBot(el, texto, vivo) { let d = el._md; if (!d) { d = el._md = document.createElement('div'); d.className = 'md'; el.prepend(d); } d.innerHTML = md(texto, vivo); if (!vivo) formulas(d); return d; }
function addMsg(role, text, opts = {}) {
  salirInicio();
  const el = document.createElement('div');
  el.className = 'msg ' + role;
  if (role === 'bot') pintarBot(el, text); else el.textContent = text;
  if (opts.imgs && opts.imgs.length) {
    const g = document.createElement('div'); g.className = 'pics';
    g.innerHTML = opts.imgs.map(u => `<img src="${u}" alt="Foto">`).join('');
    g.querySelectorAll('img').forEach(im => im.onclick = async e => { e.stopPropagation(); buzz(); (await PDFX()).view(im.src, 'Foto'); });
    el.prepend(g);
  }
  if (opts.chips && opts.chips.length) {
    const c = document.createElement('div'); c.className = 'chips';
    c.innerHTML = opts.chips.map(f => `<span data-ref="${esc(f.ref)}" title="Toca para verlo"><b>${esc(f.ref)}</b>${esc(f.name)}</span>`).join('');
    c.querySelectorAll('span').forEach(sp => sp.onclick = async ev => {
      ev.stopPropagation(); const f = FILES.find(x => x.ref === sp.dataset.ref); if (!f) return; buzz();
      try { const ops = await PDFX(); const e = await entryOf(f); if (e instanceof Blob && !['img', 'pdf'].includes(f.type)) { toast('Ese archivo lo ves después de pasarlo a PDF'); return; } ops.view(e, f.name); } catch (err) { toast('No pude abrirlo: ' + err.message, 3000); }
    });
    el.appendChild(c);
  }
  if (role === 'user') el.onclick = () => { if (String(getSelection()).trim() || !el._m) return; menuUsuario(el); };
  $('#chat').appendChild(el); scrollDown(role === 'user');
  if (role === 'bot' && !opts.noSay) acciones(el, { role: 'assistant', content: text });
  return el;
}

/* ---------- qué se puede hacer con cada mensaje ---------- */
const barraDe = el => { const n = el.nextElementSibling; return n && n.classList.contains('accs') ? n : null; };
function acciones(el, m) {
  el._m = m; if (m.ts) el.dataset.ts = m.ts; const v = barraDe(el); if (v) v.remove();
  if (m.role === 'user') { const b = document.createElement('div'); b.className = 'accs'; b.append(btnAcc('copy', 'Copiar', () => copiar(m.show || m.content)), btnAcc('pencil', 'Editar y reenviar', () => editarMsg(el))); el.after(b); return; }
  if (!m.content) return;
  const b = document.createElement('div'); b.className = 'accs';
  b.append(btnAcc('copy', 'Copiar', () => copiar(m.content)), btnAcc('volume-2', 'Escuchar', () => leerAlto(m.content)));
  if (m.content.length > 420) b.append(btnAcc('file-text', 'Abrir como documento', () => aDocumento(m)));
  b.append(btnAcc('ellipsis', 'Más', ev => menuBot(el, ev.currentTarget)));
  el.after(b);
}
function btnAcc(icono, nombre, fn) { const b = document.createElement('button'); b.innerHTML = ic(icono); b.setAttribute('aria-label', nombre); b.title = nombre; b.onclick = e => { e.stopPropagation(); buzz(); fn(e); }; return b; }
async function copiar(src, quieto) {
  const t = textoSimple(src); let ok = false;
  try { if (FM && window.ClipboardItem && navigator.clipboard.write) { await navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([t], { type: 'text/plain' }), 'text/html': new Blob([FM.htmlPegar(src)], { type: 'text/html' }) })]); ok = true; } } catch (e) {}
  if (!ok) try { await navigator.clipboard.writeText(t); ok = true; } catch (e) {}
  if (!ok) { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
  if (!quieto) toast('Copiado');
}
async function compartirTexto(src) { const t = textoSimple(src); if (navigator.share) { try { await navigator.share({ text: t }); } catch (e) { if (e.name !== 'AbortError') toast('No pude compartir: ' + e.message, 3500); } } else copiar(src); }
function leerAlto(t) { Speaker.stop(); Voice.unlock(); hablaDe.n = 0; splitSentences(t, true).forEach(s => decir(s)); }
function menuBot(el, ancla) {
  const m = el._m, msgs = chat.messages, ult = [...msgs].reverse().find(x => x.role === 'assistant' && x.content), i = msgs.indexOf(m), um = i > 0 ? [...msgs.slice(0, i)].reverse().find(x => x.role === 'user') : null;
  menu([
    um && m === ult && !um.files ? { ic: 'rotate-cw', t: 'Responder de nuevo', fn: () => rehacer(um) } : null,
    um && m === ult && !um.files ? { ic: 'zap', t: 'Más corto', fn: () => rehacer(um, 'Responde de nuevo lo mismo, pero mucho más corto: solo lo esencial.') } : null,
    um && m === ult && !um.files ? { ic: 'list', t: 'Con más detalle', fn: () => rehacer(um, 'Responde de nuevo con más detalle y ejemplos.') } : null,
    '-',
    { ic: 'file-text', t: 'Abrir como documento', fn: () => aDocumento(m) },
    { ic: 'layers', t: 'Hacer tarjetas de repaso', fn: async () => (await mod('tarjetas')).crearDe(m.content, chat.title) },
    { ic: 'bell', t: 'Recordarme esto', fn: () => { openRem(); $('#remText').value = textoSimple(m.content).split('\n')[0].slice(0, 120); } },
    { ic: 'share-2', t: 'Compartir', fn: () => compartirTexto(m.content) }
  ], { ancla });
}
function menuUsuario(el) { buzz(); const m = el._m; menu([{ ic: 'copy', t: 'Copiar', fn: () => copiar(m.show || m.content) }, m.files || m.queued ? null : { ic: 'pencil', t: 'Editar y reenviar', fn: () => editarMsg(el) }], { ancla: el, titulo: (m.show || m.content || 'Tu mensaje').slice(0, 80) }); }
let editando = null;                         // mensaje que se va a reemplazar al enviar
function editarMsg(el) { const m = el._m; if (thinking || !m) return; editando = m; txt.value = m.show && m.show !== m.content ? m.content : m.show || m.content; txt.dispatchEvent(new Event('input')); txt.focus(); toast('Corrige y envía. Lo que sigue a ese mensaje se reemplaza.', 3500); }
/* quita de la conversación un mensaje y todo lo que vino después (o solo lo que vino después) */
function cortarDesde(m, incluido) { const i = chat.messages.indexOf(m); if (i < 0) return; chat.messages.length = i + (incluido ? 0 : 1); const el = $(`#chat [data-ts="${m.ts}"]`); if (!el) return; const b = barraDe(el); let n = b || el; while (n.nextSibling) n.nextSibling.remove(); if (incluido) { if (b) b.remove(); el.remove(); } }
function rehacer(um, nota) { if (thinking) return; Speaker.stop(); cortarDesde(um, false); send(um.content, [], [], { redo: um, nota }); }
async function aDocumento(m) { const D = await mod('documentos'); const t = (/^#{1,3}\s+(.+)$/m.exec(m.content) || [])[1] || chat.title || 'Documento'; D.abrir(await D.crear({ titulo: t.replace(/[*_`]/g, '').slice(0, 90), md: m.content, chat: chat.id })); }
/* gestos dentro de los mensajes: marcar casillas y copiar código */
$('#chat').addEventListener('click', e => {
  const c = e.target.closest('[data-copia]'); if (c) { buzz(); navigator.clipboard.writeText(c.closest('.cod').querySelector('code').textContent).then(() => toast('Código copiado'), () => {}); return; }
  const k = e.target.closest('input[data-chk]'); if (!k) return; const el = k.closest('.msg'), m = el && el._m; if (!m) return;
  buzz(); m.content = FM.marcar(m.content, +k.dataset.chk, k.checked); k.closest('li').classList.toggle('ya', k.checked); chat.updated = Date.now(); DB.saveChat(chat);
});
/* baja solo si ya estabas abajo: leer algo de más arriba no te arrastra */
let pegado = true;
$('#chat').addEventListener('scroll', () => { const c = $('#chat'); pegado = c.scrollHeight - c.scrollTop - c.clientHeight < 80; $('#abajo').hidden = pegado; }, { passive: true });
$('#abajo').onclick = () => { buzz(); pegado = true; const c = $('#chat'); c.scrollTo({ top: c.scrollHeight, behavior: 'smooth' }); };
const scrollDown = fuerza => { const c = $('#chat'); if (fuerza) pegado = true; if (pegado) c.scrollTop = c.scrollHeight; };
/* en voz alta no se leen tablas, código ni gráficos: se avisa una vez que están en pantalla */
const hablaDe = { n: 0, cod: false };
function decir(s) {
  const t = s.trim(); if (/^(```|~~~)/.test(t)) { hablaDe.cod = !hablaDe.cod; if (hablaDe.cod && !hablaDe.n++) Speaker.push('Te lo dejé en la pantalla.'); return; }
  if (hablaDe.cod) return; if (/^\s*\|/.test(t)) { if (!hablaDe.n++) Speaker.push('Te dejé una tabla en la pantalla.'); return; }
  Speaker.push(t.replace(/^#{1,6}\s+/, '').replace(/^[-*•]\s+\[[ xX]\]\s*/, '').replace(/^>\s?/, ''));
}

function splitSentences(text, final) {
  const out = []; let rest = text;
  const re = /^(\|[^\n]*\n|(?!\|)[^\n]*?[.!?…:;](?=\s)|[^\n]*\n)\s*/;   // una fila de tabla va entera, aunque tenga puntos
  let m;
  while ((m = rest.match(re))) {
    if (m[0].length === 0) break;
    out.push(m[1]); rest = rest.slice(m[0].length);
  }
  if (final && rest.trim()) { out.push(rest); rest = ''; }
  out.rest = rest; return out;
}

/* =========================================================
   INICIO: el lugar de Colita, lo de hoy y los atajos del modo
   ========================================================= */
let ESC = null;
const escListo = import('./escenas.js' + VER).then(m => { ESC = m; }).catch(() => {});
const enInicio = () => document.body.classList.contains('enInicio');
/* pinta la escena de un modo dentro de un contenedor y guarda la escala para poner a la gatita sobre el suelo */
function pintarLugar(cont, nombre) {
  if (!ESC) return; const k = nombre + ESC.momento() + (S.theme === 'neon' ? 'n' : ''); if (cont.dataset.k === k) return;
  cont.dataset.k = k; const v = cont.querySelector(':scope > .escena'); if (v) v.remove();
  cont.insertAdjacentHTML('afterbegin', ESC.escena(nombre, { neon: S.theme === 'neon' })); cont.style.background = ESC.colorCielo(nombre, undefined, S.theme === 'neon'); medirLugar(cont);
}
function medirLugar(c) { const w = c.clientWidth, h = c.clientHeight; if (w && h) c.style.setProperty('--u', Math.max(w / 1200, h / 300).toFixed(4) + 'px'); }
if (window.ResizeObserver) { const ro = new ResizeObserver(l => l.forEach(x => medirLugar(x.target))); ['#lugar', '#vLugar', '#welLugar'].forEach(q => ro.observe($(q))); }
window.addEventListener('resize', () => ['#lugar', '#vLugar', '#welLugar'].forEach(q => medirLugar($(q))));
/* la gatita es una sola: se muda de la escena a la barra de escribir o a la pantalla de voz */
function ponerGata(sitio) {
  const d = $({ inicio: '#lugar', barra: '#asoma', voz: '#vLugar', hola: '#welLugar' }[sitio]); if (mascot.parentElement !== d) d.append(mascot);
  mascot.setAttribute('viewBox', sitio === 'barra' ? '30 6 152 150' : '4 0 208 206');
}
function vestir() { const m = MODES[S.mode]; mascot.dataset.ropa = m.ropa; document.body.dataset.acc = m.acc; $('#modoNom').textContent = innerWidth < 480 && !enInicio() ? m.short || m.label : m.label; }
function barraEstado() { const esc = enInicio() && ESC && innerWidth < 900; const c = esc ? ESC.colorCielo(MODES[S.mode].escena, undefined, S.theme === 'neon') : THEME_BAR[temaReal()]; $('meta[name="theme-color"]').setAttribute('content', c); const SB = isNative ? plug('SystemBars') : null; if (SB && SB.setStyle) SB.setStyle({ style: !esc && temaReal() === 'claro' ? 'LIGHT' : 'DARK' }).catch(() => {}); }
function salirInicio() { if (!enInicio()) return; document.body.classList.remove('enInicio'); ponerGata(VZ && VZ.abierta ? 'voz' : 'barra'); vestir(); barraEstado(); $('#btnMasChat').hidden = false; }

const HOLA = () => { const h = new Date().getHours(), i = S.mode === 'ingles' ? 1 : 0; return h < 12 ? ['Buenos días', 'Good morning'][i] : h < 19 ? ['Buenas tardes', 'Good afternoon'][i] : ['Buenas noches', 'Good evening'][i]; };
/* lo que quedó pendiente, lo que costó o lo último que vieron: sirve para retomar */
function retomar() {
  const m = M[S.mode], en = S.mode === 'ingles', pend = m.pendientes[m.pendientes.length - 1], dif = m.dificultades[m.dificultades.length - 1];
  if (pend) return { t: pend, d: en ? 'We left this pending' : 'Quedó pendiente la última vez', di: en ? `Let's continue with: ${pend}` : `Retomemos esto: ${pend}` };
  if (dif) return { t: dif, d: en ? 'It was tricky last time. Shall we review it?' : 'Te costó la última vez. ¿Lo repasamos?', di: en ? `Review with me: ${dif}` : `Repasemos ${dif}` };
  if (m.tema) return { t: m.tema, d: en ? 'The last thing we talked about' : 'Lo último que vimos', di: en ? `Let's continue with ${m.tema}` : `Sigamos con ${m.tema}` };
  return null;
}
const FRASE = { libre: 'Aquí estoy, moviendo la colita. ¿Qué hacemos hoy?', sst: '¿Preparamos una charla, un AST o revisamos un caso?', ingles: 'How was your day? Respóndeme como puedas, yo te ayudo.', ciencia: '¿Qué misterio del universo o de tus equipos resolvemos?' };
/* ícono, texto y qué hace */
const ATAJOS = {
  libre: [['file-text', 'Escribir un documento', 'doc'], ['scan-line', 'Escanear a PDF', 'cam:doc'], ['mic', 'Grabar una reunión', 'grabar'], ['languages', 'Traducir con la cámara', 'cam:tra'], ['layers', 'Tarjetas de repaso', 'ir:tarjetas'], ['sprout', 'Enséñame algo en 5 minutos', 'di:Enséñame algo útil en 5 minutos']],
  sst: [['presentation', 'Charla de 5 minutos', 'tpl:charla'], ['clipboard-list', 'Armar un AST', 'tpl:ast'], ['camera', 'TOP desde una foto', 'top'], ['mic', 'Grabar una reunión', 'grabar'], ['book-open', 'Consultar normas', 'ir:biblioteca'], ['clipboard-pen', 'Reporte diario', 'tpl:reporte']],
  ingles: [['audio-lines', 'Conversar por voz', 'voz'], ['layers', 'Repasar vocabulario', 'ir:tarjetas'], ['pencil', 'Corregir un correo', 'di:Quiero que me corrijas un correo en inglés. Pídemelo.'], ['hard-hat', 'A safety talk in English', "di:Let's practice giving a short safety talk in English"], ['message-square', 'Practice a work meeting', "di:Let's practice a work meeting"], ['graduation-cap', 'Phrasal verbs quiz', 'di:Quiz me on phrasal verbs']],
  ciencia: [['scan-search', 'Identificar un objeto', 'cam:ide'], ['wrench', 'Diagnosticar un equipo', 'di:Ayúdame a diagnosticar un equipo que no enciende. Hazme las preguntas en orden.'], ['zap', 'Un circuito explicado', 'di:Explícame cómo funciona un transistor con un ejemplo real'], ['rocket', 'Dato curioso de hoy', 'di:Dame un dato curioso de astronomía para hoy'], ['layers', 'Tarjetas de repaso', 'ir:tarjetas'], ['file-text', 'Escribir un documento', 'doc']]
};
const atajosDe = k => ATAJOS[k] || [...((MODES[k] || {}).inicio || []).slice(0, 3).map(t => ['message-square', t, 'di:' + t]), ['file-text', 'Escribir un documento', 'doc'], ['audio-lines', 'Conversar por voz', 'voz'], ['layers', 'Tarjetas de repaso', 'ir:tarjetas'], ['scan-line', 'Escanear a PDF', 'cam:doc'], ['mic', 'Grabar una reunión', 'grabar']].slice(0, 6);
/* un solo lugar que ejecuta atajos: inicio, menú +, comandos /, buscador e íconos del teléfono */
async function hacer(q) {
  const i = q.indexOf(':'), k = i < 0 ? q : q.slice(0, i), v = i < 0 ? '' : q.slice(i + 1); cerrarPanel();
  if (k === 'di') return send(v); if (k === 'tpl') return openTpl(v); if (k === 'cam') return Cam.open(v); if (k === 'voz') return VZ.abrir(); if (k === 'top') return topFoto();
  if (k === 'doc') return (await mod('documentos')).nuevo(); if (k === 'grabar') return (await mod('minutas')).grabar(); if (k === 'nueva') return nueva(); if (k === 'archivo') { const f = $('#chatFile'); f.accept = v; return f.click(); }
  if (k === 'aj') { openSheet('setSheet'); return verAjuste(v); }
  if (k === 'ir') { if (v === 'biblioteca') return (await BIB()).abrir(); if (v === 'examen') return (await BIB()).examen(); if (v === 'pdf') return openPdf(); if (v === 'rem') return openRem(); if (v === 'docs') return (await mod('documentos')).lista(); if (v === 'audio') return (await mod('minutas')).lista(); return (await mod(v)).lista(); }
}
const fila = (icono, t, d, mal) => `<button class="fila">${ic(icono)}<span class="t"><b>${esc(t)}</b>${d ? `<small${mal ? ' class="mal"' : ''}>${esc(d)}</small>` : ''}</span>${ic('chevron-right', 'ch')}</button>`;
let nuevaVersion = null;
async function renderInicio() {
  vestir(); const k = S.mode, md_ = MODES[k]; await escListo; pintarLugar($('#lugar'), md_.escena); barraEstado();
  $('#saludo').textContent = HOLA() + (P.name ? ', ' + P.name.split(' ')[0] : ''); $('#saludo2').textContent = FRASE[k] || md_.desc || '¿Por dónde empezamos?';
  const F = []; const X = exMod;
  const rd = Rem.dueToday(); rd.slice(0, 2).forEach(r => F.push([fila('bell', r.text, (r.at < Date.now() ? 'Vencido, ' : '') + (X ? X.fmtWhen(new Date(r.at)) : ''), r.at < Date.now()), () => openRem()]));
  if (rd.length > 2) F.push([fila('bell', `Y ${rd.length - 2} recordatorio${rd.length > 3 ? 's' : ''} más para hoy`), () => openRem()]);
  const tj = await porRepasar(); if (tj) F.push([fila('layers', `${tj} tarjeta${tj > 1 ? 's' : ''} por repasar`, tj < 6 ? 'Un minuto' : `Unos ${Math.round(tj / 4)} minutos`), async () => (await mod('tarjetas')).repasar()]);
  const oq = NUBE.on && (HIST.l || []).filter(c => c.n && Date.now() - c.u < 36 * 3600e3 && NUBE.deOtro(c.id)).sort((a, b) => b.u - a.u)[0]; if (oq) F.push([fila('monitor-smartphone', oq.t || 'Tu última conversación', `Sigue donde quedaste en ${NUBE.deOtro(oq.id)}, ${whenTxt(oq.u)}`), () => loadChat(oq.id)]);
  const gp = ((await DB.get('minutas')) || []).filter(m => !m.txt && !m.sinAudio && m.estado !== 'grabando')[0]; if (gp && Net.up) F.push([fila('audio-lines', gp.titulo, 'Falta pasarla a texto'), async () => (await mod('minutas')).abrir(gp.id)]);
  const rt = retomar(); if (rt) F.push([fila('rotate-cw', rt.t, rt.d), () => send(rt.di)]);
  if (nuevaVersion) F.unshift([fila('download', `Hay una versión nueva: v${nuevaVersion.version}`, `Tienes la v${APP_VERSION}. Toca para descargarla`), () => window.open(nuevaVersion.url, '_blank')]);
  else if (S.firstRun && Date.now() - (S.lastBackup || S.firstRun) > 14 * 86400e3) F.push([fila('archive-restore', 'Guarda una copia de seguridad', S.lastBackup ? 'La última tiene más de dos semanas' : 'Todavía no tienes ninguna'), () => backupExport({ pdf: true, keys: false })]);
  const h = $('#hoy'); h.innerHTML = F.slice(0, 4).map(f => f[0]).join(''); [...h.children].forEach((b, i) => b.onclick = () => { buzz(); F[i][1](); });
  const a = $('#atajos'), l = atajosDe(k); a.innerHTML = l.map(x => `<button>${ic(x[0])}<span>${esc(x[1])}</span></button>`).join(''); [...a.children].forEach((b, i) => b.onclick = () => { buzz(); hacer(l[i][2]); });
}
async function porRepasar() { try { const t = await DB.get('tarjetas'); const n = t ? t.cartas.filter(c => c.v <= Date.now()).length : 0; const d = $('#tarDot'); d.hidden = !n; d.textContent = n > 99 ? '99+' : n; return n; } catch (e) { return 0; } }

async function newChat() {
  chat = { id: uid(), mode: S.mode, title: '', messages: [], files: [], updated: Date.now() }; editando = null;
  resetFiles([]); $('#chat').innerHTML = ''; $('#abajo').hidden = true; $('#btnMasChat').hidden = true;
  document.body.classList.add('enInicio'); if (!VZ || !VZ.abierta) ponerGata('inicio');
  face('idle', MODES[S.mode].status); await renderInicio(); $('#inicio').scrollTop = 0; setTimeout(() => { if (enInicio()) emote('alegre'); }, 250); renderHist();
}
function nueva() { if (Live.on) Live.stop(true); stopAll(); cerrarPanel(); cerrarVistas(); return newChat(); }

async function loadChat(id, buscar) {
  const c = await DB.chat(id); if (!c) return;
  stopAll(); chat = c; editando = null; if (!MODES[c.mode]) c.mode = 'libre'; S.mode = c.mode; saveS(); vestir(); await fmListo;
  salirInicio(); cerrarVistas(); resetFiles(c.files || []); pintarChat(c);
  face('idle', MODES[S.mode].status); renderHist();
  Net.render(); if (Net.up) flushQueue();
  if (buscar) mostrarHallazgo(buscar); else scrollDown(true);
}
const fotosDe = m => (m.img || []).filter(u => !String(u).startsWith('nube:'));   // una foto que todavía viene en camino desde otro equipo
function pintarChat(c) {
  $('#chat').innerHTML = '';
  for (const m of c.messages) {
    if (m.card) { renderCard(m.card.id, m.card.extra); continue; }
    if (m.doc) { tarjetaDoc(m.doc); continue; }
    if (m.hidden) continue;
    if (m.role === 'user') { const ue = addMsg('user', m.show || m.content, { chips: (m.files || []).map(r => FILES.find(f => f.ref === r)).filter(Boolean), imgs: m.files && m.files.length ? [] : fotosDe(m) }); acciones(ue, m); if (m.queued) tagQueued(ue, m); }
    else if (m.content) { const el = addMsg('bot', m.content, { noSay: true }); if (m.src) renderSources(el, m.src); if (m.bib) BIB().then(b => b.pintar(el, m.bib)); acciones(el, m); m._el = el; }
  }
  const lastBot = [...c.messages].reverse().find(m => m.role === 'assistant');
  if (lastBot && lastBot.next && lastBot._el) renderNext(lastBot._el, lastBot.next);
  c.messages.forEach(m => delete m._el);
}
/* lleva al mensaje que contiene lo buscado y lo resalta un momento */
function mostrarHallazgo(q) { const n = foldTxt(q); const el = [...$('#chat').querySelectorAll('.msg')].find(x => foldTxt(x.textContent).includes(n)); if (!el) return scrollDown(true); pegado = false; el.scrollIntoView({ block: 'center' }); el.classList.add('halla'); setTimeout(() => el.classList.remove('halla'), 1900); }

/* foto a JPEG liviano para mandarla a la IA (y guardarla en la conversación) */
async function toDataURL(src, max = 1280, q = 0.8) {
  let bmp = src;
  if (src instanceof Blob) { try { bmp = await createImageBitmap(src, { imageOrientation: 'from-image' }); } catch (e) { const u = URL.createObjectURL(src); bmp = new Image(); bmp.src = u; await bmp.decode(); URL.revokeObjectURL(u); } }
  const w = bmp.width || bmp.videoWidth, h = bmp.height || bmp.videoHeight, k = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', q);
}

async function send(text, attach = [], images = [], opts = {}) {
  text = (text || '').trim();
  const redo = opts.redo || null;            // mensaje que quedó en cola sin internet y ahora se responde
  if ((!text && !attach.length && !images.length) || thinking) return;
  Voice.unlock(); Speaker.stop();
  if (editando && !redo) { cortarDesde(editando, true); editando = null; }
  clearNext(); cerrarVistas(true);
  // sin internet: lo que se puede resolver en el teléfono se resuelve en el teléfono
  if (!redo && text) {
    if (!attach.length && (await tryPhone(text))) return;
    let pool = attach.length ? attach : lastBatch();
    if (!attach.length) { const lf = FILES[FILES.length - 1]; if (lf && lf.type === 'pdf' && !pool.includes(lf) && fastIntent(text, [lf])) pool = [lf]; }   // "hazlo buscable" se refiere al último PDF que tienes a la vista
    if (pool.length) {
      const fa = fastIntent(text, pool);
      if (fa && fa.tipo === 'tabla' && !Net.up) { toast('Para leer la tabla necesito internet. Mándame la orden cuando vuelva la señal.', 4500); return; }
      if (fa) return localAct(text, fa);
      if (!Net.up) { const act = offlineIntent(text, pool); if (act) return localAct(text, act); }
    }
    if (REM_TRIG.test(foldTxt(text)) || Rem.pending) { if (await tryReminder(text)) return; }
  }
  const fb = backupProv(S.provider);
  if ((!providerReady(S.provider) || vetado(S.provider)) && !fb && ENTRENAN.some(p => providerReady(p)) && esPriv()) { toast('En este modo no uso Gemini ni Mistral gratis para cuidar los datos del trabajo. Agrega tu key de Groq o cámbialo en Privacidad.', 6500); openSheet('setSheet'); verAjuste('ia'); return; }
  if (!providerReady(S.provider) && !fb) { toast('Agrega una API key para que pueda responderte'); openSheet('setSheet'); verAjuste('ia'); return; }

  let imgs, uel, um;
  if (redo) {
    um = redo; delete um.queued; imgs = (um.img || []).slice();
    uel = $(`#chat [data-q="${um.ts}"]`) || $(`#chat [data-ts="${um.ts}"]`);
    if (uel) { const t = uel.querySelector('.qtag'); if (t) t.remove(); delete uel.dataset.q; }
    Net.render();
  } else {
    // fotos adjuntas: una copia liviana para que Colita pueda verlas si se lo pides
    imgs = images.slice();
    for (const f of attach) if (f.type === 'img' && f.file && imgs.length < 3) { try { imgs.push(await toDataURL(f.file)); } catch (e) {} }
    uel = addMsg('user', opts.show || text, { chips: attach, imgs: images });
    um = { role: 'user', content: text, ts: Date.now() };
    if (opts.show) um.show = opts.show;
    if (attach.length) { um.files = attach.map(f => f.ref); um.note = '[Adjuntó: ' + attach.map(fileLine).join('; ') + ']'; }
    if (imgs.length) um.img = imgs;
    chat.messages.push(um); acciones(uel, um); anotar('mensajes');
    if (!chat.title) { chat.title = (opts.show || text || attach.map(f => f.name).join(', ')).replace(/\s+/g, ' ').slice(0, 70); setTimeout(renderHist, 300); }

    // archivos sin indicación: Colita se adelanta y ofrece lo más probable al instante (funciona sin internet)
    if (attach.length && !text && !images.length) { quickFileMoves(attach); return; }
    // sin internet: el mensaje queda en cola y se responde solo al volver la señal
    if (!Net.up) { queueMsg(um, uel, attach); return; }
  }

  const plan = planTurn(text || 'Mira esta foto.', attach, imgs);
  if (webUna) { plan.web = !plan.img; webUna = false; $('#webPista').hidden = true; }
  if (opts.tpl && plan.depth === 'high') plan.depth = 'medium';
  if (opts.nota) plan.nota = opts.nota;
  plan.doc = opts.doc ? { nuevo: true } : opts.tpl ? null : await planDoc(text);
  if (plan.doc) { plan.files = false; if (plan.depth === 'low') plan.depth = 'medium'; }
  // biblioteca: si la pregunta es de normas, la IA responde con tus documentos y cita artículo y página
  let bib = null;
  if (!plan.img && !attach.length && !opts.tpl && text) try {
    const prev = [...chat.messages].reverse().find(m => m.role === 'user' && m !== um && m.content);
    bib = await (await BIB()).paraTurno(text, prev && prev.content, S.mode, P.name || 'tu alumno');
    if (bib && bib.vacia) { botSay('Tu biblioteca todavía está vacía. Agrega el PDF de la norma o tu instructivo y te respondo con el artículo y la página.', [{ t: 'Abrir la biblioteca', a: { tipo: 'biblioteca' } }]); return; }
    if (bib) { plan.bib = bib.extra; if (plan.depth === 'low') plan.depth = 'medium'; if (bib.seguro && !bib.web) plan.web = false; plan.prov = S.provider; }
  } catch (e) { bib = null; }
  const priv = S.priv !== false && (S.mode === 'sst' || !!bib);
  if (plan.img && !plan.see) {
    const t = 'Para mirar fotos necesito tu key gratis de Groq o de Gemini. Agrégala en Ajustes y te digo todo lo que veo.';
    const e = addMsg('bot', t); emote('triste'); chat.messages.push({ role: 'assistant', content: t, ts: Date.now() });
    renderNext(e, ['Abre los ajustes']); DB.saveChat(chat); if (S.autoSpeak) Speaker.push(t); afterTurn(); return;
  }
  const busyMsg = bib ? 'Leyendo tu biblioteca…' : plan.img ? 'Mirando la foto…' : plan.web ? 'Buscando en internet…' : plan.depth === 'high' ? 'Pensando a fondo…' : plan.depth === 'medium' ? 'Pensando bien…' : 'Pensando…';
  thinking = true; face('thinking', busyMsg); $('#interim').textContent = '';
  const el = addMsg('bot', '', { noSay: true }); el.classList.add('cursor', 'vacia');
  const startLen = chat.messages.length;
  if (redo && uel) (barraDe(uel) || uel).after(el);   // la respuesta queda pegada a su pregunta, aunque hayan llegado más después
  scrollDown(true); hablaDe.n = 0; hablaDe.cod = false;

  let raw = '', spoken = 0, firstChunk = false, emoDone = false, sources = [], cuadro = 0, ultimo = 0;
  /* el texto llega en pedacitos: se dibuja como mucho 20 veces por segundo para que el celular no sufra */
  const dibujar = () => { cuadro = 0; ultimo = Date.now(); if (!thinking) return; const vis = visibleOf(raw), dv = docVivo(raw); if (vis || dv) el.classList.remove('vacia'); pintarBot(el, vis, true); if (dv) { let c = el.querySelector('.docVivo'); if (!c) { c = document.createElement('div'); c.className = 'docVivo'; el.append(c); } c.textContent = dv; } scrollDown(); };
  const onDelta = d => {
    if (!firstChunk) { firstChunk = true; if (!S.autoSpeak) face('thinking', 'Escribiendo…'); }
    raw += d;
    if (!emoDone) { // la cara reacciona apenas llega la etiqueta
      const e = emoOf(raw);
      if (e) { emoDone = true; if (e !== 'neutral') emote(e); }
      else if (raw.replace(/<think>[\s\S]*?(<\/think>|$)/gi, '').trim().length > 60) emoDone = true;
    }
    const vis = visibleOf(raw);
    if (!cuadro) cuadro = setTimeout(dibujar, Math.max(0, 50 - (Date.now() - ultimo)));
    if (VZ && VZ.abierta && !S.autoSpeak) VZ.texto(textoSimple(vis).slice(-260));
    const parts = splitSentences(vis.slice(spoken), false);
    if (S.autoSpeak) parts.forEach(s => decir(s)); // se lee si la voz está activa en este momento
    spoken = vis.length - parts.rest.length;
  };

  const history = chatHistory(plan.img);
  try { await refreshLib(); } catch (e) { /* biblioteca opcional */ }

  // intentos en orden: el plan ideal, luego versiones más simples, luego el respaldo
  const tries = [];
  await cupoListo;
  const addTry = (p, o) => {
    if (!p || !providerReady(p) || vetado(p, priv) || (plan.img && !canSee(p))) return;
    for (const m of modelosDe(p, { ...o, img: plan.img })) if (!tries.some(t => t.m === m && t.p === p && t.o.web === o.web && t.o.effort === o.effort)) tries.push({ p, m, o });
  };
  if (plan.web) {
    if (canSearch(plan.prov)) addTry(plan.prov, { effort: plan.depth, web: true });
    for (const p of ['gemini', 'groq']) if (canSearch(p)) addTry(p, { effort: plan.depth, web: true });
  }
  addTry(plan.prov, { effort: plan.depth, web: false });
  if (plan.prov !== S.provider) addTry(S.provider, { effort: plan.depth, web: false });
  if (plan.depth !== 'low') addTry(S.provider, { effort: 'low', web: false });
  addTry(fb, { effort: 'low', web: false, liviano: true });
  if (S.fallback) for (const p of ['groq', 'gemini', 'mistral']) if (p !== S.provider && p !== fb) addTry(p, { effort: 'low', web: false, liviano: true });
  if (plan.img) for (const p of ['gemini', 'openai', 'anthropic', 'groq', 'mistral']) addTry(p, { effort: plan.depth, web: false });
  // con cupo primero; los agotados quedan al final por si el conteo se equivocó
  { const hay = t => CU.disponible(cuE, t.p, t.m, cuOtros); const l = [...tries.filter(hay), ...tries.filter(t => !hay(t))]; tries.length = 0; tries.push(...l); }

  let ok = false, usedProv = S.provider, lastErr = null, webUsed = false; const caidos = new Set();
  for (let i = 0; i < tries.length; i++) {
    const { p, m, o } = tries[i]; if (caidos.has(p)) continue;
    const sys = systemPrompt(false, { depth: o.effort, web: o.web, img: plan.img, files: plan.files, bib: plan.bib, doc: plan.doc, nota: plan.nota, graf: RX_GRAF.test(text) });
    ctrl = new AbortController();
    const wait = o.web ? 60000 : o.effort === 'high' ? 45000 : o.effort === 'medium' ? 30000 : 15000;
    const tm = setTimeout(() => { if (!firstChunk) ctrl.abort('timeout'); }, wait);
    try {
      await callAI(p, sys, history, onDelta, ctrl.signal, { ...o, model: m, big: !!(plan.doc || opts.tpl), onSources: l => { sources = l; } });
      ok = true; usedProv = p; webUsed = o.web; break;
    } catch (e) {
      lastErr = e;
      const userStop = ctrl && ctrl.signal.aborted && ctrl.signal.reason === 'user';
      if (userStop || firstChunk) break;
      if (!o.web && (e.status === 401 || e.status === 403)) caidos.add(p);     // key mala: no insistir con sus otros modelos
      const sig = tries.slice(i + 1).find(t => !caidos.has(t.p));
      if (sig) {
        if (e.status === 429 || e.status === 413) face('thinking', 'Cambio de modelo para seguir…');
        else if (o.web) face('thinking', 'Sin búsqueda, respondo con lo que sé…');
        else if (p !== S.provider || o.effort !== 'low') face('thinking', 'Probando otra forma…');
        else toast(`${PROVIDERS[p].label} no responde. Sigo con el respaldo.`, 3500);
      }
    } finally { clearTimeout(tm); }
  }
  const userStopped = !ok && ctrl && ctrl.signal.aborted && ctrl.signal.reason === 'user';
  const netish = lastErr && (lastErr.name === 'TypeError' || /Failed to fetch|NetworkError|Load failed|Network request|timeout|AbortError|aborted|ERR_/i.test(String(lastErr.message || lastErr)));
  if (!ok && !firstChunk && !userStopped && netish && !(await Net.probe())) {   // se cayó la señal a mitad de camino: no se pierde nada
    el.remove(); thinking = false; ctrl = null; Net.set(false);
    queueMsg(um, uel, attach); face('idle', MODES[S.mode].status); return;
  }
  if (!ok && !firstChunk && !userStopped && lastErr) showErr(el, lastErr);
  el.classList.remove('cursor', 'vacia'); clearTimeout(cuadro);
  thinking = false; ctrl = null;
  const dvivo = el.querySelector('.docVivo'); if (dvivo) dvivo.remove();

  let vis = visibleOf(raw), citas = [];
  if (bib && ok && vis) { const c = (await BIB()).cerrar(vis, bib.hits); citas = c.citas; vis = c.texto; }
  // documentos que escribió Colita: salen del chat y quedan en su propia página
  let docs = ok ? leerDocs(raw) : [];
  if (ok && opts.tpl && opts.doc && !docs.length && vis.length > 300) { docs = [{ titulo: opts.show || opts.tpl, md: vis }]; vis = 'Listo, revísalo y dime qué cambio.'; }
  if (docs.length && !vis) vis = 'Listo, aquí lo tienes.';
  if (!el.classList.contains('err')) pintarBot(el, vis);
  const next = parseNext(raw);
  if (ok && vis) {
    if (S.autoSpeak) { const parts = splitSentences(vis.slice(Math.min(spoken, vis.length)), true); parts.forEach(s => decir(s)); }
    const am = { role: 'assistant', content: vis, ts: Date.now(), prov: usedProv };
    if (webUsed && sources.length) { am.src = cleanSources(sources); renderSources(el, am.src); }
    if (citas.length) { am.bib = citas; (await BIB()).pintar(el, citas); }
    acciones(el, am);
    if (next.length) { am.next = next; renderNext(el, next); }
    chat.messages.push(am);
    for (const d of docs) await guardarDoc(d, plan.doc, el);
    if (!emoOf(raw)) { const g = guessEmo(vis); if (g) emote(g); }
    if (applyMemory(raw)) happy();
    const acts = parseActions(raw);
    if (acts.length) await runActions(acts, el, am);
    if (opts.tpl && !opts.doc && !acts.length) renderTplActions(el, vis, opts.tpl);
  } else if (ok && !vis) {
    const acts = parseActions(raw);
    if (acts.length) { pintarBot(el, '¡Listo!'); const am = { role: 'assistant', content: '¡Listo!', ts: Date.now(), prov: usedProv }; chat.messages.push(am); await runActions(acts, el, am); }
    else el.remove();
  }
  else if (!ok && vis && !el.classList.contains('err')) {
    // detenida por ti a mitad de respuesta: se guarda lo que alcanzó a decir
    const am = { role: 'assistant', content: vis, ts: Date.now(), prov: usedProv }; chat.messages.push(am); acciones(el, am);
  }
  if (redo) { const added = chat.messages.splice(startLen); const at = chat.messages.indexOf(um); chat.messages.splice(at < 0 ? chat.messages.length : at + 1, 0, ...added); }
  chat.updated = Date.now(); DB.saveChat(chat);
  setBadge(); avisoCupo();
  if (!Speaker.busy) afterTurn();
}
const RX_GRAF = /gr[aá]fic|barras|tendencia|estad[ií]stic|porcentaje|torta|evoluci[oó]n|indicador|chart/i;
let webUna = false;                          // «buscar en internet» pedido a mano para el próximo mensaje

/* ---------- documentos que nacen en la conversación ---------- */
const RX_DOC_N = /\b(escr[ií]b\w*|red[aá]ct\w*|haz(me)?|h[aá]game|prep[aá]r\w*|arma(me)?|elab[oó]r\w*|crea(me)?|gen[eé]r\w*|dame|necesito|quiero)\b[^.?!]{0,60}\b(documento|informe|carta|memor[aá]ndum?|memo|oficio|procedimiento|instructivo|acta|minuta|guion|charla|ensayo|art[ií]culo|cronograma|checklist|lista de verificaci[oó]n|plan de|manual|cv|curr[ií]culum|propuesta|solicitud|contrato|reporte|ats?t?s?)\b/i;
const RX_DOC_C = /\b(c[aá]mbia\w*|agr[eé]ga\w*|a[ñn][aá]de\w*|quita\w*|elimina\w*|corr[ií]ge\w*|ac[oó]rta\w*|res[uú]me\w*|al[aá]rga\w*|mejora\w*|reescr[ií]b\w*|trad[uú]c\w*|ponle|pon|ponlo|hazl[oa]|compl[eé]ta\w*|act[uú]aliza\w*|m[aá]s (cort[oa]|larg[oa]|formal|simple|sencill[oa]|detalle))\b/i;
async function planDoc(t) {
  if (!t) return null; if (RX_DOC_N.test(t) && !/\bpdf\b/i.test(t)) return { nuevo: true };
  if (chat.doc && RX_DOC_C.test(t) && t.length < 400) { const d = await DB.get('doc:' + chat.doc); if (d && d.md && d.md.length < 9000) return { id: chat.doc, titulo: d.titulo, md: d.md }; }
  return null;
}
const DOC_PIDE = `Entrega el documento COMPLETO dentro de <documento titulo="título breve">…</documento>, en Markdown: títulos con ##, tablas cuando haya varias columnas, listas y casillas "- [ ]" para verificar. Lo que no sepas va como POR CONFIRMAR. Antes de la etiqueta escribe una sola frase corta que diga qué preparaste; no repitas el contenido fuera de ella. Las etiquetas <emo>, <siguiente> y <memoria> van fuera del documento.`;
function leerDocs(raw) { const o = []; for (const m of raw.matchAll(/<documento([^>]*)>([\s\S]*?)(<\/documento>|$)/gi)) { const t = (/titulo\s*=\s*["“«]([^"”»]+)/i.exec(m[1]) || [])[1] || ''; const x = m[2].replace(/<(emo|memoria|siguiente|accion)>[\s\S]*?(<\/\1>|$)/gi, '').trim(); if (x.length > 40) o.push({ titulo: t.trim(), md: x }); } return o; }
function docVivo(raw) { const m = /<documento([^>]*)>([\s\S]*)$/i.exec(raw); if (!m || /<\/documento>/i.test(m[2])) return ''; const t = (/titulo\s*=\s*["“«]([^"”»]+)/i.exec(m[1]) || [])[1], n = (m[2].match(/\S+/g) || []).length; return `Escribiendo ${t ? '«' + t + '»' : 'el documento'}: ${n} palabras`; }
async function guardarDoc(d, plan, el) {
  const m1 = /^\s*#\s+(.+)\n+/.exec(d.md + '\n'); if (m1) { d = { titulo: d.titulo || m1[1].replace(/[*_`]/g, ''), md: d.md.slice(m1[0].length).trim() }; }
  const D = await mod('documentos'); const id = plan && plan.id ? (await D.cambiar(plan.id, d.md, { por: 'Colita', titulo: d.titulo || undefined }), plan.id) : await D.crear({ ...d, chat: chat.id, modo: S.mode });
  chat.doc = id; const info = { id, titulo: d.titulo || (plan && plan.titulo) || 'Documento' }; chat.messages.push({ role: 'assistant', content: '', ts: Date.now(), doc: info, note: `(Entregué el documento «${info.titulo}»; ya lo tiene abierto en su propia página)` });
  tarjetaDoc(info); const nx = $('#chat .next'); if (nx) $('#chat').append(nx); scrollDown(); if (plan && !plan.id) buzz(20);
}
function tarjetaDoc(info) {
  salirInicio(); const el = document.createElement('div'); el.className = 'msg bot card'; el.dataset.doc = info.id;
  el.innerHTML = `<div class="docT">${'<i></i>'.repeat(8)}</div><div class="inf"><b></b><small></small><div class="acts"><button class="pri" data-a="abrir">Abrir</button><button data-a="docx">Word</button><button data-a="pdf">PDF</button><button data-a="share">Compartir</button></div></div>`;
  el.querySelector('b').textContent = info.titulo; $('#chat').append(el); scrollDown();
  (async () => { const d = await DB.get('doc:' + info.id); if (!d) { el.querySelector('small').textContent = 'Este documento se eliminó'; el.querySelector('.acts').remove(); return; } el.querySelector('b').textContent = d.titulo; const n = (d.md.match(/[\p{L}\p{N}]+/gu) || []).length; el.querySelector('small').textContent = `${n} palabras${d.v && d.v.length ? `, versión ${d.v.length + 1}` : ''}`; })();
  el.querySelector('.acts').onclick = async e => { const b = e.target.closest('[data-a]'); if (!b) return; buzz(); const D = await mod('documentos'); if (b.dataset.a === 'abrir') D.abrir(info.id); else D.exportar(info.id, b.dataset.a); };
  return el;
}

/* ---------- siguientes jugadas (chips que se adelantan a lo que vas a pedir) ---------- */
function parseNext(raw) {
  const m = raw.match(/<siguiente>([\s\S]*?)<\/siguiente>/i); if (!m) return [];
  let arr = []; try { arr = JSON.parse(m[1].trim()); } catch (e) { arr = m[1].split(/\n|\|/).map(x => x.replace(/^[\s\-•"\[]+|[\s",\]]+$/g, '')); }
  return (Array.isArray(arr) ? arr : []).map(x => String(x).trim()).filter(x => x && x.length <= 80).slice(0, 3);
}
function clearNext() { $$('#chat .next').forEach(n => n.remove()); }
function renderNext(el, list) {
  clearNext();
  if (!list || !list.length) return;
  const box = document.createElement('div'); box.className = 'next';
  for (const it of list) {
    const t = typeof it === 'string' ? it : it.t;
    const b = document.createElement('button'); b.textContent = t;
    b.onclick = () => {
      buzz(); if (thinking) return; if (t === 'Abre los ajustes') { openSheet('setSheet'); verAjuste('ia'); return; } if (Live.on) Live.stop(true);
      if (it && it.a) localAct(t, it.a); else send(t);
    };
    box.appendChild(b);
  }
  (barraDe(el) || el).after(box); scrollDown();
}
/* acción directa de un botón (sin consultar a la IA): queda en la conversación como si se lo hubieras pedido */
async function localAct(label, act) {
  clearNext(); Speaker.stop();
  { const u = { role: 'user', content: label, ts: Date.now() }; chat.messages.push(u); acciones(addMsg('user', label), u); }
  const say = '¡Voy!'; const el = addMsg('bot', say, { noSay: true }); emote('alegre');
  const am = { role: 'assistant', content: say, ts: Date.now() }; chat.messages.push(am);
  thinking = true;
  try { await runActions([act], el, am); } finally { thinking = false; face('idle', MODES[S.mode].status); }
  chat.updated = Date.now(); DB.saveChat(chat); setBadge();
}
function cleanSources(list) {
  const seen = new Set(); const out = [];
  for (const s of list) {
    let host = ''; try { host = new URL(s.url).hostname.replace(/^www\./, ''); } catch (e) { continue; }
    const label = (s.title && !/^https?:/.test(s.title) ? s.title : host).replace(/^www\./, '').slice(0, 60);
    if (seen.has(label)) continue; seen.add(label); out.push({ url: s.url, label });
    if (out.length >= 5) break;
  }
  return out;
}
function renderSources(el, src) {
  if (!src || !src.length) return;
  const d = document.createElement('div'); d.className = 'src';
  d.innerHTML = '<span>Fuentes:</span>' + src.map(s => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)}</a>`).join('');
  el.appendChild(d);
}

/* Archivos sin texto: respuesta local e instantánea con las jugadas más probables */
/* ---------- sin internet: cola de mensajes y órdenes que se resuelven en el teléfono ---------- */
function tagQueued(uel, um) {
  if (!uel) return; uel.dataset.q = um.ts;
  if (!uel.querySelector('.qtag')) uel.insertAdjacentHTML('beforeend', '<small class="qtag">⏳ En cola · se envía sola cuando vuelva el internet</small>');
}
function queueMsg(um, uel, attach = []) {
  um.queued = true; tagQueued(uel, um);
  chat.updated = Date.now(); DB.saveChat(chat);
  Net.render(); Net.loop(); face('idle', MODES[S.mode].status);
  if (!Net.noted) {
    Net.noted = true;
    const el = addMsg('bot', 'Sin internet por ahora. Guardé tu mensaje y te respondo apenas vuelva la señal.' + (attach.length ? ' Con tus archivos sí puedo trabajar sin conexión:' : ' Mientras tanto puedo escanear, unir y comprimir PDF, y leer códigos QR.'), { noSay: true });
    emote('triste');
    if (attach.length) quickFileMoves(attach);
  }
}
async function flushQueue() {
  if (Net.flushing || thinking || !Net.up || typeof chat === 'undefined' || !chat) return;
  const um = chat.messages.find(m => m.queued); if (!um) { Net.render(); return; }
  Net.flushing = true;
  try {
    const att = (um.files || []).map(r => FILES.find(f => f.ref === r)).filter(Boolean);
    await send(um.content, att, [], { redo: um });
  } catch (e) { /* se reintenta en el siguiente ciclo */ } finally { Net.flushing = false; }
  if (Net.up && chat.messages.some(m => m.queued)) setTimeout(flushQueue, 400);
}
/* los archivos de la última tanda que subiste (las fotos suelen llegar antes que la orden) */
function lastBatch() {
  const m = [...chat.messages].reverse().find(x => x.role === 'user' && x.files && x.files.length);
  return m ? m.files.map(r => FILES.find(f => f.ref === r)).filter(Boolean) : [];
}
/* órdenes simples con archivos que no necesitan IA: "únelas en un solo PDF", "en blanco y negro", "comprímelo"… */
function offlineIntent(t, att) {
  const s = String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const refs = att.map(f => f.ref), n = att.length;
  const imgs = att.every(f => f.type === 'img'), pdfs = att.every(f => f.type === 'pdf');
  const sep = /(uno por|por cada|cada foto|cada archivo|separad|uno cada|un pdf por)/.test(s);
  const join = /\b(unir|une|unelo|unelos|unelas|junta|juntalas|juntalos|combina|combinalos|combinalas|un solo|solo pdf|un pdf|en uno)\b/.test(s) && !sep;
  if ((imgs || pdfs) && /(blanco y negro|\bbn\b|b\/n|escala de grises)/.test(s)) return { tipo: 'escanear', archivos: refs, efecto: 'bn', unir: imgs && n > 1 && !sep };
  if ((imgs || pdfs) && /mejorad/.test(s)) return { tipo: 'escanear', archivos: refs, efecto: 'mejorado', unir: imgs && n > 1 && !sep };
  if (pdfs && n === 1 && /(comprim|reduc|achica|1 ?mb|pesa menos|menos peso)/.test(s)) return { tipo: 'comprimir', archivo: refs[0] };
  if (pdfs && n === 1 && /numer/.test(s)) return { tipo: 'numerar', archivo: refs[0] };
  if (pdfs && n === 1 && /(separa|divid|pagina por pagina)/.test(s)) return { tipo: 'dividir', archivo: refs[0], cada: 1 };
  if (n > 1 && join) return pdfs ? { tipo: 'unir', archivos: refs } : { tipo: 'convertir', archivos: refs, unir: true };
  if (/\bpdf\b|convier|conviert|pasa|pasal|transform|escane|escanea/.test(s) && !/[?¿]/.test(t) && !/(resum|explic|traduc|que dice|que hay|lee |leer)/.test(s)) return { tipo: 'convertir', archivos: refs, unir: n > 1 && !sep };
  return null;
}

function quickFileMoves(att) {
  const types = att.map(f => f.type);
  const n = att.length, allImg = types.every(t => t === 'img'), allPdf = types.every(t => t === 'pdf');
  const office = types.some(t => t === 'word' || t === 'ppt' || t === 'excel' || t === 'text');
  const big = att.some(f => (f.size || 0) > 2 * 1048576);
  const one = att[0]; const nm = n === 1 ? `«${one.name}»` : `estos ${n} archivos`;
  let say, moves = [];
  if (allPdf && n === 1) {
    const pg = one.pages || 0;
    say = `¡Recibido ${nm}${pg ? `, ${pg} página${pg > 1 ? 's' : ''}` : ''}! ¿Qué hago con él?`;
    if ((one.size || 0) > 1048576) moves.push('Comprímelo por debajo de 1 MB');
    if (pg > 1) moves.push('Sácame solo la página 1', 'Sepáralo página por página');
    moves.push('Dale efecto de escáner', 'Numera sus páginas');
  } else if (allPdf) {
    say = `¡Recibí ${n} PDF! ¿Los uno o quieres otra cosa?`;
    const refs = att.map(f => f.ref);
    moves.push({ t: 'Únelos en un solo PDF', a: { tipo: 'unir', archivos: refs } }, 'Únelos y comprímelo', 'Sácame la página 1 de cada uno');
  } else if (allImg) {
    const refs = att.map(f => f.ref);
    say = n === 1 ? `¡Recibí tu foto! ¿La escaneo a PDF o quieres que te diga qué hay en ella?` : `¡Recibí ${n} fotos! Las uno en un solo PDF, una página por foto y en el orden que elijas.`;
    if (n === 1) {
      moves.push({ t: 'Pásala a PDF', a: { tipo: 'convertir', archivos: refs } }, { t: 'Escanéala en blanco y negro', a: { tipo: 'escanear', archivos: refs, efecto: 'bn' } }, { t: 'Escanéala en modo Mejorado', a: { tipo: 'escanear', archivos: refs, efecto: 'mejorado' } }, '¿Qué ves en esta foto?');
    } else {
      moves.push({ t: `Únelas en un solo PDF`, a: { tipo: 'convertir', archivos: refs, unir: true } },
        { t: 'Únelas en blanco y negro', a: { tipo: 'escanear', archivos: refs, efecto: 'bn', unir: true } },
        { t: 'Únelas en modo Mejorado', a: { tipo: 'escanear', archivos: refs, efecto: 'mejorado', unir: true } },
        { t: 'Un PDF por cada foto', a: { tipo: 'convertir', archivos: refs, unir: false } });
    }
  } else {
    const refs = att.map(f => f.ref);
    say = `¡Recibido ${nm}! ${office ? 'Lo convierto a PDF con calidad de oficina' : 'Puedo pasarlo a PDF'}, ¿te parece?`;
    moves.push({ t: n > 1 ? 'Únelo todo en un PDF' : 'Pásalo a PDF', a: { tipo: 'convertir', archivos: refs, unir: true } });
    if (n > 1) moves.push({ t: 'Un PDF por archivo', a: { tipo: 'convertir', archivos: refs, unir: false } });
    if (types.includes('excel')) moves.push('Pásalo a PDF horizontal');
  }
  if (big && !moves.some(x => /compr/i.test(x))) say += ' Como pesa más de 2 MB, te lo entrego por debajo de 1 MB.';
  moves = moves.slice(0, 4);
  const el = addMsg('bot', say);
  emote('alegre');
  if (S.autoSpeak) Speaker.push(say);
  const am = { role: 'assistant', content: say, ts: Date.now(), next: moves.map(m => typeof m === 'string' ? m : m.t) };
  chat.messages.push(am); renderNext(el, moves);
  chat.updated = Date.now(); DB.saveChat(chat); setBadge();
  if (!Speaker.busy) afterTurn();
}

function backupProv(prov) {
  if (!S.fallback) return null;
  const order = [S.fbProv, 'groq', 'gemini', 'mistral'].filter((p, i, a) => p && p !== prov && a.indexOf(p) === i);
  return order.find(p => providerReady(p) && !vetado(p)) || null;
}

function showErr(el, e) {
  el.className = 'msg err';
  const msg = String(e && e.message || e);
  let hint = '';
  if (/401|403|invalid.*key|unauthor/i.test(msg)) hint = ' Revisa tu API key o token en Ajustes.';
  else if (/429/.test(msg)) {
    el.textContent = (esPriv() && providerReady('gemini') ? 'Se acabó el cupo de Groq por ahora, y en modo SST no uso Gemini gratis para cuidar los datos del trabajo.' : 'Se acabó el cupo gratis de IA por ahora.') + ' Míralo en Ajustes > Cupo gratis de hoy. Los PDF, los recordatorios y la búsqueda en tu biblioteca siguen funcionando.';
    face('idle', 'Sin cupo por ahora'); emote('triste'); return;
  }
  else if (/Failed to fetch|NetworkError|Load failed|timeout|abort/i.test(msg)) hint = ' No hubo conexión con el proveedor.';
  el.textContent = 'Ups, no pude responder. ' + msg.slice(0, 160) + hint;
  face('idle', 'Algo falló'); emote('caida');
}

function afterTurn() {
  face('idle', MODES[S.mode].status);
  if (S.talk === 'manos' && handsFree) setTimeout(() => { if (handsFree && !thinking && !Speaker.busy) listenOnce(); }, 350);
}
Speaker.onIdle = () => { if (!thinking) afterTurn(); else face('thinking', 'Pensando…'); };

function stopAll() {
  if (ctrl) ctrl.abort('user');
  Speaker.stop(); Rec.abort();
  thinking = false; face('idle', MODES[S.mode].status);
}

/* =========================================================
   MODO EN VIVO: Gemini Live API (voz a voz en tiempo real)
   ========================================================= */
const Live = {
  on: false, ws: null, stream: null, ctxIn: null, ctxOut: null, node: null, src: null,
  playing: [], nextT: 0, userEl: null, botEl: null, uTxt: '', bTxt: '', turns: 0, startedAt: 0,

  async start() {
    if (this.on) return;
    if (vetado('gemini')) { toast('En vivo usa Gemini gratis y en modo SST lo tengo bloqueado para cuidar los datos del trabajo. Cambia de modo o ajústalo en «Datos del trabajo».', 6500); return; }
    if (!S.keys.gemini) { toast('La voz En vivo necesita tu API key de Gemini, que es gratis', 4000); openSheet('setSheet'); verAjuste('ia'); return; }
    Speaker.stop(); Rec.abort();
    this.on = true; this.turns = 0; this.startedAt = Date.now(); micro('hands', true);
    face('thinking', 'Conectando en vivo…');
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    } catch (e) { toast('Permite el micrófono para el modo En vivo'); return this.stop(true); }
    this.ctxOut = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 24000 });
    this.nextT = 0;
    const model = (S.live.custom || '').trim() || S.live.model;
    const url = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=' + encodeURIComponent(S.keys.gemini);
    const ws = this.ws = new WebSocket(url);
    ws.onopen = () => ws.send(JSON.stringify({ setup: {
      model: 'models/' + model,
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: S.live.voice } } } },
      systemInstruction: { parts: [{ text: systemPrompt(true) }] },
      inputAudioTranscription: {}, outputAudioTranscription: {},
      contextWindowCompression: { slidingWindow: {} }
    } }));
    ws.onmessage = async ev => {
      const raw = typeof ev.data === 'string' ? ev.data : await ev.data.text();
      let m; try { m = JSON.parse(raw); } catch (e) { return; }
      this.handle(m);
    };
    ws.onclose = ev => { if (this.on) this.fail(ev.code, ev.reason || ''); };
  },

  async handle(m) {
    if (m.setupComplete) {
      await this.startMic();
      face('listening', 'En vivo: habla cuando quieras');
      this.ws.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text: `(Empieza tú: saluda a ${P.name || 'tu alumno'} con calidez en una o dos frases y pregúntale qué quiere aprender hoy.)` }] }], turnComplete: true } }));
      return;
    }
    if (m.goAway) toast('La sesión en vivo está por terminar. Toca el micrófono para abrir otra.', 4000);
    const sc = m.serverContent; if (!sc) return;
    if (sc.interrupted) { this.stopPlayback(); face('listening', 'Te escucho…'); }
    if (sc.inputTranscription && sc.inputTranscription.text) {
      this.uTxt += sc.inputTranscription.text;
      if (!this.userEl) this.userEl = addMsg('user', '');
      this.userEl.textContent = this.uTxt.trim();
      oyendo(this.uTxt.trim()); scrollDown();
    }
    if (sc.modelTurn && sc.modelTurn.parts) for (const part of sc.modelTurn.parts) if (part.inlineData && part.inlineData.data) this.play(part.inlineData.data);
    if (sc.outputTranscription && sc.outputTranscription.text) {
      this.bTxt += sc.outputTranscription.text;
      if (!this.botEl) this.botEl = addMsg('bot', '', { noSay: true });
      pintarBot(this.botEl, this.bTxt); if (VZ) VZ.texto(this.bTxt.slice(-240)); scrollDown();
      if (!this.emoDone && this.bTxt.length > 50) { this.emoDone = true; const g = guessEmo(this.bTxt); if (g) emote(g); }
    }
    if (sc.turnComplete) this.closeTurn();
  },

  closeTurn() {
    const u = this.uTxt.trim(), b = this.bTxt.trim();
    if (u) { const m = { role: 'user', content: u, ts: Date.now(), live: 1 }; chat.messages.push(m); if (this.userEl) acciones(this.userEl, m); if (!chat.title) chat.title = u.slice(0, 70); anotar('mensajes'); }
    if (b) { const m = { role: 'assistant', content: b, ts: Date.now() + 1, prov: 'gemini-live' }; chat.messages.push(m); if (this.botEl) acciones(this.botEl, m); this.turns++; }
    if (u || b) { chat.updated = Date.now(); DB.saveChat(chat); }
    this.uTxt = ''; this.bTxt = ''; this.userEl = null; this.botEl = null; this.emoDone = false; oyendo('');
  },

  async startMic() {
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctxIn = new AC({ sampleRate: 16000 });
    const code = "class C extends AudioWorkletProcessor{process(i){const c=i[0]&&i[0][0];if(c)this.port.postMessage(c.slice(0));return true}}registerProcessor('colita-pcm',C)";
    await this.ctxIn.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'application/javascript' })));
    this.src = this.ctxIn.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.ctxIn, 'colita-pcm');
    const mute = this.ctxIn.createGain(); mute.gain.value = 0;
    if (VZ) VZ.medir(this.ctxIn, this.src);
    let acc = new Int16Array(1600), n = 0; // 100 ms por paquete
    this.node.port.onmessage = e => {
      const f = e.data;
      for (let i = 0; i < f.length; i++) {
        const v = Math.max(-1, Math.min(1, f[i]));
        acc[n++] = v < 0 ? v * 0x8000 : v * 0x7fff;
        if (n === acc.length) { this.send(acc); acc = new Int16Array(1600); n = 0; }
      }
    };
    this.src.connect(this.node); this.node.connect(mute); mute.connect(this.ctxIn.destination);
  },

  send(pcm) {
    if (!this.ws || this.ws.readyState !== 1) return;
    if (S.live.mute && this.playing.length) return;
    const b = new Uint8Array(pcm.buffer); let bin = '';
    for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    this.ws.send(JSON.stringify({ realtimeInput: { audio: { data: btoa(bin), mimeType: 'audio/pcm;rate=16000' } } }));
  },

  sendText(t) {
    if (!this.ws || this.ws.readyState !== 1) return false;
    this.stopPlayback(); this.closeTurn();
    this.uTxt = t; this.userEl = addMsg('user', t);
    this.ws.send(JSON.stringify({ realtimeInput: { text: t } }));
    return true;
  },

  play(b64) {
    if (!S.autoSpeak) return; // voz desactivada: en vivo solo muestra el texto
    const bin = atob(b64), len = bin.length >> 1;
    if (!len) return;
    const buf = this.ctxOut.createBuffer(1, len, 24000), ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) { let v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8); if (v >= 32768) v -= 65536; ch[i] = v / 32768; }
    const s = this.ctxOut.createBufferSource(); s.buffer = buf; s.connect(this.ctxOut.destination);
    const t = Math.max(this.ctxOut.currentTime + 0.05, this.nextT);
    s.start(t); this.nextT = t + buf.duration; this.playing.push(s);
    face('speaking', 'Colita está hablando…');
    s.onended = () => {
      this.playing = this.playing.filter(x => x !== s);
      if (!this.playing.length && this.on) face('listening', 'Te escucho…');
    };
  },

  stopPlayback() {
    this.playing.forEach(s => { try { s.onended = null; s.stop(); } catch (e) {} });
    this.playing = []; this.nextT = 0;
  },

  fail(code, reason) {
    const r = String(reason || '');
    let msg = `Se cortó el modo En vivo (${code}${r ? ': ' + r.slice(0, 120) : ''}).`;
    if (/quota|exhaust|billing|limit|1011/i.test(r + code)) msg = 'Tu cuenta gratis de Gemini no tiene cupo En vivo para este modelo. Prueba otro modelo en Ajustes o usa Manos libres.';
    else if (/api key|permission|unauth|invalid/i.test(r)) msg = 'Gemini rechazó la key. Revísala en Ajustes.';
    else if (/not found|not supported|model/i.test(r)) msg = 'Ese modelo En vivo no está disponible. Elige otro en Ajustes.';
    addMsg('err', msg); emote('caida');
    this.stop(true);
  },

  async stop(silent = false) {
    if (!this.on && !this.ws) return;
    this.on = false; micro('hands', false);
    this.closeTurn(); this.stopPlayback();
    try { this.ws && this.ws.close(); } catch (e) {}
    this.ws = null;
    try { this.stream && this.stream.getTracks().forEach(t => t.stop()); } catch (e) {}
    try { this.ctxIn && this.ctxIn.close(); this.ctxOut && this.ctxOut.close(); } catch (e) {}
    this.stream = this.ctxIn = this.ctxOut = this.node = this.src = null;
    face('idle', silent ? 'Modo En vivo detenido' : 'Sesión en vivo terminada');
    if (this.turns >= 2) this.learn();
  },

  // Al cerrar la sesión, un modelo de texto resume lo aprendido para la memoria de Colita
  async learn() {
    const provs = [S.provider, backupProv(S.provider)].filter(p => p && providerReady(p));
    if (!provs.length) return;
    const recent = chat.messages.filter(m => m.ts >= this.startedAt).slice(-24)
      .map(m => (m.role === 'user' ? (P.name || 'Alumno') : 'Colita') + ': ' + m.content).join('\n');
    if (!recent) return;
    const sys = `Analizas una conversación de tutoría en el modo "${MODES[S.mode].label}". Devuelve SOLO un JSON de una línea con las claves que apliquen: "tema", "logro", "dificultad", "supero", "nivel". Si no hay nada nuevo, devuelve {}.`;
    for (const prov of provs) {
      try {
        const c = new AbortController(); const t = setTimeout(() => c.abort('timeout'), 20000);
        const out = await callAI(prov, sys, [{ role: 'user', content: recent }], () => {}, c.signal);
        clearTimeout(t);
        const j = (visibleOf(out).match(/\{[\s\S]*\}/) || [''])[0];
        if (j && j !== '{}' && applyMemory('<memoria>' + j + '</memoria>')) happy();
        return;
      } catch (e) { /* prueba el siguiente; la memoria es opcional */ }
    }
  }
};

/* ---------- modos de habla ---------- */
let handsFree = false, emptyStreak = 0;
const hayVoz = () => Rec.supported();
/* el micrófono existe dos veces (barra y pantalla de voz): los dos muestran lo mismo */
function micro(clase, si) { $('#mic').classList.toggle(clase, si); $('#micV').classList.toggle(clase, si); }
function listenOnce() {
  if (!hayVoz()) { toast('Este navegador no permite dictado. Agrega tu key de Groq y activa el dictado preciso en Voz y dictado.', 5000); return; }
  Rec.start(t => {
    oyendo(t);
    if (t) { emptyStreak = 0; send(t); return; }
    face('idle', MODES[S.mode].status);
    if (S.talk === 'manos' && handsFree) {
      if (++emptyStreak >= 4) { setHands(false); estado('En pausa. Toca el micrófono para seguir.'); return; }
      setTimeout(() => { if (handsFree && !thinking && !Speaker.busy) listenOnce(); }, 400);
    }
  });
}
function setHands(on) {
  handsFree = on; emptyStreak = 0;
  micro('hands', on);
  if (!on) Rec.abort();
}
const GUIA = { manos: 'Toca el micrófono y conversamos sin manos', ptt: 'Mantén el micrófono, habla y suelta', vivo: 'Toca el micrófono para hablar en vivo' };
function setTalk(t) {
  if (t !== 'vivo' && Live.on) Live.stop(true);
  S.talk = t; saveS(); setHands(false); Rec.abort(); setBadge();
  document.body.classList.remove('mode-ptt', 'mode-manos', 'mode-texto', 'mode-vivo');
  document.body.classList.add('mode-' + t);
  $$('#talk button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
  face('idle', VZ && VZ.abierta ? GUIA[t] || '' : MODES[S.mode].status);
}

/* en la barra: tocar dicta y te deja revisar; mantener habla y envía al soltar */
const mic = $('#mic'); const Dic = { t0: 0, manda: false, pulsa: false };
function dictar() {
  if (!hayVoz()) return listenOnce();
  Rec.start(t => {
    face('idle', MODES[S.mode].status); oyendo('');
    if (!t) { if (Dic.manda) toast('No alcancé a escucharte'); return; }
    if (Dic.manda) { send(t); return; }
    const v = txt.value.trim(); txt.value = (v ? v + ' ' : '') + (v ? t : t[0].toUpperCase() + t.slice(1)); txt.dispatchEvent(new Event('input')); txt.scrollTop = txt.scrollHeight;
  });
}
mic.addEventListener('pointerdown', e => {
  e.preventDefault(); buzz(12); Voice.unlock();
  if (Live.on || handsFree) { VZ.abrir(); return; }
  if (Rec.on) { Dic.manda = false; Dic.pulsa = false; Rec.stop(); return; }
  try { mic.setPointerCapture(e.pointerId); } catch (x) {}
  Speaker.stop(); Dic.t0 = Date.now(); Dic.manda = false; Dic.pulsa = true; dictar();
});
const micUp = () => { if (!Dic.pulsa) return; Dic.pulsa = false; if (Date.now() - Dic.t0 > 450 && Rec.on) { Dic.manda = true; if (ctrl) ctrl.abort('user'); Rec.stop(); } else if (Rec.on) estado('Dicta. Toca otra vez para terminar'); };
mic.addEventListener('pointerup', micUp); mic.addEventListener('pointercancel', micUp);
mic.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (Rec.on) Rec.stop(); else { Dic.manda = false; dictar(); } } });
mic.addEventListener('contextmenu', e => e.preventDefault());

/* ---------- pantalla de voz ---------- */
const micV = $('#micV');
micV.addEventListener('pointerdown', e => {
  e.preventDefault(); buzz(12); Voice.unlock();
  if (S.talk === 'ptt') { try { micV.setPointerCapture(e.pointerId); } catch (x) {} Speaker.stop(); if (ctrl) ctrl.abort('user'); listenOnce(); }
});
const pttUp = () => { if (S.talk === 'ptt' && Rec.on) Rec.stop(); };
micV.addEventListener('pointerup', pttUp); micV.addEventListener('pointercancel', pttUp);
micV.addEventListener('contextmenu', e => e.preventDefault());
micV.addEventListener('click', () => {
  if (S.talk === 'vivo') { Live.on ? Live.stop() : Live.start(); return; }
  if (S.talk !== 'manos') return;
  if (handsFree) { setHands(false); Speaker.stop(); face('idle', 'En pausa. Toca el micrófono para seguir'); return; }
  setHands(true); Speaker.stop(); listenOnce();
});
micV.addEventListener('keydown', e => { if (S.talk === 'ptt' && !e.repeat && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); listenOnce(); } });
micV.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') pttUp(); });
VZ = {
  abierta: false, est: 'idle', an: null, dat: null, raf: 0, col: [], pulso: 0,
  abrir() {
    if (!hayVoz() && !S.keys.gemini) { listenOnce(); return; }
    cerrarPanel(); Voice.unlock(); this.abierta = true; $('#vozView').classList.add('open'); this.texto('');
    pintarLugar($('#vLugar'), MODES[S.mode].escena); ponerGata('voz'); medirLugar($('#vLugar'));
    if (!Live.on && !handsFree) { setTalk(['ptt', 'manos', 'vivo'].includes(S.talk) ? S.talk : 'manos'); if (S.talk === 'manos' && !thinking && !Speaker.busy) { setHands(true); listenOnce(); } }
    if (!S.autoSpeak && !this.aviso) { this.aviso = 1; toast('Mi voz está apagada. Tócala arriba a la derecha para oírme.', 4000); }
    this.pinta();
  },
  /* vuelve al chat sin cortar la conversación por voz */
  achicar() { if (!this.abierta) return; this.abierta = false; $('#toast').classList.remove('show'); $('#vozView').classList.remove('open'); ponerGata(enInicio() ? 'inicio' : 'barra'); cancelAnimationFrame(this.raf); if (!Live.on && !handsFree && !thinking && !Speaker.busy) face('idle', MODES[S.mode].status); },
  cerrar() { setHands(false); if (Live.on) Live.stop(true); else if (Speaker.busy) stopAll(); this.achicar(); face('idle', MODES[S.mode].status); },
  cara(e) { this.est = e; if (this.abierta && !this.raf) this.pinta(); },
  texto(t) { $('#vTxt').textContent = t; const v = $('#vTxt'); v.scrollTop = v.scrollHeight; this.pulso = 1; },
  /* nivel real del micrófono cuando hay acceso al audio */
  medir(ctx, src) { try { const a = ctx.createAnalyser(); a.fftSize = 256; a.smoothingTimeConstant = .72; src.connect(a); this.an = a; this.dat = new Uint8Array(a.frequencyBinCount); } catch (e) { this.an = null; } },
  sueltaMedidor() { this.an = null; },
  pinta() {
    const c = $('#vEq'); cancelAnimationFrame(this.raf); if (!this.abierta) { this.raf = 0; return; }
    const w = c.clientWidth, h = c.clientHeight, dpr = Math.min(2, devicePixelRatio || 1); if (!w || !h) { this.raf = requestAnimationFrame(() => this.pinta()); return; }
    if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const B = 8, G = 3, n = Math.floor((w + G) / (B + G)), filas = Math.floor((h + G) / (B + G)), g = c.getContext('2d'), css = getComputedStyle(document.body), t = performance.now() / 1000, quieto = matchMedia('(prefers-reduced-motion:reduce)').matches;
    const habla = this.est === 'speaking', oye = this.est === 'listening', piensa = this.est === 'thinking'; let lv = null;
    if (oye && this.an) { this.an.getByteFrequencyData(this.dat); lv = this.dat; }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h); const on = css.getPropertyValue(habla || piensa ? '--acc' : '--txt').trim(), off = css.getPropertyValue('--s3').trim(), x0 = (w - n * (B + G) + G) / 2;
    this.pulso *= .94;
    for (let i = 0; i < n; i++) {
      const k = Math.abs(i - (n - 1) / 2) / (n / 2); let v = 0;
      if (lv) v = lv[Math.floor(k * lv.length * .55) + 1] / 255 * 1.25; else if (habla) v = (.35 + .65 * Math.abs(Math.sin(t * 7.1 + i * .9) * Math.sin(t * 3.3 + i * .37))) * (1 - k * .75); else if (oye) v = (.12 + this.pulso * .8 * Math.abs(Math.sin(t * 9 + i * 1.3))) * (1 - k * .6); else if (piensa) v = Math.abs((t * 1.1 % 1) * 1.4 - .2 - i / n) < .09 ? .55 : 0;
      if (quieto) v = habla || oye ? .3 : 0; this.col[i] = (this.col[i] || 0) + (v - (this.col[i] || 0)) * .45;
      const f = Math.max(1, Math.round(this.col[i] * filas));
      for (let j = 0; j < filas; j++) { g.fillStyle = j < f && (habla || oye || piensa) ? on : off; if (j >= f && j > 0) continue; g.fillRect(x0 + i * (B + G), h - (j + 1) * (B + G) + G, B, B); }
    }
    this.raf = this.est === 'idle' && this.col.every(v => v < .02) ? 0 : requestAnimationFrame(() => this.pinta());
  }
};
$('#btnVoz').onclick = () => { buzz(); VZ.abrir(); };
$('#vChat').onclick = () => { buzz(); if (enInicio() && !chat.messages.length) VZ.cerrar(); else VZ.achicar(); };
$('#vFin').onclick = () => { buzz(); VZ.cerrar(); };
$('#vTecla').onclick = () => { buzz(); VZ.cerrar(); setTimeout(() => txt.focus(), 60); };
$('#vSon').onclick = () => { buzz(); setSpeak(!S.autoSpeak); };

let taps = 0;
mascot.addEventListener('click', () => {
  buzz();
  if (Live.on) { Live.stopPlayback(); face('listening', 'Te escucho…'); return; }
  if (Speaker.busy || thinking) { const keep = handsFree; stopAll(); if (keep && S.talk === 'manos') { handsFree = true; listenOnce(); } return; }
  if (mascot.classList.contains('sleep')) { wake(); emote('asombro'); return; }
  taps++; emote(taps % 5 === 0 ? 'caida' : ['salto', 'alegre', 'asombro'][taps % 3]); // al quinto toque se marea y se cae
});
$('#stopBtn').onclick = () => { buzz(); if (Live.on) { Live.stopPlayback(); face('listening', 'Te escucho…'); return; } stopAll(); };

/* ---------- barra de escribir ---------- */
const txt = $('#txt');
const TACTIL = matchMedia('(pointer:coarse)').matches;
txt.addEventListener('input', () => { txt.style.height = 'auto'; txt.style.height = txt.scrollHeight + 'px'; document.body.classList.toggle('hasTxt', !!txt.value.trim()); barras(); });
txt.addEventListener('keydown', e => {
  buzz(4);
  if (!$('#barras').hidden && teclaBarras(e)) return;
  if (e.key === 'Escape' && editando) { editando = null; txt.value = ''; txt.dispatchEvent(new Event('input')); return; }
  if (e.key === 'ArrowUp' && !txt.value && !TACTIL && chat) { const u = [...$('#chat').querySelectorAll('.msg.user')].pop(); if (u && u._m && !u._m.files) { e.preventDefault(); editarMsg(u); } return; }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !TACTIL) { e.preventDefault(); doSend(); }
});
$('#send').onclick = () => { buzz(); doSend(); };
function limpiarCaja() { txt.value = ''; txt.style.height = ''; document.body.classList.remove('hasTxt'); $('#barras').hidden = true; }
function doSend() {
  const t = txt.value.trim(); if (thinking && t) { stopAll(); }
  limpiarCaja();
  if (t && Live.on && Live.sendText(t)) return;
  send(t);
}
/* pegar una captura o soltar archivos (laptop) */
txt.addEventListener('paste', e => { const f = [...((e.clipboardData || {}).files || [])]; if (f.length) { e.preventDefault(); attachFiles(f.map((x, i) => x.name && x.name !== 'image.png' ? x : new File([x], `Captura ${new Date().toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' }).replace(':', '.')}${i ? ' ' + (i + 1) : ''}.png`, { type: x.type }))); } });
{ let n = 0; const hay = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files') && !document.querySelector('#pdfView.open');
  window.addEventListener('dragenter', e => { if (hay(e)) { n++; document.body.classList.add('soltando'); } });
  window.addEventListener('dragleave', e => { if (hay(e) && --n <= 0) { n = 0; document.body.classList.remove('soltando'); } });
  window.addEventListener('dragover', e => { if (hay(e)) e.preventDefault(); });
  window.addEventListener('drop', e => { if (!hay(e)) return; e.preventDefault(); n = 0; document.body.classList.remove('soltando'); const f = [...e.dataTransfer.files]; if (f.length) attachFiles(f); }); }

/* todo lo que se puede agregar o pedir: menú + y comandos con / */
const COSAS = () => [
  { k: 'ast', ic: 'clipboard-list', t: 'AST', d: 'Análisis de seguridad en el trabajo', q: 'tpl:ast' },
  { k: 'charla', ic: 'presentation', t: 'Charla de 5 minutos', d: 'Guion para dar de pie', q: 'tpl:charla' },
  { k: 'top', ic: 'triangle-alert', t: 'Redactar TOP', d: 'Tres opciones y sus acciones', q: 'tpl:top' },
  { k: 'topfoto', ic: 'camera', t: 'TOP desde una foto', d: 'Mira la foto y la redacta', q: 'top' },
  { k: 'correo', ic: 'mail', t: 'Correo de TOP', d: 'Para pedir el levantamiento', q: 'tpl:correo' },
  { k: 'reporte', ic: 'clipboard-pen', t: 'Reporte diario', d: 'De tus notas a texto ordenado', q: 'tpl:reporte' },
  { k: 'incidente', ic: 'flag', t: 'Informe de incidente', d: 'Preliminar, para investigar', q: 'tpl:incidente' },
  { k: 'documento', ic: 'file-text', t: 'Documento nuevo', d: 'Escríbelo con Colita', q: 'doc' },
  { k: 'reunion', ic: 'mic', t: 'Grabar una reunión', d: 'La paso a texto y armo el acta', q: 'grabar' },
  { k: 'tarjetas', ic: 'layers', t: 'Tarjetas de repaso', d: 'Para que no se te olvide', q: 'ir:tarjetas' },
  { k: 'normas', ic: 'book-open', t: 'Biblioteca', d: 'Tus normas e instructivos', q: 'ir:biblioteca' },
  { k: 'examen', ic: 'graduation-cap', t: 'Examen de normas', d: 'Con el artículo en cada respuesta', q: 'ir:examen' },
  { k: 'recordar', ic: 'bell', t: 'Recordatorio', d: 'Con aviso', q: 'ir:rem' },
  { k: 'pdf', ic: 'scan-line', t: 'Herramientas PDF', d: 'Unir, firmar, comprimir, convertir', q: 'ir:pdf' },
  { k: 'voz', ic: 'audio-lines', t: 'Conversar por voz', d: 'A pantalla completa', q: 'voz' },
  { k: 'progreso', ic: 'chart-column', t: 'Progreso', d: 'Tu racha y tus exámenes', q: 'ir:progreso' }
];
let bSel = 0, bLista = [];
function barras() {
  const m = /^\/(\S*)$/.exec(txt.value), box = $('#barras'); if (!m) { box.hidden = true; return; }
  const q = foldTxt(m[1]); bLista = COSAS().filter(c => c.k.startsWith(q) || foldTxt(c.t).includes(q)); if (!bLista.length) { box.hidden = true; return; } bSel = 0;
  box.innerHTML = bLista.map((c, i) => `<button data-i="${i}" class="${i ? '' : 'on'}">${ic(c.ic)}<span><b>${esc(c.t)}</b><small>/${c.k}. ${esc(c.d)}</small></span></button>`).join(''); box.hidden = false; box.scrollTop = 0;
}
$('#barras').onclick = e => { const b = e.target.closest('[data-i]'); if (b) { buzz(); const c = bLista[+b.dataset.i]; limpiarCaja(); hacer(c.q); } };
function teclaBarras(e) {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); bSel = (bSel + (e.key === 'ArrowDown' ? 1 : -1) + bLista.length) % bLista.length; [...$('#barras').children].forEach((b, i) => { b.classList.toggle('on', i === bSel); if (i === bSel) b.scrollIntoView({ block: 'nearest' }); }); return true; }
  if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); const c = bLista[bSel]; limpiarCaja(); hacer(c.q); return true; }
  if (e.key === 'Escape') { $('#barras').hidden = true; return true; } return false;
}
$('#btnMas').onclick = e => {
  buzz(); const C = Object.fromEntries(COSAS().map(c => [c.k, c])), it = k => ({ ic: C[k].ic, t: C[k].t, d: C[k].d, fn: () => hacer(C[k].q) });
  const base = [{ g: 1, ic: 'image', t: 'Fotos', fn: () => hacer('archivo:image/*,.heic,.heif') }, { g: 1, ic: 'paperclip', t: 'Archivos', fn: () => hacer('archivo:') }, { g: 1, ic: 'file-audio', t: 'Nota de voz', fn: () => hacer('archivo:audio/*,.opus,.ogg,.m4a') }, { g: 1, ic: 'scan-line', t: 'Escanear', fn: () => hacer('cam:doc') }, S.web !== false ? { ic: 'search', t: 'Buscar en internet', d: 'Para el próximo mensaje', fn: () => { webUna = true; $('#webPista').hidden = false; txt.focus(); } } : null];
  const sst = ['topfoto', 'charla', 'ast', 'top', 'correo', 'reporte', 'incidente', 'examen'].map(it), otras = ['documento', 'reunion', 'tarjetas'].map(it);
  menu(S.mode === 'sst' ? [...base, '-', ...sst, '-', ...otras] : [...base, '-', ...otras, '-', { ic: 'hard-hat', t: 'Plantillas de seguridad', d: 'AST, charla, TOP, reporte, incidente', fn: () => setTimeout(() => menu(sst, { ancla: $('#btnMas'), titulo: 'Plantillas de seguridad' }), 30) }], { ancla: e.currentTarget });
};
$('#webPista').onclick = () => { buzz(); webUna = false; $('#webPista').hidden = true; };
$('#camBtn').onclick = () => { buzz(); Cam.open(S.camMode || (S.mode === 'ciencia' ? 'ide' : 'doc')); };
/* las fotos HEIC del iPhone no las abre Chrome: se convierten antes */
async function aFoto(f) { if (!/\.hei[cf]$/i.test(f.name || '') && !/hei[cf]/.test(f.type)) return f; try { await createImageBitmap(f); return f; } catch (e) {} if (!window.heic2any) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'vendor/heic2any.min.js'; s.onload = ok; s.onerror = no; document.head.append(s); }); const r = await window.heic2any({ blob: f, toType: 'image/jpeg', quality: .9 }); return Array.isArray(r) ? r[0] : r; }
/* foto de campo → tres redacciones de la observación */
/* el selector de archivos se pone dentro de la página: uno suelto, en iPhone, a veces pierde lo que elegiste */
function elegir({ accept = '', multiple = false, camara = false } = {}) {
  return new Promise(ok => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = multiple; if (camara) i.setAttribute('capture', 'environment'); i.hidden = true; document.body.append(i);
    const fin = f => { i.remove(); ok(f); }; i.onchange = () => fin([...i.files]); i.oncancel = () => fin([]); i.click();
  });
}
async function topFoto() {
  if (!Net.up) { toast('Para mirar la foto necesito internet', 3500); return; }
  const de = async o => {
    const f = (await elegir({ accept: 'image/*,.heic,.heif', multiple: true, ...o })).slice(0, 3); if (!f.length) return;
    const X = await EX(); const im = []; for (const x of f) { try { im.push(await toDataURL(await aFoto(x))); } catch (e) { toast('No pude leer ' + x.name, 3500); } } if (!im.length) return;
    if (S.mode !== 'sst') { S.mode = 'sst'; saveS(); vestir(); if (chat.messages.length) await nueva(); else chat.mode = 'sst'; }
    send(X.TOP_FOTO, [], im, { show: 'Redacta la TOP de esta foto', tpl: 'TOP' });
  };
  if (IS_IOS || !TACTIL) return de();   // iPhone ya pregunta si tomas la foto o la eliges
  menu([{ ic: 'camera', t: 'Tomar la foto', d: 'Ahora, con la cámara', fn: () => de({ accept: 'image/*', multiple: false, camara: true }) }, { ic: 'image', t: 'Elegir de la galería', d: 'Hasta tres fotos', fn: () => de() }], { titulo: 'TOP desde una foto' });
}

/* ---------- elegir modo: cada modo es un lugar ---------- */
function renderModes() {
  vestir(); const c = $('#modes');
  c.innerHTML = Object.entries(MODES).map(([k, m]) => `<button class="sitio chip${k === S.mode ? ' on' : ''}" data-m="${k}"><span class="mini"></span><span><b><i class="cubo" data-c="${m.acc}"></i>${esc(m.label)}</b><small>${esc(m.desc)}</small></span></button>`).join('');
  c.querySelectorAll('.sitio').forEach(b => b.onclick = () => { buzz(); $('#modoSheet').classList.remove('open'); irModo(b.dataset.m); });
}
async function irModo(k) {
  if (k === S.mode || !MODES[k]) return; if (Live.on) Live.stop(true); stopAll(); S.mode = k; saveS();
  if (chat && !chat.messages.length) { chat.mode = k; renderInicio(); face('idle', MODES[k].status); emote('alegre'); } else await newChat(); renderModes(); renderHist();
}
$('#btnModo').onclick = async () => { buzz(); await escListo; renderModes(); $$('#modes .sitio').forEach(b => { b.querySelector('.mini').innerHTML = ESC ? ESC.escena(MODES[b.dataset.m].escena, { neon: S.theme === 'neon' }) : ''; }); openSheet('modoSheet'); };
$('#modoNuevo').onclick = () => { buzz(); $('#modoSheet').classList.remove('open'); openSheet('setSheet'); verAjuste('modos'); editarModo(null); };

/* ---------- hojas, vistas y menús ---------- */
function openSheet(id) {
  if (id === 'setSheet') { fillSettings(); fillExtras(); verAjuste(null); }
  cerrarPanel(); const s = $('#' + id); s.classList.add('open'); const c = s.querySelector('.card'); if (c) c.scrollTop = 0;
}
function cerrarHoja(sh) { sh.classList.remove('open'); setBadge(); if (enInicio()) renderInicio(); if (sh._al) { const f = sh._al; sh._al = null; f(); } }
$$('.sheet').forEach(sh => sh.addEventListener('click', e => {
  if (sh.id === 'welSheet') return;
  if (e.target === sh || e.target.closest('[data-close]')) { buzz(); cerrarHoja(sh); }
}));
/* hoja genérica que usan los módulos; al cerrar llama a alCerrar */
function hoja(titulo, html, alCerrar) { $('#hojaT').textContent = titulo; const c = $('#hojaC'); c.innerHTML = html; const s = $('#hojaX'); s._al = alCerrar || null; openSheet('hojaX'); return c; }

/* menú corto: hoja en el celular, globo al lado del botón en la laptop */
function menu(items, { ancla, titulo } = {}) {
  let l = items.filter(Boolean); l = l.filter((x, i) => x !== '-' || (i && i < l.length - 1 && l[i - 1] !== '-')); while (l[0] === '-') l.shift(); while (l[l.length - 1] === '-') l.pop(); if (!l.length) return;
  const m = $('#menu'), h = $('#menuHoja'); h.innerHTML = ''; h.style.left = h.style.top = '';
  if (titulo) { const t = document.createElement('div'); t.className = 'tit'; t.textContent = titulo; h.append(t); }
  const rej = l.filter(x => x.g); if (rej.length) { l = l.filter(x => !x.g); const g = document.createElement('div'); g.className = 'rej'; for (const it of rej) { const b = document.createElement('button'); b.innerHTML = ic(it.ic) + `<span>${esc(it.t)}</span>`; b.onclick = () => { buzz(); cerrarMenu(); it.fn(); }; g.append(b); } h.append(g); while (l[0] === '-') l.shift(); }
  for (const it of l) { if (it === '-') { h.append(document.createElement('hr')); continue; } const b = document.createElement('button'); b.setAttribute('role', 'menuitem'); if (it.mal) b.className = 'mal'; b.innerHTML = ic(it.ic || 'chevron-right') + `<span>${esc(it.t)}${it.d ? `<small>${esc(it.d)}</small>` : ''}</span>`; b.onclick = () => { buzz(); cerrarMenu(); it.fn(); }; h.append(b); }
  const globo = !!ancla && innerWidth >= 720 && !TACTIL; m.classList.toggle('globo', globo); m.classList.add('open'); h.scrollTop = 0;
  if (globo) { const r = ancla.getBoundingClientRect(), w = h.offsetWidth, a = h.offsetHeight; h.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left)) + 'px'; h.style.top = (r.bottom + a + 14 < innerHeight ? r.bottom + 6 : Math.max(8, r.top - a - 6)) + 'px'; h.querySelector('button').focus({ preventScroll: true }); }
}
function cerrarMenu() { $('#menu').classList.remove('open'); }
$('#menu').addEventListener('click', e => { if (e.target.id === 'menu') cerrarMenu(); });

/* vistas completas: tapan la conversación (o se ponen al costado en pantallas anchas) y tienen su propio botón de volver */
function vista(id, titulo, { atras } = {}) {
  let v = document.getElementById(id);
  if (!v) { v = document.createElement('section'); v.className = 'vista'; v.id = id; v.setAttribute('aria-label', titulo); v.innerHTML = `<div class="vCab"><button class="ib vAtras" aria-label="Volver">${ic('chevron-left')}</button><h2></h2><span class="vAcc" style="display:flex"></span></div><div class="vCuerpo"></div>`; $('#vistas').append(v); v.querySelector('.vAtras').onclick = () => { buzz(); v._atras(); }; }
  const o = { el: v, cuerpo: v.querySelector('.vCuerpo'), acc: v.querySelector('.vAcc'), titulo(t) { v.querySelector('h2').textContent = t; }, abrir() { cerrarPanel(); $('#toast').classList.remove('show'); const a = $('.vista.open'); if (a !== v) v._ant = a && a._ant !== v ? a : null; $$('.vista.open').forEach(x => { if (x !== v) x.classList.remove('open'); }); v.classList.add('open'); document.body.classList.toggle('conDoc', id === 'vDoc'); }, cerrar() { v.classList.remove('open'); const a = v._ant; v._ant = null; document.body.classList.toggle('conDoc', !!a && a.id === 'vDoc'); if (a) { a.classList.add('open'); if (a._refresca) a._refresca(); } else if (enInicio()) renderInicio(); }, get abierta() { return v.classList.contains('open'); } };
  v._atras = atras || (() => o.cerrar()); o.titulo(titulo); return o;
}
/* al enviar un mensaje se cierran; en pantalla ancha el documento se queda al costado para verlo cambiar */
function cerrarVistas(suave) { $$('.vista.open').forEach(v => { if (suave && v.id === 'vDoc' && innerWidth >= 1240) return; if (v._cierra) v._cierra(); v._ant = null; v.classList.remove('open'); if (v.id === 'vDoc') document.body.classList.remove('conDoc'); }); }

/* módulos grandes: se cargan la primera vez que se usan y reciben lo que necesitan de la app */
const MODS = {}, YA = {};
const mod = n => MODS[n] || (MODS[n] = import('./' + n + '.js' + VER).then(m => (YA[n] = m.make(CTX))).catch(e => { delete MODS[n]; toast('No pude abrir esa parte: ' + (e.message || e), 4500); throw e; }));
const CTX = {
  $, $$, esc, ic, uid, buzz, toast, menu, hoja, vista, cerrarVistas, DB, Net, isNative, IS_IOS, saveBlob, saveS, md, copiar, compartirTexto, textoSimple, formulas, kb: b => kb(b), foldTxt: t => foldTxt(t), get Rem() { return Rem; }, decir, emote, mod, hacer, anotar,
  get S() { return S; }, get P() { return P; }, get M() { return M; }, get MODES() { return MODES; }, get FM() { return FM; }, get chat() { return chat; }, get Speaker() { return Speaker; }, get Voice() { return Voice; }, get VZ() { return VZ; },
  cargarFM: () => fmListo, pregunta, providerReady, vetado, esPriv, elegir, send: (...a) => send(...a), nueva, loadChat: (...a) => loadChat(...a), addMsg: (...a) => addMsg(...a), botSay: (...a) => botSay(...a), acciones, renderInicio, textoBot: (el, t) => { pintarBot(el, t); scrollDown(); }, renderNext: (el, l) => renderNext(el, l), renderHist: () => renderHist(), porRepasar, openRem, openSheet, whenTxt, EX: () => EX(), BIB: () => BIB(), PDFX: () => PDFX(), openPdf: o => openPdf(o), deliver: (...a) => deliver(...a), splitSentences, VER,
  nube: () => cargarNube(), nombreEquipo: () => ESTE.n, instalada: () => instalada(), trasUnir, loadJS: s => loadJS(s), cerrarHoja, abrirPanel, enTodos, get Cam() { return Cam; }
};

/* ---------- panel ---------- */
function abrirPanel() { if (innerWidth >= 900) { S.sinPanel = false; saveS(); document.body.classList.remove('sinPanel'); medirTodo(); return; } renderHist(); document.body.classList.add('conPanel'); }
function cerrarPanel() { document.body.classList.remove('conPanel'); }
const medirTodo = () => ['#lugar', '#vLugar'].forEach(q => medirLugar($(q)));
$('#btnMenu').onclick = () => { buzz(); abrirPanel(); };
$('#btnCierraPanel').onclick = () => { buzz(); if (innerWidth >= 900) { S.sinPanel = true; saveS(); document.body.classList.add('sinPanel'); medirTodo(); } else cerrarPanel(); };
$('#velo').onclick = () => cerrarPanel();
$('#btnSet').onclick = () => { buzz(); openSheet('setSheet'); };
$('#btnRem').onclick = () => { buzz(); cerrarPanel(); openRem(); };
$('#btnNew').onclick = $('#btnNew2').onclick = () => { buzz(); nueva(); };
$('#btnBuscar').onclick = () => { buzz(); cerrarPanel(); abrirBuscador(); };
$$('#panel [data-ir]').forEach(b => b.onclick = () => { buzz(); hacer('ir:' + b.dataset.ir); });
$('#btnMasChat').onclick = e => { buzz(); menuChat(chat.id, e.currentTarget); };
$('#tplGo').onclick = () => { buzz(); runTpl(); };
$('#remAdd').onclick = async () => { buzz(); const t = $('#remText').value.trim(), v = $('#remAt').value; if (!t) { toast('Escribe qué quieres recordar'); return; } const at = new Date(v).getTime(); if (!isFinite(at)) { toast('Elige día y hora'); return; } if (at < Date.now()) { toast('Esa hora ya pasó'); return; } await Rem.add(t, at); $('#remText').value = ''; renderRem(); toast('Anotado'); };
$('#remIcs').onclick = () => { buzz(); remIcs(); };
$('#remPerm').onclick = async () => { buzz(); try { const r = await Notification.requestPermission(); toast(r === 'granted' ? 'Avisos activados mientras Colita esté abierta' : 'No se activaron los avisos'); } catch (e) {} renderRem(); };
$$('#talk button').forEach(b => b.onclick = () => { buzz(); setTalk(b.dataset.t); });

/* lista de conversaciones: un índice liviano en memoria para no releer las fotos de todos los chats */
const HIST = {
  l: null, ver: 40,
  de: c => ({ id: c.id, t: c.title, m: c.mode, u: c.updated || 0, f: !!c.fijo, n: (c.messages || []).length }),
  cargar() { return this.p || (this.p = new Promise(ok => { const o = []; const r = DB.db.transaction('chats', 'readonly').objectStore('chats').openCursor(); r.onsuccess = () => { const c = r.result; if (c) { o.push(this.de(c.value)); c.continue(); } else { const ya = new Map((this.l || []).map(x => [x.id, x])); this.l = [...ya.values(), ...o.filter(x => !ya.has(x.id))]; ok(this.l); } }; r.onerror = () => { this.l = this.l || []; ok(this.l); }; })); },
  poner(c) { if (!this.l) this.l = []; const e = this.de(c), i = this.l.findIndex(x => x.id === c.id); if (i < 0) this.l.push(e); else this.l[i] = e; },
  quitar(id) { if (this.l) this.l = this.l.filter(x => x.id !== id); }
};
{ const g = DB.saveChat, d = DB.delChat; DB.saveChat = c => { HIST.poner(c); return g(c); }; DB.delChat = id => { HIST.quitar(id); return d(id); }; }
/* cada cosa que se guarda avisa al motor que empareja tus equipos */
const DE_QUE = { settings: 'ajustes', profile: 'mem', memory: 'mem', reminders: 'mem', tarjetas: 'tarjetas', minutas: 'minutas', progreso: 'progreso' };
function avisaNube(k) { if (DE_QUE[k]) NUBE.sucio(DE_QUE[k]); else if (k.startsWith('doc:')) NUBE.sucio('doc', k.slice(4)); else if (k.startsWith('biblio:') && k !== 'biblio:fallos') NUBE.sucio('bib'); }
{ const g = DB.set, d = DB.del, c = DB.saveChat, x = DB.delChat; DB.set = async (k, v) => { const r = await g(k, v); avisaNube(k); return r; }; DB.del = async k => { const r = await d(k); avisaNube(k); return r; }; DB.saveChat = async o => { const r = await c(o); NUBE.sucio('chat', o.id); return r; }; DB.delChat = async id => { const r = await x(id); NUBE.sucio('chat', id); return r; }; }
async function renderHist() {
  if (innerWidth < 900 && !document.body.classList.contains('conPanel') && HIST.l) { /* el panel está cerrado: se dibuja al abrirlo */ }
  await HIST.cargar(); const L = $('#histList'), l = HIST.l.filter(c => c.n).sort((a, b) => b.u - a.u);
  if (!l.length) { L.innerHTML = '<div class="vacio">Aquí van a quedar tus conversaciones.</div>'; return; }
  const h0 = new Date(); h0.setHours(0, 0, 0, 0); const d = u => (h0.getTime() - u) / 86400e3, G = [['Fijadas', c => c.f], ['Hoy', c => c.u >= h0.getTime()], ['Ayer', c => d(c.u) <= 1], ['Últimos 7 días', c => d(c.u) <= 7], ['Últimos 30 días', c => d(c.u) <= 30], ['Antes', () => true]], ya = new Set(); let s = '', n = 0;
  for (const [t, f] of G) { const x = l.filter(c => !ya.has(c.id) && f(c)); x.forEach(c => ya.add(c.id)); const v = x.slice(0, Math.max(0, HIST.ver - n)); if (!v.length) continue; n += v.length; s += `<h3>${t}</h3>` + v.map(c => `<div class="it${chat && chat.id === c.id ? ' on' : ''}" data-id="${esc(c.id)}"><button><i class="cubo" data-c="${(MODES[c.m] || MODES.libre).acc}"></i><span>${esc(c.t || 'Sin título')}</span></button><button class="ib" data-mas aria-label="Opciones">${ic('ellipsis', 'ch')}</button></div>`).join(''); }
  if (l.length > n) s += '<button class="btn" id="histMas" style="margin:12px 10px;width:calc(100% - 20px)">Ver más</button>';
  L.innerHTML = s; const v = $('#histMas'); if (v) v.onclick = () => { HIST.ver += 60; renderHist(); };
}
$('#histList').addEventListener('click', e => { const it = e.target.closest('.it'); if (!it) return; buzz(); if (e.target.closest('[data-mas]')) { menuChat(it.dataset.id, e.target.closest('[data-mas]')); return; } cerrarPanel(); loadChat(it.dataset.id); });
async function menuChat(id, ancla) {
  const c = chat && chat.id === id ? chat : await DB.chat(id); if (!c) return; const guardar = () => DB.saveChat(c).then(renderHist);
  menu([
    { ic: c.fijo ? 'pin-off' : 'pin', t: c.fijo ? 'Dejar de fijar' : 'Fijar arriba', fn: () => { c.fijo = !c.fijo; guardar(); } },
    { ic: 'pencil', t: 'Cambiar el nombre', fn: () => { const t = prompt('Nombre de la conversación', c.title || ''); if (t && t.trim()) { c.title = t.trim().slice(0, 90); guardar(); } } },
    '-',
    { ic: 'file-text', t: 'Guardar como documento', fn: async () => { const D = await mod('documentos'); D.abrir(await D.crear({ titulo: c.title || 'Conversación', md: charlaMd(c), chat: c.id })); } },
    { ic: 'layers', t: 'Hacer tarjetas de repaso', fn: async () => (await mod('tarjetas')).crearDe(charlaMd(c), c.title) },
    { ic: 'share-2', t: 'Compartir como texto', fn: () => compartirTexto(charlaMd(c)) },
    '-',
    { ic: 'trash-2', t: 'Eliminar', mal: true, fn: async () => { if (!confirm(`¿Eliminar «${c.title || 'esta conversación'}»?${enTodos()} No se puede deshacer.`)) return; await DB.delChat(id); if (chat && chat.id === id) await newChat(); renderHist(); toast('Conversación eliminada'); } }
  ], { ancla, titulo: c.title || 'Conversación' });
}
/* la conversación entera en Markdown, para exportarla */
function charlaMd(c) { const yo = P.name || 'Tú'; return `# ${c.title || 'Conversación'}\n\n*${(MODES[c.mode] || {}).label || ''}, ${new Date(c.updated).toLocaleDateString('es-PE', { day: 'numeric', month: 'long', year: 'numeric' })}*\n\n` + c.messages.filter(m => !m.hidden && m.content).map(m => m.role === 'user' ? `**${yo}:** ${m.show || m.content}` : m.content).join('\n\n'); }

/* buscador: conversaciones, documentos, normas, tarjetas y acciones */
async function abrirBuscador() { cerrarPanel(); (await mod('buscador')).abrir(); }
document.addEventListener('keydown', e => {
  const k = e.key.toLowerCase(), cmd = e.ctrlKey || e.metaKey;
  if (cmd && k === 'k') { e.preventDefault(); abrirBuscador(); return; }
  if (cmd && e.shiftKey && k === 'o') { e.preventDefault(); nueva(); return; }
  if (cmd && k === 'b' && !e.target.closest('[contenteditable]') && innerWidth >= 900) { e.preventDefault(); $(S.sinPanel ? '#btnMenu' : '#btnCierraPanel').click(); return; }
  if (cmd && e.shiftKey && k === 'v') { e.preventDefault(); VZ.abierta ? VZ.cerrar() : VZ.abrir(); return; }
  if (e.key === 'Escape') { if (cerrarEncima()) e.preventDefault(); return; }
  // escribir en cualquier parte lleva el cursor a la barra
  if (!cmd && !e.altKey && e.key.length === 1 && e.key !== ' ' && !e.target.closest('input,textarea,select,button,[contenteditable],[tabindex]') && !document.querySelector('.sheet.open,.vista.open,#buscador.open,#vozView.open,#pdfView.open,#camView.open,#menu.open')) txt.focus();
});
/* cierra lo que esté más arriba; sirve para Escape y para el botón Atrás de Android. Devuelve si cerró algo */
function cerrarEncima() {
  if ($('#menu').classList.contains('open')) { cerrarMenu(); return true; }
  const te = $('#tele'); if (te) { te._fin(); return true; }
  const b = $('#buscador'); if (b.classList.contains('open')) { b.classList.remove('open'); return true; }
  const v = document.querySelector('.pxViewer'); if (v && v._close) { v._close(); return true; }
  const d = document.querySelector('.pxDlg'); if (d) { const x = d.querySelector('[data-x]'); if (x) x.click(); else d.remove(); return true; }
  if (VZ.abierta) { VZ.cerrar(); return true; }
  if (Cam.on) { if ($('#camRes').classList.contains('show')) { Cam.hideRes(); Cam.paused = false; Cam.hint(); } else Cam.close(); return true; }
  for (const [q, x] of [['#pxAnn.open', '#pxAnX'], ['#pxEd.open', '#pxEdBack'], ['#pdfView.open', '#pxClose']]) { const el = document.querySelector(q); if (el) { el.querySelector(x).click(); return true; } }
  const s = [...document.querySelectorAll('.sheet.open')].pop(); if (s) { if (s.id === 'welSheet') return false; if (s.id === 'setSheet' && innerWidth < 720 && s.querySelector('.detalle')) { verAjuste(null); return true; } cerrarHoja(s); return true; }
  if (document.body.classList.contains('conPanel')) { cerrarPanel(); return true; }
  const w = document.querySelector('.vista.open'); if (w) { w._atras(); return true; }
  return false;
}

/* ---------- voz de Colita y tema ---------- */
function setSpeak(on, quiet) {
  S.autoSpeak = !!on; saveS();
  for (const q of ['#btnVoice', '#vSon']) { const b = $(q); b.classList.toggle('off', !on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); b.innerHTML = ic(on ? 'volume-2' : 'volume-x'); b.title = on ? 'Colita habla (toca para silenciarla)' : 'Colita en silencio (toca para que hable)'; }
  if ($('#sAutoSpeak')) $('#sAutoSpeak').checked = !!on;
  if (!on) { Speaker.stop(); if (Live.on) Live.stopPlayback(); if (!thinking) face('idle', Live.on ? 'En vivo: solo texto' : MODES[S.mode].status); }
  if (!quiet) toast(on ? 'Colita vuelve a hablar' : 'Colita en silencio: solo te escribe');
}
$('#btnVoice').onclick = () => { buzz(); Voice.unlock(); setSpeak(!S.autoSpeak); };

const THEME_BAR = { negro: '#000000', claro: '#ffffff', neon: '#020804' };
const CLARO = matchMedia('(prefers-color-scheme: light)');
const temaReal = () => S.theme === 'auto' ? (CLARO.matches ? 'claro' : 'negro') : THEME_BAR[S.theme] ? S.theme : 'negro';
function applyTheme(t) {
  if (t !== 'auto' && !THEME_BAR[t]) t = 'negro';
  S.theme = t; const r = temaReal();
  if (r === 'negro') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = r;
  try { localStorage.setItem('colita-theme', t); } catch (e) {}
  $$('#themeSeg button').forEach(b => b.classList.toggle('on', b.dataset.theme === t));
  document.body.classList.toggle('tiraIos', IS_IOS && !!navigator.standalone && r === 'claro');
  barraEstado(); if (ESC && enInicio()) pintarLugar($('#lugar'), MODES[S.mode].escena);
}
$$('#themeSeg button').forEach(b => b.onclick = () => { buzz(); applyTheme(b.dataset.theme); saveS(); });
const alCambiar = () => { if (S.theme === 'auto') applyTheme('auto'); }; CLARO.addEventListener ? CLARO.addEventListener('change', alCambiar) : CLARO.addListener && CLARO.addListener(alCambiar);

const FONT_PX = { chica: '14px', normal: '16px', grande: '18px', xl: '21px' };
function applyFont(f) {
  if (!FONT_PX[f]) f = 'normal';
  S.fontSize = f;
  document.documentElement.style.setProperty('--fs', FONT_PX[f]);
  try { localStorage.setItem('colita-fs', f); } catch (e) {}
  $$('#fontSeg button').forEach(b => b.classList.toggle('on', b.dataset.fs === f));
}
$$('#fontSeg button').forEach(b => b.onclick = () => { buzz(); applyFont(b.dataset.fs); saveS(); scrollDown(); });

/* ---------- ajuste al área visible (teclado, barras del sistema, rotación) ---------- */
function fitViewport() {
  const vv = window.visualViewport;
  const h = vv ? vv.height : window.innerHeight;
  const root = document.documentElement.style;
  // teclado abierto: el área visible quedó bastante más baja que la ventana, o hay un campo enfocado y la ventana se encogió
  const ae = document.activeElement;
  const typing = ae && (ae.tagName === 'TEXTAREA' || ae.isContentEditable || (ae.tagName === 'INPUT' && !/checkbox|range|file/.test(ae.type)));
  // sin teclado manda la ventana completa: algunos Android (MIUI/HyperOS) dejan una medida vieja al volver a la app
  const full = window.innerHeight;
  const hh = !typing && h < full - 2 ? full : h;
  if (hh < 160) return;   // medida transitoria (animación de ventana), se ignora
  root.setProperty('--app-h', Math.round(hh) + 'px');
  root.setProperty('--app-y', Math.round(typing && vv ? vv.offsetTop : 0) + 'px');
  const kb = typing && (window.innerHeight - h > 120 || (fitViewport.base && fitViewport.base - window.innerHeight > 120));
  if (!typing) fitViewport.base = Math.max(fitViewport.base || 0, window.innerHeight);
  document.body.classList.toggle('kb', !!kb);
  if (vv && !vv.offsetTop && window.scrollY) window.scrollTo(0, 0);
}
if (window.visualViewport) { visualViewport.addEventListener('resize', fitViewport); visualViewport.addEventListener('scroll', fitViewport); }
window.addEventListener('resize', fitViewport);
window.addEventListener('orientationchange', () => { fitViewport.base = 0; setTimeout(fitViewport, 300); });
document.addEventListener('focusin', () => setTimeout(fitViewport, 50));
document.addEventListener('focusout', () => setTimeout(fitViewport, 120));
/* al volver a la app, al salir de pantalla dividida o tras girar, el sistema avisa tarde: se mide varias veces */
const refit = () => [0, 120, 350, 800].forEach(t => setTimeout(fitViewport, t));
document.addEventListener('visibilitychange', () => { if (!document.hidden) { fitViewport.base = 0; refit(); } });
window.addEventListener('pageshow', refit); window.addEventListener('focus', refit);
if (window.ResizeObserver) new ResizeObserver(() => fitViewport()).observe(document.documentElement);
fitViewport();

/* ---------- ajustes: lista a la izquierda, detalle a la derecha (en el celular, uno por vez) ---------- */
function verAjuste(s) {
  const c = $('#setSheet .ajustes'); if (!s) { c.classList.remove('detalle'); s = innerWidth >= 720 ? 'ver' : null; $('#setTit').textContent = 'Ajustes'; if (!s) return; } else c.classList.add('detalle');
  $$('#setPan > section').forEach(x => x.classList.toggle('on', x.dataset.s === s)); $$('#setNav button').forEach(b => b.classList.toggle('on', b.dataset.s === s));
  const b = $(`#setNav [data-s="${s}"] b`); if (b && c.classList.contains('detalle')) $('#setTit').textContent = b.textContent; $('#setPan').scrollTop = 0; if (s === 'modos') renderModosAjuste(); if (s === 'cupo') renderCupo(); if (s === 'equipos') mod('equipos').then(m => m.pintar()).catch(() => {});
}
$$('#setNav button').forEach(b => b.onclick = () => { buzz(); verAjuste(b.dataset.s); });
$('#setAtras').onclick = () => { buzz(); verAjuste(null); };
/* modos propios */
const COLORES = ['ambar', 'naranja', 'azul', 'turquesa', 'rosa', 'violeta'], ROPAS = { collar: 'Collar', casco: 'Casco y chaleco', bombin: 'Sombrero', astro: 'Traje espacial', taller: 'Lentes y mandil' };
const SUGERIDOS = [{ nombre: 'Taller electrónico', desc: 'Diagnóstico de TV, laptops y audio', escena: 'taller', ropa: 'taller', acc: 'violeta', reglas: 'Eres compañera de taller de un técnico que repara televisores, laptops, equipos de audio y electrodomésticos. Pide primero el síntoma, el modelo y qué mediciones ya hizo. Guía el diagnóstico en orden: seguridad (descargar condensadores, aislar la red), fuente, señales, componentes. Da valores esperados y el siguiente punto a medir. No inventes códigos ni pines de una placa: si no los conoces, pide el diagrama.', inicio: ['Un TV enciende el led pero no da imagen', 'Una laptop no carga la batería', 'Un equipo de audio hace zumbido'] },
  { nombre: 'Guiones y videos', desc: 'Reels, charlas e historias que enganchan', escena: 'calle', ropa: 'collar', acc: 'rosa', reglas: 'Eres guionista de videos cortos y charlas. Pregunta primero para quién es, cuánto dura y qué debe hacer la persona al terminar. Entrega el guion en una tabla con tiempo, lo que se ve, lo que se dice y el texto en pantalla. Los tres primeros segundos plantean una pregunta o muestran el momento de más tensión. Frases cortas que se puedan decir de corrido. Si el tema es de seguridad, usa un caso posible y no inventes cifras ni accidentes reales.', inicio: ['Guion de 30 segundos sobre carga suspendida', 'Dame 5 ganchos para un reel de ciencia', 'Convierte esta charla en un video de un minuto'] }];
function renderModosAjuste() {
  const l = S.modos || [], c = $('#modosLista');
  c.innerHTML = (l.length ? l.map(m => `<div class="remRow" data-id="${esc(m.id)}"><div class="t"><b><i class="cubo" data-c="${m.acc}" style="display:inline-block;margin-right:9px"></i>${esc(m.nombre)}</b><small>${esc(m.desc || '')}</small></div><div class="a"><button data-a="ed">Editar</button><button data-a="del">Borrar</button></div></div>`).join('') : '') + `<div class="btns"><button class="btn pri" id="moNuevo">${ic('plus', 'ch')}Crear un modo</button></div>` + (sg => sg.length ? '<h3>Listos para usar</h3>' + sg.map(s => `<div class="remRow"><div class="t"><b><i class="cubo" data-c="${s.acc}" style="display:inline-block;margin-right:9px"></i>${esc(s.nombre)}</b><small>${esc(s.desc)}</small></div><div class="a"><button data-sug="${SUGERIDOS.indexOf(s)}">Agregar</button></div></div>`).join('') : '')(SUGERIDOS.filter(s => !l.some(m => m.nombre === s.nombre)));
  $('#moNuevo').onclick = () => { buzz(); editarModo(null); };
  c.querySelectorAll('[data-sug]').forEach(b => b.onclick = () => { buzz(); guardarModo({ ...SUGERIDOS[+b.dataset.sug], id: 'm_' + uid() }); renderModosAjuste(); toast('Modo agregado. Lo encuentras arriba, junto al nombre del modo.'); });
  c.querySelectorAll('.remRow[data-id] [data-a]').forEach(b => b.onclick = () => { buzz(); const m = l.find(x => x.id === b.closest('.remRow').dataset.id); if (b.dataset.a === 'ed') return editarModo(m); if (!confirm(`¿Borrar el modo «${m.nombre}»?${enTodos()} Sus conversaciones se quedan.`)) return; S.modos = l.filter(x => x !== m); saveS(); delete M[m.id]; saveM(); const era = S.mode === m.id; cargarModos(); if (era) newChat(); renderModes(); renderModosAjuste(); });
}
function guardarModo(m) { S.modos = [...(S.modos || []).filter(x => x.id !== m.id), m]; saveS(); cargarModos(); renderModes(); if (S.mode === m.id && enInicio()) renderInicio(); }
async function editarModo(m) {
  const n = m ? { ...m } : { id: 'm_' + uid(), nombre: '', desc: '', reglas: '', escena: 'ribera', ropa: 'collar', acc: 'violeta', priv: false, inicio: [] }; await escListo;
  const c = hoja(m ? 'Editar modo' : 'Nuevo modo', `<label for="moN" style="margin-top:0">Nombre</label><input type="text" id="moN" maxlength="28" autocomplete="off" placeholder="Ej.: Residuos sólidos"><label for="moD">En pocas palabras</label><input type="text" id="moD" maxlength="60" autocomplete="off" placeholder="Ej.: Punto verde y manifiestos"><label for="moR">¿Qué debe saber y cómo debe responder Colita?</label><textarea id="moR" rows="6" maxlength="3000" placeholder="Escríbelo como si le dieras instrucciones a una persona nueva en el equipo."></textarea><label for="moI">Frases para empezar (una por línea, opcional)</label><textarea id="moI" rows="3"></textarea><label>Lugar</label><div class="lugares">${Object.entries(ESC.ESCENAS).map(([k, t]) => `<button data-e="${k}">${ESC.escena(k)}${t}</button>`).join('')}</div><label for="moT">Traje</label><select id="moT">${Object.entries(ROPAS).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select><label>Color</label><div class="colores">${COLORES.map(k => `<button data-c="${k}" aria-label="${k}"><i class="cubo" data-c="${k}"></i></button>`).join('')}</div><div class="sw" style="margin-top:12px"><span>Trata datos del trabajo<small>No usa Gemini ni Mistral gratis</small></span><input type="checkbox" id="moP"></div><div class="btns"><button class="btn pri" id="moG">Guardar modo</button></div>`);
  $('#moN').value = n.nombre; $('#moD').value = n.desc; $('#moR').value = n.reglas; $('#moI').value = (n.inicio || []).join('\n'); $('#moT').value = n.ropa; $('#moP').checked = !!n.priv;
  const marca = () => { c.querySelectorAll('[data-e]').forEach(b => b.classList.toggle('on', b.dataset.e === n.escena)); c.querySelectorAll('.colores button').forEach(b => b.classList.toggle('on', b.dataset.c === n.acc)); }; marca();
  c.querySelectorAll('[data-e]').forEach(b => b.onclick = () => { buzz(); n.escena = b.dataset.e; marca(); }); c.querySelectorAll('.colores button').forEach(b => b.onclick = () => { buzz(); n.acc = b.dataset.c; marca(); });
  $('#moG').onclick = () => { buzz(); n.nombre = $('#moN').value.trim(); n.reglas = $('#moR').value.trim(); if (!n.nombre) { toast('Ponle un nombre'); $('#moN').focus(); return; } if (n.reglas.length < 12) { toast('Cuéntale a Colita qué hacer en este modo'); $('#moR').focus(); return; } n.desc = $('#moD').value.trim(); n.inicio = $('#moI').value.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 4); n.ropa = $('#moT').value; n.priv = $('#moP').checked; guardarModo(n); cerrarHoja($('#hojaX')); renderModosAjuste(); toast('Modo guardado'); };
}
function fillSettings() {
  $('#sInstr').value = S.instr || ''; $('#sVocab').value = S.vocab || ''; renderDict();
  $('#teclas').innerHTML = [['Ctrl K', 'Buscar en todo'], ['Ctrl Mayús O', 'Conversación nueva'], ['Ctrl Mayús V', 'Conversar por voz'], ['Ctrl B', 'Mostrar u ocultar el panel'], ['/', 'Plantillas y herramientas'], ['Flecha arriba', 'Editar tu último mensaje'], ['Esc', 'Cerrar lo que está encima']].map(([k, t]) => `<div style="display:flex;justify-content:space-between;gap:12px;padding:7px 0;border-bottom:1px solid var(--line)"><span>${t}</span><kbd style="display:inline-block">${k}</kbd></div>`).join('');
  $('#sName').value = P.name; $('#sAbout').value = P.about;
  $('#sProv').innerHTML = Object.entries(PROVIDERS).map(([k, p]) => `<option value="${k}">${p.label}</option>`).join('');
  $('#sProv').value = S.provider;
  renderProvFields();
  $('#sFbProv').innerHTML = Object.entries(PROVIDERS).map(([k, p]) => `<option value="${k}"${k === S.fbProv ? ' selected' : ''}>${p.label}</option>`).join('');
  $('#sLiveModel').innerHTML = LIVE_MODELS.map(m => `<option${m === S.live.model ? ' selected' : ''}>${m}</option>`).join('');
  $('#sLiveCustom').value = S.live.custom || '';
  $('#sLiveVoice').innerHTML = LIVE_VOICES.map(([v, d]) => `<option value="${v}"${v === S.live.voice ? ' selected' : ''}>${v} · ${d}</option>`).join('');
  $('#sLiveMute').checked = !!S.live.mute;
  $('#sFallback').checked = S.fallback; $('#sAutoSpeak').checked = S.autoSpeak; $('#sHaptics').checked = S.haptics;
  $('#sRate').value = S.rate; $('#oRate').textContent = (+S.rate).toFixed(2);
  $('#sPitch').value = S.pitch; $('#oPitch').textContent = (+S.pitch).toFixed(2);
  $('#sLang').value = S.lang;
  const opts = (lang, cur) => {
    const vs = Voice.list.filter(v => v.lang && v.lang.toLowerCase().startsWith(lang));
    const auto = Voice.pick(lang);
    return `<option value="">Automática${auto ? ' (' + esc(auto.name) + ')' : ''}</option>` + vs.map(v => `<option value="${esc(v.name)}"${v.name === cur ? ' selected' : ''}>${esc(v.name)} · ${v.lang}</option>`).join('');
  };
  $('#sVoice').innerHTML = opts('es', S.voice); $('#sVoiceEn').innerHTML = opts('en', S.voiceEn);
    $$('#fontSeg button').forEach(b => b.classList.toggle('on', b.dataset.fs === (S.fontSize || 'normal')));
  $$('#thinkSeg button').forEach(b => b.classList.toggle('on', b.dataset.k === (S.think || 'auto')));
  $('#sPriv').checked = S.priv !== false; renderCupo(); renderEnlace();
  $('#sWeb').checked = S.web !== false; $('#sRoute').checked = S.route !== false; $('#sAutoSave').checked = !!S.autoSave;
  renderSaveHint();
  renderMem();
}
function renderSaveHint() {
  $('#saveHint').textContent = isNative
    ? (S.autoSave ? 'Cada PDF nuevo se copia solo a Documentos/Colita. Si Android lo bloquea, Colita te lo dice y te abre la hoja de compartir.' : 'Con esto apagado, tú decides con el botón Guardar de cada PDF. Todos quedan además en Mis PDF dentro de Colita.')
    : IS_IOS ? 'En iPhone el sistema pide un toque para guardar: usa "Guardar en Archivos" en la tarjeta de cada PDF. Todos quedan además en Mis PDF dentro de Colita.'
    : (S.autoSave ? 'Cada PDF nuevo se descarga solo a tus descargas.' : 'Todos tus PDF quedan en Mis PDF dentro de Colita; usa Guardar para sacarlos al teléfono.');
  Net.readiness().then(r => { $('#offHint').textContent = r.txt; $('#offHint').style.color = r.ok ? '' : 'var(--amber2)'; });
}
function renderProvFields() {
  const p = $('#sProv').value; const pv = PROVIDERS[p];
  const field = k => { const v = PROVIDERS[k];
    return `<label for="key-${k}">${v.label}${k === S.provider ? ' · principal' : ''}</label><input type="password" id="key-${k}" data-k="${k}" value="${esc(S.keys[k] || '')}" autocomplete="off" placeholder="Pega tu key">
      <div class="hint">La consigues en <a href="https://${v.keyHint}" target="_blank" rel="noopener">${v.keyHint}</a>.</div>`; };
  const free = Object.keys(PROVIDERS).filter(k => PROVIDERS[k].free), paid = Object.keys(PROVIDERS).filter(k => !PROVIDERS[k].free);
  $('#provFields').innerHTML = free.map(field).join('') +
    `<details${paid.some(k => S.keys[k] || k === S.provider) ? ' open' : ''}><summary>Proveedores de pago</summary>${paid.map(field).join('')}</details>`;
  const cur = S.model[p] || pv.models[0];
  $('#sModel').innerHTML = pv.models.map(m => `<option${m === cur ? ' selected' : ''}>${m}</option>`).join('');
  $('#sModelCustom').value = S.custom[p] || '';
  $$('#provFields input').forEach(i => { i.oninput = () => { S.keys[i.dataset.k] = i.value.trim(); saveS(); setBadge(); }; i.onkeydown = () => buzz(4); });
}
$('#sProv').onchange = () => { S.provider = $('#sProv').value; saveS(); renderProvFields(); setBadge(); };
$('#sModel').onchange = () => { S.model[$('#sProv').value] = $('#sModel').value; saveS(); setBadge(); };
$('#sModelCustom').oninput = () => { S.custom[$('#sProv').value] = $('#sModelCustom').value.trim(); saveS(); setBadge(); };
$('#sName').oninput = () => { P.name = $('#sName').value.trim(); saveP(); };
$('#sAbout').oninput = () => { P.about = $('#sAbout').value.trim(); saveP(); };
$('#sInstr').oninput = () => { S.instr = $('#sInstr').value.trim().slice(0, 1500); saveS(); };
$('#sVocab').oninput = () => { S.vocab = $('#sVocab').value.trim().slice(0, 400); saveS(); };
function renderDict() {
  $$('#dictSeg button').forEach(b => b.classList.toggle('on', b.dataset.d === (S.dict || 'sistema')));
  $('#dictHint').textContent = S.dict === 'preciso' ? 'Usa Whisper con tu key de Groq: entiende mejor los términos técnicos y las palabras que anotes abajo. Necesita internet y gasta de las 2 horas de audio gratis al día.' : 'Usa el dictado de tu teléfono. Es inmediato, pero le cuestan los términos técnicos.';
}
$$('#dictSeg button').forEach(b => b.onclick = () => { buzz(); if (b.dataset.d === 'preciso' && !S.keys.groq) { toast('El dictado preciso necesita tu key de Groq'); return; } S.dict = b.dataset.d; saveS(); renderDict(); });
$('#sFallback').onchange = e => { S.fallback = e.target.checked; saveS(); };
$('#sFbProv').onchange = e => { S.fbProv = e.target.value; saveS(); };
$('#sLiveModel').onchange = e => { S.live.model = e.target.value; saveS(); };
$('#sLiveCustom').oninput = e => { S.live.custom = e.target.value.trim(); saveS(); };
$('#sLiveVoice').onchange = e => { S.live.voice = e.target.value; saveS(); };
$('#sLiveMute').onchange = e => { S.live.mute = e.target.checked; saveS(); };
$('#sAutoSpeak').onchange = e => setSpeak(e.target.checked, true);
$('#sHaptics').onchange = e => { S.haptics = e.target.checked; saveS(); };
$$('#thinkSeg button').forEach(b => b.onclick = () => { buzz(); S.think = b.dataset.k; saveS(); $$('#thinkSeg button').forEach(x => x.classList.toggle('on', x === b)); });
$('#sWeb').onchange = e => { S.web = e.target.checked; saveS(); };
$('#sAutoSave').onchange = e => { S.autoSave = e.target.checked; saveS(); renderSaveHint(); };
$('#sRoute').onchange = e => { S.route = e.target.checked; saveS(); };
$('#sRate').oninput = e => { S.rate = +e.target.value; $('#oRate').textContent = S.rate.toFixed(2); saveS(); };
$('#sPitch').oninput = e => { S.pitch = +e.target.value; $('#oPitch').textContent = S.pitch.toFixed(2); saveS(); };
$('#sVoice').onchange = e => { S.voice = e.target.value; saveS(); };
$('#sVoiceEn').onchange = e => { S.voiceEn = e.target.value; saveS(); };
$('#sLang').onchange = e => { S.lang = e.target.value; saveS(); };
$$('.card input[type=text], .card textarea').forEach(i => i.addEventListener('keydown', () => buzz(4)));

$('#btnTestVoice').onclick = () => {
  buzz(); Voice.unlock(); Speaker.stop();
  Speaker.push(`¡Hola${P.name ? ', ' + P.name : ''}! Así sueno. Si quieres, me haces más rápida o con un tono más alto.`);
  if (S.voiceEn || S.mode === 'ingles') { const m = S.mode; S.mode = 'ingles'; Speaker.push("And this is how I sound in English. Nice to meet you!"); S.mode = m; }
};
$('#btnTestAI').onclick = async () => {
  buzz(); const p = $('#sProv').value;
  if (!providerReady(p)) { toast('Completa la key o el token primero'); return; }
  toast('Probando ' + PROVIDERS[p].label + '…', 8000);
  const c = new AbortController(); const t = setTimeout(() => c.abort('timeout'), 25000);
  try {
    const r = await callAI(p, 'Responde solo con: listo', [{ role: 'user', content: 'ping' }], () => {}, c.signal);
    toast(r ? `Conexión correcta con ${curModel(p)}` : 'Conectó pero no hubo respuesta', 4000);
  } catch (e) { toast('Falló: ' + String(e.message || e).slice(0, 140), 6000); }
  finally { clearTimeout(t); }
};

function renderMem() {
  const name = P.name || 'tú';
  const out = Object.entries(MODES).map(([k, md_]) => {
    const m = M[k] || emptyMem(); const rows = [];
    if (m.nivel) rows.push('nivel: ' + m.nivel);
    if (m.tema) rows.push('último tema: ' + m.tema);
    if (m.logros.length) rows.push('logros: ' + m.logros.slice(-4).join(' · '));
    if (m.dificultades.length) rows.push('le cuesta: ' + m.dificultades.join(' · '));
    if (m.objetivos.length) rows.push('quiere lograr: ' + m.objetivos.join(' · '));
    if (m.pendientes.length) rows.push('pendiente: ' + m.pendientes.join(' · '));
    return `${md_.label}\n  ${rows.length ? rows.join('\n  ') : 'sin registros aún'}`;
  }).join('\n');
  const facts = (P.facts || []).length ? `Sabe de ti: ${P.facts.join(' · ')}\n` : '';
  $('#memView').textContent = `Hablando con: ${name}\n` + facts + out;
}
let forgetArmed = false;
$('#btnForget').onclick = () => {
  buzz();
  if (!forgetArmed) { forgetArmed = true; toast('Toca otra vez para borrar la memoria de Colita'); setTimeout(() => forgetArmed = false, 3000); return; }
  forgetArmed = false; M = {}; for (const k of Object.keys(MODES)) M[k] = emptyMem(); P.facts = []; saveP(); saveM(); renderMem(); toast('Memoria borrada');
};
$('#btnExport').onclick = async () => {
  buzz();
  const data = { app: 'colita', v: 1, date: new Date().toISOString(), profile: P, memory: M, chats: await DB.chats() };
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  const name = `colita-respaldo-${new Date().toISOString().slice(0, 10)}.json`;
  saveBlob(blob, name, isNative ? 'save' : 'share');
};

/* ---------- herramientas PDF (módulo cargado a pedido) ---------- */
let pdfMod = null;
/* =========================================================
   ARCHIVOS EN LA CONVERSACIÓN: Colita convierte y edita PDF
   cuando se lo pides en el chat
   ========================================================= */
let FILES = [];          // { ref:'A1'|'R1', kind:'adj'|'res', id?, file?, name, type, pages?, size? }
let LIB = [];            // PDF recientes de Mis PDF (L1, L2…)
/* guardar varios PDF de una vez: en iPhone, una sola hoja de compartir con todos; en Android, cada uno a Documentos/Colita */
async function saveMany(items) {
  if (!NFS && IS_IOS && navigator.canShare && items.length > 1) {
    const files = items.map(i => new File([i.blob], i.name, { type: i.blob.type }));
    if (navigator.canShare({ files })) { try { await navigator.share({ files }); return items.length; } catch (e) { if (e.name === 'AbortError') return 0; } }
  }
  let n = 0; for (const i of items) if (await saveBlob(i.blob, i.name, 'save')) n++;
  return n;
}
const pdfCtx = () => ({ enTodos: () => NUBE.on && NUBE.info().pdf ? enTodos() : '', toast, buzz, camara: () => Cam.open('doc'), saveBlob, saveMany, getS: () => S, setS: (k, v) => { S[k] = v; saveS(); }, getProfile: () => P,
  kv: { get: k => DB.get(k), set: (k, v) => DB.set(k, v) }, vision: visionCall });
/* leer una foto con un modelo que ve (tablas, texto escrito a mano) */
async function visionCall(prompt, urls) {
  const prov = visionProv();
  if (!prov) throw new Error('para leer fotos necesito tu key de Groq, Gemini u OpenAI en Ajustes');
  if (!Net.up) throw new Error('necesito internet para leer la tabla');
  return pregunta('Respondes solo con JSON válido, sin explicaciones.', prompt, { images: urls.slice(0, 3), ms: 70000 });
}

/* =========================================================
   v2.5 · extras: versión, recordatorios, plantillas, copia, compartir hacia Colita
   ========================================================= */
const APP_VERSION = '3.1.0';
let exMod = null;
const EX = async () => exMod || (exMod = await import('./extras.js' + VER));
const foldTxt = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const NLN = isNative ? plug('LocalNotifications') : null;
const nid = id => { let h = 7; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h) % 2147483000 + 1; };
const plainMd = t => String(t || '').replace(/\*\*|__|`/g, '').replace(/^#{1,4}\s*/gm, '').replace(/^\s*[*]\s+/gm, '- ');

/* ---------- recordatorios ---------- */
const Rem = {
  list: [], pending: null,
  async load() { try { this.list = (await DB.get('reminders')) || []; } catch (e) { this.list = []; } },
  save() { ENL.pronto(700); return DB.set('reminders', this.list); },
  open() { return this.list.filter(r => !r.done).sort((a, b) => a.at - b.at); },
  dueToday() { const end = new Date(); end.setHours(23, 59, 59, 999); return this.open().filter(r => r.at <= end.getTime()); },
  async add(text, at) {
    const r = { id: uid(), text: String(text || 'Recordatorio').slice(0, 200), at: +at, done: false, notified: false, made: Date.now() };
    this.list.push(r); await this.save(); this.schedule(r); this.badge(); return r;
  },
  async schedule(r) {
    if (!NLN || r.done || r.at <= Date.now()) return;
    try {
      let pm = await NLN.checkPermissions(); if (pm.display !== 'granted') pm = await NLN.requestPermissions();
      if (pm.display !== 'granted') { toast('Activa los avisos de Colita en los ajustes del teléfono para que suene con la app cerrada', 6000); return; }
      await NLN.schedule({ notifications: [{ id: nid(r.id), title: 'Colita', body: r.text, schedule: { at: new Date(r.at), allowWhileIdle: true } }] });
    } catch (e) { /* sin plugin: queda el aviso con la app abierta */ }
  },
  async cancel(r) { if (NLN) { try { await NLN.cancel({ notifications: [{ id: nid(r.id) }] }); } catch (e) {} } },
  async done(id, v = true) { const r = this.list.find(x => x.id === id); if (!r) return; r.done = v; await this.save(); if (v) this.cancel(r); else this.schedule(r); this.badge(); },
  async snooze(id, ms = 3600e3) { const r = this.list.find(x => x.id === id); if (!r) return; await this.cancel(r); r.at = Math.max(Date.now(), r.at) + ms; r.notified = false; r.done = false; await this.save(); this.schedule(r); this.badge(); },
  async del(id) { const r = this.list.find(x => x.id === id); if (!r) return; await this.cancel(r); this.list = this.list.filter(x => x.id !== id); await this.save(); this.badge(); },
  badge() { const n = this.open().length; const d = $('#remDot'); d.hidden = !n; d.textContent = n > 99 ? '99+' : n; },
  async tick() {
    const now = Date.now(); let fired = 0;
    for (const r of this.list) {
      if (r.done || r.notified || r.at > now) continue;
      r.notified = true; fired++;
      const late = now - r.at > 10 * 60e3;
      const msg = `Recordatorio: ${r.text}`;
      if (enInicio()) renderInicio(); else if (typeof chat !== 'undefined' && chat && $('#chat')) { addMsg('bot', msg, { noSay: true }); chat.messages.push({ role: 'assistant', content: msg, ts: Date.now() }); chat.updated = Date.now(); DB.saveChat(chat); }
      toast(msg, 7000); buzz(60); if (S.autoSpeak && !late) { try { Speaker.push(msg); } catch (e) {} }
      if (!NLN && 'Notification' in window && Notification.permission === 'granted') { try { new Notification('Colita', { body: r.text, tag: r.id }); } catch (e) {} }
    }
    if (fired) { await this.save(); this.badge(); if ($('#remSheet').classList.contains('open')) renderRem(); }
  }
};
function whenTxt(at) { return exMod ? exMod.fmtWhen(new Date(at)) : new Date(at).toLocaleString('es-PE', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }); }
async function renderRem() {
  const X = await EX(); const box = $('#remList'); const all = Rem.list.slice().sort((a, b) => (a.done - b.done) || a.at - b.at);
  const now = Date.now();
  box.innerHTML = all.length ? all.map(r => `<div class="remRow${r.done ? ' done' : ''}${!r.done && r.at < now ? ' late' : ''}" data-id="${r.id}"><div class="t"><b>${esc(r.text)}</b><small>${r.done ? 'Hecho' : (r.at < now ? 'Vencido · ' : '') + esc(X.fmtWhen(new Date(r.at)))}</small></div><div class="a">${r.done ? '<button data-a="undo">Reabrir</button>' : '<button data-a="done">Hecho</button><button data-a="snz">+1 h</button>'}<button data-a="del">Borrar</button></div></div>`).join('')
    : '<div class="hint">No tienes recordatorios. Escríbele a Colita «recuérdame mañana a las 8…» o agrega uno abajo.</div>';
  box.querySelectorAll('.remRow').forEach(row => row.querySelectorAll('[data-a]').forEach(b => b.onclick = async () => {
    buzz(); const id = row.dataset.id, a = b.dataset.a;
    if (a === 'done') await Rem.done(id); else if (a === 'undo') await Rem.done(id, false); else if (a === 'snz') { await Rem.snooze(id); toast('Pospuesto 1 hora'); } else if (a === 'del') await Rem.del(id);
    renderRem();
  }));
  const hint = $('#remHint');
  if (isNative) hint.textContent = 'En la app Android el aviso suena con la app cerrada. Android puede adelantarlo o retrasarlo uno o dos minutos para ahorrar batería.';
  else if (IS_IOS) hint.textContent = 'En iPhone, una app web no puede sonar con la app cerrada. Colita te avisa si está abierta; para que suene siempre usa «Añadir al calendario».';
  else hint.textContent = 'Colita te avisa mientras está abierta. Para que suene con la app cerrada usa «Añadir al calendario».';
  const pm = $('#remPerm'); pm.hidden = isNative || !('Notification' in window) || Notification.permission !== 'default' || IS_IOS;
}
function dtLocal(d) { const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; }
function openRem() { renderRem(); const d = new Date(Date.now() + 3600e3); d.setMinutes(0, 0, 0); $('#remAt').value = dtLocal(d); openSheet('remSheet'); }
async function remIcs(list) {
  const X = await EX(); const l = (list || Rem.open()).filter(r => r.at > Date.now() - 86400e3);
  if (!l.length) { toast('No hay recordatorios pendientes para el calendario'); return; }
  await saveBlob(new Blob([X.makeIcs(l)], { type: 'text/calendar' }), l.length === 1 ? 'Recordatorio Colita.ics' : 'Recordatorios Colita.ics', 'share');
}
/* mensaje de Colita que no pasa por la IA */
function botSay(text, chips) {
  const el = addMsg('bot', text, { noSay: true }); emote('alegre'); if (S.autoSpeak) Speaker.push(text);
  const am = { role: 'assistant', content: text, ts: Date.now() }; if (chips && chips.length) am.next = chips.map(c => typeof c === 'string' ? c : c.t);
  chat.messages.push(am); acciones(el, am); if (chips && chips.length) renderNext(el, chips);
  chat.updated = Date.now(); DB.saveChat(chat); setBadge(); return el;
}
const REM_TRIG = /\b(recuerdame|recuerda\s?me|recordarme|recordame|avisame|avisarme|recordatorio|no\s+me\s+dejes\s+olvidar|ponme\s+una?\s+alarma)\b/;
async function tryReminder(text) {
  const X = await EX(); const pend = Rem.pending;
  let r = X.parseReminder(text);
  if (!r && pend) { const r2 = X.parseReminder('recuerdame ' + text); if (r2 && r2.when) r = { text: pend, when: r2.when, assumed: r2.assumed }; }
  if (!r) { Rem.pending = null; return false; }
  Rem.pending = null;
  clearNext(); Speaker.stop();
  { const u = { role: 'user', content: text, ts: Date.now() }; chat.messages.push(u); acciones(addMsg('user', text), u); }
  if (!chat.title) chat.title = text.slice(0, 70);
  if (!r.text && !r.when) { Rem.pending = null; botSay('Claro. ¿Qué quieres que te recuerde y cuándo?'); return true; }
  if (!r.text) { botSay('¿Qué quieres que te recuerde?'); Rem.pending = null; return true; }
  if (!r.when) {
    Rem.pending = r.text;
    const at = h => { const d = new Date(); d.setHours(h, 0, 0, 0); if (d.getTime() < Date.now() + 600e3) d.setDate(d.getDate() + 1); return d.toISOString(); };
    const inH = new Date(Date.now() + 3600e3).toISOString();
    botSay(`¿Cuándo te aviso de «${r.text}»?`, [
      { t: 'En 1 hora', a: { tipo: 'recordar', texto: r.text, cuando: inH } },
      { t: 'Hoy a las 6 de la tarde', a: { tipo: 'recordar', texto: r.text, cuando: at(18) } },
      { t: 'Mañana a las 8', a: { tipo: 'recordar', texto: r.text, cuando: (() => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(8, 0, 0, 0); return d.toISOString(); })() } }]);
    return true;
  }
  const rem = await Rem.add(r.text, r.when.getTime());
  let say = `Anotado para ${X.fmtWhen(r.when)}: «${rem.text}».`;
  if (r.assumed && r.assumed.hora) say += ' Como no dijiste la hora, la dejé a las 8:00 a. m.';
  else if (r.assumed && r.assumed.dia) say += ' Lo tomé para el próximo momento que cae a esa hora.';
  botSay(say, [{ t: 'Añadir al calendario', a: { tipo: 'recordar_ics', id: rem.id } }, { t: 'Ver mis recordatorios', a: { tipo: 'recordar_ver' } }]);
  return true;
}

/* ---------- peticiones rápidas con archivos (online y sin internet) ---------- */
function fastIntent(t, att) {
  if (!att.length || /[?¿]/.test(t)) return null;
  const s = foldTxt(t); const refs = att.map(f => f.ref), n = att.length;
  const imgs = att.every(f => f.type === 'img'), pdfs = att.every(f => f.type === 'pdf');
  if (!(imgs || pdfs)) return null;
  if (/\b(excel|xlsx|planilla|tabla|hoja de calculo)\b/.test(s) && /(pasa|pasal|convier|conviert|saca|extrae|haz|hazlo|llev|pon|a excel|en excel)/.test(s)) return { tipo: 'tabla', archivos: refs };
  if (n === 1 && /(buscable|seleccionable|copiable|\bocr\b|sacale el texto|saca(me)? el texto|extrae(le)? el texto|pasa(lo|la)? a texto|el texto de|copiar el texto|reconoce el texto)/.test(s))
    return { tipo: 'ocr', archivo: refs[0], modo: /buscable|seleccionable|copiable|\bocr\b/.test(s) && pdfs ? 'buscable' : 'extraer' };
  if (n === 1 && /\b(firma|firmalo|firmala|firmame|firmar|sella|sellalo|sellala|sellar|sello)\b/.test(s)) return { tipo: 'firmar', archivo: refs[0], sello: /sell/.test(s) };
  return null;
}

/* ---------- plantillas SST ---------- */
async function openTpl(id) {
  const X = await EX(); const t = X.TEMPLATES.find(x => x.id === id); if (!t) return;
  $('#tplTitle').textContent = t.name; $('#tplDesc').textContent = t.desc; $('#tplSheet').dataset.t = id;
  $('#tplBody').innerHTML = t.fields.map(f => `<div class="tplF"><label for="tf_${f.k}">${esc(f.label)}${f.req ? ' *' : ''}</label>${f.long ? `<textarea id="tf_${f.k}" placeholder="${esc(f.ph || '')}" rows="3"></textarea>` : `<input type="text" id="tf_${f.k}" placeholder="${esc(f.ph || '')}" autocomplete="off">`}</div>`).join('');
  openSheet('tplSheet'); setTimeout(() => { const i = $('#tplBody textarea, #tplBody input'); if (i) i.focus(); }, 80);
}
async function runTpl() {
  const X = await EX(); const id = $('#tplSheet').dataset.t; const t = X.TEMPLATES.find(x => x.id === id); if (!t) return;
  const v = {}; for (const f of t.fields) v[f.k] = ($('#tf_' + f.k).value || '').trim();
  const miss = t.fields.find(f => f.req && !v[f.k]); if (miss) { toast('Falta: ' + miss.label); $('#tf_' + miss.k).focus(); return; }
  if (!Net.up) { toast('Para armar la plantilla necesito internet; guarda tus datos y vuelve a intentar con señal', 5000); return; }
  $('#tplSheet').classList.remove('open'); if (Live.on) Live.stop(true);
  const first = v[t.fields[0].k].replace(/\s+/g, ' '); const label = `${t.name}: ${first.length > 70 ? first.slice(0, 68) + '…' : first}`;
  send(t.build(v), [], [], { show: label, tpl: t.name, doc: !!t.doc });
}
/* textos cortos que se pegan en otro sistema (TOP, correos): los botones quedan a mano */
function renderTplActions(el, text, name) {
  const box = document.createElement('div'); box.className = 'btns';
  const mk = (icono, label, fn) => { const b = document.createElement('button'); b.className = 'btn'; b.innerHTML = ic(icono, 'ch') + label; b.onclick = async () => { buzz(); try { await fn(); } catch (e) { toast('No pude: ' + (e.message || e), 3500); } }; box.appendChild(b); };
  const txt_ = textoSimple(text);
  mk('copy', 'Copiar', () => copiar(text));
  if (/correo/i.test(name)) mk('mail', 'Abrir en mi correo', async () => { const a = (/asunto(?: exacto)?\s*:\s*(.+)/i.exec(txt_) || [])[1] || ''; const c = txt_.replace(/^.*asunto(?: exacto)?\s*:.+$/im, '').replace(/^.*(destinatario|para)\s*:.+$/im, '').trim(); location.href = `mailto:?subject=${encodeURIComponent(a.trim())}&body=${encodeURIComponent(c)}`; });
  mk('share-2', 'Compartir', () => compartirTexto(text));
  mk('file-down', 'PDF', async () => { const ops = await PDFX(); const e = await ops.textPdf('', txt_, name); deliver(e, 'de la plantilla'); });
  el.append(box); scrollDown();
}

/* ---------- copia de seguridad ---------- */
/* lo nuevo de la v3: documentos, tarjetas, progreso y el texto de las reuniones (los audios no se copian: pesan mucho) */
async function extraExportar() {
  const docs = []; for (const k of await DB.claves('doc:')) docs.push(await DB.get(k)); const ses = ((await DB.get('minutas')) || []).map(({ ...m }) => m);
  return { docs: docs.filter(Boolean), tarjetas: (await DB.get('tarjetas')) || null, progreso: (await DB.get('progreso')) || null, minutas: ses };
}
async function extraImportar(x) {
  for (const d of x.docs || []) { const c = await DB.get('doc:' + d.id); if (!c || (d.m || 0) > (c.m || 0)) await DB.set('doc:' + d.id, d); }
  const t = await DB.get('tarjetas'); if (x.tarjetas) { if (!t) await DB.set('tarjetas', x.tarjetas); else { const a = new Set(t.mazos.map(m => m.id)), b = new Map(t.cartas.map(c => [c.id, c])); for (const m of x.tarjetas.mazos || []) if (!a.has(m.id)) t.mazos.push(m); for (const c of x.tarjetas.cartas || []) { const y = b.get(c.id); if (!y) t.cartas.push(c); else if ((c.u || 0) > (y.u || 0)) Object.assign(y, c); } await DB.set('tarjetas', t); } }
  const p = (await DB.get('progreso')) || { dias: {}, ex: [] }; if (x.progreso) { for (const [k, v] of Object.entries(x.progreso.dias || {})) { const y = p.dias[k] = p.dias[k] || {}; for (const q in v) if (typeof v[q] === 'number') y[q] = Math.max(y[q] || 0, v[q]); } const ya = new Set((p.ex || []).map(z => z.t)); p.ex = [...(p.ex || []), ...(x.progreso.ex || []).filter(z => !ya.has(z.t))]; await DB.set('progreso', p); }
  const mi = (await DB.get('minutas')) || [], ya = new Set(mi.map(m => m.id)); for (const m of x.minutas || []) if (!ya.has(m.id)) mi.push({ ...m, sinAudio: true }); if ((x.minutas || []).length) await DB.set('minutas', mi);
}
async function backupExport(o = {}) {
  const X = await EX(); toast('Preparando la copia…', 60000);
  try {
    const st = structuredClone(S); if (!o.keys) st.keys = {};
    const chats = await DB.chats(); const sig = await DB.get('signature');
    let pdfs = [];
    if (o.pdf !== false) { const ops = await PDFX(); pdfs = (await ops.recent(100000)).map(f => ({ id: f.id, name: f.name, created: f.created, updated: f.updated, pages: f.pages, size: f.size, bytes: f.bytes })); }
    const { blob, name, counts } = await X.buildBackup({ settings: st, profile: P, memory: M, chats, reminders: Rem.list, signature: sig || null, biblioteca: await (await BIB()).exportar(), extra: await extraExportar() }, pdfs, APP_VERSION);
    await saveBlob(blob, name, 'save');
    S.lastBackup = Date.now(); saveS(); fillExtras();
    toast(`Copia lista: ${counts.chats} conversaciones, ${counts.pdfs} PDF`, 5000);
    return true;
  } catch (e) { toast('No pude hacer la copia: ' + (e.message || e), 5000); return false; }
}
async function backupImport(file) {
  const X = await EX(); let bk;
  try { bk = await X.readBackup(file); } catch (e) { toast(e.message, 5000); return false; }
  const d = bk.doc; const nC = (d.chats || []).length, nP = (d.pdfs || []).length, nR = (d.reminders || []).length;
  if (!confirm(`Copia del ${String(d.fecha || '').slice(0, 10)}: ${nC} conversaciones, ${nP} PDF y ${nR} recordatorios.\n\nSe suma a lo que ya tienes en este teléfono. Si una conversación está en los dos lados, se queda la más reciente. ¿Restaurar?`)) return false;
  toast('Restaurando…', 120000);
  try {
    const cur = await DB.chats(); const byId = new Map(cur.map(c => [c.id, c])); let nc = 0;
    for (const c of d.chats || []) { const e = byId.get(c.id); if (!e || (c.updated || 0) > (e.updated || 0)) { await DB.saveChat(c); nc++; } }
    if (d.settings) {
      const keys = { ...(d.settings.keys || {}) }; for (const [k, v] of Object.entries(S.keys || {})) if (v) keys[k] = v;
      S = { ...S, ...d.settings, keys, lastBackup: S.lastBackup, firstRun: S.firstRun || d.settings.firstRun };
      saveS();
    }
    if (d.profile) {
      if (!P.name && d.profile.name) P.name = d.profile.name; if (!P.about && d.profile.about) P.about = d.profile.about;
      const seen = new Set((P.facts || []).map(x => JSON.stringify(x))); for (const f of d.profile.facts || []) if (!seen.has(JSON.stringify(f))) P.facts.push(f);
      saveP();
    }
    if (d.memory) {
      cargarModos(); for (const k of Object.keys(MODES)) { const b = d.memory[k]; if (!b) continue; const m = M[k] = { ...emptyMem(), ...M[k] };
        for (const f of Object.keys(emptyMem())) { if (Array.isArray(m[f])) { const have = new Set(m[f]); for (const x of b[f] || []) if (!have.has(x)) m[f].push(x); } else if (!m[f] && b[f]) m[f] = b[f]; } }
      saveM();
    }
    const have = new Set(Rem.list.map(r => r.id)); for (const r of d.reminders || []) if (!have.has(r.id)) { Rem.list.push(r); Rem.schedule(r); } await Rem.save(); Rem.badge();
    if (d.signature && !(await DB.get('signature'))) await DB.set('signature', d.signature);
    if (d.biblioteca) await (await BIB()).importar(d.biblioteca);
    if (d.extra) await extraImportar(d.extra);
    let np = 0;
    if (nP) { const ops = await PDFX(); for (const f of d.pdfs) { const bytes = await bk.pdfBytes(f.id); if (bytes && await ops.importEntry({ id: f.id, name: f.name, created: f.created, updated: f.updated, pages: f.pages, size: bytes.byteLength, bytes })) np++; } }
    toast(`Listo: ${nc} conversaciones y ${np} PDF nuevos. Reiniciando…`, 3500);
    setTimeout(() => location.reload(), 1600); return true;
  } catch (e) { toast('No pude restaurar: ' + (e.message || e), 6000); return false; }
}
async function fillExtras() {
  const lb = S.lastBackup; const days = lb ? Math.floor((Date.now() - lb) / 86400e3) : null;
  $('#bkHint').textContent = lb ? `Última copia: ${new Date(lb).toLocaleDateString('es-PE', { day: 'numeric', month: 'long' })} (${days === 0 ? 'hoy' : 'hace ' + days + ' día' + (days === 1 ? '' : 's')}).` : 'Todavía no tienes ninguna copia.';
  const has = await DB.get('signature'); $('#sgDel').hidden = !has; $('#sgEdit').textContent = has ? 'Cambiar mi firma' : 'Crear mi firma';
  $('#sgHint').textContent = has ? 'Tu firma está guardada solo en este teléfono. Se usa desde «Firmar y sellar» en Mis PDF.' : 'Dibújala una vez con el dedo y la usas en cualquier PDF.';
  $('#wakeNav').hidden = !wakeOn(); if (wakeOn()) { $('#wakeSw').checked = !!S.wake; WK.line(); }
  $('#verHint').textContent = `Colita ${APP_VERSION}${isNative ? ', app Android' : ', app web'}`; $('#updRow').hidden = !isNative;
}
$('#bkOut').onclick = () => { buzz(); backupExport({ pdf: $('#bkPdf').checked, keys: $('#bkKeys').checked }); };
$('#bkIn').onclick = () => { buzz(); $('#bkFile').click(); };
$('#bkFile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) backupImport(f); };
$('#sgEdit').onclick = async () => { buzz(); const ok = await (await PDFX()).sigEdit(); if (ok) { toast('Firma guardada'); fillExtras(); } };
$('#sgDel').onclick = async () => { buzz(); if (confirm('¿Borrar tu firma guardada?')) { await DB.set('signature', null); fillExtras(); toast('Firma borrada'); } };

/* ---------- aviso de versión nueva ---------- */
async function checkUpdate(manual) {
  if (!isNative) return;
  const X = await EX();
  if (!manual && S.updCheck && Date.now() - S.updCheck < 20 * 3600e3) return;
  const r = await X.latestRelease();
  S.updCheck = Date.now(); saveS();
  if (!r) { if (manual) toast('No pude consultar. Revisa tu conexión.', 3500); return; }
  if (X.newer(r.version, APP_VERSION)) {
    nuevaVersion = r; if (enInicio()) renderInicio(); if (manual) { toast(`Hay una versión nueva: v${r.version}`, 3000); window.open(r.url, '_blank'); }
  } else if (manual) toast(`Ya tienes la última versión (v${APP_VERSION})`, 3000);
}
$('#updBtn').onclick = () => { buzz(); checkUpdate(true); };

/* ---------- recibir archivos compartidos desde otras apps ---------- */
async function takeShared() {
  const files = [], textos = [];
  try {   // PWA: el service worker guarda lo recibido en un caché
    const u = new URL(location.href);
    if (u.searchParams.has('shared') && 'caches' in window) {
      const c = await caches.open('colita-share'); const keys = await c.keys();
      for (const k of keys) { const r = await c.match(k); if (!r) continue; if (r.headers.get('x-texto')) { textos.push(await r.text()); await c.delete(k); continue; } const blob = await r.blob(); files.push(new File([blob], decodeURIComponent(r.headers.get('x-name') || 'archivo'), { type: blob.type || r.headers.get('content-type') || '' })); await c.delete(k); }
      u.searchParams.delete('shared'); history.replaceState(null, '', u.pathname + (u.search || '') + u.hash);
    }
  } catch (e) {}
  try {   // APK: MainActivity deja los archivos en una carpeta y avisa
    if (isNative && window.ColitaShare) {
      const list = JSON.parse(window.ColitaShare.take() || '[]');
      for (const it of list) {
        if (it.texto) { textos.push(String(it.texto)); continue; }
        try { const r = await fetch(CAP.convertFileSrc('file://' + it.path)); const blob = await r.blob(); files.push(new File([blob], it.name || 'archivo', { type: it.type || blob.type || '' })); } catch (e) {}
      }
    }
  } catch (e) {}
  if (textos.length) ponerCompartido(textos.join('\n').trim());
  if (!files.length) return;
  if (Live.on) Live.stop(true);
  toast(`Recibí ${files.length} archivo${files.length > 1 ? 's' : ''} desde otra app`, 3000);
  attachFiles(files);
}
window.__colitaShare = () => takeShared();
/* un texto o un enlace compartido entra a la caja y tú decides qué hacer con él */
function ponerCompartido(t) {
  if (!t) return; t = t.slice(0, 12000); const url = /^https?:\/\/\S+$/i.test(t) || /https?:\/\/\S+\s*$/i.test(t);
  cerrarVistas(); txt.value = t + '\n\n'; txt.dispatchEvent(new Event('input')); txt.focus(); try { txt.setSelectionRange(txt.value.length, txt.value.length); } catch (e) {}
  toast(url ? 'Recibí un enlace. Dime qué necesitas de esa página.' : 'Recibí un texto. Dime qué hago con él.', 3500);
}

/* ---------- órdenes del teléfono (solo APK Android): abrir apps, música, WhatsApp, llamadas, cámara, alarmas ---------- */
let bibMod = null;
const BIB = async () => bibMod || (bibMod = (await import('./biblioteca.js' + VER)).make({
  $, esc, toast, buzz, open: openSheet, kvGet: k => DB.get(k), kvSet: (k, v) => DB.set(k, v), online: () => Net.up, pdf: PDFX,
  zip: () => loadJS('./vendor/jszip.min.js').then(() => window.JSZip), ask: p => pregunta('', p, { json: true, priv: S.priv !== false }), onChange: () => ENL.pronto(800), enTodos,
  onExamen: (ok, n, mal) => { const m = M.sst; m.logros.push(`examen de normas: ${ok} de ${n}`); m.logros = m.logros.slice(-14); for (const x of mal.slice(0, 3)) if (!m.dificultades.includes(x)) m.dificultades.push(x); m.dificultades = m.dificultades.slice(-10); saveM(); anotar('examenes'); anotarExamen(ok, n); }
}));
/* ---------- cupo a la vista ---------- */
function avisoCupo() {
  if (!CU || !['groq', 'gemini'].includes(S.provider)) return; const ps = ['groq', 'gemini'].filter(p => providerReady(p) && !vetado(p)); const { libres } = CU.resumen(cuE, ps, cuOtros), d = CU.dia('groq');
  if (libres <= 15 && S.avisoCupo !== d) { S.avisoCupo = d; saveS(); toast(libres ? `Te quedan unos ${libres} mensajes gratis hoy${esPriv() ? ' en modo SST' : ''}` : 'Se acabó el cupo gratis por ahora', 5000); }
}
async function renderCupo() {
  await cupoListo; const ps = ['groq', 'gemini'].filter(providerReady), box = $('#cupoBox'); if (!ps.length) { box.innerHTML = ''; $('#cupoHint').textContent = 'Agrega tu key de Groq o Gemini para ver el cupo.'; return; }
  const { filas, libres } = CU.resumen(cuE, ps, cuOtros), now = Date.now();
  box.innerHTML = filas.map(f => { const fr = f.pausa - now > 300e3 ? 1 : f.frac; return `<div class="cupo${fr >= 1 ? ' fin' : fr > .8 ? ' alto' : ''}"><div><b>${esc(f.nombre)}</b><span>${f.usados} de ${f.limite}${f.limiteTok && f.tokens ? ` · ${Math.round(f.tokens / f.limiteTok * 100)} % tokens` : ''}</span></div><i><u style="width:${Math.max(fr * 100, f.usados ? 2 : 0).toFixed(0)}%"></u></i></div>`; }).join('');
  if (S.keys.groq) { const au = (((await DB.get('progreso')) || { dias: {} }).dias[hoyK()] || {}).audio || 0; box.insertAdjacentHTML('beforeend', `<div class="cupo${au >= 14400 ? ' fin' : ''}"><div><b>Audio a texto</b><span>${Math.round(au / 60)} de 240 min</span></div><i><u style="width:${Math.min(100, Math.max(au ? 2 : 0, au / 144))}%"></u></i></div>`); }
  $('#cupoHint').textContent = `Te quedan unos ${libres} mensajes. ${esPriv() && ps.includes('gemini') ? `En modo SST solo cuentan los de Groq: ${CU.resumen(cuE, ['groq'], cuOtros).libres}. ` : ''}Cuando un modelo se agota, Colita pasa al siguiente sola.${ENL.on ? ' Suma lo que usas en Telegram y en tus otros aparatos.' : NUBE.on ? ' Suma lo que usas en tus otros equipos.' : ''}`;
}
/* ---------- vínculo con Telegram ---------- */
async function estadoSync() { return { P, M, rem: Rem.list, lib: (await (await BIB()).lista()) }; }
async function aplicarSync(st, conBib) {
  P = { ...P, name: st.P.name || P.name, about: st.P.about || P.about, facts: st.P.facts }; for (const k of Object.keys(st.M)) M[k] = { ...emptyMem(), ...st.M[k] };
  const ids = new Set(st.rem.map(r => r.id)), now = Date.now();
  for (const r of Rem.list.slice()) if (!ids.has(r.id)) { await Rem.cancel(r); Rem.list = Rem.list.filter(x => x !== r); }
  for (const n of st.rem) { const r = Rem.list.find(x => x.id === n.id); if (!r) { const x = { ...n, notified: n.at < now }; Rem.list.push(x); if (!x.done) Rem.schedule(x); } else if (r.at !== n.at || r.done !== n.done || r.text !== n.text) { await Rem.cancel(r); if (r.at !== n.at) r.notified = n.at < now; Object.assign(r, n); if (!r.done) Rem.schedule(r); } }
  await Promise.all([DB.set('profile', P), DB.set('memory', M), DB.set('reminders', Rem.list)]); if (conBib) await (await BIB()).recibir(st.lib);
  Rem.badge(); if ($('#remSheet').classList.contains('open')) renderRem(); if ($('#setSheet').classList.contains('open')) { renderMem(); if (document.activeElement !== $('#sName')) $('#sName').value = P.name; if (document.activeElement !== $('#sAbout')) $('#sAbout').value = P.about; }
}
function renderEnlace() {
  const i = ENL.info ? ENL.info() : { on: false }; $('#enlForm').hidden = i.on; $('#enlOn').hidden = !i.on; $('#enlBib').checked = !!i.bib;
  $('#enlTxt').textContent = i.on ? 'Tu perfil, memoria y recordatorios son los mismos aquí y en Telegram. Los recordatorios también te llegan por Telegram, aunque Colita esté cerrada. Las conversaciones no se comparten.' : 'Escribe /vincular a tu bot de Telegram, copia el código que te da y pégalo aquí. Tus recordatorios te llegarán por Telegram con la app cerrada, también en iPhone.';
  $('#enlEst').textContent = i.estado || (i.on ? (i.last ? 'Última sincronización: ' + whenTxt(i.last) : 'Vinculado') : '');
}
$('#enlGo').onclick = async () => { buzz(); const b = $('#enlGo'); b.disabled = true; $('#enlEst').textContent = 'Conectando…'; try { await ENL.vincular($('#enlCod').value); $('#enlCod').value = ''; renderEnlace(); toast('Listo: la app y Telegram comparten memoria', 3500); } catch (e) { renderEnlace(); if (e.borrar) $('#enlCod').value = ''; $('#enlEst').textContent = e.message || String(e); } finally { b.disabled = false; } };
$('#enlSync').onclick = async () => { buzz(); if (await ENL.sync(true)) toast('Sincronizado', 2000); renderEnlace(); };
$('#enlOff').onclick = async () => { buzz(); if (confirm('¿Quitar el vínculo en este aparato? Lo que ya tienes se queda. Para anular el código en todos usa /desvincular en Telegram.')) { await ENL.soltar(); renderEnlace(); } };
$('#enlBib').onchange = e => { ENL.compartirBiblio(e.target.checked); };
$('#setBib').onclick = async () => { buzz(); (await BIB()).abrir(); };
$('#sPriv').onchange = e => { S.priv = e.target.checked; saveS(); renderCupo(); };
async function iniciarEnlace() {
  ENL = (await import('./enlace.js' + VER)).make({ kvGet: k => DB.get(k), kvSet: (k, v) => DB.set(k, v), toast, online: () => Net.up, estado: estadoSync, aplicar: aplicarSync, biblio: BIB, uso: () => cuE && Object.keys(cuE.uso).length ? cuE.uso : null, otros: l => { otE = l; juntaCupo(); }, onEstado: () => { if ($('#setSheet').classList.contains('open')) renderEnlace(); } });
  await ENL.listo; ENL.sync(); setInterval(() => { if (!document.hidden) ENL.sync(); }, 180000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) ENL.sync(); });
}

/* ---------- mis equipos: el mismo historial en todos (v3.1) ----------
   El servidor es un proyecto de Supabase que solo guarda bloques cifrados. La llave pública de abajo es la que Supabase
   pide para llamar a sus funciones: no da acceso a leer nada (ver nube/esquema.sql). */
const NUBE_URL = 'https://uomjdvqhdnfpgaprzsra.supabase.co', NUBE_KEY = 'sb_publishable_-cU2-kyYDaLloCvWf2x-Fw_ycf4RanI';
const instalada = () => isNative || matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const ESTE = (u => { const ipad = /iPad/.test(u) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1), web = isNative ? '' : ' (web)'; return ipad ? { p: 'ipad', n: 'iPad' } : /iPhone|iPod/.test(u) ? { p: 'iphone', n: 'iPhone' } : /Android/.test(u) ? (/Mobile/.test(u) ? { p: 'android', n: 'Celular Android' + web } : { p: 'tablet', n: 'Tablet Android' + web }) : { p: 'pc', n: /Windows/.test(u) ? 'Laptop Windows' : /Mac/.test(u) ? 'Mac' : 'Computadora' }; })(navigator.userAgent);
let nubeP = null, porPintar = false;
const cargarNube = () => nubeP || (nubeP = (async () => {
  const n = (await import('./nube.js' + VER)).make({
    url: NUBE_URL, key: NUBE_KEY, version: APP_VERSION, plataforma: ESTE.p, nombre: () => ESTE.n, toast, loadJS, DB, kvGet: k => DB.get(k), kvSet: (k, v) => DB.set(k, v), online: () => Net.up, S: () => S, estado: async () => ({ P, M, rem: Rem.list }), aplicarMem: async st => { await aplicarSync(st, false); ENL.pronto(); },
    ajustes: async () => { cargarModos(); await saveS(); renderModes(); setBadge(); }, uso: () => cuE && Object.keys(cuE.uso).length ? cuE.uso : null, otros: l => { otN = l; juntaCupo(); },
    /* no se mete en medio de una respuesta, una grabación, un repaso ni mientras escribes un documento */
    ocupado: () => thinking || !!editando || Live.on || Net.flushing || (YA.minutas && YA.minutas.ocupada) || (YA.tarjetas && YA.tarjetas.repasando) || (YA.documentos && YA.documentos.escribiendo) || false,
    ids: async () => { await HIST.cargar(); return HIST.l.map(c => c.id); }, chatVivo: id => chat && chat.id === id && chat.messages.length && HIST.l && HIST.l.some(c => c.id === id) ? chat : null,   // abierta pero ya borrada no cuenta: si no, volvería a subir
   
    vivir(id, c, visto) { if (!chat || chat.id !== id) return c; const mas = chat.messages.filter(m => !visto(m)); for (const k of Object.keys(chat)) if (!(k in c)) delete chat[k]; return Object.assign(chat, c, { messages: [...c.messages, ...mas] }); },   // la conversación abierta se cambia en su sitio: lo que escribiste recién no se pierde
    docs: async () => { const l = []; for (const k of await DB.claves('doc:')) { const d = await DB.get(k); if (d) l.push(d); } return l; }, doc: async id => YA.documentos ? YA.documentos.leerFresco(id) : DB.get('doc:' + id), ponerDoc: async (id, d) => (await mod('documentos')).recibir(id, d),
    mazos: async () => (await DB.get('tarjetas')) ? (await mod('tarjetas')).mazos() : [], ponerMazo: async (id, m) => (await mod('tarjetas')).recibir(id, m), minutas: async () => (await DB.get('minutas')) || [], ponerMinuta: async (id, m) => (await mod('minutas')).recibir(id, m),
    biblio: BIB, pdf: async id => (await PDFX()).get(id), pdfs: async () => (await PDFX()).metas(), ponerPdf: async f => (await PDFX()).poner(f), borrarPdf: async id => (await PDFX()).borrar(id),
    onEstado: () => { if (YA.equipos) YA.equipos.estado(); }, refrescar: refrescarNube
  });
  await n.listo; NUBE = n; return n;
})().catch(e => { nubeP = null; throw e; }));
/* pone en pantalla lo que llegó, sin moverte de donde estás */
async function refrescarNube(t) {
  if (chat && t.has('chat:' + chat.id)) { if (!HIST.l.some(c => c.id === chat.id)) { toast('Esta conversación se borró en otro de tus equipos', 3500); await newChat(); } else if (!enInicio()) { if (thinking) porPintar = true; else repintarChat(); } }
  if ($('#setSheet').classList.contains('open')) { if (t.has('modo')) renderModosAjuste(); if (t.has('aj')) for (const [q, v] of [['#sInstr', S.instr], ['#sVocab', S.vocab]]) if (document.activeElement !== $(q)) $(q).value = v || ''; if (t.has('keys')) renderProvFields(); }
  $$('.vista.open').forEach(v => { if (v._refresca) v._refresca(); }); renderHist(); porRepasar(); if (enInicio()) renderInicio();
}
function repintarChat() { porPintar = false; const c = $('#chat'), y = c.scrollTop, abajo = pegado, f = new Map(FILES.map(x => [x.ref, x.file])); FILES = (chat.files || []).map(x => ({ ...x, ...(f.get(x.ref) ? { file: f.get(x.ref) } : {}) })); pintarChat(chat); if (abajo) scrollDown(true); else c.scrollTop = y; }
/* al emparejar por primera vez: la pantalla queda con el nombre, el modo y las conversaciones que llegaron */
async function trasUnir(nueva) { S.visto = VISTO; if (nueva && !providerReady(S.provider)) { const p = Object.keys(PROVIDERS).find(providerReady); if (p) S.provider = p; } await saveS(); if (nueva) { if (!P.name) { P.name = 'amigo'; await saveP(); } ponerGata('inicio'); } setBadge(); if (enInicio() || nueva) await newChat(); else renderHist(); }
let PAR = '';   // código que llegó en el enlace del QR
async function iniciarNube() {
  if (PAR) { const c = PAR; setTimeout(() => mod('equipos').then(m => m.enlace(c)).catch(() => {}), 500); }
  if (await DB.get('nube')) { await cargarNube(); setTimeout(() => NUBE.sync(false, true), 1200); }
  const ya = () => { if (NUBE.on && !document.hidden && Net.up) { if (porPintar && !thinking) repintarChat(); NUBE.sync(false, true); } };
  setInterval(ya, 25000); document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(ya, 400); }); window.addEventListener('online', () => setTimeout(ya, 1500));
}
$('#wUnir').onclick = () => { buzz(); mod('equipos').then(m => m.unirse()).catch(() => {}); };

const phoneOn = () => isNative && !!window.ColitaPhone;
let phMod = null;
const PHX = async () => phMod || (phMod = (await import('./phone.js')).make({
  S, saveS, toast, kvGet: k => DB.get(k), kvSet: (k, v) => DB.set(k, v),
  onContacts: c => { try { if (window.ColitaPhone.setAliases) window.ColitaPhone.setAliases(JSON.stringify(c || {})); } catch (e) {} },
  parseWhen: async t => { const X = await EX(); const r = X.parseReminder(t) || X.parseReminder('recuerdame ' + t); return r && r.when ? r.when : null; }
}));
const PH_PROMPT = `Órdenes del teléfono (solo en esta app Android): cuando pida abrir una app, poner música, escribir por WhatsApp, llamar, usar la cámara del teléfono, contestar o cortar una llamada, poner una alarma o un temporizador, o ir a un lugar, escribe una etiqueta <accion> con una de estas y anuncia en media frase lo que haces:
{"tipo":"tel_abrir","app":"nombre de la app"}
{"tipo":"tel_musica","consulta":"canción y artista","app":"youtube music|spotify|youtube"}
{"tipo":"tel_whatsapp","contacto":"mamá","texto":"mensaje opcional"} (abre el chat con el mensaje escrito; la persona toca Enviar)
{"tipo":"tel_llamar","contacto":"mamá"} (Colita siempre pide confirmación antes de marcar)
{"tipo":"tel_camara","video":false} (cámara del teléfono; para escanear documentos usa la acción "camara")
{"tipo":"tel_contestar"} {"tipo":"tel_colgar"}
{"tipo":"tel_alarma","hora":6,"minuto":30} {"tipo":"tel_temporizador","minutos":10} {"tipo":"tel_ir","destino":"lugar"}`;
async function tryPhone(text) {
  if (!phoneOn() || Rem.pending) return false;
  const P = await PHX();
  const r = await P.tryText(text, () => {
    clearNext(); Speaker.stop();
    { const u = { role: 'user', content: text, ts: Date.now() }; chat.messages.push(u); acciones(addMsg('user', text), u); }
    if (!chat.title) chat.title = text.slice(0, 70);
  });
  if (!r) return false;
  botSay(r.say, r.chips); if (r.after) r.after();
  return true;
}

/* ---------- escucha «Colita» con la pantalla apagada (APK Android) ---------- */
const wakeOn = () => phoneOn() && typeof window.ColitaPhone.wakeStart === 'function';
const WK = {
  st() { try { return JSON.parse(window.ColitaPhone.wakeStatus()); } catch (e) { return null; } },
  async start() {
    const N = window.ColitaPhone;
    if (!N.hasPerm('mic')) {
      toast('Android te va a pedir el permiso del micrófono: toca «Permitir»', 6000); N.ask('mic');
      for (let i = 0; i < 60 && !N.hasPerm('mic'); i++) await new Promise(r => setTimeout(r, 500));
      if (!N.hasPerm('mic')) return 'Sin el permiso del micrófono no puedo escuchar.';
    }
    if (!N.hasPerm('notif')) N.ask('notif');
    const r = String(N.wakeStart());
    return r === 'ok' ? '' : (r === 'perm_mic' ? 'Sin el permiso del micrófono no puedo escuchar.' : 'No pude arrancar la escucha (' + r + ').');
  },
  text(st) {
    if (!S.wake) return 'Apagada.';
    if (!st) return 'Sin datos todavía.';
    if (!st.running) return st.err ? 'Detenida: ' + st.err : 'Arrancando… ' + (st.state || '');
    return 'Escuchando «Colita»' + (st.wakeMode ? ' (' + st.wakeMode + ')' : '') + '.' + (st.err ? ' Aviso: ' + st.err : '');
  },
  line() { if (!wakeOn()) return; const el = $('#wakeLine'); if (el) el.textContent = this.text(this.st()); },
  async rows() {
    const N = window.ColitaPhone;
    const items = [
      { k: 'mic', t: 'Micrófono', d: 'Para oír «Colita».', ok: N.hasPerm('mic'), b: 'Dar permiso', f: () => N.ask('mic') },
      { k: 'overlay', t: 'Mostrar sobre otras apps', d: 'Sin esto Android no deja que Colita abra WhatsApp, YouTube Music o la cámara con la pantalla apagada.', ok: N.check('overlay'), b: 'Abrir', f: () => N.openSetting('overlay') },
      { k: 'battery', t: 'Batería sin restricciones', d: 'Si no, Android apaga la escucha a los pocos minutos.', ok: N.check('battery'), b: 'Abrir', f: () => N.openSetting('battery') },
      { k: 'auto', t: 'Inicio automático (Xiaomi)', d: 'Actívalo para Colita. No puedo comprobarlo desde la app.', ok: null, b: 'Abrir', f: () => N.openSetting('autostart') },
      { k: 'pop', t: 'Ventanas emergentes en segundo plano (Xiaomi)', d: 'En «Permisos > Otros permisos» de Colita, activa «Mostrar ventanas emergentes mientras se ejecuta en segundo plano». También bloquea Colita en la pantalla de apps recientes.', ok: null, b: 'Abrir', f: () => N.openSetting('app') },
    ];
    const box = $('#wkList'); box.innerHTML = items.map(i => `<div class="wkRow"><div class="t">${esc(i.t)}<small>${esc(i.d)}</small></div>${i.ok === null ? '' : `<span class="st ${i.ok ? 'ok' : 'no'}">${i.ok ? 'Listo' : 'Falta'}</span>`}${i.ok ? '' : `<button data-k="${i.k}">${i.b}</button>`}</div>`).join('');
    items.forEach(i => { const b = box.querySelector(`[data-k="${i.k}"]`); if (b) b.onclick = () => { buzz(); i.f(); }; });
  },
  live() {
    const st = this.st(); const el = $('#wkLive'); if (!el) return;
    if (!st) { el.textContent = 'Sin datos.'; return; }
    el.innerHTML = `<b>Estado:</b> ${esc(this.text(st))}<br><b>Fase:</b> ${esc(st.state || '-')}<br><b>Último texto oído:</b> ${esc(st.heard || '-')}<br><b>Última orden:</b> ${esc(st.last || '-')}<br><b>Respondí:</b> ${esc(st.reply || '-')}<br><b>Veces que dijiste «Colita»:</b> ${st.wakes || 0}<br><b>Amplificación del micrófono:</b> ×${st.gain || 1}${st.learning ? `<br><b>Aprendiendo:</b> ${esc(st.learnLog || 'di «Colita» ahora…')}` : (st.phrases ? `<br><b>Formas aprendidas:</b> ${st.phrases}` : '')}<div id="wkBar"><i style="width:${Math.min(100, st.level || 0)}%"></i></div>`;
    $('#wkToggle').textContent = S.wake ? 'Apagar la escucha' : 'Activar';
  },
  async open() {
    await this.rows(); this.live(); openSheet('wakeSheet');
    const sh = $('#wakeSheet'); clearInterval(this.tm);
    this.tm = setInterval(() => { if (!sh.classList.contains('open')) { clearInterval(this.tm); return; } this.live(); this.line(); this.rows(); }, 1200);
  },
  async set(on) {
    if (on) {
      S.wake = true; saveS(); const err = await this.start();
      if (err) { S.wake = false; saveS(); toast(err, 5000); } else { toast('Escuchando «Colita»', 3000); if (!S.wakeGuided) { S.wakeGuided = 1; saveS(); this.open(); } }
    } else { S.wake = false; saveS(); window.ColitaPhone.wakeStop(); toast('Escucha apagada'); }
    const sw = $('#wakeSw'); if (sw) sw.checked = !!S.wake; this.line();
  },
  async resume() {
    if (!wakeOn()) return;
    try { const c = await DB.get('contacts'); if (window.ColitaPhone.setAliases) window.ColitaPhone.setAliases(JSON.stringify(c || {})); } catch (e) {}
    const st = this.st(); if (S.wake && !(st && st.running)) { const err = await this.start(); if (err) { toast(err, 4000); } }
    this.line();
  }
};
$('#wakeSw').onchange = e => { buzz(); WK.set(e.target.checked); };
$('#wakeGuide').onclick = () => { buzz(); WK.open(); };
$('#wkToggle').onclick = () => { buzz(); WK.set(!S.wake).then(() => WK.live()); };
$('#wkLearn').onclick = () => { buzz(); const N = window.ColitaPhone; if (!S.wake) { toast('Primero activa la escucha.', 3500); return; } const r = String(N.wakeLearn ? N.wakeLearn() : 'off'); toast(r === 'ok' ? 'Di «Colita» cinco veces, con una pausa entre cada una.' : 'La escucha no está corriendo.', 5000); WK.live(); };
$('#wkForget').onclick = () => { buzz(); const N = window.ColitaPhone; if (N.wakeForget) N.wakeForget(); toast('Listo, olvidé lo aprendido.', 3000); WK.live(); };

async function PDFX() { if (!pdfMod) { pdfMod = await import('./pdf-tools.js' + VER); pdfMod.ops.alCambiar(() => NUBE.sucio('pdf')); } pdfMod.init(pdfCtx()); return pdfMod.ops; }
const TYPE_ES = { pdf: 'PDF', img: 'imagen', word: 'Word', ppt: 'PowerPoint', excel: 'Excel', text: 'texto', cloud: 'formato antiguo', unknown: 'formato desconocido' };
const kb = b => !b ? '' : b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
const fileLine = f => `${f.ref} «${f.name}» (${TYPE_ES[f.type] || f.type}${f.pages ? ', ' + f.pages + ' pág' + (f.pages > 1 ? 's' : '') : ''}${f.size ? ', ' + kb(f.size) : ''}${f.kind === 'adj' && !f.id && !f.file ? ', ya no disponible' : ''})`;

function resetFiles(list) { FILES = list.map(f => ({ ...f })); }
function regFile(kind, data) {
  const pre = kind === 'res' ? 'R' : 'A';
  const n = FILES.filter(f => f.ref[0] === pre).reduce((m, f) => Math.max(m, +f.ref.slice(1) || 0), 0) + 1;
  const e = { ref: pre + n, kind, ...data }; FILES.push(e);
  chat.files = FILES.map(({ file, ...r }) => r);
  return e;
}
async function refreshLib() {
  const ops = await PDFX(); const mine = new Set(FILES.map(f => f.id).filter(Boolean));
  LIB = (await ops.recent(10)).filter(f => !mine.has(f.id)).slice(0, 6);
}
/* withImg: manda a la IA las fotos del último mensaje que tenga fotos (solo ese, para ahorrar) */
function chatHistory(withImg = false) {
  const out = []; const msgs = chat.messages.slice(-24);
  const imgMsg = withImg ? [...msgs].reverse().find(m => m.role === 'user' && fotosDe(m).length) : null;
  for (const m of msgs) {
    if (m.queued) continue;                      // pendientes de enviar: aún no cuentan
    let c = [m.content, m.note].filter(Boolean).join('\n');
    if (m.img && m.img.length && m !== imgMsg) c = (c ? c + '\n' : '') + `[Envió ${m.img.length > 1 ? m.img.length + ' fotos' : 'una foto'}]`;
    if (!c && m !== imgMsg) continue;
    const last = out[out.length - 1];
    if (last && last.role === m.role) { last.content += '\n' + c; if (m === imgMsg) last.images = fotosDe(m); }
    else { const e = { role: m.role, content: c || 'Mira esta foto.' }; if (m === imgMsg) e.images = fotosDe(m); out.push(e); }
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}

/* lo que hay en este momento: va al final del prompt */
function filesNow() {
  const name = P.name || 'tu alumno';
  const here = FILES.length ? FILES.map(f => '- ' + fileLine(f) + (f.kind === 'res' ? ' [resultado que entregaste]' : ' [lo subió ' + name + ']')).join('\n') : '- Ninguno todavía.';
  const lib = LIB.length ? LIB.map((f, i) => `- L${i + 1} «${f.name}» (PDF, ${f.pages || '?'} págs, ${kb(f.size)})`).join('\n') : '- Vacía.';
  return `Archivos de esta conversación:\n${here}\nMis PDF (biblioteca, recientes):\n${lib}`;
}
/* cuando la charla no trata de archivos basta con saber que existe la función: ahorra la mitad del cupo por mensaje */
const FILES_SHORT = `Archivos y recordatorios: la app convierte, une, separa, escanea, firma y comprime archivos en PDF, lee texto y tablas de fotos, y guarda recordatorios. Nunca digas que no puedes. Si te lo pide, escribe al final UNA etiqueta: <accion>{"tipo":"pedir_archivo","acepta":"pdf|imagen|documento|cualquiera"}</accion> para que lo suba, <accion>{"tipo":"camara","modo":"documento|traducir|identificar|codigo"}</accion> para abrir la cámara, o <accion>{"tipo":"recordar","texto":"…","cuando":"AAAA-MM-DDTHH:MM"}</accion> con la hora local.`;
const RX_ARCH = /\b(pdf|archivos?|documentos?|p[aá]ginas?|fotos?|im[aá]gen(es)?|word|excel|power ?point|ppt|esc[aá]n\w*|convi[eé]rt\w*|une\w*|unir|junta\w*|divid\w*|separa\w*|comprim\w*|firma\w*|sell[ao]\w*|numera\w*|rota\w*|gira\w*|recorta\w*|renombra\w*|c[aá]mara|tabla|ocr|subir|sube|subo|adjunt\w*|lib|qr|c[oó]digo)\b/i;
function necesitaArchivos(t, attach) {
  if (FILES.length || (attach && attach.length) || RX_ARCH.test(t || '')) return true;
  return !!chat && chat.messages.slice(-4).some(m => m.card || (m.files && m.files.length) || (m.role === 'user' && RX_ARCH.test(m.content || '')));
}
function filesPrompt() {
  const name = P.name || 'tu alumno';
  return `Manejo de archivos: además de enseñar, puedes convertir archivos a PDF y trabajar con PDF de verdad, dentro del teléfono de ${name}. Para hacerlo escribe al FINAL de tu respuesta una o más etiquetas <accion>{JSON de una línea}</accion>. La app las ejecuta y le entrega el archivo en el chat con botones para guardar, compartir y abrir. En tu texto solo anuncias en una frase corta lo que haces ("¡Listo, aquí tienes la página 3!"); no expliques pasos técnicos ni leas la etiqueta. Nunca digas que no puedes manejar archivos. La lista de archivos disponibles está al final, en AHORA MISMO.

Acciones posibles:
{"tipo":"pedir_archivo","acepta":"pdf|imagen|documento|cualquiera"} muestra un botón para subir archivos. Úsala cuando te pida algo y falte el archivo; en tu texto pídele que lo suba con calidez.
{"tipo":"convertir","archivos":["A1","A2"],"unir":true,"nombre":"…","orientacion":"auto|vertical|horizontal"} (si adjuntó varias fotos y pide unirlas o convertirlas, pon TODAS sus referencias en "archivos" en el orden en que llegaron; Colita le muestra una cuadrícula para revisar, girar y ordenar las hojas) Word, PowerPoint, Excel, imágenes o texto a PDF. "unir":false crea un PDF por archivo. Cada hoja sale vertical u horizontal según su foto; usa "orientacion" solo si lo pide. Las fotos de documentos se enderezan solas (recorta la hoja y quita la perspectiva) y Colita le muestra los bordes para que los confirme antes de convertir; no necesitas pedirlo. Si pide la foto tal cual, sin enderezar, usa "efecto":"ninguno". Las fotos llenan la hoja sin deformarse; si pide la foto entera sin recortes usa "ajuste":"completa", y si pide marco blanco "ajuste":"margen".
{"tipo":"camara","modo":"documento|traducir|identificar|codigo"} abre la cámara del celular. Úsala cuando quiera escanear un documento en papel (modo documento: varias páginas, sale un PDF escaneado), traducir algo impreso o un letrero (traducir), saber qué es un objeto o revisar riesgos de lo que tiene enfrente (identificar) o leer un código QR o de barras (codigo). En tu texto dile en media frase qué hacer ("apunta a la hoja y toca el botón").
{"tipo":"escanear","archivos":["A1"],"efecto":"original|bn|mejorado","unir":true} efecto de escáner como el modo Documentos de la cámara: recorta la hoja de la foto, corrige la perspectiva y aplica el efecto. "original" conserva los colores; "bn" es blanco y negro de alto contraste sin sombras (recibos, contratos, texto); "mejorado" limpia el fondo y aviva colores (firmas en tinta azul, sellos, gráficos). Si no dice cuál, usa "mejorado". Con fotos crea el PDF; con un PDF aplica el efecto a sus páginas (agrega "recorte":true solo si sus páginas son fotos de hojas).
{"tipo":"extraer","archivo":"A1","paginas":"3","nombre":"…"} PDF nuevo solo con esas páginas.
{"tipo":"eliminar","archivo":"A1","paginas":"2,4"} copia sin esas páginas.
{"tipo":"rotar","archivo":"A1","paginas":"todas","grados":90}
{"tipo":"dividir","archivo":"A1","rangos":"1-3,4-6"} o {"tipo":"dividir","archivo":"A1","cada":1} para cada página aparte.
{"tipo":"unir","archivos":["R1","L2"],"nombre":"…"}
{"tipo":"comprimir","archivo":"A1"} lo deja por debajo de 1 MB con la mejor calidad posible. Solo si pide un nivel, agrega "nivel":"ligera|media|fuerte".
{"tipo":"numerar","archivo":"A1","formato":"n|pn|pnt|nt","posicion":"bc|br|tr","saltar_caratula":false} (n="1", pn="Página 1", pnt="Página 1 de 9", nt="1 / 9"; bc abajo centro, br abajo derecha, tr arriba derecha).
{"tipo":"renombrar","archivo":"R1","nombre":"…"}
{"tipo":"editar","archivo":"R1","pagina":2} abre el editor para que escriba, firme, tape, resalte o cambie texto con sus dedos.
{"tipo":"tabla","archivos":["A1"],"nombre":"…"} lee la tabla de una foto o PDF con visión y deja que la revise y baje en Excel (necesita internet y un cerebro que vea).
{"tipo":"ocr","archivo":"A1","modo":"buscable|extraer"} lee el texto de una foto o un PDF escaneado, en el teléfono y sin internet. "buscable" deja el PDF con texto seleccionable; "extraer" muestra el texto para copiarlo.
{"tipo":"firmar","archivo":"R1","sello":true} abre la pantalla para poner su firma (y un sello con nombre, cargo y fecha) donde él toque.
{"tipo":"recordar","texto":"…","cuando":"2026-12-10T08:00"} guarda un recordatorio con aviso. "cuando" va en hora local, formato AAAA-MM-DDTHH:MM, calculado desde la fecha y hora de hoy.

Reglas de archivos:
- Páginas: "3", "1-3,5", "8-fin", "fin" (la última), "todas".
- Usa solo referencias de las listas. "esto", "el archivo", "el PDF" o "lo que te pasé" es el último que subió; "ese" o "el que me diste" es el último resultado; "ultimo" sirve como referencia al archivo más reciente.
- Si el archivo no es PDF y pide páginas, comprimir o numerar, la app lo convierte primero.
- Regla automática: cuando el archivo original o el resultado pesa más de 2 MB, la app entrega el PDF optimizado por debajo de 1 MB. Si la nota de entrega dice "optimizado", menciónalo en una frase corta en tu siguiente respuesta solo si viene al caso.
- Para varias tareas en cadena ("conviértelo y comprímelo") pon una etiqueta por tarea, en orden; la segunda usa "ultimo".
- Si falta un dato que cambia el resultado (qué páginas quiere, cuál de varios archivos), pregúntalo sin etiqueta. Si es obvio, hazlo directo.
- Cuando acabe de subir archivos sin decir qué quiere, y antes no pidió nada, pregúntale qué hacer con ellos.`;
}

function parseActions(raw) {
  const out = [];
  for (const m of raw.matchAll(/<accion>([\s\S]*?)<\/accion>/gi)) {
    try { const j = JSON.parse(m[1].trim()); (Array.isArray(j) ? j : [j]).forEach(a => a && a.tipo && out.push(a)); } catch (e) { /* etiqueta mal formada */ }
  }
  return out;
}
function resolveRef(r) {
  r = String(r == null ? '' : r).trim().toUpperCase();
  if (!r || /^(ULTIMO|ÚLTIMO|LAST|ESTO|ESE)$/.test(r)) return FILES[FILES.length - 1] || null;
  if (/^L\d+$/.test(r)) { const l = LIB[+r.slice(1) - 1]; return l ? { ref: r, kind: 'lib', id: l.id, name: l.name, type: 'pdf', pages: l.pages, size: l.size } : null; }
  return FILES.find(f => f.ref === r) || null;
}
async function entryOf(fe) {
  const ops = await PDFX();
  if (fe.id) { const e = await ops.get(fe.id); if (e) return e; throw new Error(NUBE.on ? `«${fe.name}» no está en este equipo. Activa Mis PDF en Ajustes, Mis equipos, o adjúntalo aquí` : `«${fe.name}» ya no está en Mis PDF`); }
  if (fe.file) return fe.file;
  throw new Error(`ya no tengo «${fe.name}» en memoria; súbelo otra vez con el clip`);
}
/* devuelve el PDF de la biblioteca; si es otro formato lo convierte antes */
async function pdfOf(fe, prog) {
  const e = await entryOf(fe);
  if (!(e instanceof Blob)) return e;
  const ops = await PDFX();
  const [r] = await ops.convert([e], {}, prog);
  deliver(r, 'convertido a PDF');
  return r;
}

function addUpload(el, acepta) {
  if (!el || el.querySelector('.upBtn')) return;
  const acc = { pdf: 'application/pdf,.pdf', imagen: 'image/*,.heic,.heif,.tif,.tiff', documento: '.doc,.docx,.ppt,.pptx,.pps,.ppsx,.xls,.xlsx,.xlsm,.csv,.ods,.odt,.odp,.rtf,.txt,application/pdf' }[String(acepta || '').toLowerCase()] || '';
  const b = document.createElement('button'); b.className = 'upBtn';
  b.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 16V4M7 9l5-5 5 5M5 20h14"/></svg>Subir archivo';
  b.onclick = () => { buzz(); const i = $('#chatFile'); i.accept = acc; i.click(); };
  el.appendChild(b); scrollDown();
}

function deliver(entry, extra) {
  if (entry.auto && !extra) extra = `optimizado de ${kb(entry.auto.before)}`;
  const fe = regFile('res', { id: entry.id, name: entry.name, type: 'pdf', pages: entry.pages, size: entry.size });
  renderCard(entry.id, extra, entry);
  if (S.autoSave && !IS_IOS) PDFX().then(ops => ops.save(entry, 'save')).catch(() => {});   // en iPhone el sistema exige un toque: usa el botón de la tarjeta
  chat.messages.push({ role: 'assistant', content: '', ts: Date.now(), card: { id: entry.id, extra: extra || '' }, note: `(Entregué ${fileLine(fe)}${extra ? ' · ' + extra : ''})` });
  return fe;
}
async function renderCard(id, extra, entry) {
  const el = document.createElement('div'); el.className = 'msg bot card';
  el.innerHTML = `<div class="th">PDF</div><div class="inf"><b>…</b><small></small><div class="acts">
    <button class="pri" data-a="save">${IS_IOS ? 'Guardar en Archivos' : 'Guardar'}</button><button data-a="share">Compartir</button><button data-a="view">Ver</button><button data-a="open">Editar</button></div></div>`;
  $('#chat').appendChild(el); scrollDown();
  const ops = await PDFX();
  const f = entry || await ops.get(id);
  if (!f) { el.querySelector('b').textContent = NUBE.on ? 'Este PDF está en otro de tus equipos' : 'Archivo eliminado de Mis PDF'; if (NUBE.on) el.querySelector('small').textContent = 'Para tenerlo aquí, activa Mis PDF en Ajustes, Mis equipos'; el.querySelector('.acts').remove(); return el; }
  el.querySelector('b').textContent = f.name;
  el.querySelector('small').textContent = `${f.pages || '?'} pág${f.pages === 1 ? '' : 's'} · ${kb(f.size)}${extra ? ' · ' + extra : ''}`;
  el.querySelectorAll('[data-a]').forEach(b => b.onclick = async () => {
    buzz(); const cur = await ops.get(id); if (!cur) { toast('Ese PDF ya no está en Mis PDF'); return; }
    if (b.dataset.a === 'open') { if (Live.on) Live.stop(true); ops.edit(cur); }
    else if (b.dataset.a === 'view') ops.view(cur);
    else ops.save(cur, b.dataset.a);
  });
  ops.thumb(f).then(u => { if (u) { const t = el.querySelector('.th'); t.style.backgroundImage = `url(${u})`; t.textContent = ''; } });
  return el;
}

/* el PDF quedó sobre 1 MB porque más compresión lo haría ilegible: se avisa y se ofrece bajarlo igual */
function overNote(r, fe, notes) {
  if (!r || !r.auto || !r.auto.over || !fe) return;
  const kb = (r.size / 1048576).toFixed(2).replace('.', ',');
  const t = `Quedó en ${kb} MB con ${r.pages} páginas: lo dejé un poco sobre 1 MB para que la letra se lea bien. Si igual lo necesitas bajo 1 MB, tócalo abajo (la letra pequeña perderá nitidez).`;
  const n = addMsg('note', t); notes.push('(' + t + ')');
  setTimeout(() => renderNext(n, [{ t: 'Bájalo de 1 MB igual', a: { tipo: 'comprimir', archivo: fe.ref } }]), 50);
}

async function runActions(acts, el, am) {
  const ops = await PDFX(); const notes = []; let delivered = 0;
  const prog = t => face('thinking', String(t).slice(0, 70));
  const one = r => { const fe = resolveRef(r); if (!fe) throw new Error(`no encuentro ${r ? '«' + r + '»' : 'el archivo'}; súbelo con el clip`); return fe; };
  const many = rs => (Array.isArray(rs) && rs.length ? rs : ['ultimo']).map(one);
  // lote: la última vez que JC adjuntó varias fotos juntas
  const lastU = [...chat.messages].reverse().find(m => m.role === 'user' && m.content);
  const batch = [...chat.messages].reverse().find(m => m.role === 'user' && m.files && m.files.length > 1);
  const pick = /\b(solo|sólo|excepto|menos|sin la|sin el|la primera|la segunda|la tercera|la última|las? \d|n[uú]mero \d)\b/i.test(lastU ? lastU.content : '');
  const allOf = rs => {
    if (!batch || pick || !Array.isArray(rs) || !rs.length) return rs;
    const refs = rs.map(r => { const f = resolveRef(r); return f && f.ref; });
    return refs.every(r => r && batch.files.includes(r)) && refs.length < batch.files.length ? batch.files.slice() : rs;
  };
  for (const a of acts.slice(0, 6)) {
    const tipo = String(a.tipo || '').toLowerCase().replace(/\s+/g, '_');
    try {
      if (tipo.startsWith('tel_')) {
        if (!phoneOn()) { const t = 'Esa orden del teléfono solo funciona en la app Android de Colita.'; addMsg('note', t); notes.push('(' + t + ')'); continue; }
        const P = await PHX(); const r = await P.exec({ ...a, tipo }); addMsg('note', r.say); notes.push('(' + r.say + ')');
        if (r.chips) renderNext(el, r.chips); if (r.after) r.after(); continue;
      }
      if (tipo === 'pedir_archivo') { addUpload(el, a.acepta); continue; }
      face('thinking', 'Preparando tu archivo…');
      if (tipo === 'unir' && many(allOf(a.archivos)).every(f => f.type !== 'pdf')) { a.unir = true; a.archivos = allOf(a.archivos); }
      if (tipo === 'convertir' || (tipo === 'unir' && a.unir === true && many(a.archivos).every(f => f.type !== 'pdf'))) {
        if (a.unir !== false) a.archivos = allOf(a.archivos);
        const items = await Promise.all(many(a.archivos).map(entryOf));
        const out = await ops.convert(items, { merge: a.unir !== false, name: a.nombre, orientacion: a.orientacion, efecto: a.efecto, recorte: a.recorte }, prog);
        out.forEach(r => { const fe = deliver(r); overNote(r, fe, notes); }); delivered += out.length;
        if (out.warnings && out.warnings.length) { const t = out.warnings.join(' '); addMsg('note', t); notes.push('(Aviso de conversión: ' + t + ')'); }
        if (out.errors && out.errors.length) { addMsg('err', 'No pude convertir: ' + out.errors.join('; ')); notes.push('(Falló al convertir: ' + out.errors.join('; ') + ')'); }
        continue;
      }
      if (tipo === 'unir') {
        const list = []; for (const fe of many(a.archivos)) list.push(await pdfOf(fe, prog));
        if (list.length < 2) throw new Error('para unir necesito al menos dos archivos');
        deliver(await ops.merge(list, a.nombre)); delivered++; continue;
      }
      if (tipo === 'camara' || tipo === 'cámara') { Cam.open(a.modo || 'documento'); notes.push(`(Abrí la cámara en modo ${a.modo || 'documento'})`); continue; }
      if (tipo === 'escanear') {   // fotos: convierte con efecto; PDF: aplica el efecto a sus páginas
        const fes = many(a.unir !== false ? allOf(a.archivos || (a.archivo ? [a.archivo] : null)) : (a.archivos || (a.archivo ? [a.archivo] : null)));
        const imgs = fes.filter(f => f.type !== 'pdf'), pdfs = fes.filter(f => f.type === 'pdf');
        if (imgs.length) {
          const out = await ops.convert(await Promise.all(imgs.map(entryOf)), { merge: a.unir !== false, name: a.nombre, efecto: a.efecto || 'mejorado', recorte: a.recorte }, prog);
          out.forEach(r => { const fe = deliver(r); overNote(r, fe, notes); }); delivered += out.length;
          if (out.errors && out.errors.length) addMsg('err', 'No pude escanear: ' + out.errors.join('; '));
        }
        for (const fe of pdfs) { deliver(await ops.scan(await pdfOf(fe, prog), a.efecto || 'mejorado', !!a.recorte, prog)); delivered++; }
        continue;
      }
      if (tipo === 'recordar' || tipo === 'recordar_ics' || tipo === 'recordar_ver') {
        if (tipo === 'recordar_ver') { openRem(); notes.push('(Abrí la lista de recordatorios)'); continue; }
        const X = await EX();
        if (tipo === 'recordar_ics') { const r = Rem.list.find(x => x.id === a.id); if (!r) throw new Error('ese recordatorio ya no existe'); await remIcs([r]); continue; }
        const at = new Date(a.cuando).getTime(); if (!isFinite(at)) throw new Error('no entendí cuándo; dime día y hora');
        if (at < Date.now() - 60000) throw new Error('esa hora ya pasó');
        const txt = String(a.texto || '').trim() || 'Recordatorio'; Rem.pending = null;
        const r = await Rem.add(txt, at); const m = `Anotado para ${X.fmtWhen(new Date(at))}: «${r.text}».`;
        addMsg('note', m); notes.push('(' + m + ')'); continue;
      }
      if (tipo === 'biblioteca') { (await BIB()).abrir(); notes.push('(Abrí la biblioteca)'); continue; }
      if (tipo === 'copia') { await backupExport({ pdf: true, keys: false }); continue; }
      if (tipo === 'tabla') {
        const fes = many(allOf(a.archivos || (a.archivo ? [a.archivo] : null))); const items = [];
        for (const fe of fes) { if (fe.type !== 'pdf' && fe.type !== 'img') throw new Error(`«${fe.name}» no es foto ni PDF`); items.push(await entryOf(fe)); }
        await ops.table(items, a.nombre || (fes[0] && fes[0].name.replace(/\.[^.]+$/, '')), prog);
        notes.push('(Mostré la tabla leída para que la revise y la baje en Excel)'); continue;
      }
      const fe = one(a.archivo);
      if (tipo === 'ocr') {
        if (fe.type === 'img') { const file = fe.file || await entryOf(fe); const txt = await ops.imageText(file); ops.showText(fe.name, txt || '(No encontré texto legible)'); notes.push('(Mostré el texto leído de la foto)'); continue; }
        const f0 = await pdfOf(fe, prog);
        if (a.modo === 'buscable') {
          const r = await ops.ocr(f0, 'buscable', prog);
          if (r.entry) { deliver(r.entry, 'ahora se puede buscar y copiar'); delivered++; } else { const t = r.skipped ? 'Ese PDF ya tiene texto, no hizo falta.' : 'No encontré páginas para leer.'; addMsg('note', t); notes.push('(' + t + ')'); }
        } else { const r = await ops.textFor(f0, prog); ops.showText(f0.name, r.text || '(No encontré texto legible)'); notes.push('(Mostré el texto del PDF)'); }
        continue;
      }
      if (tipo === 'firmar') {
        const f0 = await pdfOf(fe, prog); const r = await ops.sign(f0, { stamp: !!a.sello, prog });
        if (r && r.entry) { deliver(r.entry, 'firmado'); delivered++; } else notes.push('(Canceló la firma)');
        continue;
      }
      if (tipo === 'renombrar') {
        const f = await pdfOf(fe, prog); await ops.rename(f, a.nombre || f.name);
        fe.name = f.name; chat.files = FILES.map(({ file, ...r }) => r);
        deliver(f, 'renombrado'); delivered++; continue;
      }
      const f = await pdfOf(fe, prog);
      if (tipo === 'extraer') { deliver(await ops.extract(f, a.paginas, a.nombre)); delivered++; }
      else if (tipo === 'eliminar') { deliver(await ops.remove(f, a.paginas, a.nombre)); delivered++; }
      else if (tipo === 'rotar') { deliver(await ops.rotate(f, a.paginas || 'todas', a.grados || 90, a.nombre)); delivered++; }
      else if (tipo === 'dividir') { const out = await ops.split(f, { rangos: a.rangos || a.paginas, cada: a.cada, nombre: a.nombre }); out.forEach(r => deliver(r)); delivered += out.length; }
      else if (tipo === 'comprimir') {
        const r = await ops.compress(f, a.nivel, prog);
        if (r.entry) { deliver(r.entry, `antes ${kb(r.before)}`); delivered++; }
        else { const t = `Ese PDF ya estaba optimizado (${kb(r.before)}). Pídeme compresión fuerte si necesitas que pese menos.`; addMsg('bot', t); notes.push('(' + t + ')'); }
      }
      else if (tipo === 'numerar') { deliver(await ops.number(f, a)); delivered++; }
      else if (tipo === 'editar') { if (Live.on) Live.stop(true); await ops.edit(f, a.pagina); notes.push(`(Abrí el editor con «${f.name}»)`); }
      else throw new Error(`no conozco la acción "${a.tipo}"`);
    } catch (e) {
      const msg = String(e && e.message || e);
      addMsg('err', 'No pude hacerlo: ' + msg); notes.push(`(Falló ${tipo}: ${msg})`); emote('caida');
    }
  }
  if (notes.length) am.note = [am.note, ...notes].filter(Boolean).join('\n');
  if (delivered) { happy(); buzz(20); }
  face('idle', MODES[S.mode].status);
  chat.updated = Date.now(); DB.saveChat(chat);
}

async function attachFiles(fs) {
  if (thinking) { toast('Espera que Colita termine de responder'); return; }
  // notas de voz y grabaciones: se pasan a texto en vez de convertirlas a PDF
  const au = fs.filter(f => /^(audio|video)\//.test(f.type) || /\.(ogg|opus|oga|m4a|mp3|wav|aac|amr|weba|webm|mp4|3gp|flac)$/i.test(f.name || ''));
  if (au.length) { fs = fs.filter(f => !au.includes(f)); const t = txt.value.trim(); limpiarCaja(); await (await mod('minutas')).adjuntos(au, t); if (!fs.length) return; }
  let ops;
  try { ops = await PDFX(); } catch (e) { toast('No pude preparar los archivos: ' + e.message, 4000); return; }
  const regs = [];
  for (const f of fs) {
    const t = ops.kindOf(f);
    try {
      if (t === 'pdf') { const en = await ops.importPdf(f); regs.push(regFile('adj', { id: en.id, name: en.name, type: 'pdf', pages: en.pages, size: en.size })); }
      else regs.push(regFile('adj', { file: f, name: f.name, type: t, size: f.size }));
    } catch (e) { toast(`No pude leer ${f.name}: ${e.message}`, 4000); }
  }
  if (!regs.length) return;
  const t = txt.value.trim(); limpiarCaja();
  if (Live.on) Live.stop(true);
  send(t, regs);
}
$('#chatFile').onchange = e => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) attachFiles(fs); };

async function openPdf(opts) {
  try {
    if (!pdfMod) { toast('Abriendo herramientas PDF…', 1500); pdfMod = await import('./pdf-tools.js' + VER); }
    if (Live.on) Live.stop(true);
    pdfMod.open(pdfCtx(), opts);
  } catch (e) { toast('No pude abrir las herramientas PDF: ' + e.message, 5000); }
}
$('#btnPdf').onclick = () => { buzz(); cerrarPanel(); openPdf(); };

/* botón Atrás de Android: cierra lo que esté encima, después vuelve al inicio y recién ahí sale */
if (NAPP) NAPP.addListener('backButton', () => { if (cerrarEncima()) return; if (!enInicio() && !thinking) { nueva(); return; } NAPP.minimizeApp ? NAPP.minimizeApp() : NAPP.exitApp(); });
$('#btnImport').onclick = () => { buzz(); $('#fileImport').click(); };
$('#fileImport').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (d.app !== 'colita') throw new Error('no es un respaldo de Colita');
    if (d.profile) { P = { ...P, ...d.profile }; await saveP(); }
    if (d.memory) { for (const k of Object.keys(MODES)) if (d.memory[k]) M[k] = { ...emptyMem(), ...d.memory[k] }; await saveM(); }
    if (Array.isArray(d.chats)) for (const c of d.chats) if (c && c.id) await DB.saveChat(c);
    fillSettings(); toast('Respaldo importado');
  } catch (err) { toast('No pude importar: ' + err.message); }
  e.target.value = '';
};

function setBadge() {
  document.body.classList.toggle('sinVoz', !hayVoz() && !S.keys.gemini);   // se revisa cada vez que cambian las keys
  const p = S.provider; const b = $('#provBadge');
  const ready = providerReady(p);
  const fb = backupProv(p);
  $('#pNom').textContent = P.name || 'Tú'; $('#pIni').textContent = (P.name || 'T').trim()[0].toUpperCase();
  let t = ready ? curModel(p) : fb ? PROVIDERS[fb].label + ' (respaldo)' : 'Falta tu API key';
  if (CU && cuE && ready && ['groq', 'gemini'].includes(p)) { const q = CU.resumen(cuE, ['groq', 'gemini'].filter(x => providerReady(x) && !vetado(x)), cuOtros).libres; b.title = curModel(p); t = q === 1 ? 'Queda 1 gratis hoy' : `Quedan ${q} gratis hoy`; }
  b.textContent = t;
  b.classList.toggle('off', !ready && !fb);
}

/* ---------- bienvenida ---------- */
$('#btnStart').onclick = async () => {
  buzz(); Voice.unlock();
  const n = $('#wName').value.trim(); const k = $('#wKey').value.trim(); const g = $('#wGem').value.trim(); const mi = $('#wMis').value.trim();
  if (!n) { toast('Dime cómo te llamo'); $('#wName').focus(); return; }
  P.name = n; await saveP(); S.visto = VISTO;
  if (k) S.keys.groq = k;
  if (g) S.keys.gemini = g;
  if (mi) S.keys.mistral = mi;
  if (!k) S.provider = g ? 'gemini' : mi ? 'mistral' : S.provider;
  if (S.provider === 'groq' && !g && mi) S.fbProv = 'mistral';
  await saveS();
  $('#welSheet').classList.remove('open'); ponerGata('inicio'); setBadge();
  await newChat(); setTimeout(() => emote('salto'), 450);
  if (S.autoSpeak) Speaker.push(`¡Hola, ${n}! Soy Colita, tu gatita de bloques. Muevo la colita cada vez que aprendemos algo juntos. ¿Empezamos?`);
  if (!k && !g && !mi) { toast('Agrega una API key de Groq, Gemini o Mistral en Ajustes'); }
};
$$('#welSheet input').forEach(i => i.addEventListener('keydown', e => { buzz(4); if (e.key === 'Enter') { e.preventDefault(); $('#btnStart').click(); } }));

/* =========================================================
   CÁMARA DE COLITA: escanear documentos, traducir, identificar
   objetos y leer códigos QR o de barras
   ========================================================= */
/* foto (Blob) a lienzo, con plan B para Safari antiguos sin createImageBitmap con opciones */
async function blobToCanvas(blob, max = 3000) {
  let img, close = () => {};
  try { img = await createImageBitmap(blob, { imageOrientation: 'from-image' }); close = () => img.close && img.close(); }
  catch (e) { const u = URL.createObjectURL(blob); img = new Image(); img.src = u; await img.decode(); close = () => URL.revokeObjectURL(u); }
  const w = img.width || img.naturalWidth, h = img.height || img.naturalHeight, k = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0, c.width, c.height); close();
  return c;
}
const scriptP = {};
function loadJS(src) {
  return scriptP[src] || (scriptP[src] = new Promise((ok, ko) => { const t = document.createElement('script'); t.src = src; t.onload = ok; t.onerror = () => { delete scriptP[src]; ko(new Error('No pude cargar ' + src)); }; document.head.appendChild(t); }));
}
const CODE_NAME = { qr_code: 'QR', ean_13: 'EAN-13', ean_8: 'EAN-8', upc_a: 'UPC-A', upc_e: 'UPC-E', code_128: 'Code 128', code_39: 'Code 39', code_93: 'Code 93', codabar: 'Codabar', itf: 'ITF', data_matrix: 'Data Matrix', pdf417: 'PDF417', aztec: 'Aztec' };
const Codes = {
  native: null, zx: null, Z: null, cv: null,
  async init() {
    if (this.native || this.zx) return;
    if ('BarcodeDetector' in window) {
      try { const f = await BarcodeDetector.getSupportedFormats(); if (f && f.length) { this.native = new BarcodeDetector({ formats: f }); return; } } catch (e) {}
    }
    await loadJS('vendor/zxing/zxing.min.js');
    const Z = this.Z = window.ZXing; const hints = new Map();
    hints.set(Z.DecodeHintType.TRY_HARDER, true);
    this.zx = new Z.MultiFormatReader(); this.zx.setHints(hints);
    this.cv = document.createElement('canvas');
  },
  async detect(video) {
    if (this.native) {
      const r = await this.native.detect(video);
      return r.length ? { text: r[0].rawValue, format: CODE_NAME[r[0].format] || r[0].format, pts: r[0].cornerPoints } : null;
    }
    const vw = video.videoWidth, vh = video.videoHeight; if (!vw) return null;
    const k = Math.min(1, 900 / Math.max(vw, vh)); const c = this.cv; c.width = Math.round(vw * k); c.height = Math.round(vh * k);
    c.getContext('2d', { willReadFrequently: true }).drawImage(video, 0, 0, c.width, c.height);
    try {
      const Z = this.Z; const res = this.zx.decode(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(c))));
      const f = String(Z.BarcodeFormat[res.getBarcodeFormat()] || '').toLowerCase();
      const pts = (res.getResultPoints() || []).map(p => ({ x: p.getX() / k, y: p.getY() / k }));
      return { text: res.getText(), format: CODE_NAME[f] || f.toUpperCase(), pts };
    } catch (e) { return null; }
  }
};

const Cam = {
  on: false, mode: 'doc', stream: null, track: null, pages: [], timer: 0, q: null, qShow: null, miss: 0, stable: 0, busy: false, paused: false, scan: null, torch: false,
  vid: () => $('#camVid'),
  async open(mode = 'doc') {
    if (Live.on) Live.stop(true);
    stopAll(); setHands(false);
    this.on = true; this.pages = []; this.q = this.qShow = null; this.paused = false;
    $('#camView').classList.add('open'); $('#camView').setAttribute('aria-hidden', 'false');
    this.setMode({ documento: 'doc', doc: 'doc', traducir: 'tra', tra: 'tra', identificar: 'ide', ide: 'ide', codigo: 'cod', código: 'cod', cod: 'cod', qr: 'cod' }[String(mode).toLowerCase()] || 'doc');
    this.eff(S.camEff || 'mejorado');
    if (!this.scan) try { this.scan = await import('./scan.js'); } catch (e) { toast('No pude cargar el escáner: ' + e.message, 4000); }
    await this.start();
  },
  async start() {
    this.msg('Abriendo la cámara…');
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('este navegador no da acceso a la cámara');
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
      if (!this.on) { this.stopStream(); return; }
      const v = this.vid(); v.srcObject = this.stream; await v.play().catch(() => {});
      this.track = this.stream.getVideoTracks()[0];
      try { const cap = this.track.getCapabilities ? this.track.getCapabilities() : {}; $('#camTorch').hidden = !cap.torch; if (cap.focusMode && cap.focusMode.includes('continuous')) this.track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {}); } catch (e) {}
      this.hint(); this.loop();
    } catch (e) {
      const denied = /denied|permission|NotAllowed/i.test(e.name + e.message);
      this.msg(denied ? 'Sin permiso de cámara: actívalo en los ajustes del teléfono' : 'No pude abrir la cámara');
      toast(denied ? 'Dale permiso de cámara a Colita. Mientras tanto usa Galería.' : 'Cámara no disponible: ' + e.message + '. Usa Galería.', 5000);
    }
  },
  stopStream() { if (this.stream) this.stream.getTracks().forEach(t => t.stop()); this.stream = this.track = null; const v = this.vid(); if (v) v.srcObject = null; },
  /* la cámara queda dedicada a un solo código (emparejar equipos): fn devuelve true si le sirve */
  solo(fn, t) { this.alLeer = fn; this.pista = t; $('#camView').classList.add('solo'); this.hint(); },
  close() {
    this.on = false; this.alLeer = null; $('#camView').classList.remove('solo'); clearTimeout(this.timer); this.stopStream(); this.torch = false; $('#camTorch').classList.remove('on');
    $('#camView').classList.remove('open'); $('#camView').setAttribute('aria-hidden', 'true'); this.hideRes();
    const g = $('#camOv').getContext('2d'); g.clearRect(0, 0, 9999, 9999);
    face('idle', MODES[S.mode].status);
  },
  msg(t) { $('#camMsg').textContent = t; },
  hint() {
    if (this.alLeer) return this.msg(this.pista);
    this.msg({ doc: this.pages.length ? `Página ${this.pages.length + 1}: apunta a la siguiente hoja` : 'Apunta a la hoja sobre un fondo oscuro', tra: 'Encuadra el texto en inglés y toma la foto', ide: 'Apunta al objeto y toma la foto', cod: 'Apunta al código QR o de barras' }[this.mode]);
  },
  setMode(m) {
    this.mode = m; this.q = this.qShow = null; this.hideRes(); this.paused = false;
    $('#camView').classList.toggle('cov', m === 'ide' || m === 'cod');
    $$('#camModes button').forEach(b => b.classList.toggle('on', b.dataset.m === m));
    $('#camEff').style.display = m === 'doc' ? 'flex' : 'none';
    $('#camShot').classList.toggle('hide', m === 'cod');
    $('#camFile').multiple = m === 'doc';   // en Documento puedes elegir varias fotos de la galería
    $('#camGal').classList.toggle('off', m === 'cod');
    this.counter();
    if (m === 'cod') Codes.init().catch(e => toast('No pude preparar el lector: ' + e.message, 4000));
    if (this.stream) this.hint();
  },
  eff(e) { S.camEff = e; saveS(); $$('#camEff button').forEach(b => b.classList.toggle('on', b.dataset.e === e)); },
  counter() {
    const n = this.pages.length, d = $('#camDone'), b = $('#camN');
    d.classList.toggle('off', this.mode !== 'doc' || !n);
    b.textContent = n; b.style.backgroundImage = n ? `url(${this.pages[n - 1].thumb})` : '';
  },
  /* convierte un punto del video (normalizado) a pantalla: en Documento y Traducir se ve el cuadro completo (contain),
     en Identificar y Código la imagen llena la pantalla (cover) */
  map(p) {
    const v = this.vid(), W = v.clientWidth, H = v.clientHeight, vw = v.videoWidth || 1, vh = v.videoHeight || 1;
    const cov = $('#camView').classList.contains('cov');
    const s = cov ? Math.max(W / vw, H / vh) : Math.min(W / vw, H / vh), dx = (W - vw * s) / 2, dy = (H - vh * s) / 2;
    return { x: p.x * vw * s + dx, y: p.y * vh * s + dy };
  },
  draw(points, color = '#fbbf24') {
    const c = $('#camOv'), dpr = window.devicePixelRatio || 1;
    if (c.width !== c.clientWidth * dpr) { c.width = c.clientWidth * dpr; c.height = c.clientHeight * dpr; }
    const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, c.width, c.height);
    if (!points) return;
    const P = points.map(p => this.map(p));
    g.beginPath(); P.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); g.closePath();
    g.fillStyle = color === '#fbbf24' ? 'rgba(251,191,36,.18)' : 'rgba(103,232,249,.18)'; g.fill();
    g.lineWidth = 3; g.strokeStyle = color; g.stroke();
    P.forEach(p => { g.beginPath(); g.arc(p.x, p.y, 7, 0, 7); g.fillStyle = color; g.fill(); });
  },
  async loop() {
    if (!this.on) return;
    const v = this.vid();
    try {
      if (v.videoWidth && !this.paused && !this.busy) {
        if (this.mode === 'doc' || this.mode === 'tra') await this.liveDoc(v);
        else if (this.mode === 'cod') await this.liveCode(v);
        else this.draw(null);
      }
    } catch (e) { /* un cuadro malo no detiene la cámara */ }
    this.timer = setTimeout(() => this.loop(), this.mode === 'cod' ? 220 : 320);
  },
  frame(v, max) {
    const k = Math.min(1, max / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement('canvas'); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
    c.getContext('2d', { willReadFrequently: true }).drawImage(v, 0, 0, c.width, c.height); return c;
  },
  async liveDoc(v) {
    if (!this.scan) return;
    const q = this.scan.detectQuad(this.frame(v, 360));
    if (q) {
      this.miss = 0;
      const moved = this.q ? Math.max(...q.map((p, i) => Math.hypot(p.x - this.q[i].x, p.y - this.q[i].y))) : 1;
      this.stable = moved < 0.025 ? this.stable + 1 : 0;
      this.q = q;
      this.qShow = this.qShow ? this.qShow.map((p, i) => ({ x: p.x + (q[i].x - p.x) * 0.55, y: p.y + (q[i].y - p.y) * 0.55 })) : q;
      if (this.mode === 'doc') this.msg(this.stable >= 2 ? '¡Hoja lista! Toca el botón' : 'Hoja encontrada, quieto un momento…');
    } else if (++this.miss > 2) { this.q = this.qShow = null; this.stable = 0; if (this.mode === 'doc') this.hint(); }
    this.draw(this.qShow);
  },
  async liveCode(v) {
    const r = await Codes.detect(v);
    if (!r) { this.draw(null); return; }
    const vw = v.videoWidth, vh = v.videoHeight;
    if (r.pts && r.pts.length >= 3) this.draw(r.pts.map(p => ({ x: p.x / vw, y: p.y / vh })), '#67e8f9');
    if (this.alLeer) { const f = this.alLeer; if (f(r)) { buzz(60); this.close(); } return; }
    this.paused = true; buzz(60); this.showCode(r);
  },
  async grab() {
    const v = this.vid();
    // foto con la resolución completa del sensor cuando el teléfono lo permite
    if (window.ImageCapture && this.track && this.mode !== 'ide') {
      try {
        const blob = await Promise.race([new ImageCapture(this.track).takePhoto(), sleep(3500).then(() => { throw new Error('lento'); })]);
        const c = await blobToCanvas(blob, 3000);
        return { c, sameFrame: Math.abs(c.width / c.height - v.videoWidth / v.videoHeight) < 0.02 };
      } catch (e) { /* sigue con el cuadro del video */ }
    }
    return { c: this.frame(v, 3000), sameFrame: true };
  },
  flash() { const f = document.createElement('div'); f.className = 'camFlash'; $('#camView').appendChild(f); setTimeout(() => f.remove(), 400); },
  async shoot() {
    if (this.busy) return;
    if (!this.stream) { $('#camGal').click(); return; }
    this.busy = true; buzz(25); this.flash();
    try {
      const { c, sameFrame } = await this.grab();
      await this.useCanvas(c, sameFrame ? this.q : null);
    } finally { this.busy = false; }
  },
  async useCanvas(c, liveQ) {
    if (this.mode === 'doc') {
      this.msg('Buscando los bordes…'); await sleep(20);
      const q = (this.scan && this.scan.detectQuad(c)) || liveQ || null;
      const t = document.createElement('canvas'); const k = 120 / Math.max(c.width, c.height); t.width = c.width * k; t.height = c.height * k; t.getContext('2d').drawImage(c, 0, 0, t.width, t.height);
      const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.93)); c.width = c.height = 0;   // libera memoria: el iPhone se queda corto con varias páginas
      this.pages.push({ blob, quad: q || 'full', thumb: t.toDataURL('image/jpeg', 0.7) });
      this.counter(); this.hint();
      toast(q ? `Página ${this.pages.length} lista` : `Página ${this.pages.length}: no vi bien los bordes, va la foto completa`, 2200);
      return;
    }
    // Traducir e Identificar: la foto va a Colita
    let send_ = c;
    if (this.mode === 'tra' && this.scan) { const q = this.scan.detectQuad(c) || liveQ; if (q) send_ = this.scan.scanCanvas(c, { efecto: 'mejorado', quad: q }); }
    const url = await toDataURL(send_, this.mode === 'tra' ? 1800 : 1280, 0.85);
    const ask = this.mode === 'tra' ? 'Traduce al español el texto de esta foto.' : {
      sst: '¿Qué es esto? Identifícalo y dime si ves algún riesgo de seguridad.',
      ciencia: '¿Qué es esto? Identifícalo y explícame cómo funciona.',
      ingles: 'What is this? Tell me in simple English and teach me the key words.',
      libre: '¿Qué es esto? Cuéntame qué ves.' }[S.mode];
    this.close();
    send(ask, [], [url]);
  },
  async done() {
    if (!this.pages.length || this.busy) return;
    this.busy = true; const pages = this.pages, ef = S.camEff || 'mejorado';
    this.msg(`Escaneando ${pages.length} página${pages.length > 1 ? 's' : ''}…`);
    try {
      const ops = await PDFX();
      this.msg('Revisa los bordes de cada hoja');
      if (!await ops.reviewPages(pages, ef)) { this.hint(); return; }   // cancelado: sigues en la cámara con tus páginas
      const entry = await ops.scanPages(pages, ef, null, t => this.msg(t));
      this.pages = []; this.close();
      const lbl = { original: 'Original', bn: 'Blanco y negro', mejorado: 'Mejorado' }[ef];
      const t = `¡Listo! Escaneé ${pages.length} página${pages.length > 1 ? 's' : ''} en modo ${lbl}.`;
      const el = addMsg('bot', t); emote('salto'); happy();
      const am = { role: 'assistant', content: t, ts: Date.now(), next: ['Tradúcelo al español', 'Comprímelo para correo', 'Renómbralo'] };
      chat.messages.push(am);
      const fe = deliver(entry);
      // guarda una copia liviana de la 1ª página para que Colita pueda leerla si le pides traducir
      try { const u = await toDataURL(ops.scanCanvas(await blobToCanvas(pages[0].blob, 2400), { efecto: 'mejorado', quad: pages[0].quad }), 1800, 0.85); chat.messages.push({ role: 'user', content: '', img: [u], hidden: true, ts: Date.now(), note: `[Foto de la página 1 de ${fe.ref}]` }); } catch (e) {}
      setTimeout(() => renderNext($('#chat').lastElementChild, am.next), 300);
      chat.updated = Date.now(); DB.saveChat(chat);
      if (S.autoSpeak) Speaker.push(t);
    } catch (e) { toast('No pude escanear: ' + e.message, 5000); this.hint(); }
    finally { this.busy = false; }
  },
  showCode(r) {
    const box = $('#camRes'); const txt = r.text || '';
    const isUrl = /^https?:\/\/\S+$/i.test(txt), wifi = txt.match(/^WIFI:(.*)$/i), isNum = /^\d{8,14}$/.test(txt);
    let body = esc(txt), extra = [];
    if (wifi) {
      const f = k => (wifi[1].match(new RegExp('(?:^|;)' + k + ':((?:\\\\.|[^;])*)')) || [, ''])[1].replace(/\\(.)/g, '$1');
      body = `Red Wi-Fi: <b>${esc(f('S'))}</b><br>Clave: <b>${esc(f('P') || '(sin clave)')}</b>`;
      if (f('P')) extra.push(['copyp', 'Copiar clave', f('P')]);
    }
    if (isUrl) { let host = ''; try { host = new URL(txt).hostname; } catch (e) {} body = `Enlace a <b>${esc(host)}</b><br><span style="opacity:.8">${esc(txt)}</span>`; extra.push(['open', 'Abrir enlace']); }
    box.innerHTML = `<small>${esc(r.format || 'Código')}</small><p>${body}</p><div class="acts">
      ${extra.map(([k, t]) => `<button data-a="${k}">${t}</button>`).join('')}
      <button data-a="copy">Copiar</button><button class="pri" data-a="ask">${isNum ? 'Buscar producto' : 'Preguntarle a Colita'}</button><button data-a="again">Leer otro</button></div>`;
    box.classList.add('show');
    this.msg(`Leí un código ${r.format || ''}`.trim());
    box.querySelectorAll('button').forEach(b => b.onclick = async () => {
      buzz(); const a = b.dataset.a;
      if (a === 'copy' || a === 'copyp') { const v = a === 'copyp' ? extra.find(x => x[0] === 'copyp')[2] : txt; try { await navigator.clipboard.writeText(v); toast('Copiado'); } catch (e) { toast('No pude copiar'); } }
      if (a === 'open') window.open(txt, '_blank', 'noopener');
      if (a === 'again') { this.hideRes(); this.paused = false; this.hint(); }
      if (a === 'ask') {
        const q = isNum ? `Búscame qué producto tiene el código de barras ${r.format} ${txt}.`
          : isUrl ? `Leí un código ${r.format} que lleva a este enlace: ${txt}. ¿Es confiable? ¿Qué es?`
          : `Leí un código ${r.format}: «${txt.slice(0, 600)}». ¿Qué es y qué hago con esto?`;
        this.close(); send(q);
      }
    });
  },
  hideRes() { $('#camRes').classList.remove('show'); $('#camRes').innerHTML = ''; }
};
$('#camClose').onclick = () => { buzz(); Cam.close(); };
$('#camShot').onclick = () => Cam.shoot();
$('#camDone').onclick = () => { buzz(); Cam.done(); };
$$('#camModes button').forEach(b => b.onclick = () => { buzz(); S.camMode = b.dataset.m; saveS(); Cam.setMode(b.dataset.m); if (!Net.up && (b.dataset.m === 'tra' || b.dataset.m === 'ide')) toast('Sin internet: la foto queda en cola y se analiza al volver la señal', 3800); });
$$('#camEff button').forEach(b => b.onclick = () => { buzz(); Cam.eff(b.dataset.e); });
$('#camTorch').onclick = async () => {
  buzz(); Cam.torch = !Cam.torch;
  try { await Cam.track.applyConstraints({ advanced: [{ torch: Cam.torch }] }); $('#camTorch').classList.toggle('on', Cam.torch); } catch (e) { Cam.torch = false; toast('Esta cámara no deja usar la linterna'); }
};
$('#camGal').onclick = () => { buzz(); const i = $('#camFile'); i.multiple = Cam.mode === 'doc'; i.click(); };
$('#camFile').onchange = async e => {
  const fs = [...e.target.files]; e.target.value = ''; if (!fs.length) return;
  Cam.busy = true;
  try {
    for (const f of fs) {
      const c = await blobToCanvas(f, 3000);
      Cam.busy = false; await Cam.useCanvas(c, null); Cam.busy = true;
      if (Cam.mode !== 'doc') break;
    }
  } catch (err) { toast('No pude leer la foto: ' + err.message, 4000); }
  finally { Cam.busy = false; }
};
document.addEventListener('visibilitychange', () => { if (document.hidden && Cam.on) { Cam.stopStream(); } else if (!document.hidden && Cam.on && !Cam.stream) Cam.start(); });

/* ---------- progreso: cuánto se usó cada día (para la racha y el mapa) ---------- */
const hoyK = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
let progP = Promise.resolve();
function anotar(que, n = 1) { progP = progP.then(async () => { const p = (await DB.get('progreso')) || { dias: {}, ex: [] }, d = p.dias[hoyK()] = p.dias[hoyK()] || {}; d[que] = (d[que] || 0) + n; if (que === 'mensajes') d['m_' + S.mode] = (d['m_' + S.mode] || 0) + n; await DB.set('progreso', p); }).catch(() => {}); return progP; }
function anotarExamen(ok, n) { progP = progP.then(async () => { const p = (await DB.get('progreso')) || { dias: {}, ex: [] }; (p.ex = p.ex || []).push({ t: Date.now(), ok, n }); p.ex = p.ex.slice(-60); await DB.set('progreso', p); }).catch(() => {}); return progP; }

/* lo nuevo: sale una vez al actualizar y queda en «Acerca de Colita» */
const VISTO = '3.1';
const NUEVO = [['monitor-smartphone', 'Un solo historial en todos tus equipos', 'Empareja tu celular, tu iPad y tu laptop con un código', 'aj:equipos'], ['menu', 'Todo está en el menú', 'Historial, PDF, recordatorios y ajustes se mudaron arriba a la izquierda', () => abrirPanel()], ['file-text', 'Documentos de verdad', 'AST, charlas e informes que corriges conmigo y salen en Word o PDF', 'ir:docs'], ['audio-lines', 'Graba reuniones y entrevistas', 'Las paso a texto, armo el acta y propongo los recordatorios', 'ir:audio'], ['layers', 'Tarjetas de repaso', 'De una norma, un tema o tus apuntes, justo antes de que se te olviden', 'ir:tarjetas'], ['house', 'Modos propios', 'Con tus reglas, su lugar, su traje y su color', 'aj:modos'], ['search', 'Busca en todo', 'Conversaciones, documentos, reuniones, normas y tarjetas a la vez', () => abrirBuscador()]];
function novedades(todo) {
  if (document.querySelector('.sheet.open,.vista.open') || VZ.abierta || thinking) return; const era = S.visto, L = era === '3.0' && !todo ? NUEVO.slice(0, 1) : NUEVO; S.visto = VISTO; saveS();
  const c = hoja('Lo nuevo en Colita 3', '<div class="hint" style="margin:0 0 10px">Tus conversaciones, tu memoria y tus PDF siguen aquí. Toca lo que quieras probar.</div>' + L.map(n => fila(n[0], n[1], n[2])).join('') + '<div class="btns"><button class="btn pri" id="nvOk">Empezar</button></div>');
  c.querySelectorAll('.fila').forEach((b, i) => b.onclick = () => { buzz(); cerrarHoja($('#hojaX')); const f = L[i][3]; typeof f === 'function' ? f() : hacer(f); }); $('#nvOk').onclick = () => { buzz(); cerrarHoja($('#hojaX')); };
}

$('#verNuevo').onclick = () => { buzz(); cerrarHoja($('#setSheet')); novedades(true); };

/* íconos rápidos del teléfono (mantener presionado el ícono de Colita) */
function atajoDe(q) { try { const u = new URL(location.href); u.searchParams.delete('ir'); history.replaceState(null, '', u.pathname + u.search + u.hash); } catch (e) {} const k = { nueva: 'nueva', voz: 'voz', escanear: 'cam:doc', grabar: 'grabar', tarjetas: 'ir:tarjetas' }[q]; if (k) setTimeout(() => hacer(k), 250); }
let listo = false;   // el teléfono puede avisar antes de que termine el arranque: en ese caso el arranque recoge el atajo
const atajoNativo = () => { try { return window.ColitaShare && window.ColitaShare.ir ? String(window.ColitaShare.ir() || '') : ''; } catch (e) { return ''; } };
window.__colitaIr = q => { if (listo) atajoDe(q || atajoNativo()); };

/* ---------- arranque ---------- */
(async function init() {
  await DB.open();
  { const m = /emparejar=([^&\s]+)/i.exec(location.hash); if (m) { PAR = m[1]; history.replaceState(null, '', location.pathname + location.search); } }   // el código no se queda en la barra de direcciones
  const s = await DB.get('settings'); if (s) S = { ...structuredClone(DEFAULTS), ...s, keys: { ...DEFAULTS.keys, ...(s.keys || {}) }, model: { ...DEFAULTS.model, ...(s.model || {}) }, live: { ...DEFAULTS.live, ...(s.live || {}) } };
  delete S.openclaw; if (!PROVIDERS[S.provider]) S.provider = 'groq'; if (!PROVIDERS[S.fbProv]) S.fbProv = 'gemini';
  const p = await DB.get('profile'); if (p) P = { ...P, ...p }; if (!Array.isArray(P.facts)) P.facts = [];
  // v2.0: Gemini 3.5 y anteriores salieron de la lista; pasa al Flash más listo
  if (!PROVIDERS.gemini.models.includes(S.model.gemini) && !(S.custom.gemini || '').trim()) S.model.gemini = DEFAULTS.model.gemini;
  if (!['rapido', 'auto', 'profundo'].includes(S.think)) S.think = 'auto';
  cargarModos();
  const m = await DB.get('memory'); if (m) for (const k of Object.keys(MODES)) if (m[k]) M[k] = { ...emptyMem(), ...m[k] };
  if (!['ptt', 'manos', 'vivo', 'texto'].includes(S.talk)) S.talk = 'ptt';
  if (S.model.mistral === 'mistral-large-latest' && !S.keys.mistral) S.model.mistral = DEFAULTS.model.mistral; // más rápido para conversar
  applyTheme(S.theme); applyFont(S.fontSize); setSpeak(S.autoSpeak, true); document.body.classList.toggle('sinPanel', !!S.sinPanel);
  await fmListo; if (FM) import('./graficos.js' + VER).then(g => g.conectarGlobo()).catch(() => {});
  wake();
  renderModes(); setTalk(S.talk); setBadge();
  Voice.load();
  // retoma la última conversación del modo si es reciente (menos de 12 h)
  await Rem.load(); await EX().catch(() => {});
  const ir = new URL(location.href).searchParams.get('ir') || atajoNativo(); await HIST.cargar();
  const last = HIST.l.filter(c => c.m === S.mode && c.n).sort((a, b) => b.u - a.u)[0];
  if (last && !ir && Date.now() - last.u < 3 * 3600e3) await loadChat(last.id); else await newChat();
  Net.init();
  if (!S.firstRun) { S.firstRun = Date.now(); saveS(); }
  try { await cupoListo; const cg = await DB.get('cupo'); if (cg && cg.uso) cuE = { ...CU.vacio(), ...cg }; } catch (e) {}
  Rem.badge(); Rem.tick(); setBadge(); iniciarEnlace().catch(() => {}); iniciarNube().catch(() => {}); setInterval(() => Rem.tick(), 20000);
  setTimeout(() => WK.resume(), 1800);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { Rem.tick(); takeShared(); } });
  takeShared(); setTimeout(() => checkUpdate(false), 6000);
  if (NAPP && NAPP.addListener) { try { NAPP.addListener('resume', () => { takeShared(); Rem.tick(); }); } catch (e) {} }
  if (!P.name) { await escListo; openSheet('welSheet'); pintarLugar($('#welLugar'), 'ribera'); ponerGata('hola'); } else if (ir) atajoDe(ir);
  if (P.name && !ir && !PAR && S.visto !== VISTO) setTimeout(() => novedades(), 700);
  listo = true;
  if (!isNative && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    const had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js').catch(() => {});
    navigator.serviceWorker.addEventListener('controllerchange', async () => {   // si la página que ves ya es la nueva, no hace falta cerrarla
      if (!had) return; let k = 0; try { k = Math.max(0, ...(await caches.keys()).map(x => +(/^colita-libre-v(\d+)$/.exec(x) || [0, 0])[1])); } catch (e) {}
      if (k !== +APP_VERSION.replace(/\D/g, '')) toast('Colita se actualizó. Cierra y vuelve a abrirla para usar la versión nueva.', 7000);
    });
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) { setHands(false); Rec.abort(); if (Live.on) Live.stop(true); } });
})();
