/* De campo a documento: con tus notas (texto o voz) y tus fotos arma una TOP, un AST o el reporte diario.
   La IA devuelve datos ordenados (JSON) y el Word lo arma este código, así el formato sale igual cada vez. */

const BASE = `Contexto: Logística Selva S.A.C., contratista de Pluspetrol en Lote 88 (Malvinas, Perú): izajes con grúas de 35, 80 y 120 t, muelles fluviales, logística terrestre, a veces trabajo en altura sobre 1,80 m. Marco: Ley 29783 y D.S. 005-2012-TR.
Escribes como un supervisor HSE peruano con años de campo: técnico, directo, breve y natural. Oraciones de 25 palabras como máximo, de largo variado. Usa las siglas sin desarrollarlas (EPP, ATS, IPERC, PETAR, TOP). Prohibido: "cabe destacar", "es importante mencionar", "asimismo", "finalmente", "se exhorta", "se recomienda tomar conciencia".
Usa SOLO los hechos de las notas. No inventes medidas, nombres, códigos, horas ni cantidades. Lo que falte y haga falta va en "faltan", y en su campo escribe POR CONFIRMAR. No cites artículos de ley.
Responde solo con un objeto JSON válido, sin nada más.`;

const arr = v => (Array.isArray(v) ? v : v ? [v] : []).map(x => typeof x === 'string' ? x.trim() : x).filter(Boolean);
const s = v => (v == null ? '' : String(v)).trim();
const may = t => t ? t[0].toUpperCase() + t.slice(1) : t;
const pc = v => may(s(v)) || 'POR CONFIRMAR';

