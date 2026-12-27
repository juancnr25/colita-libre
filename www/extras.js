/* Colita · extras (v2.5): copia de seguridad, recordatorios, plantillas SST y aviso de versión.
   Se carga solo cuando se usa algo de esto, así la app abre igual de rápido. */

/* ============================================================
   Copia de seguridad (.zip con colita.json + los PDF de Mis PDF)
   ============================================================ */
let zipP = null;
function loadZip() {
  if (window.JSZip) return Promise.resolve(window.JSZip);
  return zipP || (zipP = new Promise((ok, ko) => {
    const s = document.createElement('script'); s.src = './vendor/jszip.min.js';
    s.onload = () => ok(window.JSZip); s.onerror = () => ko(new Error('No pude cargar el compresor')); document.head.appendChild(s);
  }));
}
const pad = n => String(n).padStart(2, '0');
export const stamp = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/* payload: { settings, profile, memory, chats, reminders, signature, extras } ; pdfs: [{id,name,created,updated,pages,bytes}] */
export async function buildBackup(payload, pdfs = [], appVersion = '') {
  const JSZip = await loadZip();
  const z = new JSZip();
  const meta = { app: 'colita', formato: 2, version: appVersion, fecha: new Date().toISOString(), conPdf: pdfs.length > 0 };
  const doc = { ...meta, ...payload, pdfs: pdfs.map(p => ({ id: p.id, name: p.name, created: p.created, updated: p.updated, pages: p.pages, size: p.size })) };
  z.file('colita.json', JSON.stringify(doc), { compression: 'DEFLATE', compressionOptions: { level: 6 } });
  for (const p of pdfs) z.file('pdf/' + p.id + '.pdf', p.bytes, { compression: 'STORE' });
  const blob = await z.generateAsync({ type: 'blob', mimeType: 'application/zip' });
  return { blob, name: `Colita-copia-${stamp()}.zip`, counts: { chats: (payload.chats || []).length, pdfs: pdfs.length, recordatorios: (payload.reminders || []).length } };
}
/* Devuelve { doc, pdfBytes(id) } o lanza un error entendible */
export async function readBackup(file) {
  const JSZip = await loadZip();
  let z; try { z = await JSZip.loadAsync(file); } catch (e) { throw new Error('Ese archivo no es una copia de Colita'); }
  const j = z.file('colita.json'); if (!j) throw new Error('Ese archivo no es una copia de Colita');
  let doc; try { doc = JSON.parse(await j.async('string')); } catch (e) { throw new Error('La copia está dañada'); }
  if (doc.app !== 'colita') throw new Error('Ese archivo no es una copia de Colita');
  return { doc, pdfBytes: async id => { const f = z.file('pdf/' + id + '.pdf'); return f ? f.async('uint8array') : null; } };
}

/* ============================================================
   Recordatorios: entender fechas y horas en español, sin IA
   ============================================================ */
const fold = s => s.replace(/[áàäâ]/gi, 'a').replace(/[éèëê]/gi, 'e').replace(/[íìïî]/gi, 'i').replace(/[óòöô]/gi, 'o').replace(/[úùüû]/gi, 'u').toLowerCase();   // misma longitud que el original
const NUM = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, quince: 15, veinte: 20, treinta: 30, cuarenta: 40, media: 0.5, medio: 0.5 };
const DIAS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const num = s => (/^\d+$/.test(s) ? +s : NUM[s]);

export const TRIGGER = /\b(recuerdame|recuerda\s?me|recordarme|recordame|avisame|avisarme|recordatorio|no\s+me\s+dejes\s+olvidar|ponme\s+una?\s+alarma)\b/;

