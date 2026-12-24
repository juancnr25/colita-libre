import { ChatDO } from './chat.js';
import { secretoWebhook, firmar } from './llaves.js';
export { ChatDO };

/* la app se conecta desde otra dirección (GitHub Pages o la APK). No hay cookies: entra solo quien tiene el código de vínculo */
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'authorization, content-type', 'access-control-max-age': '86400' };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', ...CORS } });
const RUTAS = ['/sync', '/biblio/put', '/biblio/get'];

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS' && RUTAS.includes(url.pathname)) return new Response(null, { status: 204, headers: CORS });
    if (req.method === 'GET') return new Response('Colita bot activo', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
    if (req.method !== 'POST') return new Response('no', { status: 404 });
    if (RUTAS.includes(url.pathname)) return app(req, env, url);
    if (url.pathname !== '/telegram') return new Response('no', { status: 404 });
    if (!env.TELEGRAM_BOT_TOKEN || !env.GROQ_API_KEY) return new Response('faltan secretos', { status: 500 });
    // solo Telegram conoce este valor (se deriva del token y se registra al crear el webhook)
    if (req.headers.get('x-telegram-bot-api-secret-token') !== await secretoWebhook(env.TELEGRAM_BOT_TOKEN)) return new Response('no autorizado', { status: 401 });
    let u; try { u = await req.json(); } catch (e) { return new Response('json', { status: 400 }); }
    const m = u.message || (u.callback_query && u.callback_query.message); const chat = m && m.chat;
    const id = chat ? (chat.type === 'private' ? chat.id : null) : u.poll_answer && u.poll_answer.user ? u.poll_answer.user.id : null;
    if (id != null && (u.message || u.callback_query || u.poll_answer)) {
      const stub = env.CHAT.get(env.CHAT.idFromName(`chat:${id}`));
      // se responde enseguida a Telegram (si tarda, reintenta) y el trabajo sigue en segundo plano
      ctx.waitUntil(stub.fetch('https://chat/update', { method: 'POST', headers: { 'x-base': url.origin }, body: JSON.stringify(u) }));
    }
    return new Response('ok');
  }
};

/* pedidos de la app: el código trae el chat y una llave firmada, así un desconocido no llega ni a tocar tus datos */
async function app(req, env, url) {
  const m = /^Bearer (-?\d{1,20}):([a-f0-9]{32})\.([a-f0-9]{32})$/.exec(req.headers.get('authorization') || '');
  if (!m || !env.TELEGRAM_BOT_TOKEN || await firmar(env.TELEGRAM_BOT_TOKEN, m[1] + ':' + m[2]) !== m[3]) return json({ error: 'vinculo' }, 401);
  if (+(req.headers.get('content-length') || 0) > 4e6) return json({ error: 'muy grande' }, 413);
  const r = await env.CHAT.get(env.CHAT.idFromName(`chat:${m[1]}`)).fetch('https://chat' + url.pathname, { method: 'POST', headers: { 'x-llave': m[2] }, body: await req.text() });
  return new Response(r.body, { status: r.status, headers: { 'content-type': 'application/json', ...CORS } });
}