export const TIPOS = {
  top: {
    nombre: 'TOP', titulo: 'TARJETA DE OBSERVACIÓN PREVENTIVA (TOP)', archivo: 'TOP',
    guia: 'Mándame la foto y cuéntame, por voz o texto, qué viste, dónde y qué se hizo en el momento.',
    max: 1300, fotos: true,
    prompt: `${BASE}

Tarea: redactar una TOP (Tarjeta de Observación Preventiva).
{"tipo":"acto subestándar | condición subestándar | buena práctica","lugar":"","actividad":"","opciones":["","",""],"inmediatas":[""],"correctivas":[{"responsable":"cargo","accion":"verbo en futuro + qué hará","plazo":""}],"regla_vida":"","foto":"","faltan":[""]}
- opciones: TRES versiones de la observación, cada una de 2 a 3 oraciones, con enfoques y arranques distintos (no empieces todas con "Se observó"). Cada una dice qué se vio, dónde, durante qué actividad, qué peligro hay y qué puede pasar.
- inmediatas: 1 a 3, lo que las notas dicen que se hizo; si no dicen nada, lo que corresponde hacer en el momento, en infinitivo.
- correctivas: 2 o 3 que eviten que se repita, con responsable por cargo. plazo: el que digan las notas o POR DEFINIR.
- regla_vida: solo si aplica con claridad; si no, vacío.
- foto: si recibes fotos, di en una frase qué se ve que respalda la observación; si la foto contradice las notas, dilo aquí y dale prioridad a lo visible. Sin fotos, vacío.`,
    ok: j => arr(j.opciones).length >= 1,
    texto: j => [`TOP · ${pc(j.tipo)}`, `Lugar: ${pc(j.lugar)}${s(j.actividad) ? `\nActividad: ${s(j.actividad)}` : ''}`,
      ...arr(j.opciones).slice(0, 3).map((o, i) => `OPCIÓN ${i + 1}\n${o}`),
      'ACCIONES INMEDIATAS\n' + arr(j.inmediatas).map(x => '- ' + x).join('\n'),
      'ACCIONES CORRECTIVAS\n' + arr(j.correctivas).map(c => typeof c === 'string' ? '- ' + c : `- ${s(c.responsable)}: ${s(c.accion)} (plazo: ${s(c.plazo) || 'POR DEFINIR'})`).join('\n'),
      s(j.regla_vida) ? 'REGLA DE VIDA\n' + s(j.regla_vida) : '', s(j.foto) ? 'EN LA FOTO\n' + s(j.foto) : ''].filter(Boolean).join('\n\n'),
    bloques: j => [
      { tabla: [['Tipo', pc(j.tipo)], ['Lugar', pc(j.lugar)], ['Actividad', pc(j.actividad)], ...(s(j.regla_vida) ? [['Regla de vida', s(j.regla_vida)]] : [])] },
      { h: 'Observación (elige una)' }, ...arr(j.opciones).slice(0, 3).map((o, i) => ({ sub: `Opción ${i + 1}`, p: o })),
      { h: 'Acciones inmediatas' }, { lista: arr(j.inmediatas) },
      { h: 'Acciones correctivas' }, { cols: ['Responsable', 'Acción', 'Plazo'], anchos: [26, 54, 20], filas: arr(j.correctivas).map(c => typeof c === 'string' ? ['POR DEFINIR', c, 'POR DEFINIR'] : [may(s(c.responsable)) || 'POR DEFINIR', may(s(c.accion)), may(s(c.plazo)) || 'POR DEFINIR']) }]
  },
  ast: {
    nombre: 'AST', titulo: 'ANÁLISIS DE SEGURIDAD EN EL TRABAJO (AST)', archivo: 'AST', horizontal: true, firmas: ['Elaborado por', 'Supervisor del trabajo', 'HSEQ'],
    guia: 'Cuéntame, por voz o texto, qué trabajo es, dónde, con qué equipos y quiénes participan. Si tienes fotos del área, mándalas.',
    max: 3000,
    prompt: `${BASE}

Tarea: elaborar un AST listo para revisar en campo. Los pasos, peligros y controles los propones tú como experto; los datos del trabajo salen de las notas.
{"trabajo":"","lugar":"","equipos":[""],"personal":[""],"pasos":[{"paso":"","peligros":[""],"riesgos":[""],"controles":[""],"responsable":"cargo"}],"iniciar":[""],"parar":[""],"permisos":[""],"epp":[""],"emergencia":"","verificar":["","",""],"faltan":[""]}
- pasos: 5 a 8, en el orden real de la tarea, desde la preparación hasta el orden y limpieza. Distingue peligro (la fuente) de riesgo (lo que puede pasar).
- controles: 2 a 4 por paso, concretos y verificables, del más fuerte al más débil (eliminar, sustituir, ingeniería, administrativos, EPP). Nada de "tener cuidado".
- iniciar y parar: 3 a 5 condiciones cada una; en parar incluye la Política de Suspensión de Tareas.
- permisos: solo los que correspondan a esta tarea.
- emergencia: qué hacer y a quién avisar, en 2 oraciones; si las notas no dan el contacto, POR CONFIRMAR.
- verificar: 3 puntos que el supervisor revisa en campo antes de firmar.`,
    ok: j => arr(j.pasos).length >= 3,
    texto: j => [`AST · ${pc(j.trabajo)}`, `Lugar: ${pc(j.lugar)}\nPasos: ${arr(j.pasos).length}\nPermisos: ${arr(j.permisos).join(', ') || 'POR CONFIRMAR'}`, 'ANTES DE FIRMAR VERIFICA\n' + arr(j.verificar).map(x => '- ' + x).join('\n')].join('\n\n'),
    bloques: j => [
      { tabla: [['Trabajo', pc(j.trabajo)], ['Lugar', pc(j.lugar)], ['Equipos y herramientas', arr(j.equipos).join(', ') || 'POR CONFIRMAR'], ['Personal', arr(j.personal).join(', ') || 'POR CONFIRMAR'], ['Permisos y estándares', arr(j.permisos).join(', ') || 'POR CONFIRMAR'], ['EPP', arr(j.epp).join(', ') || 'POR CONFIRMAR']] },
      { h: 'Pasos de la tarea' }, { cols: ['N°', 'Paso', 'Peligros', 'Riesgos', 'Controles', 'Responsable'], anchos: [5, 17, 17, 17, 31, 13], filas: arr(j.pasos).map((p, i) => [String(i + 1), s(p.paso), arr(p.peligros), arr(p.riesgos), arr(p.controles), s(p.responsable) || 'POR CONFIRMAR']) },
      { h: 'Condiciones para iniciar' }, { lista: arr(j.iniciar) }, { h: 'Condiciones para parar el trabajo' }, { lista: arr(j.parar) },
      { h: 'Emergencia' }, { p: pc(j.emergencia) }, { h: 'El supervisor verifica antes de firmar' }, { lista: arr(j.verificar) }]
  },
  reporte: {
    nombre: 'reporte diario', titulo: 'REPORTE DIARIO HSEQ', archivo: 'Reporte diario HSEQ',
    guia: 'Dicta o pega tus notas del día (puedes reenviarme mensajes) y manda las fotos con una leyenda en cada una.',
    max: 2200, cifras: true,
    prompt: `${BASE}

Tarea: convertir las notas en el reporte diario HSEQ, narrado en pasado. Cifras, lugares y nombres exactamente como aparecen en las notas.
{"turno":"","resumen":"","secciones":[{"titulo":"","items":[""]}],"pendientes":[""],"faltan":[""]}
- resumen: 2 oraciones con lo más importante del día.
- secciones, solo las que tengan información y en este orden: Actividades del día; Inspecciones y observaciones; Charlas y capacitaciones; Incidentes o casi incidentes; Acciones tomadas.
- Cada item es una oración completa que dice qué, dónde y con quién o con qué equipo. No juntes actividades distintas.
- pendientes: lo que las notas dejan para mañana.`,
    ok: j => arr(j.secciones).some(x => arr(x.items).length),
    texto: j => ['REPORTE DIARIO HSEQ', s(j.resumen), ...arr(j.secciones).filter(x => arr(x.items).length).map(x => s(x.titulo).toUpperCase() + '\n' + arr(x.items).map(i => '- ' + i).join('\n')), arr(j.pendientes).length ? 'PENDIENTES PARA MAÑANA\n' + arr(j.pendientes).map(i => '- ' + i).join('\n') : ''].filter(Boolean).join('\n\n'),
    bloques: j => [{ tabla: [['Turno', pc(j.turno)], ['Resumen', pc(j.resumen)]] }, ...arr(j.secciones).filter(x => arr(x.items).length).flatMap(x => [{ h: s(x.titulo) }, { lista: arr(x.items) }]), ...(arr(j.pendientes).length ? [{ h: 'Pendientes para mañana' }, { lista: arr(j.pendientes) }] : [])]
  }
};

