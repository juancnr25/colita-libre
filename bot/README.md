# Colita en Telegram

Bot de Telegram con la personalidad de Colita. Corre gratis en Cloudflare Workers, sin PC encendida.

Qué hace:
- Conversa y enseña (modos tutor, SST, inglés y ciencia con `/modo`).
- Entiende notas de voz (Groq Whisper) y contesta por texto.
- Arma PDF: le mandas fotos (o PDF) y escribes "listo". Una página A4 por foto, en el orden en que las mandaste. Para ponerle nombre: "listo, llámalo Informe muelle".
- Solo responde a ti: entras con `/start TU_PIN` o con tu ID en `ALLOWED_IDS`.

## Puesta en marcha (una vez)

1. **Bot de Telegram.** En Telegram abre @BotFather, escribe `/newbot`, elige nombre y usuario. Copia el token que te da.
2. **Cuenta de Cloudflare.** Crea una cuenta gratis en dash.cloudflare.com. Entra una vez a "Workers y Pages".
   - Copia el **Account ID** (barra derecha de Workers y Pages, o la dirección de la página después de `dash.cloudflare.com/`).
   - Mi perfil > Tokens de API > Crear token > plantilla **Edit Cloudflare Workers** > Continuar > Crear. Copia el token.
3. **Groq.** Usa tu clave `gsk_…` de console.groq.com/keys (la misma de la app sirve).
4. **GitHub.** En el repositorio: Settings > Secrets and variables > Actions > New repository secret. Crea estos cinco:

   | Nombre | Valor |
   |---|---|
   | `TELEGRAM_BOT_TOKEN` | el token de BotFather |
   | `CLOUDFLARE_API_TOKEN` | el token de Cloudflare |
   | `CLOUDFLARE_ACCOUNT_ID` | el Account ID |
   | `GROQ_API_KEY` | tu clave de Groq |
   | `BOT_PIN` | un PIN que elijas (6 o más caracteres) |

5. **Desplegar.** Actions > "Desplegar bot de Telegram" > Run workflow. Al terminar, el resumen del trabajo trae el enlace de tu bot.
6. **Entrar.** Abre el bot en Telegram y escribe `/start` y tu PIN. Listo.

Cada vez que cambies algo dentro de `bot/` y lo subas a `main`, se prueba y se vuelve a desplegar solo.

## Cómo se usa

- Escribe o manda una nota de voz.
- Manda varias fotos juntas (álbum) o una por una. Colita avisa cuántas lleva. Escribe "listo" y devuelve un solo PDF.
- `/fotos` cuántas lleva, `/quitar` saca la última, `/cancelar` borra la cola.
- Fotos enviadas como archivo: acepta JPG, PNG y PDF. HEIC mándalo como foto normal.
- Máximo 40 elementos por PDF y 20 MB por archivo (límite de Telegram).

## Probar en tu computadora

```
cd bot
npm install
npm test
```

`npm test` arranca el Worker real (el motor de Cloudflare) y le manda mensajes como si fuera Telegram. Telegram y Groq son simulados, no hace falta ninguna cuenta.

## Cómo está armado

- `src/index.js` recibe el webhook de Telegram, comprueba el secreto y pasa el mensaje al chat correspondiente.
- `src/chat.js` es un Durable Object por chat: guarda la conversación y la cola de fotos. Las fotos de un álbum llegan en paralelo y en cualquier orden; se ordenan por el número de mensaje de Telegram.
- `src/pdf.js` arma el PDF con pdf-lib y respeta la orientación EXIF de los JPG enviados como archivo.
- `src/modes.js` se genera desde los modos de la app: `node scripts/gen-modes.mjs`.

## WhatsApp

No está incluido. WhatsApp exige la API oficial de Meta (cuenta Business, número dedicado y verificación). Si más adelante quieres ese canal, se agrega como una segunda entrada que reutiliza `chat.js`.
