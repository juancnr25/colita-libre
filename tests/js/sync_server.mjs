/* Servidor de prueba del vínculo: usa las mismas funciones de www/sync.js que el bot real. Uso: node sync_server.mjs PUERTO */
import http from 'node:http'; import { regVacio, recibir, desde, hacerCodigo } from '../../www/sync.js';
const port = +process.argv[2] || 8790, reg = regVacio(), docs = {}, partes = {}; let vale = true, n = 0;
http.createServer((q, r) => { const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'content-type': 'application/json' }; if (q.method === 'OPTIONS') { r.writeHead(204, H); return r.end(); }
  let b = ''; q.on('data', c => b += c); q.on('end', () => { const J = (o, s = 200) => { r.writeHead(s, H); r.end(JSON.stringify(o)); }; const u = q.url; const j = b ? JSON.parse(b) : {};
    if (u === '/t/codigo') return J({ c: hacerCodigo({ u: `http://localhost:${port}`, c: 888, t: 'a'.repeat(32) + '.' + 'b'.repeat(32) }) }); if (u === '/t/reg') return J({ reg, docs, n }); if (u === '/t/poner') { recibir(reg, j); return J({}); } if (u === '/t/anular') { vale = false; return J({}); }
    if (!vale || !/^Bearer 888:/.test(q.headers.authorization || '')) return J({ error: 'vinculo' }, 401);
    if (u === '/sync') { n++; recibir(reg, j.ch); return J({ seq: reg.seq, ch: desde(reg, j.seq), docs }); }
    if (u === '/biblio/put') { partes[j.id + j.i] = j.data; if (j.i === j.n - 1) { docs[j.id] = j.hash; partes[j.id] = j.n; } return J({ ok: 1 }); }
    if (u === '/biblio/get') return J({ n: partes[j.id], hash: docs[j.id], data: partes[j.id + j.i] }); J({}, 404); }); }).listen(port);
