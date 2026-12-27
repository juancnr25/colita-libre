/* Colita · reuniones y audios (v3.0)
   Graba por tramos y guarda cada pocos segundos (si se cierra la app no se pierde), pasa la voz a texto con Whisper en
   Groq y arma el acta. Sin internet la grabación espera. También transcribe notas de voz de WhatsApp y da el dictado preciso. */

export const API = 'https://api.groq.com/openai/v1/audio/transcriptions';
const MODELOS = ['whisper-large-v3-turbo', 'whisper-large-v3'], TRAMO = 300, MAXB = 24.5 * 1048576;
const VOC_SST = 'IPERC, PETAR, AST, ATS, TOP, EPP, Malvinas, Lote 88, Pluspetrol, Logística Selva, SUNAFIL, eslinga, grillete, spool, maniobrista, señalero, izaje, Criogénica, Slug Catcher';
/* Whisper inventa estas frases cuando hay silencio */
const FANTASMA = /^(subt[ií]tulos? (realizados?|hechos?|por)\b.*|.*amara\.org.*|gracias por ver( el video)?\.?|¡?suscr[ií]bete[^a-z]*.*|\.+|m[uú]sica\.?|\[.*\])$/i;
export const mmss = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
/* tramos de Whisper → texto con párrafos y marcas de tiempo cada tanto */
export function componer(segs, off = 0, cada = 45) {
  const l = segs.filter(s => s.text && !FANTASMA.test(s.text.trim()) && !(s.no_speech_prob > .85 && s.avg_logprob < -.7)); let o = '', t0 = -1e9, ult = '';
  for (const s of l) { const t = s.text.trim(); if (t === ult) continue; ult = t; if (s.start + off - t0 >= cada) { o += `${o ? '\n\n' : ''}[${mmss(s.start + off)}] `; t0 = s.start + off; } else o += ' '; o += t; } return o.trim();
}
/* parte un texto largo sin cortar párrafos */
export function partir(t, max) { const o = []; let b = ''; for (const p of t.split(/\n\n/)) { if (b && b.length + p.length > max) { o.push(b); b = ''; } b += (b ? '\n\n' : '') + p; while (b.length > max * 1.4) { const k = b.lastIndexOf('. ', max); o.push(b.slice(0, k > 0 ? k + 1 : max)); b = b.slice(k > 0 ? k + 2 : max); } } if (b) o.push(b); return o; }

export const TIPOS = {
  reunion: { t: 'Reunión', d: 'Acta con acuerdos y responsables', p: '## Resumen (3 a 5 líneas)\n## Temas tratados (viñetas)\n## Acuerdos (tabla Acuerdo | Responsable | Fecha)\n## Pendientes y dudas (casillas "- [ ]")' },
  charla: { t: 'Charla de seguridad', d: 'Tema, participación y compromisos', p: '## Tema y mensaje principal\n## Riesgos y controles que se mencionaron (viñetas)\n## Participación: preguntas y respuestas del grupo\n## Compromisos (casillas "- [ ]")\n## Lo que conviene reforzar la próxima vez' },
  entrevista: { t: 'Entrevista por un incidente', d: 'Hechos en orden, sin culpables', p: '## Datos de la entrevista (tabla; nombres solo si se dijeron)\n## Cronología de los hechos (tabla Hora o momento | Qué pasó, según la persona entrevistada)\n## Condiciones y decisiones mencionadas\n## Contradicciones o vacíos\n## Preguntas que faltan (casillas "- [ ]")\nNo atribuyas culpa ni saques conclusiones: separa lo que la persona vio de lo que supone.' },
  nota: { t: 'Nota personal', d: 'Tus ideas en limpio', p: '## Idea central\n## Notas ordenadas\n## Por hacer (casillas "- [ ]", solo si se mencionó algo)' }
};

