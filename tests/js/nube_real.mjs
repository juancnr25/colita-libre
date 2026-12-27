/* Prueba corta contra la nube de verdad: crea un espacio de prueba, sube, baja, choca y lo borra. No toca datos de nadie.
   Necesita internet: node tests/js/nube_real.mjs */
import { readFileSync } from 'node:fs';
import * as N from '../../www/nube.js';
const app = readFileSync(new URL('../../www/app.js', import.meta.url), 'utf8'), [, url, key] = /NUBE_URL = '([^']+)', NUBE_KEY = '([^']+)'/.exec(app);
let ok = 0, n = 0; const T = (t, c, x = '') => { n++; if (c) ok++; console.log((c ? '✓ ' : '✗ ') + t, c ? '' : JSON.stringify(x)); };
const rpc = async (f, b) => { const r = await fetch(url + '/rest/v1/rpc/' + f, { method: 'POST', headers: { 'content-type': 'application/json', apikey: key, origin: 'https://juancnr25.github.io' }, body: JSON.stringify(b) }); return r.ok ? r.json() : { http: r.status, t: (await r.text()).slice(0, 200) }; };
const L = await N.llaves(N.nuevoCodigo()), p_space = L.espacio;
try {
  for (const origin of ['https://juancnr25.github.io', 'https://localhost']) { const r = await fetch(url + '/rest/v1/rpc/colita_pull', { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'apikey,content-type' } }), h = r.headers.get('access-control-allow-origin'); T('acepta pedidos desde ' + origin, r.ok && (h === '*' || h === origin) && /apikey/i.test(r.headers.get('access-control-allow-headers') || ''), [r.status, h, r.headers.get('access-control-allow-headers')]); }
  let r = await rpc('colita_open', { p_space, p_create: false }); T('un código sin crear no existe', r.err === 'no-existe', r); r = await rpc('colita_open', { p_space, p_create: true }); T('crea el espacio', r.ok && r.nuevo, r);
  const k = 'chat:prueba', id = await N.idDe(L, k), v = { id: 'prueba', messages: [{ role: 'user', content: 'ñandú 🐱' }] }, data = await N.cerrar(L, id, { k, v });
  r = await rpc('colita_put', { p_space, p_rows: [{ id, base: 0, data, del: false }] }); T('sube un bloque cifrado', r.ok && r.res[0].ok && r.ver === 1, r); r = await rpc('colita_pull', { p_space, p_since: 0 }); T('lo baja y lo descifra', r.ok && JSON.stringify((await N.abrir(L, id, r.rows[0].data)).o.v) === JSON.stringify(v), r);
  r = await rpc('colita_put', { p_space, p_rows: [{ id, base: 0, data, del: false }] }); T('no deja pisar un cambio ajeno', r.res && r.res[0].err === 'conflicto', r);
  const bin = new Uint8Array(3e6); for (let i = 0; i < bin.length; i += 65536) crypto.getRandomValues(bin.subarray(i, i + 65536)); const id2 = await N.idDe(L, 'pdf:prueba'), t = Date.now(); r = await rpc('colita_put', { p_space, p_rows: [{ id: id2, base: 0, data: await N.cerrar(L, id2, { k: 'pdf:prueba', v: {} }, bin), del: false }] }); T('aguanta un PDF de 3 MB', r.ok && r.res[0].ok, r); r = await rpc('colita_pull', { p_space, p_since: 1 }); T('y lo devuelve entero', r.ok && (await N.abrir(L, id2, r.rows[0].data)).bin.length === 3e6, r.http || r.err); console.log('  ida y vuelta: ' + (Date.now() - t) + ' ms');
  const d = await fetch(url + '/rest/v1/colita_sync?select=id', { headers: { apikey: key } }); T('nadie puede leer la tabla directamente', !d.ok, d.status);
} finally { const r = await rpc('colita_wipe', { p_space }); T('borra el espacio de prueba', r.ok, r); }
console.log(`nube real: ${ok}/${n}`); process.exit(ok === n ? 0 : 1);
