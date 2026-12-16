/* Cliente mínimo de la API de Telegram */
export function tgClient(env) {
  const root = env.TG_API || 'https://api.telegram.org';
  const api = `${root}/bot${env.TELEGRAM_BOT_TOKEN}`;
  const files = `${root}/file/bot${env.TELEGRAM_BOT_TOKEN}`;

  async function call(method, body) {
    const r = await fetch(`${api}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!j.ok) throw new Error(`Telegram ${method}: ${j.description || r.status}`);
    return j.result;
  }

  /* Telegram acepta 4096 caracteres por mensaje: se corta en párrafos */
  function chunks(text, max = 3800) {
    const out = []; let rest = String(text || '').trim();
    while (rest.length > max) {
      let cut = rest.lastIndexOf('\n\n', max); if (cut < max * 0.5) cut = rest.lastIndexOf('\n', max);
      if (cut < max * 0.5) cut = rest.lastIndexOf(' ', max); if (cut < max * 0.5) cut = max;
      out.push(rest.slice(0, cut).trim()); rest = rest.slice(cut).trim();
    }
    if (rest) out.push(rest);
    return out.length ? out : ['…'];
  }

  return {
    chunks,
    async sendMessage(chat_id, text) { for (const part of chunks(text)) await call('sendMessage', { chat_id, text: part, disable_web_page_preview: true }); },
    typing: chat_id => call('sendChatAction', { chat_id, action: 'typing' }).catch(() => {}),
    uploading: chat_id => call('sendChatAction', { chat_id, action: 'upload_document' }).catch(() => {}),
    async sendDocument(chat_id, bytes, filename, caption) {
      const fd = new FormData();
      fd.append('chat_id', String(chat_id));
      if (caption) fd.append('caption', caption);
      fd.append('document', new Blob([bytes], { type: 'application/pdf' }), filename);
      const r = await fetch(`${api}/sendDocument`, { method: 'POST', body: fd });
      const j = await r.json().catch(() => ({}));
      if (!j.ok) throw new Error(`Telegram sendDocument: ${j.description || r.status}`);
      return j.result;
    },
    /* descarga un archivo que el usuario mandó (foto, nota de voz…). Telegram permite hasta 20 MB */
    async getFile(file_id) {
      const info = await call('getFile', { file_id });
      const r = await fetch(`${files}/${info.file_path}`);
      if (!r.ok) throw new Error(`Telegram descarga: ${r.status}`);
      return { bytes: new Uint8Array(await r.arrayBuffer()), path: info.file_path };
    }
  };
}
