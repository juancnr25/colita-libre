/* Órdenes de teléfono de Colita (solo APK Android): abrir apps, música, WhatsApp, llamadas, cámara, alarmas.
   parse(): entiende la frase. make(H): ejecuta con el puente nativo window.ColitaPhone. */

export const fold = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[¿?¡!.,;]+/g, ' ').replace(/\s+/g, ' ').trim();

/* Perú: 9 dígitos que empiezan en 9 son celular (+51). Devuelve solo dígitos con código de país, o '' si no parece un teléfono. */
export function normNumber(raw) {
  const s = String(raw || '').trim(); const plus = s.startsWith('+');
  let d = s.replace(/[^\d]/g, '');
  if (d.length < 7 || d.length > 15) return '';
  if (!plus && d.length === 9 && d[0] === '9') d = '51' + d;
  return d;
}
const looksNumber = t => /^\+?[\d][\d\s-]{5,}$/.test(String(t).trim());
const cleanName = n => fold(n).replace(/^(mi|mis|la|el|a|al)\s+/, '').replace(/\s+(por favor|porfa|ahora|ya)$/, '').trim();

const MUSIC_APPS = [['youtube music', /\b(youtube music|yt music|ytmusic|you tube music)\b/], ['spotify', /\bspotify\b/], ['youtube', /\byoutube\b/]];
const INTERNAL = /(chat|recordatori|ajuste|configuracion|\bpdf\b|archivo|plantilla|copia de seguridad|conversacion|historial|biblioteca|mis pdf|colita|menu|editor|escan|traduc|identific|document)/;

/* Quita de T (texto original) y L (texto sin tildes, misma longitud) lo que calce con re */
function Cut(text) {
  const o = { T: String(text).normalize('NFC'), L: '' };
  o.L = o.T.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (o.L.length !== o.T.length) { o.T = o.L; }          // por si algún carácter raro cambia el largo
  o.strip = re => { const m = re.exec(o.L); if (!m) return null; o.T = o.T.slice(0, m.index) + ' ' + o.T.slice(m.index + m[0].length); o.L = o.L.slice(0, m.index) + ' ' + o.L.slice(m.index + m[0].length); const k = /^\s*/.exec(o.L)[0].length; o.T = o.T.slice(k); o.L = o.L.slice(k); return m; };
  o.clean = () => o.T.replace(/\s+/g, ' ').replace(/^[\s,:;.¿?¡!-]+|[\s,:;.¿?¡!-]+$/g, '').trim();
  return o;
}

export function timerSeconds(s) {
  let sec = 0, hit = false;
  if (/\bmedia hora\b/.test(s)) { sec += 1800; hit = true; }
  if (/\bun cuarto de hora\b/.test(s)) { sec += 900; hit = true; }
  for (const m of s.matchAll(/(\d+(?:[.,]\d+)?)\s*(horas?|hrs?|h|minutos?|mins?|m|segundos?|segs?|s)\b/g)) {
    const n = parseFloat(m[1].replace(',', '.')); const u = m[2][0];
    sec += u === 'h' ? n * 3600 : u === 's' ? n : n * 60; hit = true;
  }
  const w = { un: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, quince: 15, veinte: 20, treinta: 30, cuarenta: 40, 'cuarenta y cinco': 45, sesenta: 60 };
  if (!hit) { const m = /\b(un|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|quince|veinte|treinta|cuarenta y cinco|cuarenta|sesenta)\s+(horas?|minutos?|segundos?)\b/.exec(s); if (m) { const n = w[m[1]]; sec += m[2][0] === 'h' ? n * 3600 : m[2][0] === 's' ? n : n * 60; hit = true; } }
  return hit ? Math.round(sec) : 0;
}