/* "/top …", "hazme un AST de…", "TOP: …" → { tipo, resto } */
const T = '(top|ast|ats|reporte(?:\\s+(?:diario|del\\s+d[ií]a))?(?:\\s+hseq)?)';
const RX_CMD = new RegExp(`^\\/(top|ast|ats|reporte)(?:@\\w+)?\\b\\s*([\\s\\S]*)$`, 'i');
const RX_NAT = new RegExp(`^(?:colita[,\\s]+)?(?:por\\s+favor\\s+)?(?:haz(?:me)?|[aá]rma(?:me)?|red[aá]cta(?:me)?|genera(?:me)?|crea(?:me)?|prep[aá]ra(?:me)?|elabora(?:me)?|necesito|quiero|dame|ay[uú]dame\\s+con)\\s+(?:un[ao]?|el|la|mi)?\\s*${T}(?![A-Za-zÁ-ú])[\\s,.:;-]*([\\s\\S]*)$`, 'i');
const RX_PRE = new RegExp(`^${T}\\s*[:,]\\s*([\\s\\S]+)$`, 'i');
export function pedidoDoc(t) {
  const x = String(t || '').trim(); const m = RX_CMD.exec(x) || RX_NAT.exec(x) || RX_PRE.exec(x); if (!m) return null;
  if (/^\s*(?:es|son|significa)\b/i.test(m[2]) || (/[?¿]/.test(x) && !x.startsWith('/'))) return null;
  const k = m[1].toLowerCase(); const tipo = k.startsWith('rep') ? 'reporte' : k === 'ats' ? 'ast' : k;
  return { tipo, resto: m[2].replace(/^(?:de\s+esto|con\s+esto|de|del|sobre|para|con\s+lo\s+siguiente|por\s+favor)\b[\s,:.-]*/i, '').trim() };
}

/* cifras del resultado que no salen de tus notas */
export function cifrasSinRespaldo(texto, notas) {
  const nums = t => (String(t).match(/\d+(?:[.,:]\d+)*/g) || []).map(x => x.replace(/,/g, '.')); const hay = new Set(nums(notas)); const sueltas = new Set([...hay].flatMap(x => x.split(/[.:]/)));
  return [...new Set(nums(texto))].filter(x => !hay.has(x) && !sueltas.has(x));
}
export const faltan = j => arr(j && j.faltan).map(s).filter(x => x && !/^(ningun|nada|no falta)/i.test(x)).slice(0, 6);