/* now: Date. Devuelve null si no es un recordatorio; si lo es, { text, when: Date|null, assumed: {hora, dia} } */
export function parseReminder(raw, now = new Date()) {
  const orig = String(raw || '').trim(); if (!orig) return null;
  const f = fold(orig);
  const tm = TRIGGER.exec(f); if (!tm) return null;
  if (/[?¿]/.test(orig) && !/\b(puedes|podrias|podria|me\s+puedes)\b/.test(f)) return null;     // una pregunta sobre recordatorios no es un recordatorio
  const spans = [[tm.index, tm.index + tm[0].length]];
  const take = (re, fn) => { const m = re.exec(f); if (!m) return false; const [a, b] = [m.index, m.index + m[0].length]; if (spans.some(([x, y]) => a < y && b > x)) return false; spans.push([a, b]); fn(m); return true; };
  let rel = null, day = null, hh = null, mm = 0, period = null, assumed = { hora: false, dia: false };

  // 1) "en 10 minutos", "en media hora", "en 2 horas", "en 3 dias"
  take(/\ben\s+(un\s+cuarto\s+de\s+hora)\b/, () => { rel = 15 * 60e3; });
  if (rel == null) take(/\ben\s+(\d+|una?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|quince|veinte|treinta|cuarenta|media|medio)\s*(minutos?|mins?|horas?|hrs?|h|dias?|semanas?)\b(\s+y\s+media)?/, m => {
    let n = num(m[1]); const u = m[2]; let ms;
    if (/^min/.test(u)) ms = n * 60e3; else if (/^(h|hr|hora)/.test(u)) { ms = n * 3600e3; if (m[3]) ms += 1800e3; } else if (/^dia/.test(u)) ms = n * 86400e3; else ms = n * 7 * 86400e3;
    rel = ms;
  });

  // 4) hora
  if (rel == null) {
    let hit = take(/\ba\s+las?\s+(\d{1,2})(?:\s*[:.h]\s*(\d{2}))?(?:\s*(a\.?\s?m\.?|p\.?\s?m\.?))?(\s+y\s+media|\s+y\s+cuarto|\s+menos\s+cuarto)?(?:\s+de\s+la\s+(ma[nñ]ana|tarde|noche|madrugada))?/, m => {
      hh = +m[1]; mm = m[2] ? +m[2] : 0; if (m[4]) { if (/media/.test(m[4])) mm = 30; else if (/menos/.test(m[4])) { mm = 45; hh -= 1; } else mm = 15; }
      if (m[3]) period = /p/.test(m[3]) ? 'tarde' : 'manana'; else if (m[5]) period = m[5].replace('ñ', 'n');
    });
    if (!hit) hit = take(/\b(\d{1,2})\s*[:.h]\s*(\d{2})\s*(a\.?\s?m\.?|p\.?\s?m\.?)?/, m => { hh = +m[1]; mm = +m[2]; if (m[3]) period = /p/.test(m[3]) ? 'tarde' : 'manana'; });
    if (!hit) hit = take(/\b(\d{1,2})\s*(a\.?\s?m\.?|p\.?\s?m\.?)(?![a-z])/, m => { hh = +m[1]; period = /p/.test(m[2]) ? 'tarde' : 'manana'; });
    if (!hit) hit = take(/\b(?:al\s+)?mediodia\b/, () => { hh = 12; mm = 0; period = 'x'; });
    if (!hit) hit = take(/\b(?:a\s+)?medianoche\b/, () => { hh = 0; mm = 0; period = 'x'; day = day || addDays(now, 1); });
    if (hh != null && hh > 23) return { text: cleanTask(orig, spans), when: null, assumed };
  }

  // momento del día suelto "por la mañana / tarde / noche" (antes de buscar "mañana" como día)
  take(/\b(?:por|en|de|a)\s+la\s+(ma[nñ]ana|tarde|noche|madrugada)\b/, m => { period = m[1].replace('ñ', 'n'); });

  // 3) día
  if (rel == null && !day) {
    if (take(/\bpasado\s+ma[nñ]ana\b/, () => { day = addDays(now, 2); })) { /* listo */ }
    else if (take(/\bma[nñ]ana\b/, () => { day = addDays(now, 1); })) { /* listo */ }
    else if (take(/\bhoy\b/, () => { day = addDays(now, 0); })) { /* listo */ }
    else if (take(/\b(?:el\s+)?(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)(?:\s+(?:de\s+)?(\d{4}))?\b/, m => {
      const mes = m[2] === 'setiembre' ? 8 : MESES.indexOf(m[2]); let y = m[3] ? +m[3] : now.getFullYear();
      let d = new Date(y, mes, +m[1]); if (!m[3] && d < startOf(now)) d = new Date(y + 1, mes, +m[1]); day = d;
    })) { /* listo */ }
    else if (take(/\b(\d{1,2})[\/-](\d{1,2})(?:[\/-](\d{2,4}))?\b/, m => {
      let y = m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : now.getFullYear(); let d = new Date(y, +m[2] - 1, +m[1]); if (!m[3] && d < startOf(now)) d = new Date(y + 1, +m[2] - 1, +m[1]); day = d;
    })) { /* listo */ }
    else if (take(/\b(?:el\s+)?(?:proximo\s+|este\s+)?(lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/, m => {
      const t = DIAS.indexOf(m[1]); let add = (t - now.getDay() + 7) % 7; if (add === 0) add = 7; day = addDays(now, add);
    })) { /* listo */ }
    else if (take(/\bel\s+(\d{1,2})\b(?!\s*[:h])/, m => {
      const dn = +m[1]; if (dn < 1 || dn > 31) return; let d = new Date(now.getFullYear(), now.getMonth(), dn); if (d < startOf(now)) d = new Date(now.getFullYear(), now.getMonth() + 1, dn); day = d;
    })) { /* listo */ }
  }

  const text = cleanTask(orig, spans);
  if (rel != null) return { text, when: new Date(now.getTime() + rel), assumed, relative: true };
  if (hh == null && !day && !period) return { text, when: null, assumed };

  // hora por defecto o convertida a 24 h
  if (hh == null) { hh = { manana: 8, tarde: 15, noche: 20, madrugada: 5 }[period] ?? 8; mm = 0; assumed.hora = true; }
  else if (period && period !== 'x') {
    if ((period === 'tarde' || period === 'noche') && hh < 12) hh += 12;
    else if (period === 'noche' && hh === 12) hh = 0;
    else if (period === 'manana' && hh === 12) hh = 0;
  } else if (!period) { if (hh >= 1 && hh <= 6) hh += 12; }   // "a las 3" casi siempre es la tarde; 7 a 11 se queda en la mañana
  let when;
  if (day) when = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hh, mm);
  else { when = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm); assumed.dia = true; if (when.getTime() <= now.getTime() + 30e3) when = addDays(when, 1); }
  if (!day && period === 'x' && hh === 0) { /* medianoche ya sumó el día */ }
  return { text, when, assumed };
}
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const startOf = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
function cleanTask(orig, spans) {
  const keep = Array(orig.length).fill(true);
  for (const [a, b] of spans) for (let i = a; i < b; i++) keep[i] = false;
  let t = ''; for (let i = 0; i < orig.length; i++) if (keep[i]) t += orig[i];
  t = t.replace(/[¿?¡!]/g, ' ').replace(/\s+/g, ' ').replace(/^[\s,.:;-]+|[\s,.:;-]+$/g, '');
  t = t.replace(/^ponme\s+(un|una)\s*/i, '').replace(/^(por favor|porfa|que|de|para|a)\s+/i, '').replace(/^(que|de|para)\s+/i, '').replace(/\s+(por favor|porfa)$/i, '');
  t = t.replace(/^(me\s+)/i, '').replace(/\s+(a|en|el|la|de|y)$/i, '').trim();
  return t ? t[0].toUpperCase() + t.slice(1) : '';
}
export function fmtWhen(d, now = new Date()) {
  const sod = startOf(now).getTime(), dd = Math.round((startOf(d).getTime() - sod) / 86400e3);
  const hora = d.toLocaleTimeString('es-PE', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s/g, ' ');
  if (dd === 0) return 'hoy a las ' + hora; if (dd === 1) return 'mañana a las ' + hora;
  const fecha = d.toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long' });
  return fecha + ', ' + hora;
}
const icsDate = d => d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) + 'T' + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + '00Z';
const icsText = s => String(s).replace(/\\/g, '\\\\').replace(/[,;]/g, m => '\\' + m).replace(/\r?\n/g, '\\n');
export function makeIcs(list) {
  const now = icsDate(new Date());
  const ev = list.map(r => ['BEGIN:VEVENT', `UID:${r.id}@colita`, `DTSTAMP:${now}`, `DTSTART:${icsDate(new Date(r.at))}`, 'DURATION:PT15M', `SUMMARY:${icsText(r.text || 'Recordatorio')}`,
    'BEGIN:VALARM', 'TRIGGER:PT0S', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(r.text || 'Recordatorio')}`, 'END:VALARM', 'END:VEVENT'].join('\r\n')).join('\r\n');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Colita//ES', 'CALSCALE:GREGORIAN', ev, 'END:VCALENDAR'].join('\r\n') + '\r\n';
}

/* ============================================================
   Plantillas SST (modo Seguridad)
   ============================================================ */
const BASE = `Contexto: Logística Selva S.A.C., contratista de Pluspetrol en Lote 88 (Malvinas, Perú): izajes con grúas de 35, 80 y 120 t, muelles fluviales, logística terrestre, a veces trabajo en altura sobre 1,80 m. Marco legal peruano: Ley 29783 y D.S. 005-2012-TR.
Formato de respuesta: español de Perú, directo y práctico, sin saludo ni despedida. Si falta un dato, escribe POR CONFIRMAR en lugar de inventarlo. No cites artículos de ley que no estés seguro de recordar.`;
/* textos que se pegan en otro sistema (TOP, correos): sin marcas de formato */
const LISO = 'Sin tablas ni asteriscos: se va a copiar y pegar en otro sistema.';
const momento = () => { const h = new Date().getHours(); return h < 12 ? 'buenos días' : h < 19 ? 'buenas tardes' : 'buenas noches'; };

export const TEMPLATES = [
  { id: 'ast', name: 'AST', desc: 'Análisis de seguridad en el trabajo', doc: true, fields: [
      { k: 'tarea', label: '¿Qué trabajo se va a hacer?', ph: 'Ej.: izaje de spool de 6 t con grúa de 80 t en Criogénica 3', long: true, req: true },
      { k: 'lugar', label: 'Lugar o área', ph: 'Muelle 2, Slug Catcher…' },
      { k: 'equipos', label: 'Equipos y herramientas', ph: 'Grúa, eslingas, grilletes…' },
      { k: 'personal', label: 'Personal que participa', ph: 'Operador, 2 maniobristas, señalero…' }],
    build: v => `${BASE}\n\nElabora un AST (Análisis de Seguridad en el Trabajo) listo para llenar en campo.\nTrabajo: ${v.tarea}\nLugar: ${v.lugar || 'POR CONFIRMAR'}\nEquipos y herramientas: ${v.equipos || 'POR CONFIRMAR'}\nPersonal: ${v.personal || 'POR CONFIRMAR'}\n\nSecciones, cada una con título ##:\n1. Datos generales: tabla de dos columnas.\n2. Pasos de la tarea: tabla con columnas Paso | Peligro | Riesgo | Controles | Responsable. Controles del más fuerte al más débil (eliminar, sustituir, ingeniería, administrativos, EPP).\n3. Condiciones para iniciar y para parar el trabajo (incluye la Política de Suspensión de Tareas).\n4. Permisos y estándares que aplican según la tarea (trabajo en altura, plan de izaje, señalero y zona de exclusión, bloqueo, espacios confinados); menciona solo los que correspondan.\n5. EPP mínimo.\n6. Emergencia: qué hacer y a quién avisar, en dos líneas.\n7. Antes de firmar: tres casillas "- [ ]" que el supervisor verifica en campo.\n8. Firmas: tabla Nombre | Cargo | Firma con cuatro filas vacías.` },
  { id: 'charla', name: 'Charla 5 min', desc: 'Guion para dar de pie, sin proyector', doc: true, fields: [
      { k: 'tema', label: '¿De qué quieres hablar?', ph: 'Ej.: zona de exclusión bajo cargas suspendidas', long: true, req: true },
      { k: 'objeto', label: 'Objeto o EPP que puedes llevar en la mano', ph: 'Eslinga con desgaste, casco, guante…' },
      { k: 'minutos', label: 'Minutos', ph: '5', short: true }],
    build: v => `${BASE}\n\nPrepárame una charla de seguridad de ${v.minutos || '5'} minutos para dar de pie, en campo, sin proyector, al personal de operaciones.\nTema: ${v.tema}\nObjeto o EPP disponible para mostrar: ${v.objeto || 'sugiere uno sencillo que haya en campo'}\n\nMi forma de charlar: quiero que el grupo participe con preguntas, que haya una demostración con el objeto en la mano, y el objetivo es cambiar una conducta concreta. Se me complica perder el hilo, así que usa imaginación asociativa: una imagen mental por bloque.\n\nEscribe el guion como se dice en voz alta, en frases cortas. Cada bloque es un título ## con su tiempo entre paréntesis: 1) Gancho, pregunta o escena corta (30 segundos) 2) Riesgos, máximo 3 y con un ejemplo real 3) Demostración con el objeto 4) Medidas de control, máximo 3 5) Compromiso: una conducta concreta que cada uno promete hoy.\nDespués "## Preguntas para el grupo" con tres preguntas y "## Tarjeta de bolsillo": tabla Palabra clave | Imagen mental, con 5 filas, para recordar el orden sin leer.` },
  { id: 'top', name: 'Redactar TOP', desc: '3 opciones + acciones', fields: [
      { k: 'obs', label: '¿Qué viste?', ph: 'Ej.: carga frágil mal embalada en Muelle 02', long: true, req: true },
      { k: 'tipo', label: 'Tipo', ph: 'Acto inseguro, condición insegura o buena práctica' },
      { k: 'lugar', label: 'Lugar', ph: 'Muelle 02…' }],
    build: v => `${BASE}\n\nRedacta una observación de TOP (Tarjeta de Observación Preventiva) con lo que vi.\nLo que vi: ${v.obs}\nTipo: ${v.tipo || 'POR CONFIRMAR'}\nLugar: ${v.lugar || 'POR CONFIRMAR'}\n\nQuiero texto corto y conciso, en lenguaje humanizado, que suene a una persona de campo y no a un formato. Dame:\nTRES OPCIONES de la observación (cada una de 2 líneas como máximo, con enfoques distintos).\nACCIONES INMEDIATAS (2 o 3, lo que se hizo o se debe hacer en el momento).\nACCIONES CORRECTIVAS (2 o 3, lo que evita que se repita, con responsable sugerido por cargo).\nRELACIÓN CON UNA REGLA DE VIDA, solo si aplica claramente. No inventes el código de la TOP. ${LISO}` },
  { id: 'correo', name: 'Correo de TOP', desc: 'Para pedir la gestión', fields: [
      { k: 'codigo', label: 'Código de la TOP', ph: '0000169072', req: true },
      { k: 'titulo', label: 'Título breve', ph: 'Vegetación en acceso al patio de residuos', req: true },
      { k: 'nombre', label: 'Para quién (Ing. …)', ph: 'Ing. Salvador' },
      { k: 'obs', label: 'Detalle de la observación', ph: 'Lo que dice la TOP', long: true },
      { k: 'acc', label: 'Acciones inmediatas', ph: 'Lo que ya se hizo' },
      { k: 'susp', label: '¿Se aplicó la Política de Suspensión de Tareas?', ph: 'Sí o No' }],
    build: v => `${BASE}\n\nRedacta el correo de gestión de una TOP.\nAsunto exacto: TOP.${v.codigo} - ${v.titulo}\nDestinatario: ${v.nombre || 'Ing. [Nombre]'}\nPrimera línea del cuerpo, EXACTA: "${v.nombre || 'Ing. [Nombre]'}: ${momento()}, por favor su apoyo con la gestión y comunicación con quien corresponda el levantamiento de la TOP.${v.codigo}."\nDespués, 2 o 3 líneas naturales (no formularias) que cuenten qué se observó, y cierra con una frase corta y amable distinta cada vez.\nLuego el bloque de detalles con estos encabezados, tal cual:\nReglas de vida y reglas ambientales: ${'POR CONFIRMAR si no se indica'}\nDetalle de la Observación Preventiva: ${v.obs || 'POR CONFIRMAR'}\nDescripción / Detalle de Acciones Inmediatas: ${v.acc || 'POR CONFIRMAR'}\n¿Se aplicó la Política de Suspensión de Tareas?: ${v.susp || 'POR CONFIRMAR'}\nQue suene humano y natural, sin tono de robot. ${LISO}` },
  { id: 'reporte', name: 'Reporte diario', desc: 'De tus notas a texto ordenado', doc: true, fields: [
      { k: 'notas', label: 'Pega o dicta tus notas del día', ph: 'Mensajes de WhatsApp, apuntes sueltos…', long: true, req: true },
      { k: 'fecha', label: 'Fecha y turno', ph: 'Hoy, turno día' }],
    build: v => `${BASE}\n\nConvierte estas notas de campo en un reporte diario HSEQ narrado, claro y ordenado. Usa solo lo que dicen las notas; no agregues hechos.\nFecha y turno: ${v.fecha || 'POR CONFIRMAR'}\nNotas:\n${v.notas}\n\nSecciones con título ## (omite las que no tengan información): Actividades del día, Inspecciones y observaciones, Charlas y capacitaciones, Incidentes o casi incidentes, Acciones tomadas, Pendientes para mañana (como casillas - [ ]). Redacción en pasado, breve, con cifras y lugares exactamente como aparecen en las notas.` },
  { id: 'incidente', name: 'Incidente', desc: 'Informe preliminar', doc: true, fields: [
      { k: 'hechos', label: '¿Qué pasó?', ph: 'Cuenta lo que sabes, en orden', long: true, req: true },
      { k: 'donde', label: 'Cuándo y dónde', ph: '31-ago, 10:30, patio de andamios' },
      { k: 'quienes', label: 'Personas y equipos involucrados', ph: 'Cargador frontal CF-11, 2 maniobristas…' },
      { k: 'acc', label: 'Qué se hizo en el momento', ph: 'Se detuvo la descarga, se aisló la zona…' }],
    build: v => `${BASE}\n\nArma un informe PRELIMINAR de incidente para empezar la investigación.\nHechos que conozco: ${v.hechos}\nCuándo y dónde: ${v.donde || 'POR CONFIRMAR'}\nPersonas y equipos: ${v.quienes || 'POR CONFIRMAR'}\nAcciones al momento: ${v.acc || 'POR CONFIRMAR'}\n\nSecciones con título ##: Hechos (tabla Hora | Qué pasó), Consecuencias (personas, equipos, ambiente), Causas inmediatas (actos y condiciones), Causas básicas (factores personales y del trabajo) marcadas como hipótesis hasta verificar, Acciones inmediatas, Acciones correctivas y preventivas (tabla Acción | Responsable por cargo | Fecha), Información que falta para investigar (casillas - [ ] con preguntas concretas, testigos, fotos, registros). No atribuyas culpa a personas: describe condiciones y decisiones. Cierra con una línea que recuerde confirmar a quién y en qué plazo se notifica según el procedimiento interno y la normativa vigente.` }
];

/* foto de campo → redacción de la TOP (la misma forma que usa la plantilla) */
export const TOP_FOTO = `${BASE}\n\nMira la foto como un supervisor HSE con experiencia en campo y redacta la observación para una TOP (Tarjeta de Observación Preventiva).\nPrimero, en una línea: qué actividad se ve y si es acto subestándar, condición subestándar o buena práctica.\nDespués:\nTRES OPCIONES de la observación, de 2 líneas como máximo cada una y con enfoques distintos. No empieces todas con "Se observó". Di dónde, durante qué actividad, el peligro y el riesgo, sin inventar medidas, nombres ni lugares que no se vean.\nACCIONES INMEDIATAS (2 o 3).\nACCIONES CORRECTIVAS (2 o 3, con responsable sugerido por cargo).\nSi la foto no alcanza para saber algo importante, dilo en una línea al final. ${LISO}`;

/* ============================================================
   Aviso de versión nueva (solo APK)
   ============================================================ */
export const newer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) > (y[i] || 0)) return true; if ((x[i] || 0) < (y[i] || 0)) return false; } return false; };
export async function latestRelease(repo = 'juancnr25/colita-libre') {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), 6000);
  try {
    const r = await fetch(`https://api.github.com/repos/${repo}/releases/tags/apk-latest`, { headers: { Accept: 'application/vnd.github+json' }, signal: c.signal });
    if (!r.ok) return null; const j = await r.json();
    const m = /v(\d+\.\d+\.\d+)/.exec((j.name || '') + ' ' + (j.body || '')); const apk = (j.assets || []).find(a => /\.apk$/i.test(a.name));
    return m ? { version: m[1], url: apk ? apk.browser_download_url : j.html_url, page: j.html_url } : null;
  } catch (e) { return null; } finally { clearTimeout(t); }
}