/* Devuelve una acción {tipo:'tel_…', …} o null si la frase no es una orden de teléfono. */
function parseInner(text) {
  const raw = String(text || '').trim();
  if (!raw || raw.length > 400 || (/[?¿]/.test(raw) && !/^(?:¿)?\s*(c[oó]mo (llego|ir|puedo llegar)|me puedes|puedes|podr[ií]as)/i.test(raw))) return null;
  const c = Cut(raw);
  c.strip(/^(?:(?:oye|hola|hey|colita|por favor|porfa|ya|ahora|a ver|me puedes|me podrias|puedes|podrias|quiero que|necesito que|quisiera que|dime que)\b[\s,]*)+/);
  const s = fold(c.L);

  // contestar / colgar / rechazar
  if (/^(contesta|contestar|contestame|atiende|atender|responde|responder|acepta|aceptar|levanta|contestala|atiendela|respondela)\b/.test(s) && (/\b(llamada|telefono|celular|llamando)\b/.test(s) || /^(contestala|atiendela|respondela)$/.test(s) || /^(contesta|atiende)$/.test(s))) return { tipo: 'tel_contestar' };
  if (/^(cuelga|colgar|corta|cortar|termina|terminar|finaliza|finalizar|rechaza|rechazar|cuelgale|cortale)\b/.test(s) && (/\b(llamada|telefono)\b/.test(s) || /^(cuelga|colgar|cuelgale|cortale|rechaza|rechazala|corta|cortala)$/.test(s))) return { tipo: 'tel_colgar' };

  // temporizador
  if (/\b(temporizador|timer|cuenta regresiva)\b/.test(s)) { const sec = timerSeconds(s); return sec ? { tipo: 'tel_temporizador', segundos: sec } : { tipo: 'tel_temporizador', segundos: 0 }; }

  // alarma real del reloj (los "recuérdame…" siguen siendo recordatorios de Colita)
  if (/\balarma\b/.test(s) && /\b(pon|ponme|poner|programa|programame|crea|crear|configura|activa|despiertame|ajusta)\b/.test(s)) return { tipo: 'tel_alarma', texto: raw };
  if (/^(despiertame)\b/.test(s)) return { tipo: 'tel_alarma', texto: raw };

  // cámara del teléfono (escanear / traducir / identificar siguen en la cámara de Colita)
  if (/^(abre|abrir|abreme|activa|enciende|prende|inicia|iniciar|lanza)\s+(la\s+|mi\s+|el\s+)?(camara|camara de fotos|camara de video)\b/.test(s) && !/(escan|document|traduc|identific|codigo|\bqr\b|barras|pdf|colita)/.test(s)) return { tipo: 'tel_camara', video: /\bvideo\b/.test(s) };
  if (/^(toma|tomame|saca|sacame|hazme|haz|tomar|sacar)\s+(una\s+)?foto\b/.test(s) && !/\bde\b.*\b(documento|hoja|pagina)\b/.test(s)) return { tipo: 'tel_camara', video: false };
  if (/^(graba|grabame|grabar|filma|filmame)\s+(un\s+)?video\b/.test(s)) return { tipo: 'tel_camara', video: true };

  // guardar / olvidar / listar contactos
  let m;
  if ((m = /^(?:guarda|guardar|guardame|agrega|agregar|anota|anotar|registra)\s+(?:a\s+|al\s+|el numero de\s+|el telefono de\s+|el celular de\s+)?(.+?)\s+(?:como|con el numero|con numero|con el celular|es|:)\s*(\+?[\d][\d\s-]{5,})$/.exec(s))) return { tipo: 'tel_guardar', contacto: cleanName(m[1]), numero: m[2] };
  if ((m = /^(?:olvida|olvidate de|borra|borrar|elimina|eliminar|quita|quitar)\s+(?:a\s+|al\s+)?(.+?)\s+de\s+(?:mis\s+)?(?:contactos|numeros)$/.exec(s))) return { tipo: 'tel_olvidar', contacto: cleanName(m[1]) };
  if (/^(?:mis contactos|lista de contactos|ver mis contactos|muestrame mis contactos|que contactos tengo)$/.test(s)) return { tipo: 'tel_contactos' };

  // llamar
  if ((m = /^(?:llama|llamar|llamale|llamalo|llamala|marca|marcar|telefonea|comunicame con|haz una llamada a|hazme una llamada a|hacer una llamada a|quiero llamar a|quiero hablar con|realiza una llamada a)\s+(?:(?:a|al|a la|con)\s+)?(.+)$/.exec(s))) {
    const who = looksNumber(m[1]) ? m[1].trim() : cleanName(m[1]); if (who) return { tipo: 'tel_llamar', contacto: who };
  }

  // WhatsApp
  const hasWa = /\b(whatsapp|wasap|wsap|wsp|guasap|whats)\b/.test(s);
  c.strip(/^(?:abre|abrir|abreme|inicia)\s+(?:el\s+|la\s+)?(?:app\s+de\s+)?(?:whatsapp|wasap|wsp|whats)\s*(?:y|para|e)?\s*/);
  const w = Cut(c.clean()); const ws = fold(w.L);
  const MSG = /(?:escrib\w*|mand\w*|envi\w*|chate\w*|whatsappe\w*|saluda\w*|avisa\w*)\s+(?:un\s+|el\s+|otro\s+)?(?:mensaje\s+|whatsapp\s+|wasap\s+|wsp\s+|audio\s+)?(?:por\s+(?:whatsapp|wasap|wsp)\s+)?(?:a|al|para)\s+(?:mi\s+)?(.+)$/;
  if ((hasWa || /\b(mensaje|escrib|dile|diles|chatea)/.test(ws)) && !/\b(correo|email|mail|sms|gmail)\b/.test(ws)) {
    let who = '', txt = '';
    const split = (rest, restOrig) => {
      const mm = /^(.+?)\s*(?:,|:|\bdiciendo\b|\bque diga\b|\bque dice\b|\by dile\b|\bdile\b|\bcon el mensaje\b|\bque\b|\bpara decirle\b|\bpara avisarle\b)\s*(.+)$/.exec(rest);
      if (!mm) return [rest, ''];
      const cut = rest.indexOf(mm[2], mm[1].length); return [mm[1], restOrig.slice(cut).trim()];
    };
    if ((m = MSG.exec(ws))) { const restOrig = w.T.slice(m.index + m[0].length - m[1].length); [who, txt] = split(m[1], restOrig); }
    else if ((m = /^(?:dile|diles|avisale|avisales|decile)\s+a\s+(?:mi\s+)?(.+?)\s+que\s+(.+)$/.exec(ws))) { who = m[1]; txt = w.T.slice(ws.lastIndexOf(m[2])).trim(); }
    else if ((m = /^(?:escribele|escribeles|mandale|mandales|enviale|enviales|chatea(?:le)?)\s+(?:a\s+)?(?:mi\s+)?(.+)$/.exec(ws))) { const restOrig = w.T.slice(w.L.indexOf(m[1])); [who, txt] = split(m[1], restOrig); }
    who = cleanName(who);
    if (who && who.length <= 40 && !/\b(que|diciendo)\b/.test(who) && (hasWa || /\b(mensaje|escrib|dile|mandale|enviale|chat)/.test(ws))) return { tipo: 'tel_whatsapp', contacto: who, texto: txt.replace(/^[,:;\s]+/, '').trim() };
  }

  // música
  const vm = /^(reproduce|reproducir|reproduzca|reproducime|pon|ponme|ponle|poner|toca|tocame|tocar|escuchar|play|busca|buscame|buscar)\b/.exec(s);
  const wm = /^(?:quiero\s+)?(escuchar|oir|ver)\b/.exec(s);
  if (vm || wm) {
    let app = ''; for (const [k, re] of MUSIC_APPS) if (re.test(s)) { app = k; break; }
    const musicWord = /\b(cancion|tema|musica|disco|album|playlist|lista de reproduccion|rola)\b/.test(s);
    const video = /\b(video|videos)\b/.test(s) || (app === 'youtube');
    if (app || musicWord || (vm && vm[1] === 'toca' && s.split(' ').length > 2)) {
      const q = Cut(c.clean());
      q.strip(/^(?:quiero\s+)?(?:reproduce|reproducir|reproduzca|reproducime|pon|ponme|ponle|poner|toca|tocame|tocar|escuchar|oir|ver|play|busca|buscame|buscar)\s+/);
      q.strip(/\b(?:en|con|por|desde|de)\s+(?:la\s+app\s+(?:de\s+)?)?(?:youtube music|yt music|ytmusic|spotify|youtube)\b/);
      q.strip(/^(?:la\s+|el\s+|una\s+|un\s+|algo\s+de\s+)?(?:cancion|tema|musica|disco|album|playlist|lista de reproduccion|video|videos)\s+(?:de\s+|del\s+|llamad[ao]\s+)?/);
      q.strip(/\b(?:en|con)\s+(?:youtube music|yt music|ytmusic|spotify|youtube)\s*$/);
      const query = q.clean().replace(/^(?:de|del|la|el)\s+/i, '');
      return { tipo: 'tel_musica', consulta: query, app: app === 'youtube' || (video && !app) ? 'youtube' : app, video: app === 'youtube' };
    }
  }

  // ir / navegar
  if ((m = /^(?:llevame|guiame|navega|navegar|navegame|ruta|dame la ruta|indicame|quiero ir|como llego|como ir|como puedo llegar|como se llega)\s*(?:a|al|a la|hasta|hacia|para ir a)?\s+(.+)$/.exec(s))) {
    const d = m[1].replace(/^(?:a|al|la|el)\s+/, '').trim(); if (d && d.length > 2) return { tipo: 'tel_ir', destino: d };
  }

  // abrir una app
  if ((m = /^(?:abre|abrir|abreme|abrime|inicia|iniciar|lanza|lanzar|ejecuta|ejecutar|open|entra a|entrar a)\s+(?:el\s+|la\s+|los\s+|las\s+|mi\s+|mis\s+)?(?:app\s+|aplicacion\s+|programa\s+)?(?:de\s+|del\s+)?(.+)$/.exec(s))) {
    const app = m[1].replace(/\s+(por favor|porfa)$/, '').trim();
    if (app && app.length <= 40 && !INTERNAL.test(app)) return { tipo: 'tel_abrir', app };
  }
  return null;
}

