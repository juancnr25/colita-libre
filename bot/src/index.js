import { ChatDO } from './chat.js';
export { ChatDO };

async function secretoWebhook(token) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (req.method === 'GET') return new Response('Colita bot activo', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
    if (req.method !== 'POST' || url.pathname !== '/telegram') return new Response('no', { status: 404 });
    if (!env.TELEGRAM_BOT_TOKEN || !env.GROQ_API_KEY) return new Response('faltan secretos', { status: 500 });
    // solo Telegram conoce este valor (se deriva del token y se registra al crear el webhook)
    if (req.headers.get('x-telegram-bot-api-secret-token') !== await secretoWebhook(env.TELEGRAM_BOT_TOKEN)) return new Response('no autorizado', { status: 401 });
    let update; try { update = await req.json(); } catch (e) { return new Response('json', { status: 400 }); }
    const chat = update.message && update.message.chat;
    if (chat && chat.type === 'private') {
      const stub = env.CHAT.get(env.CHAT.idFromName(`chat:${chat.id}`));
      // se responde enseguida a Telegram (si tarda, reintenta) y el trabajo sigue en segundo plano
      ctx.waitUntil(stub.fetch('https://chat/update', { method: 'POST', body: JSON.stringify(update) }));
    }
    return new Response('ok');
  }
};
