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
    /* botones: [[ { t: texto, d: dato } ]] van bajo el último trozo. codigo: parte del texto que se copia con un toque */
    async sendMessage(chat_id, text, { botones, codigo } = {}) {
      const parts = chunks(text); let r;
      for (const [i, part] of parts.entries()) {
        const b = { chat_id, text: part, link_preview_options: { is_disabled: true } };
        if (botones && botones.length && i === parts.length - 1) b.reply_markup = { inline_keyboard: botones.map(f => f.map(x => ({ text: x.t, callback_data: x.d }))) };
        if (codigo) { const at = part.indexOf(codigo); if (at >= 0) b.entities = [{ type: 'code', offset: at, length: codigo.length }]; }
        r = await call('sendMessage', b);
      }
      return r;
    },
    typing: chat_id => call('sendChatAction', { chat_id, action: 'typing' }).catch(() => {}),
    uploading: chat_id => call('sendChatAction', { chat_id, action: 'upload_document' }).catch(() => {}),
    answer: (id, text) => call('answerCallbackQuery', { callback_query_id: id, ...(text ? { text: text.slice(0, 190) } : {}) }).catch(() => {}),
    sinBotones: (chat_id, message_id) => call('editMessageReplyMarkup', { chat_id, message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {}),
    /* cuestionario nativo (desde la API 9.6 la respuesta correcta va en correct_option_ids) */
    quiz: (chat_id, q) => call('sendPoll', { chat_id, question: q.pregunta.slice(0, 300), options: q.opciones.map(t => ({ text: t.slice(0, 100) })), type: 'quiz', is_anonymous: false, correct_option_ids: [q.correcta], explanation: q.explica.slice(0, 200) }),
    async sendDocument(chat_id, bytes, filename, caption, type = 'application/pdf') {
      const fd = new FormData();
      fd.append('chat_id', String(chat_id));
      if (caption) fd.append('caption', caption);
      fd.append('document', new Blob([bytes], { type }), filename);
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