export function make(ctx) {
  const { $, esc, ic, uid, buzz, toast, menu, hoja, DB, S } = ctx; let G = null, L = null, Dv = null, lista_ = null;
  const cargar = async () => lista_ || (lista_ = (await DB.get('minutas')) || []), guardar = () => DB.set('minutas', lista_), claveA = (id, n) => `aud:${id}:${n}`;
  const TIPO = () => ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'].find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || '';
  const puede = () => !!(window.MediaRecorder && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  const micro = () => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  const errMic = e => /denied|NotAllowed|permission/i.test(e.name + e.message) ? 'Dale permiso de micrófono a Colita en los ajustes del teléfono' : 'No pude abrir el micrófono: ' + e.message;
  const vocab = () => [ctx.S.vocab, ctx.S.mode === 'sst' ? VOC_SST : ''].filter(Boolean).join(', ').slice(0, 440);   // Whisper admite 224 tokens de vocabulario

  /* ---------- voz a texto ---------- */
  const espera = new Map();   // modelo → hora desde la que se puede usar otra vez
  async function aBase64(b) { return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = no; r.readAsDataURL(b); }); }
  async function pedir(blob, nombre, modelo, idioma) {
    const f = new FormData(); f.append('file', blob, nombre); f.append('model', modelo); f.append('response_format', 'verbose_json'); f.append('temperature', '0'); if (idioma) f.append('language', idioma); const v = vocab(); if (v) f.append('prompt', v);
    try { return await fetch(API, { method: 'POST', headers: { authorization: 'Bearer ' + ctx.S.keys.groq }, body: f }); }
    catch (e) {   // si el navegador lo bloquea, la app Android puede mandarlo por su propio canal
      const H = ctx.isNative && window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.CapacitorHttp; if (!H) throw e;
      const d = [{ key: 'file', value: await aBase64(blob), type: 'base64File', contentType: blob.type.split(';')[0] || 'audio/webm', fileName: nombre }, ...[['model', modelo], ['response_format', 'verbose_json'], ['temperature', '0'], idioma && ['language', idioma], v && ['prompt', v]].filter(Boolean).map(([key, value]) => ({ key, value, type: 'string' }))];
      const r = await H.request({ url: API, method: 'POST', headers: { Authorization: 'Bearer ' + ctx.S.keys.groq, 'Content-Type': 'multipart/form-data' }, data: d, dataType: 'formData' });
      return { ok: r.status < 300, status: r.status, headers: { get: k => (r.headers || {})[k] }, json: async () => typeof r.data === 'string' ? JSON.parse(r.data) : r.data, text: async () => typeof r.data === 'string' ? r.data : JSON.stringify(r.data) };
    }
  }
  const EXT = { webm: 'webm', ogg: 'ogg', opus: 'ogg', oga: 'ogg', mp4: 'mp4', m4a: 'm4a', mp3: 'mp3', mpeg: 'mp3', wav: 'wav', flac: 'flac', mpga: 'mp3' };
  function nombreDe(b) { const n = (b.name || '').toLowerCase(), e = (/\.([a-z0-9]+)$/.exec(n) || [])[1]; if (EXT[e]) return 'audio.' + EXT[e]; const t = b.type || ''; for (const [k, v] of [['webm', 'webm'], ['ogg', 'ogg'], ['mp4', 'm4a'], ['mpeg', 'mp3'], ['wav', 'wav'], ['flac', 'flac']]) if (t.includes(k)) return 'audio.' + v; return ''; }
  /* formatos que Groq no lee (amr, aac, 3gp…): el teléfono los decodifica y salen como WAV de voz */
  async function aWav(b) {
    const A = window.AudioContext || window.webkitAudioContext, c = new A(); let d; try { d = await c.decodeAudioData(await b.arrayBuffer()); } catch (e) { throw new Error('este teléfono no puede abrir ese formato de audio'); } finally { c.close(); }
    const n = Math.ceil(d.duration * 16000), o = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, n, 16000), s = o.createBufferSource(); s.buffer = d; s.connect(o.destination); s.start(); const x = (await o.startRendering()).getChannelData(0), out = [];
    for (let k = 0; k < n; k += 16000 * 720) { const p = x.subarray(k, Math.min(n, k + 16000 * 720)), w = new DataView(new ArrayBuffer(44 + p.length * 2)), t = (a, q) => { for (let i = 0; i < q.length; i++) w.setUint8(a + i, q.charCodeAt(i)); }; t(0, 'RIFF'); w.setUint32(4, 36 + p.length * 2, true); t(8, 'WAVEfmt '); w.setUint32(16, 16, true); w.setUint16(20, 1, true); w.setUint16(22, 1, true); w.setUint32(24, 16000, true); w.setUint32(28, 32000, true); w.setUint16(32, 2, true); w.setUint16(34, 16, true); t(36, 'data'); w.setUint32(40, p.length * 2, true); for (let i = 0; i < p.length; i++) { const v = Math.max(-1, Math.min(1, p[i])); w.setInt16(44 + i * 2, v < 0 ? v * 32768 : v * 32767, true); } out.push(new Blob([w], { type: 'audio/wav' })); }
    return out;
  }
  async function transcribir(blob, { idioma = ctx.S.mode === 'ingles' ? '' : 'es' } = {}) {
    if (!ctx.S.keys.groq) return conGemini(blob); let nom = nombreDe(blob), l = [blob];
    if (!nom) { l = await aWav(blob); nom = 'audio.wav'; } else if (blob.size > MAXB) { if (blob.size > 90 * 1048576) throw new Error('el audio es muy pesado (máximo 90 MB)'); l = await aWav(blob); nom = 'audio.wav'; }
    const segs = []; let off = 0, texto = '';
    for (const b of l) {
      let r = null, err = null; for (const m of MODELOS.slice().sort((a, c) => (espera.get(a) || 0) - (espera.get(c) || 0))) {
        if ((espera.get(m) || 0) > Date.now()) { err = Object.assign(new Error('cupo'), { cupo: espera.get(m) }); continue; }
        let q; try { q = await pedir(b, nom, m, idioma); } catch (e) { err = new Error(await ctx.Net.probe() ? 'el navegador no dejó enviar el audio a Groq' : 'se cortó el internet'); err.red = true; break; }
        if (q.ok) { r = await q.json(); break; }
        const t = await q.text().catch(() => ''); let msj = t; try { msj = JSON.parse(t).error.message; } catch (e) {}
        if (q.status === 429) { const s = +(q.headers.get('retry-after') || 0) || (() => { const z = /in (?:(\d+)h)?(?:(\d+)m)?([\d.]+)s/i.exec(msj); return z ? (+z[1] || 0) * 3600 + (+z[2] || 0) * 60 + +z[3] : 60; })(); espera.set(m, Date.now() + s * 1000); err = Object.assign(new Error('cupo'), { cupo: Date.now() + s * 1000 }); continue; }
        err = new Error(q.status === 401 ? 'Groq rechazó tu API key' : `Groq respondió ${q.status}: ${String(msj).slice(0, 140)}`); if (q.status === 401 || q.status === 400) break;
      }
      if (!r) { if (err && err.red && !ctx.esPriv() && ctx.S.keys.gemini && l.length === 1) return conGemini(blob); throw err || new Error('no hubo respuesta'); }
      (r.segments || [{ start: 0, end: r.duration || 0, text: r.text || '' }]).forEach(s => segs.push({ ...s, start: s.start + off, end: s.end + off })); texto += (texto ? ' ' : '') + (r.text || '').trim(); off += r.duration || 0; ctx.anotar('audio', Math.max(10, Math.round(r.duration || 0)));
    }
    return { segs, texto: FANTASMA.test(texto.trim()) ? '' : texto.trim(), dur: off };
  }
  /* sin key de Groq: Gemini también escucha, si no son datos del trabajo */
  async function conGemini(blob) {
    if (!ctx.S.keys.gemini) throw new Error('para escuchar audios necesito tu key de Groq (gratis)'); if (ctx.esPriv()) throw new Error('en este modo no uso Gemini gratis: agrega tu key de Groq'); if (blob.size > 14 * 1048576) throw new Error('sin key de Groq solo puedo con audios de hasta 14 MB');
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent', { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': ctx.S.keys.gemini }, body: JSON.stringify({ contents: [{ parts: [{ text: 'Transcribe este audio palabra por palabra, en su idioma. Devuelve solo la transcripción.' }, { inlineData: { mimeType: blob.type.split(';')[0] || 'audio/ogg', data: await aBase64(blob) } }] }] }) });
    if (!r.ok) throw new Error('Gemini respondió ' + r.status); const j = await r.json(), t = ((j.candidates || [])[0]?.content?.parts || []).map(p => p.text || '').join('').trim(); return { segs: [{ start: 0, end: 0, text: t }], texto: t, dur: 0 };
  }
  const cuandoCupo = t => { const m = Math.max(1, Math.ceil((t - Date.now()) / 60000)); return m > 90 ? `en unas ${Math.round(m / 60)} horas` : `en ${m} minuto${m > 1 ? 's' : ''}`; };
  const explica = e => e.cupo ? `Se llenó el cupo gratis de audio (30 minutos por hora). Sigo ${cuandoCupo(e.cupo)}.` : 'No pude pasarlo a texto: ' + (e.message || e);

  /* ---------- grabar ---------- */
  async function grabar() {
    if (!puede()) { toast('Este navegador no permite grabar audio'); return; } if (G) { G.v.abrir(); return; } ctx.Speaker.stop();
    let st; try { st = await micro(); } catch (e) { toast(errMic(e), 5000); return; } await cargar();
    const f = new Date(), m = { id: uid(), titulo: `Reunión del ${f.toLocaleDateString('es-PE', { day: 'numeric', month: 'long' })}`, t: Date.now(), dur: 0, segs: [], marcas: [], estado: 'grabando', tipo: 'reunion' };
    lista_.unshift(m); await guardar(); const v = ctx.vista('vGrab', 'Grabando', { atras: () => { G.v.cerrar(); toast('Sigo grabando. Vuelve por Reuniones y audios.', 3000); } });
    v.acc.innerHTML = ''; v.cuerpo.innerHTML = `<input id="gTit" class="campo gTit" aria-label="Título" autocomplete="off"><div class="gReloj" id="gRel" role="timer">0:00</div><div class="gEst" id="gEst">Grabando</div><canvas id="gOnda" aria-hidden="true"></canvas><div class="gMarcas" id="gMar"></div><div class="gCtl"><button class="btn" id="gPau">${ic('pause', 'ch')}Pausar</button><button class="blk" id="gFin">${ic('square', 'ch')}Terminar</button><button class="btn" id="gMk">${ic('flag', 'ch')}Marcar</button></div><div class="hint" style="text-align:center;margin-top:18px">Avisa a los presentes que estás grabando. Mantén Colita a la vista: si bloqueas el teléfono, la grabación puede cortarse.</div>`;
    $('#gTit').value = m.titulo; $('#gTit').oninput = () => { m.titulo = $('#gTit').value.trim() || 'Grabación'; };
    G = { m, st, v, tipo: TIPO(), ac: 0, t0: Date.now(), pausa: false, niv: [], n: 0, cola: Promise.resolve() };
    try { const A = window.AudioContext || window.webkitAudioContext; G.ctx = new A(); const s = G.ctx.createMediaStreamSource(st), a = G.an = G.ctx.createAnalyser(); a.fftSize = 1024; s.connect(a); G.dat = new Uint8Array(a.fftSize); } catch (e) {}
    try { G.lock = navigator.wakeLock && await navigator.wakeLock.request('screen'); } catch (e) {} document.addEventListener('visibilitychange', luz);
    st.getTracks()[0].onended = () => { if (G && G.m === m) { toast('El teléfono cortó el micrófono. Guardé lo grabado.', 4500); terminar(); } };
    tramo(); G.reloj = setInterval(tic, 200); v.abrir(); tic(); $('#gPau').onclick = () => { buzz(); pausar(); }; $('#gFin').onclick = () => { buzz(20); terminar(); };
    $('#gMk').onclick = () => { buzz(15); m.marcas.push(Math.round(tiempo())); $('#gMar').innerHTML = m.marcas.map(x => `<span>${ic('flag', 'ch')}${mmss(x)}</span>`).join(''); guardar(); };
  }
  const luz = async () => { if (!document.hidden && G && navigator.wakeLock) try { G.lock = await navigator.wakeLock.request('screen'); } catch (e) {} };
  const tiempo = () => G.ac + (G.pausa ? 0 : (Date.now() - G.t0) / 1000);
  /* cada tramo es un archivo completo; mientras se graba se va guardando lo que lleva */
  function tramo() {
    const g = G, n = g.n++, tr = { n, dur: 0 }, pz = []; g.m.segs.push(tr); const r = g.rec = new MediaRecorder(g.st, { ...(g.tipo ? { mimeType: g.tipo } : {}), audioBitsPerSecond: 32000 }); r._t = Date.now(); r._ac = 0; r._listo = new Promise(ok => { r._ok = ok; });
    const graba = () => { const b = new Blob(pz, { type: g.tipo || r.mimeType || 'audio/webm' }); g.cola = g.cola.then(() => DB.set(claveA(g.m.id, n), b)).then(() => { tr.dur = r._ac + (r.state === 'recording' ? (Date.now() - r._t) / 1000 : 0); g.m.dur = g.m.segs.reduce((a, s) => a + s.dur, 0); return guardar(); }).catch(() => {}); return g.cola; };
    r.ondataavailable = e => { if (e.data && e.data.size) { pz.push(e.data); graba(); } }; r.onstop = () => graba().then(r._ok); r.start(12000);
  }
  function cerrarTramo() { const r = G.rec; if (!r) return Promise.resolve(); if (r.state === 'recording') r._ac += (Date.now() - r._t) / 1000; if (r.state !== 'inactive') r.stop(); return r._listo; }
  function pausar() { const g = G, r = g.rec; g.pausa = !g.pausa; if (g.pausa) { g.ac += (Date.now() - g.t0) / 1000; r._ac += (Date.now() - r._t) / 1000; try { r.pause(); } catch (e) {} } else { g.t0 = r._t = Date.now(); try { r.resume(); } catch (e) {} } $('#gPau').innerHTML = ic(g.pausa ? 'play' : 'pause', 'ch') + (g.pausa ? 'Seguir' : 'Pausar'); $('#gEst').textContent = g.pausa ? 'En pausa' : 'Grabando'; g.v.el.classList.toggle('pausa', g.pausa); }
  function tic() {
    const g = G; if (!g) return; const t = tiempo(); $('#gRel').textContent = mmss(t); if (!g.pausa && g.rec && g.rec.state === 'recording' && g.rec._ac + (Date.now() - g.rec._t) / 1000 > TRAMO) { cerrarTramo(); tramo(); }
    let v = 0; if (g.an && !g.pausa) { g.an.getByteTimeDomainData(g.dat); let m = 0; for (const x of g.dat) m = Math.max(m, Math.abs(x - 128)); v = Math.min(1, m / 80); } if (!g.pausa) g.niv.push(v); if (!g.v.abierta) return;
    if (t > 8 && g.niv.slice(-40).every(x => x < .02) && !g.pausa) $('#gEst').textContent = 'No escucho nada. Acerca el teléfono.'; else if (!g.pausa && $('#gEst').textContent !== 'Grabando') $('#gEst').textContent = 'Grabando';
    const c = $('#gOnda'), w = c.clientWidth, h = c.clientHeight, d = Math.min(2, devicePixelRatio || 1); if (!w) return; if (c.width !== Math.round(w * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); } const x = c.getContext('2d'), B = 7, E = 3, n = Math.floor(w / (B + E)), F = Math.floor(h / (B + E)), cs = getComputedStyle(document.body), on = cs.getPropertyValue('--acc').trim(), of = cs.getPropertyValue('--s3').trim(); x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, w, h); const l = g.niv.slice(-n);
    for (let i = 0; i < n; i++) { const q = l[i - (n - l.length)], k = q === undefined ? 0 : Math.max(1, Math.round(q * F)), o = Math.floor((F - Math.max(1, k)) / 2); x.fillStyle = k ? on : of; for (let j = 0; j < Math.max(1, k); j++) x.fillRect(i * (B + E), (o + j) * (B + E), B, B); }
  }
  async function terminar() {
    const g = G; if (!g) return; clearInterval(g.reloj); await cerrarTramo(); await g.cola; g.st.getTracks().forEach(t => { t.onended = null; t.stop(); }); if (g.ctx) g.ctx.close().catch(() => {}); if (g.lock) g.lock.release().catch(() => {}); document.removeEventListener('visibilitychange', luz); G = null;
    const m = g.m; m.estado = 'grabada'; m.dur = m.segs.reduce((a, s) => a + s.dur, 0); if (m.dur < 1.2) { await borrar(m.id); g.v.cerrar(); toast('La grabación quedó vacía'); return; } await guardar(); const an = g.v.el._ant; g.v.el.classList.remove('open'); await abrir(m.id); Dv.el._ant = an;
  }
  async function borrar(id) { const m = lista_.find(x => x.id === id); if (m) for (const s of m.segs) await DB.del(claveA(id, s.n)); lista_ = lista_.filter(x => x.id !== id); await guardar(); }

  /* ---------- lista y detalle ---------- */
  const hora = t => new Date(t).toLocaleTimeString('es-PE', { hour: 'numeric', minute: '2-digit' }), dia = t => new Date(t).toLocaleDateString('es-PE', { weekday: 'short', day: 'numeric', month: 'short' }), EST = m => G && G.m === m ? 'Grabando ahora' : m.doc ? 'Acta lista' : m.txt ? 'En texto' : m.sinAudio ? 'El audio está en tu otro equipo' : m.segs.some(s => s.txt !== undefined) ? 'A medio pasar a texto' : 'Falta pasarla a texto';
  async function lista() {
    await cargar(); for (const m of lista_) if (m.estado === 'grabando' && !(G && G.m === m)) { m.estado = 'grabada'; } L = ctx.vista('vAud', 'Reuniones y audios'); L.acc.innerHTML = ''; L.el._refresca = lista; if (!L.abierta) L.abrir();
    L.cuerpo.innerHTML = `<div class="btns" style="margin:6px 0 18px"><button class="btn pri" id="aGr">${ic('mic', 'ch')}${G ? 'Volver a la grabación' : 'Grabar'}</button><button class="btn" id="aAr">${ic('file-audio', 'ch')}Elegir un audio</button></div>` + (lista_.length ? lista_.map(m => `<div class="linD" data-id="${m.id}"><button class="fila">${ic(m.tipo === 'charla' ? 'presentation' : 'audio-lines')}<span class="t"><b>${esc(m.titulo)}</b><small>${dia(m.t)}, ${hora(m.t)}. Dura ${mmss(m.dur)}. ${EST(m)}</small></span></button><button class="ib" data-mas aria-label="Opciones">${ic('ellipsis', 'ch')}</button></div>`).join('') : '<div class="vacioG"><b>Graba y olvídate de tomar notas</b><p>Paso la reunión a texto, armo el acta con acuerdos y responsables, y te propongo los recordatorios. Sin señal la grabación queda guardada hasta que vuelva.</p></div>') + '<div class="hint" style="margin-top:18px">El plan gratis de Groq pasa a texto unos 30 minutos de audio por hora y 2 horas al día con cada uno de sus dos modelos.</div>';
    $('#aGr').onclick = () => { buzz(); grabar(); }; $('#aAr').onclick = async () => { buzz(); const [f] = await ctx.elegir({ accept: 'audio/*,video/mp4,.opus,.ogg,.m4a,.amr,.aac' }); if (f) importar(f); };
    L.cuerpo.onclick = e => { const r = e.target.closest('.linD'); if (!r) return; buzz(); const m = lista_.find(x => x.id === r.dataset.id); if (e.target.closest('[data-mas]')) return opciones(m, e.target.closest('[data-mas]')); if (G && G.m === m) return G.v.abrir(); abrir(m.id); };
  }
  function opciones(m, ancla) { menu([{ ic: 'pencil', t: 'Cambiar el nombre', fn: async () => { const t = prompt('Nombre', m.titulo); if (t && t.trim()) { m.titulo = t.trim(); await guardar(); lista(); } } }, m.txt ? { ic: 'copy', t: 'Copiar el texto', fn: () => ctx.copiar(m.txt) } : null, m.sinAudio ? null : { ic: 'download', t: 'Guardar el audio', fn: async () => { for (const s of m.segs) { const b = await DB.get(claveA(m.id, s.n)); if (b) await ctx.saveBlob(b, `${m.titulo.replace(/[\\/:*?"<>|#%&,]/g, ' ').trim()}${m.segs.length > 1 ? ' parte ' + (s.n + 1) : ''}.${(nombreDe(b) || 'a.webm').split('.')[1]}`, 'save'); } } }, m.sinAudio || !m.txt ? null : { ic: 'x', t: 'Borrar solo el audio', d: 'El texto y el acta se quedan', fn: async () => { for (const s of m.segs) await DB.del(claveA(m.id, s.n)); m.sinAudio = true; await guardar(); toast('Audio borrado'); } }, '-', { ic: 'trash-2', t: 'Eliminar', mal: true, fn: async () => { if (G && G.m === m) { toast('Primero termina la grabación'); return; } if (!confirm(`¿Eliminar «${m.titulo}» con su audio?${ctx.enTodos()} No se puede deshacer.`)) return; await borrar(m.id); lista(); } }], { ancla, titulo: m.titulo }); }
  async function importar(f) { await cargar(); const d = await duracion(f), m = { id: uid(), titulo: (f.name || 'Audio').replace(/\.[^.]+$/, ''), t: Date.now(), dur: d, segs: [{ n: 0, dur: d }], marcas: [], estado: 'grabada', tipo: 'reunion' }; await DB.set(claveA(m.id, 0), f); lista_.unshift(m); await guardar(); abrir(m.id); }
  function duracion(f) { return new Promise(ok => { const a = document.createElement('audio'), u = URL.createObjectURL(f), fin = v => { URL.revokeObjectURL(u); ok(v); }; a.preload = 'metadata'; a.onloadedmetadata = () => { if (a.duration === Infinity) { a.currentTime = 1e7; a.ontimeupdate = () => { a.ontimeupdate = null; fin(isFinite(a.duration) ? a.duration : 0); }; } else fin(a.duration || 0); }; a.onerror = () => fin(0); setTimeout(() => fin(0), 4000); a.src = u; }); }
  async function abrir(id) {
    await cargar(); const m = lista_.find(x => x.id === id); if (!m) return; Dv = ctx.vista('vMin', 'Grabación', { atras: () => { parar(); Dv.cerrar(); } }); Dv.el._cierra = parar; Dv.el._refresca = () => dibujar(m); Dv.acc.innerHTML = `<button class="ib" aria-label="Opciones">${ic('ellipsis')}</button>`; Dv.acc.firstChild.onclick = e => { buzz(); opciones(m, e.currentTarget); }; Dv.abrir(); dibujar(m);
  }
  let son = null, trab = null; const parar = () => { if (son) { son.pause(); son = null; } };
  function dibujar(m) {
    const c = Dv.cuerpo, falta = m.segs.filter(s => s.txt === undefined).length;
    c.innerHTML = `<input class="campo gTit" id="mTit" aria-label="Título" autocomplete="off"><div class="hint" style="margin:6px 0 14px">${dia(m.t)}, dura ${mmss(m.dur)}${m.marcas.length ? `, ${m.marcas.length} marca${m.marcas.length > 1 ? 's' : ''}` : ''}</div>${m.sinAudio ? '' : `<div class="mPlay"><button class="btn" id="mPl">${ic('play', 'ch')}Escuchar</button><span id="mPt">0:00</span>${m.marcas.map(x => `<button class="btn" data-ir="${x}">${ic('flag', 'ch')}${mmss(x)}</button>`).join('')}</div>`}<h3>¿Qué es?</h3><div class="mTip">${Object.entries(TIPOS).map(([k, t]) => `<button data-t="${k}" class="${m.tipo === k ? 'on' : ''}"><b>${t.t}</b><small>${t.d}</small></button>`).join('')}</div><div class="btns"><button class="btn pri" id="mAc">${m.doc ? 'Abrir el acta' : falta ? 'Pasar a texto y armar el acta' : 'Armar el acta'}</button>${m.doc ? '<button class="btn" id="mOt">Armarla de nuevo</button>' : falta && !m.sinAudio ? '<button class="btn" id="mTx">Solo el texto</button>' : ''}</div><div class="mEst" id="mEst" aria-live="polite"></div><div id="mAcu"></div>${m.txt ? `<h3>Texto</h3><div class="mTxt" id="mTe"></div>` : ''}`;
    $('#mTit').value = m.titulo; $('#mTit').onchange = () => { m.titulo = $('#mTit').value.trim() || 'Grabación'; guardar(); }; if (m.txt) $('#mTe').innerHTML = esc(m.txt).split('\n\n').map(p => `<p>${p.replace(/^\[([\d:]+)\]/, '<button data-s="$1">$1</button>')}</p>`).join('');
    c.querySelectorAll('.mTip button').forEach(b => b.onclick = () => { buzz(); m.tipo = b.dataset.t; guardar(); c.querySelectorAll('.mTip button').forEach(x => x.classList.toggle('on', x === b)); });
    const seg = t => t.split(':').reduce((a, x) => a * 60 + +x, 0); c.querySelectorAll('[data-ir]').forEach(b => b.onclick = () => { buzz(); tocar(m, +b.dataset.ir - 3); }); c.querySelectorAll('.mTxt [data-s]').forEach(b => b.onclick = () => { if (!m.sinAudio) { buzz(); tocar(m, seg(b.dataset.s)); } });
    const p = $('#mPl'); if (p) p.onclick = () => { buzz(); if (son && !son.paused) { son.pause(); p.innerHTML = ic('play', 'ch') + 'Seguir'; } else if (son) { son.play(); p.innerHTML = ic('pause', 'ch') + 'Pausar'; } else tocar(m, 0); };
    $('#mAc').onclick = async () => { buzz(); if (m.doc && await DB.get('doc:' + m.doc)) { parar(); return (await ctx.mod('documentos')).abrir(m.doc); } procesar(m, true); }; if ($('#mTx')) $('#mTx').onclick = () => { buzz(); procesar(m, false); }; if ($('#mOt')) $('#mOt').onclick = () => { buzz(); m.doc = null; procesar(m, true); };
    if (m.acu && m.acu.length) acuerdos(m); if (trab && trab.m === m) $('#mEst').textContent = trab.t;
  }
  async function tocar(m, t) { parar(); let i = 0, a = 0; t = Math.max(0, t); while (i < m.segs.length - 1 && a + m.segs[i].dur <= t) a += m.segs[i++].dur; const va = async (k, des) => { const b = await DB.get(claveA(m.id, m.segs[k].n)); if (!b) { toast('El audio ya no está'); return; } const u = URL.createObjectURL(b), x = son = new Audio(u); x.onloadedmetadata = () => { if (des) x.currentTime = des; }; const base = m.segs.slice(0, k).reduce((q, s) => q + s.dur, 0); x.ontimeupdate = () => { const e = $('#mPt'); if (e) e.textContent = mmss(base + x.currentTime); }; x.onended = () => { URL.revokeObjectURL(u); if (son !== x) return; if (k + 1 < m.segs.length) va(k + 1, 0); else { son = null; const q = $('#mPl'); if (q) q.innerHTML = ic('play', 'ch') + 'Escuchar'; } }; await x.play().catch(() => {}); const q = $('#mPl'); if (q) q.innerHTML = ic('pause', 'ch') + 'Pausar'; }; va(i, t - a); }

  const di = (m, t) => { trab = { m, t }; const e = $('#mEst'); if (e && Dv && Dv.abierta) e.textContent = t; };
  async function procesar(m, acta) {
    if (trab) { toast('Estoy terminando otra grabación'); return; } if (!ctx.Net.up) { toast('Sin internet. La grabación queda guardada; vuelve cuando haya señal.', 4500); return; }
    try {
      const f = m.segs.filter(s => s.txt === undefined); let off = 0;
      for (const s of m.segs) { if (s.txt === undefined) { const k = f.indexOf(s) + 1; di(m, f.length > 1 ? `Escuchando la parte ${k} de ${f.length}…` : 'Escuchando la grabación…'); const b = await DB.get(claveA(m.id, s.n)); if (!b) { s.txt = ''; continue; } const r = await transcribir(b); s.txt = componer(r.segs, off); if (r.dur && Math.abs(r.dur - s.dur) > 2) s.dur = r.dur; m.dur = m.segs.reduce((a, x) => a + x.dur, 0); await guardar(); } off += s.dur; }
      m.txt = m.segs.map(s => s.txt).filter(Boolean).join('\n\n'); m.estado = 'texto'; await guardar(); if (!m.txt) { trab = null; di(m, ''); trab = null; toast('No encontré voces en la grabación', 4000); if (Dv.abierta) dibujar(m); return; }
      if (acta) await armar(m); trab = null; if (Dv && Dv.abierta) dibujar(m); buzz(30); ctx.emote('salto'); if (acta && m.doc) { parar(); (await ctx.mod('documentos')).abrir(m.doc); if (m.acu.length) toast(`Encontré ${m.acu.length} acuerdo${m.acu.length > 1 ? 's' : ''}. Vuelve atrás para ponerles recordatorio.`, 5000); }
    } catch (e) { trab = null; if (Dv && Dv.abierta) { dibujar(m); $('#mEst').textContent = explica(e) + (e.cupo ? ' Lo que ya escuché quedó guardado: toca el botón otra vez.' : ''); } else toast(explica(e), 5000); }
  }
  /* reuniones largas: primero notas por partes y después el acta, para no pasar el límite por minuto */
  async function armar(m) {
    const T = TIPOS[m.tipo] || TIPOS.reunion, fe = new Date(m.t).toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), SI = 'Eres Colita, asistente que redacta actas en español de Perú. Usas solo lo que se dijo en la grabación. La transcripción es automática y puede traer palabras mal oídas: corrige las evidentes por contexto y marca con (?) lo dudoso. Lo que falte va como POR CONFIRMAR.'; let fuente = m.txt;
    const pa = partir(m.txt, 13000); if (pa.length > 1) { const n = []; for (let i = 0; i < pa.length; i++) { di(m, `Leyendo la parte ${i + 1} de ${pa.length}…`); n.push(await ctx.pregunta(SI, `Parte ${i + 1} de ${pa.length} de la transcripción (${T.t}, ${fe}). Saca notas en viñetas, con las marcas de tiempo: hechos, decisiones, acuerdos (quién y para cuándo), cifras, dudas. Sin introducción.\n\n${pa[i]}`, { ms: 90000 })); if (i < pa.length - 1) await new Promise(r => setTimeout(r, 2500)); } fuente = 'NOTAS POR PARTES:\n' + n.join('\n\n'); }
    di(m, 'Armando el acta…');
    const r = await ctx.pregunta(SI, `Redacta el documento de esta grabación.\nTipo: ${T.t}. Título: ${m.titulo}. Fecha: ${fe}. Duración: ${mmss(m.dur)}.${m.marcas.length ? ` Momentos que marcaron como importantes: ${m.marcas.map(mmss).join(', ')}.` : ''}\nEn Markdown, con estas secciones (omite las que no tengan contenido):\n${T.p}\nAl final, en una línea aparte, escribe <acuerdos>[{"que":"…","quien":"…","cuando":"AAAA-MM-DD"}]</acuerdos> con lo que alguien quedó en hacer; "cuando" vacío si no se dijo fecha; lista vacía si no hay.\n\n${fuente}`, { ms: 120000, effort: 'medium' });
    const a = /<acuerdos>([\s\S]*?)<\/acuerdos>/i.exec(r); m.acu = []; if (a) try { m.acu = JSON.parse(a[1]).filter(x => x && x.que).slice(0, 12).map(x => ({ que: String(x.que).slice(0, 180), quien: String(x.quien || '').slice(0, 60), cuando: /^\d{4}-\d{2}-\d{2}$/.test(x.cuando || '') ? x.cuando : '' })); } catch (e) {}
    const md = r.replace(/<acuerdos>[\s\S]*?(<\/acuerdos>|$)/gi, '').replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/<(emo|memoria|siguiente)>[\s\S]*?(<\/\1>|$)/gi, '').trim(); m.doc = await (await ctx.mod('documentos')).crear({ titulo: m.titulo, md, modo: ctx.S.mode }); m.estado = 'lista'; await guardar(); ctx.anotar('actas');
  }
  function acuerdos(m) {
    const c = $('#mAcu'); c.innerHTML = '<h3>Acuerdos</h3>' + m.acu.map((a, i) => `<div class="remRow${a.rec ? ' done' : ''}" data-i="${i}"><div class="t"><b>${esc(a.que)}</b><small>${esc([a.quien, a.cuando && new Date(a.cuando + 'T12:00').toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long' })].filter(Boolean).join(', ') || 'Sin responsable ni fecha')}</small></div><div class="a">${a.rec ? '' : '<button>Recordarme</button>'}</div></div>`).join('');
    c.querySelectorAll('.remRow button').forEach(b => b.onclick = async () => { buzz(); const a = m.acu[+b.closest('.remRow').dataset.i], t = a.quien ? `${a.que} (${a.quien})` : a.que; let f = a.cuando ? new Date(a.cuando + 'T08:00').getTime() : 0; if (f <= Date.now()) { ctx.openRem(); $('#remText').value = t; return; } await ctx.Rem.add(t, f); a.rec = true; await guardar(); acuerdos(m); toast('Te aviso ese día a las 8 de la mañana', 2800); });
  }

  /* ---------- audios que llegan al chat (notas de voz de WhatsApp) ---------- */
  async function adjuntos(fs, texto) {
    if (!ctx.Net.up) { await cargar(); for (const f of fs) { const d = await duracion(f), m = { id: uid(), titulo: (f.name || 'Audio').replace(/\.[^.]+$/, ''), t: Date.now(), dur: d, segs: [{ n: 0, dur: d }], marcas: [], estado: 'grabada', tipo: 'nota' }; await DB.set(claveA(m.id, 0), f); lista_.unshift(m); } await guardar(); toast('Sin internet. Guardé el audio en Reuniones y audios para pasarlo a texto después.', 5000); return; }
    const C = ctx.chat, du = await Promise.all(fs.map(duracion)), tit = fs.length === 1 ? `Nota de voz${du[0] ? ', ' + mmss(du[0]) : ''}` : `${fs.length} notas de voz`;
    const u = { role: 'user', content: `[Mandó ${tit.toLowerCase()}]`, show: tit, ts: Date.now() }; C.messages.push(u); ctx.acciones(ctx.addMsg('user', u.show), u); if (!C.title) C.title = texto || tit; const el = ctx.addMsg('bot', 'Escuchando el audio…', { noSay: true }), pt = [];
    try { for (const [i, f] of fs.entries()) { if (fs.length > 1) ctx.textoBot(el, `Escuchando el audio ${i + 1} de ${fs.length}…`); const r = await transcribir(f, { idioma: '' }); pt.push((fs.length > 1 ? `**Audio ${i + 1}:** ` : '') + (r.dur > 90 ? componer(r.segs) : r.texto || '(no se oye ninguna voz)')); } }
    catch (e) { el.remove(); C.messages.pop(); ctx.addMsg('err', explica(e)); return; }
    const t = pt.join('\n\n'), m = { role: 'assistant', content: `Esto dice:\n\n${t.split('\n').map(x => '> ' + x).join('\n')}`, ts: Date.now() + 1 }; C.messages.push(m); C.updated = Date.now(); await DB.saveChat(C); ctx.textoBot(el, m.content); ctx.acciones(el, m);
    if (texto) { ctx.send(texto, [], [], {}); return; } const n = ctx.S.mode === 'sst' ? ['Pásalo a reporte ordenado', 'Redacta una TOP con esto', 'Resúmelo en tres puntos'] : ['Resúmelo en tres puntos', 'Escribe una respuesta', 'Pásalo a documento']; m.next = n; ctx.renderNext(el, n); DB.saveChat(C);
  }

  /* ---------- dictado preciso: graba, corta al callarte y devuelve el texto ---------- */
  async function captar({ silencio = 0, max = 120, nivel } = {}) {
    const st = await micro(), t = TIPO(), r = new MediaRecorder(st, t ? { mimeType: t, audioBitsPerSecond: 32000 } : undefined), pz = [], A = window.AudioContext || window.webkitAudioContext, c = new A(), s = c.createMediaStreamSource(st), a = c.createAnalyser(), d = new Uint8Array(1024); a.fftSize = 1024; s.connect(a); if (nivel) nivel(c, s);
    let hablo = false, ult = Date.now(), piso = 6, fin; const t0 = Date.now(), ok = new Promise(x => { fin = x; }); r.ondataavailable = e => { if (e.data.size) pz.push(e.data); };
    const iv = setInterval(() => { a.getByteTimeDomainData(d); let m = 0; for (const x of d) m = Math.max(m, Math.abs(x - 128)); if (!hablo && Date.now() - t0 < 500) piso = Math.max(piso, Math.min(16, m * 1.3)); if (m > Math.max(9, piso * 1.5)) { hablo = true; ult = Date.now(); } const q = Date.now(); const sl = typeof silencio === 'function' ? silencio() : silencio; if ((sl && hablo && q - ult > sl) || (sl && !hablo && q - t0 > 7000) || q - t0 > max * 1000) o.parar(); }, 80);
    r.onstop = () => { clearInterval(iv); st.getTracks().forEach(x => x.stop()); c.close().catch(() => {}); fin({ blob: new Blob(pz, { type: t || r.mimeType || 'audio/webm' }), hablo, dur: (Date.now() - t0) / 1000 }); }; const o = { parar() { if (r.state !== 'inactive') r.stop(); }, listo: ok }; r.start(); return o;
  }
  const pendientes = async () => { await cargar(); return lista_.filter(m => !m.txt && !m.sinAudio && !(G && G.m === m)); };
  /* de tus otros equipos llega el texto y el acta; el audio se queda donde se grabó */
  async function recibir(id, m) { await cargar(); const x = lista_.find(y => y.id === id); if (!m) { if (x) await borrar(id); return; } if (x) Object.assign(x, m); else { lista_.push({ ...m, sinAudio: true }); lista_.sort((a, b) => b.t - a.t); } await guardar(); }
  return { recibir, get ocupada() { return !!G || !!trab; }, grabar, lista, abrir, adjuntos, transcribir, captar, puede, explica, pendientes, todas: async () => { await cargar(); return lista_; }, get grabando() { return !!G; } };
}
