# Colita en Telegram

Bot de Telegram con la personalidad de Colita. Corre gratis en Cloudflare Workers, sin PC encendida.

Qué hace:
- Conversa y enseña (modos tutor, SST, inglés y ciencia con `/modo`). Entiende notas de voz.
- **Documentos de campo en Word**: `/top`, `/ast` y `/reporte`. Mandas fotos, cuentas por voz lo que viste y escribes "listo". También sirve en una frase: "hazme un AST del izaje de un spool de 6 t en Criogénica 3". Si algo salió mal: "corrige: fue en el Muelle 3".
- **Recordatorios**: "recuérdame mañana a las 8 revisar las eslingas". Llegan con botones Hecho, En 1 hora y Mañana.
- **Biblioteca de normas**: responde con artículo y página. `/buscar` busca sin gastar IA y `/examen` manda cuestionarios. Los documentos se cargan desde la app.
- **PDF**: le mandas fotos (o PDF) y escribes "listo". Una página A4 por foto, en el orden en que las mandaste.
- **Fotos con pregunta**: manda la foto con la pregunta en el pie.
- `/vincular` conecta la app Colita; `/cupo` muestra cuánta IA gratis queda.
- Solo responde a ti: entras con `/start TU_PIN` o con tu ID en `ALLOWED_IDS`.

El AST, la TOP y el reporte salen como borrador, con lo que falta resaltado en amarillo. Si una cifra no estaba en tus notas, el bot te lo dice.

## Puesta en marcha (una vez)

1. **Bot de Telegram.** En Telegram abre @BotFather, escribe `/newbot`, elige nombre y usuario. Copia el token que te da.
2. **Cuenta de Cloudflare.** Crea una cuenta gratis en dash.cloudflare.com. Después abre [este enlace, que ya trae los permisos marcados](https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=%5B%7B%22key%22%3A%22workers_scripts%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22account_settings%22%2C%22type%22%3A%22read%22%7D%5D&accountId=%2A&zoneId=all&name=Colita), sigue hasta crear el token y cópialo. El despliegue encuentra tu cuenta solo.
3. **Groq.** Usa tu clave `gsk_…` de console.groq.com/keys (la misma de la app sirve).
4. **GitHub.** En el repositorio: Settings > Secrets and variables > Actions > New repository secret. Crea estos cuatro:

   | Nombre | Valor |
   |---|---|
   | `TELEGRAM_BOT_TOKEN` | el token de BotFather |
   | `CLOUDFLARE_API_TOKEN` | el token de Cloudflare |
   | `GROQ_API_KEY` | tu clave de Groq |
   | `BOT_PIN` | un PIN que elijas (6 o más caracteres) |

   Opcional: `CLOUDFLARE_ACCOUNT_ID`, solo si tu token ve más de una cuenta.

   Opcional: `GEMINI_API_KEY` suma 1,000 mensajes diarios de respaldo. El bot no la usa en modo SST, ni con tu biblioteca, ni para documentos de campo.

5. **Desplegar.** Actions > "Desplegar bot de Telegram" > Run workflow. Al terminar, el resumen del trabajo trae el enlace de tu bot.
6. **Entrar.** Abre el bot en Telegram y escribe `/start` y tu PIN. Listo.
7. **Conectar la app.** Escribe `/vincular`, copia el código y pégalo en Colita: Ajustes > Vincular con Telegram. Repite el paso con el mismo código en cada teléfono.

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
- `src/docs.js` define qué pide cada documento y `src/word.js` arma el Word.
- `../www/cupo.js`, `sync.js`, `biblio.js` y `extras.js` son los mismos archivos que usa la app: un solo código para el cupo, la memoria, la búsqueda y las fechas.
- `src/pdf.js` arma el PDF con pdf-lib y respeta la orientación EXIF de los JPG enviados como archivo.
- `src/modes.js` se genera desde los modos de la app: `node scripts/gen-modes.mjs`.

## WhatsApp

No está incluido. WhatsApp exige la API oficial de Meta (cuenta Business, número dedicado y verificación). Si más adelante quieres ese canal, se agrega como una segunda entrada que reutiliza `chat.js`.