/* añade «visto»: el nombre como lo escribiste (con tildes y mayúsculas) para mostrarlo */
export function parse(text) {
  const out = parseInner(text);
  if (out && out.contacto && !looksNumber(out.contacto)) {
    const raw = String(text).normalize('NFC'); const L = raw.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const i = L.length === raw.length ? L.indexOf(out.contacto) : -1; if (i >= 0) out.visto = raw.slice(i, i + out.contacto.length);
  }
  return out;
}
const cap = s => String(s).split(' ').map(x => x ? x[0].toUpperCase() + x.slice(1) : x).join(' ');

/* ---------- ejecución ---------- */
export function make(H) {
  const st = { pend: null, contacts: null };
  const N = () => window.ColitaPhone;
  const J = s => { try { return JSON.parse(s); } catch (e) { return null; } };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const MUSIC = { 'youtube music': 'YouTube Music', spotify: 'Spotify', youtube: 'YouTube' };
  const shown = n => '+' + String(n).replace(/(\d{2})(\d{3})(\d{3})(\d+)/, '$1 $2 $3 $4');

  async function loadC() { if (!st.contacts) st.contacts = (await H.kvGet('contacts')) || {}; return st.contacts; }
  const saveC = async () => { await H.kvSet('contacts', st.contacts); if (H.onContacts) H.onContacts(st.contacts); };

  async function perm(k) {
    if (N().hasPerm(k)) return true;
    H.toast('Android te va a pedir un permiso: toca «Permitir»', 6000);
    N().ask(k);
    for (let i = 0; i < 80; i++) { await sleep(500); if (N().hasPerm(k)) return true; }
    return false;
  }

  /* nombre → [{name, number}]; null si no hay permiso */
  async function lookup(who) {
    if (looksNumber(who)) { const n = normNumber(who); return n ? [{ name: shown(n), number: n }] : []; }
    const key = cleanName(who); const C = await loadC();
    if (C[key]) return [{ name: C[key].name, number: C[key].number }];
    if (!N().hasPerm('contacts')) { if (!(await perm('contacts'))) return null; }
    const r = J(N().contacts(key)) || [];
    return r.map(x => ({ name: x.name, number: normNumber(x.number) || String(x.number).replace(/\D/g, '') })).filter(x => x.number);
  }

  /* pide el número cuando Colita no encuentra al contacto */
  function askNumber(who, then) {
    st.pend = { k: 'numero', who, then };
    return { say: `No encuentro a «${who}» en tus contactos. Dime su número (por ejemplo 987 654 321) y lo guardo como «${who}».` };
  }

  /* varios contactos con el mismo nombre */
  function choose(list, mk, verb) {
    const top = list.slice(0, 4);
    return { say: `Tengo ${list.length} contactos que calzan. ¿${verb} cuál?`, chips: top.map(x => ({ t: `${x.name} (${shown(x.number)})`, a: mk(x) })) };
  }

  async function exec(a) {
    const n = N(); if (!n) return { say: 'Esta orden solo funciona en la app Android de Colita. Actualiza la APK.' };
    switch (a.tipo) {
      case 'tel_nada': return { say: 'Listo, no hago nada.' };
      case 'tel_abrir': {
        const r = String(n.open(a.app)); if (r.startsWith('ok:')) return { say: `Abriendo ${r.slice(3)}.` };
        return { say: `No encuentro una app llamada «${a.app}» en tu teléfono.` };
      }
      case 'tel_camara': { const r = n.camera(!!a.video); return { say: r === 'ok' ? (a.video ? 'Abriendo la cámara de video.' : 'Abriendo la cámara.') : 'No pude abrir la cámara del teléfono.' }; }
      case 'tel_musica': {
        const app = a.app && MUSIC[a.app] ? a.app : (H.S.musicApp || 'youtube music'); const nm = MUSIC[app];
        const q = String(a.consulta || '').trim();
        if (app === 'youtube') { if (!q) return exec({ tipo: 'tel_abrir', app: 'youtube' }); const r = n.youtube(q); return { say: r === 'ok' ? `Buscando «${q}» en YouTube.` : 'No pude abrir YouTube.' }; }
        if (!q) return exec({ tipo: 'tel_abrir', app: app });
        const r = String(n.music(q, app));
        if (r === 'ok') return { say: `Le pedí a ${nm} que reproduzca «${q}».${H.S.musicTold ? '' : ' Si solo abre la app sin sonar, dímelo y lo ajusto.'}`, after: () => { H.S.musicTold = 1; H.saveS && H.saveS(); } };
        if (r === 'fallback') return { say: `Abrí la búsqueda de «${q}» en ${nm}. Toca la canción para reproducirla.` };
        return { say: `No encuentro ${nm} en tu teléfono.` };
      }
      case 'tel_whatsapp': {
        if (a.numero) { const r = n.whatsapp(a.numero, a.texto || ''); return { say: r === 'ok' ? `Abrí el chat con ${a.nombre || shown(a.numero)}${a.texto ? ' con el mensaje listo. Toca Enviar.' : '.'}` : 'No encuentro WhatsApp en tu teléfono.' }; }
        const list = await lookup(a.contacto);
        if (list === null || !list.length) return askNumber(a.visto || a.contacto, { tipo: 'tel_whatsapp', texto: a.texto });
        if (list.length > 1) return choose(list, x => ({ tipo: 'tel_whatsapp', numero: x.number, nombre: x.name, texto: a.texto }), 'A');
        return exec({ tipo: 'tel_whatsapp', numero: list[0].number, nombre: list[0].name, texto: a.texto });
      }
      case 'tel_llamar': {
        if (a.numero) return { say: `¿Llamo a ${a.nombre || shown(a.numero)} (${shown(a.numero)})?`, chips: [{ t: `Sí, llamar a ${a.nombre || shown(a.numero)}`, a: { tipo: 'tel_llamar_ok', numero: a.numero, nombre: a.nombre } }, { t: 'No, cancelar', a: { tipo: 'tel_nada' } }] };
        const list = await lookup(a.contacto);
        if (list === null || !list.length) return askNumber(a.visto || a.contacto, { tipo: 'tel_llamar' });
        if (list.length > 1) return choose(list, x => ({ tipo: 'tel_llamar', numero: x.number, nombre: x.name }), 'A');
        return exec({ tipo: 'tel_llamar', numero: list[0].number, nombre: list[0].name });
      }
      case 'tel_llamar_ok': {
        let r = String(n.call(a.numero));
        if (r === 'perm') { if (await perm('call')) r = String(n.call(a.numero)); else { n.dial(a.numero); return { say: 'Sin el permiso de llamadas te dejé el número marcado; toca el botón verde para llamar.' }; } }
        return { say: r === 'ok' ? `Llamando a ${a.nombre || shown(a.numero)}…` : 'No pude iniciar la llamada.' };
      }
      case 'tel_contestar': {
        let r = String(n.answer());
        if (r === 'perm') { if (await perm('answer')) r = String(n.answer()); else return { say: 'Sin ese permiso no puedo contestar llamadas.' }; }
        return { say: r === 'ok' ? 'Contesté la llamada.' : r === 'none' ? 'Ahora no suena ninguna llamada.' : 'Android no me dejó contestar esa llamada.' };
      }
      case 'tel_colgar': {
        let r = String(n.hangup());
        if (r === 'perm') { if (await perm('answer')) r = String(n.hangup()); else return { say: 'Sin ese permiso no puedo cortar llamadas.' }; }
        return { say: r === 'ok' ? 'Listo, corté la llamada.' : r === 'none' ? 'No hay ninguna llamada en curso.' : 'Android no me dejó cortar la llamada.' };
      }
      case 'tel_alarma': {
        let h = a.hora, mi = a.minuto;
        if (h == null) {
          const d = await H.parseWhen(a.texto || '');
          if (!d) { st.pend = { k: 'alarma' }; return { say: '¿A qué hora pongo la alarma? Por ejemplo: a las 6:30 de la mañana.' }; }
          h = d.getHours(); mi = d.getMinutes();
        }
        const r = n.alarm(h | 0, mi | 0, a.etiqueta || 'Colita');
        const hh = ((h + 11) % 12) + 1, ap = h < 12 ? 'a. m.' : 'p. m.';
        return { say: r === 'ok' ? `Alarma puesta a las ${hh}:${String(mi).padStart(2, '0')} ${ap} en el reloj de tu teléfono.` : 'No pude poner la alarma en el reloj.' };
      }
      case 'tel_temporizador': {
        let sec = Math.round(+a.segundos || (+a.minutos || 0) * 60);
        if (!sec) { st.pend = { k: 'timer' }; return { say: '¿De cuánto es el temporizador? Por ejemplo: 10 minutos.' }; }
        const r = n.timer(sec, 'Colita'); const mm = Math.round(sec / 60);
        const lbl = sec >= 3600 ? `${(sec / 3600).toString().replace('.', ',')} h` : sec >= 60 ? `${mm} min` : `${sec} s`;
        return { say: r === 'ok' ? `Temporizador de ${lbl} en marcha.` : 'No pude poner el temporizador.' };
      }
      case 'tel_ir': { const r = n.navigate(a.destino); return { say: r === 'ok' ? `Abriendo la ruta a ${a.destino}.` : 'No pude abrir el mapa.' }; }
      case 'tel_guardar': {
        const num = normNumber(a.numero); if (!num) return { say: 'Ese número no parece válido. Dímelo con 9 dígitos, por ejemplo 987 654 321.' };
        const C = await loadC(); const key = cleanName(a.contacto); C[key] = { name: cap(a.visto || a.contacto), number: num }; await saveC();
        return { say: `Guardé a ${C[key].name} con el número ${shown(num)}.` };
      }
      case 'tel_olvidar': { const C = await loadC(); const key = cleanName(a.contacto); if (!C[key]) return { say: `No tengo guardado a «${a.contacto}» en Colita. Los contactos de tu teléfono no los toco.` }; delete C[key]; await saveC(); return { say: `Listo, olvidé a ${a.contacto}.` }; }
      case 'tel_contactos': {
        const C = await loadC(); const l = Object.values(C);
        return { say: l.length ? 'Contactos que guardé en Colita:\n' + l.map(x => `• ${x.name}: ${shown(x.number)}`).join('\n') + '\n\nLos demás los busco directo en los contactos de tu teléfono.' : 'No tengo contactos guardados en Colita. Busco directo en los contactos de tu teléfono; si alguno no aparece, te pido el número una vez y lo guardo.' };
      }
    }
    return { say: `No conozco la orden «${a.tipo}».` };
  }

  /* respuesta a una pregunta pendiente (número, hora, duración) */
  async function pending(text) {
    const p = st.pend; if (!p) return null; st.pend = null;
    if (p.k === 'numero') {
      const num = normNumber(text); if (!num) return null;
      const C = await loadC(); const key = cleanName(p.who); C[key] = { name: cap(p.who), number: num }; await saveC();
      const r = await exec({ ...p.then, contacto: undefined, numero: num, nombre: C[key].name });
      r.say = `Guardé a ${C[key].name} (${shown(num)}). ` + r.say; return r;
    }
    if (p.k === 'alarma') { const d = await H.parseWhen(text); if (!d) return null; return exec({ tipo: 'tel_alarma', hora: d.getHours(), minuto: d.getMinutes() }); }
    if (p.k === 'timer') { const sec = timerSeconds(fold(text)); if (!sec) return null; return exec({ tipo: 'tel_temporizador', segundos: sec }); }
    return null;
  }

  /* before() se llama justo antes de ejecutar, para que el chat muestre tu orden primero */
  async function tryText(text, before) {
    if (st.pend) { const p0 = st.pend; const probe = p0.k === 'numero' ? normNumber(text) : p0.k === 'timer' ? timerSeconds(fold(text)) : (await H.parseWhen(text) ? 1 : 0); if (probe) { if (before) before(); return pending(text); } st.pend = null; }
    const a = parse(text); if (!a) return null;
    if (before) before();
    return exec(a);
  }

  return { exec, tryText, parse, pending, get pend() { return st.pend; } };
}
