const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const enc = s => new TextEncoder().encode(s);
export async function secretoWebhook(token) { return hex(await crypto.subtle.digest('SHA-256', enc(token))).slice(0, 32); }
export async function firmar(token, texto) {
  const k = await crypto.subtle.importKey('raw', enc('colita-vinculo:' + token), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc(texto))).slice(0, 32);
}
export const azar = () => hex(crypto.getRandomValues(new Uint8Array(16)));
