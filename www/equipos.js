/* Colita · Mis equipos (v3.1): crear el código, unirse con el QR y ver qué está emparejado. El motor está en nube.js */
const URLB = 'https://juancnr25.github.io/colita-libre/', DIB = { android: 'smartphone', iphone: 'smartphone', ipad: 'tablet', tablet: 'tablet', pc: 'laptop' };

export function make(ctx) {
  const { $, $$, esc, ic, buzz, toast, hoja, copiar } = ctx; let N = null, qrT = 0, avisa = null; const leerClave = t => N ? N.leerClave(t) : '';
  const cerrarX = () => { const h = $('#hojaX'); if (h.classList.contains('open')) ctx.cerrarHoja(h); };
  const hace = t => { const m = Math.round((Date.now() - t) / 6e4); return !t ? 'sin datos aún' : m < 12 ? 'activo hace un momento' : m < 60 ? `activo hace ${m} minutos` : m < 1440 ? `activo hace ${Math.round(m / 60)} h` : `activo ${ctx.whenTxt(t)}`; };
  const linea = i => i.est ? i.est + (i.avance ? ' ' + i.avance : '') : i.last ? `Al día. Última vez: ${ctx.whenTxt(i.last)}` : 'Preparando…';
  const mb = b => b < 1e5 ? 'menos de 0,1 MB' : (b / 1e6).toFixed(1).replace('.', ',') + ' MB';

  async function pintar() {
    N = await ctx.nube(); await N.listo; const c = $('#eqBox'), i = N.info(); if (!c) return;
    if (!i.on) {
      c.innerHTML = `<div class="hint" style="margin-top:0">Tus conversaciones, documentos, tarjetas, reuniones, recordatorios y memoria quedan iguales en tu celular, tu iPad y tu laptop. Lo que cambias o borras en uno cambia en los demás.</div>
        <label for="eqNom">Nombre de este equipo</label><input type="text" id="eqNom" maxlength="30" autocomplete="off">
        <div class="btns"><button class="btn pri" id="eqCrear">${ic('qr-code', 'ch')}Crear mi código</button><button class="btn" id="eqUnir">Ya tengo un código</button></div>
        <div class="hint">Empieza por el equipo donde tienes más historial y crea ahí el código. En los demás toca «Ya tengo un código».</div>
        <h3>Quién puede leerlo</h3><div class="hint" style="margin-top:0">Solo tú. Cada equipo cifra todo antes de subirlo y la llave sale de tu código, que la nube no conoce. Los audios de las reuniones y tu firma se quedan en el equipo donde los hiciste.</div>`;
      $('#eqNom').value = ctx.nombreEquipo();
      $('#eqCrear').onclick = async e => { buzz(); const b = e.currentTarget; if (!ctx.Net.up) { toast('Necesito internet para crear el código'); return; } b.disabled = true; try { await N.crear({ nombre: $('#eqNom').value.trim() }); await pintar(); codigo(); } catch (x) { b.disabled = false; toast('No pude crear el código: ' + x.message, 5000); } };
      $('#eqUnir').onclick = () => { buzz(); unirse('', $('#eqNom').value.trim()); }; return;
    }
    c.innerHTML = `<div class="eqEst${i.fuera ? ' mal' : ''}" id="eqEst" aria-live="polite">${esc(linea(i))}</div>
      <div class="btns">${i.fuera ? '<button class="btn pri" id="eqNuevoC">Poner el código nuevo</button>' : `<button class="btn pri" id="eqMas">${ic('qr-code', 'ch')}Emparejar otro equipo</button><button class="btn" id="eqYa">${ic('refresh-cw', 'ch')}Sincronizar ahora</button>`}</div>
      <h3>Tus equipos</h3>${i.equipos.map(e => `<div class="remRow eqF">${ic(DIB[e.p] || 'smartphone')}<div class="t"><b>${esc(e.n || 'Equipo')}</b><small>${e.yo ? 'Este equipo' : hace(e.t)}${e.v ? `, Colita ${esc(e.v)}` : ''}</small></div>${e.yo ? '<div class="a"><button id="eqRen">Cambiar nombre</button></div>' : ''}</div>`).join('')}
      <h3>Qué se comparte</h3><div class="hint" style="margin-top:0" id="eqCta">${cuenta(i)}</div>
      <div class="sw"><span>Mis PDF<small>Los 25 más recientes, de hasta 3 MB cada uno</small></span><input type="checkbox" id="eqPdf"${i.pdf ? ' checked' : ''}></div>
      <div class="sw"><span>Mis API keys<small>Para no pegarlas otra vez en cada equipo</small></span><input type="checkbox" id="eqKeys"${i.keys ? ' checked' : ''}></div>
      <h3>Si pierdes un equipo</h3><div class="hint" style="margin-top:0">Crea un código nuevo: el anterior deja de servir y ese equipo ya no recibe nada más. Lo que tenía guardado se queda en él.</div>
      <div class="btns"><button class="btn" id="eqCamb">Crear un código nuevo</button></div>
      <h3>Dejar de compartir</h3><div class="btns" style="margin-top:0"><button class="btn" id="eqSol">Quitar este equipo</button><button class="btn danger" id="eqBor">Borrar la copia de la nube</button></div>`;
    const on = (q, f) => { const b = $(q); if (b) b.onclick = e => { buzz(); f(e.currentTarget); }; };
    on('#eqMas', codigo); on('#eqNuevoC', () => unirse('', i.nombre)); on('#eqYa', async b => { b.disabled = true; if (await N.sync(true)) toast('Todo al día', 1800); b.disabled = false; pintar(); });
    on('#eqRen', async () => { const t = prompt('Nombre de este equipo', i.nombre); if (t && t.trim()) { await N.renombrar(t); pintar(); } });
    $('#eqPdf').onchange = async e => { await N.opcion('pdf', e.target.checked); toast(e.target.checked ? 'Tus PDF empiezan a subir cifrados' : 'Los PDF salen de la nube. Los que ya bajaron se quedan en cada equipo.', 3500); };
    $('#eqKeys').onchange = async e => { if (e.target.checked && !confirm('Tus API keys viajan cifradas, igual que el resto. Quien tenga tu código también podría usarlas. ¿Las comparto entre tus equipos?')) { e.target.checked = false; return; } await N.opcion('keys', e.target.checked); };
    on('#eqCamb', async b => { if (!confirm('El código actual deja de servir y tendrás que emparejar otra vez tus demás equipos con el nuevo. ¿Lo cambio?')) return; b.disabled = true; try { await N.cambiar(); await pintar(); codigo(); } catch (x) { b.disabled = false; toast('No pude cambiar el código: ' + x.message, 5000); } });
    on('#eqSol', async () => { if (!confirm('Este equipo deja de sincronizar. Lo que ya tiene se queda aquí y los demás siguen igual. ¿Lo quito?')) return; await N.soltar(false); pintar(); toast('Este equipo ya no sincroniza'); });
    on('#eqBor', async b => { if (!confirm('Se borra la copia cifrada de la nube y se separan todos tus equipos. Cada uno conserva lo que tiene. ¿La borro?')) return; b.disabled = true; try { await N.soltar(true); pintar(); toast('Borré la copia de la nube'); } catch (x) { b.disabled = false; toast('No pude borrarla: ' + x.message, 5000); } });
  }
  const cosas = i => i.cuenta.map(([n, c]) => `${c} ${c === 1 ? { conversaciones: 'conversación', documentos: 'documento', tarjetas: 'mazo de tarjetas', reuniones: 'reunión', normas: 'norma', PDF: 'PDF' }[n] : n === 'tarjetas' ? 'mazos de tarjetas' : n}`).join(', ');
  const cuenta = i => (i.cuenta.length ? cosas(i) + ', además de tu memoria, recordatorios y ajustes de Colita.' : 'Tu memoria, recordatorios y todo lo que vayas creando.') + ` Ocupa ${mb(i.bytes)} de 120.` + (i.lleno ? ' <b>El espacio está casi lleno: apaga Mis PDF o borra lo que no uses.</b>' : '');

  /* se llama cada vez que cambia el estado: toca solo lo que cambió para no cerrar un campo que estés usando */
  function estado() {
    if (!N) return; const i = N.info(), e = $('#eqEst'); if (avisa) avisa(i); if (!$('#setSheet').classList.contains('open') || !$('#setPan [data-s="equipos"]').classList.contains('on')) return;
    if (!!e !== i.on || (e && e.classList.contains('mal') !== !!i.fuera) || (i.on && $$('#eqBox .eqF').length !== i.equipos.length) || (i.on && ($('#eqPdf').checked !== i.pdf || $('#eqKeys').checked !== i.keys))) return pintar();
    if (e) { e.textContent = linea(i); $('#eqCta').innerHTML = cuenta(i); }
  }

  /* ---- mostrar el código ---- */
  async function codigo() {
    N = await ctx.nube(); if (!window.qrcode) await ctx.loadJS('./vendor/qrcode.min.js'); const c = N.codigo, q = window.qrcode(0, 'M'); q.addData(URLB + '#emparejar=' + c); q.make();
    const n = q.getModuleCount(); let d = ''; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    const antes = new Set(N.info().equipos.map(e => e.id));
    hoja('Emparejar otro equipo', `<ol class="pasos"><li>Abre Colita en el otro equipo.</li><li>Entra a <b>Ajustes, Mis equipos</b> y toca <b>Ya tengo un código</b>. Si recién la instalas, está en la pantalla de bienvenida.</li><li>Escanea este cuadro o escribe el código.</li></ol>
      <div class="qr"><svg viewBox="-3 -3 ${n + 6} ${n + 6}" shape-rendering="crispEdges" role="img" aria-label="Código QR para emparejar"><rect x="-3" y="-3" width="${n + 6}" height="${n + 6}" fill="#fff"/><path d="${d}" fill="#000"/></svg></div>
      <div class="codigo" id="qrC">${esc(c)}</div><div class="btns"><button class="btn" id="qrCo">${ic('copy', 'ch')}Copiar el código</button></div>
      <div class="hint">Este código abre todo tu historial. Úsalo solo en equipos tuyos y no lo mandes a otras personas.</div>`, () => { clearInterval(qrT); });
    $('#qrCo').onclick = () => { buzz(); copiar(c); };
    clearInterval(qrT); qrT = setInterval(async () => { if (document.hidden) return; await N.sync(false, true); const e = N.info().equipos.find(x => !antes.has(x.id)); if (e && $('#qrC')) { cerrarX(); buzz(40); toast(`${e.n || 'Tu otro equipo'} ya está emparejado`, 3500); ctx.emote('salto'); } }, 4000);
  }

  /* ---- unirse ---- */
  const error = t => { const e = $('#unE'); if (e) { e.textContent = t; e.classList.toggle('mal', !!t); } };
  async function conectar(cod, nombre, b) {
    N = await ctx.nube(); if (!ctx.Net.up) { error('Necesito internet para emparejar'); return; } b.disabled = true; error(''); avisa = i => { const e = $('#unE'); if (e && !e.classList.contains('mal')) e.textContent = i.est ? linea(i) : 'Conectando…'; };
    try { const e = $('#unE'); if (e) e.textContent = 'Conectando…'; await N.unir(cod, { nombre: nombre || ctx.nombreEquipo() }); avisa = null; await hecho(); } catch (x) { avisa = null; error(x.message || String(x)); b.disabled = false; }
  }
  async function hecho() {
    const i = N.info(), w = $('#welSheet'), nueva = w.classList.contains('open') || esperaBienvenida; esperaBienvenida = false; $('#hojaX')._al = null; await ctx.trasUnir(nueva); if ($('#eqBox')) pintar(); const sin = !['groq', 'gemini', 'mistral', 'openai', 'anthropic'].some(ctx.providerReady);
    hoja('Listo, ya comparten historial', `<div class="hint" style="margin-top:0">${esc(i.cuenta.length ? 'Aquí ya tienes ' + cosas(i) + '.' : 'Lo que hagas en un equipo aparece en los demás en menos de medio minuto.')}</div>${sin ? '<div class="hint">En este equipo falta tu API key para que Colita pueda responder. También puedes compartirla desde el otro equipo en Mis equipos.</div>' : ''}<div class="btns">${sin ? '<button class="btn pri" id="hcK">Poner mi API key</button>' : ''}<button class="btn${sin ? '' : ' pri'}" id="hcO">Ver mis conversaciones</button></div>`);
    if (sin) $('#hcK').onclick = () => { buzz(); cerrarX(); ctx.hacer('aj:ia'); }; $('#hcO').onclick = () => { buzz(); cerrarX(); ctx.cerrarHoja($('#setSheet')); ctx.abrirPanel(); };
  }
  let esperaBienvenida = false;
  async function unirse(cod = '', nombre = '') {
    N = await ctx.nube(); await N.listo; const w = $('#welSheet'); if (w.classList.contains('open')) { w.classList.remove('open'); esperaBienvenida = true; }
    hoja('Ya tengo un código', `<ol class="pasos"><li>En el otro equipo abre <b>Ajustes, Mis equipos</b> y toca <b>Emparejar otro equipo</b>.</li><li>Escanea el cuadro que aparece o escribe el código.</li></ol><div class="btns"><button class="btn pri" id="unCam">${ic('qr-code', 'ch')}Escanear el código</button></div>
      <label for="unC">O escríbelo aquí</label><input type="text" id="unC" class="codigoIn" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" maxlength="120">
      <label for="unN">Nombre de este equipo</label><input type="text" id="unN" maxlength="30" autocomplete="off">
      <div class="eqEst" id="unE" aria-live="polite"></div><div class="btns"><button class="btn" id="unGo">Emparejar</button></div>
      <div class="hint">Lo que ya tienes en este equipo no se borra: se junta con lo de los demás.</div>`, () => { if (esperaBienvenida) { esperaBienvenida = false; w.classList.add('open'); } });
    $('#unC').value = cod; $('#unN').value = nombre || ctx.nombreEquipo(); const go = $('#unGo'), marca = () => { const ok = !!leerClave($('#unC').value); go.classList.toggle('pri', ok); $('#unCam').classList.toggle('pri', !ok); }; marca();
    $('#unC').oninput = () => { error(''); marca(); }; go.onclick = () => { buzz(); conectar($('#unC').value, $('#unN').value.trim(), go); };
    $('#unCam').onclick = () => { buzz(); escanear(t => { $('#unC').value = t; marca(); conectar(t, $('#unN').value.trim(), go); }); };
  }
  async function escanear(fn) { const C = ctx.Cam; const p = C.open('codigo'); C.solo(r => { const k = leerClave(r.text); if (!k) { C.msg('Ese código no es de Colita. Busca el de Mis equipos.'); return false; } fn(k.match(/.{4}/g).join('-')); return true; }, 'Apunta al código de tu otro equipo'); await p; }

  /* alguien abrió el enlace del QR con la cámara del teléfono: se pregunta antes de juntar nada */
  async function enlace(cod) {
    N = await ctx.nube(); await N.listo; const k = leerClave(cod); if (!k) { toast('Ese código de emparejamiento no está completo', 3500); return; } if (N.on && leerClave(N.codigo) === k) { toast('Este equipo ya usa ese código'); return; }
    const w = $('#welSheet'); if (w.classList.contains('open')) { w.classList.remove('open'); esperaBienvenida = true; } const b = k.match(/.{4}/g).join('-'), nav = !ctx.isNative && !ctx.instalada();
    hoja('¿Emparejar este equipo?', `<div class="hint" style="margin-top:0">Acepta solo si tú creaste este código. Quien lo creó podrá leer todo tu historial de Colita.${N.on ? ' Este equipo dejará el código que usa ahora.' : ''}</div>${nav ? '<div class="hint">Ahora estás en el navegador. Si tienes Colita instalada, copia el código, ábrela desde su ícono y pégalo en Ajustes, Mis equipos.</div>' : ''}<div class="codigo">${b}</div><label for="unN">Nombre de este equipo</label><input type="text" id="unN" maxlength="30" autocomplete="off"><div class="eqEst" id="unE" aria-live="polite"></div>
      <div class="btns"><button class="btn pri" id="enS">Es mío, emparejar</button>${nav ? `<button class="btn" id="enC">${ic('copy', 'ch')}Copiar el código</button>` : ''}<button class="btn" id="enN">Cancelar</button></div>`, () => { if (esperaBienvenida) { esperaBienvenida = false; w.classList.add('open'); } });
    $('#unN').value = ctx.nombreEquipo(); $('#enS').onclick = e => { buzz(); conectar(b, $('#unN').value.trim(), e.currentTarget); }; $('#enN').onclick = () => { buzz(); cerrarX(); }; if (nav) $('#enC').onclick = () => { buzz(); copiar(b); };
  }
  return { pintar, estado, codigo, unirse, enlace };
}
