# Colita

Tu gatita tutora de bloques: conversa por texto y voz, escribe documentos de trabajo, graba reuniones, repasa contigo y maneja tus PDF. Funciona como app web (iPhone, iPad, laptop) y como APK de Android, con keys gratis y sin servidor propio.

- App web: https://juancnr25.github.io/colita-libre/
- APK: https://github.com/juancnr25/colita-libre/releases/tag/apk-latest
- Qué trae cada versión: [NOVEDADES.md](NOVEDADES.md)

![Colita en la laptop: el chat y el documento a la vez](www/capturas/laptop.jpg)

| Pieza | Servicio | Para qué |
|---|---|---|
| Cerebro principal | **Groq** (`openai/gpt-oss-120b`) | Responde rápido, y en voz eso se nota |
| Respaldo automático | Otros modelos de Groq y **Gemini** | Si un modelo llega a su límite del día, Colita sigue con otro |
| Fotos | **Groq** (`qwen/qwen3.8-27b`) o Gemini | Mirar fotos y leer tablas. En modo SST, solo Groq |
| Audios y dictado preciso | **Groq** (`whisper-large-v3-turbo`) | Reuniones, notas de voz y dictado |
| Alternativa | **Mistral** (`mistral-small-latest`) | Cerebro principal o respaldo |
| Modo **En vivo** (experimental) | **Gemini Live** | Conversación voz a voz |
| Voz de Colita | Motor de voz del teléfono | Gratis, sin límite y sin internet |

## Qué puede hacer

- **Conversar** en cuatro modos (Tutor libre, SST / HSEQ, Inglés, Ciencia) y en los que tú crees, cada uno con su memoria.
- **Documentos** que editas con Colita y salen en Word o PDF, con membrete y firma.
- **Reuniones, charlas y entrevistas** grabadas, pasadas a texto y convertidas en acta.
- **Biblioteca de normas** que responde con artículo y página, y arma exámenes.
- **Tarjetas de repaso** y **progreso**.
- **PDF**: convertir Word, Excel, PowerPoint y fotos; unir, cortar, firmar, numerar, comprimir y leer escaneados.
- **Cámara**: escanear, traducir, identificar objetos y leer códigos.
- **Recordatorios**, copia de seguridad y, en la APK, órdenes del teléfono («pon música», «escríbele a mamá», «Colita» con la pantalla apagada).

## Qué funciona sin internet

Todo lo de PDF y escáner, la biblioteca, las tarjetas, los documentos que ya tienes, los recordatorios y el buscador. Las grabaciones esperan para pasarse a texto. Los mensajes a la IA quedan en cola y salen cuando vuelve la señal.

## Datos del trabajo

En modo SST, al usar la biblioteca y en los modos propios que lo marquen, nada va a Gemini ni a Mistral gratis, porque sus capas gratis pueden usar lo que envías para entrenar. Se cambia en Ajustes > Privacidad y memoria.

Las conversaciones, documentos y audios viven en tu equipo. Si emparejas varios, viaja una copia cifrada (ver abajo).

## Mis equipos: un solo historial

En Ajustes > Mis equipos creas un código en el equipo que tiene más historial y lo escaneas o escribes en los demás. Desde ahí todos comparten conversaciones con sus fotos, documentos, tarjetas, el texto de las reuniones, recordatorios, memoria, modos propios, biblioteca y progreso. Lo que cambias o borras en uno pasa a los otros en menos de medio minuto si están abiertos, o al abrirlos.

- **Cifrado.** Cada equipo cifra con AES-GCM antes de subir. La llave sale del código, que nunca llega al servidor. En Supabase quedan bloques ilegibles, sin títulos ni nombres.
- **Si dos equipos cambian lo mismo**, se junta: los mensajes se intercalan, del documento queda el último y el otro va a versiones, y en las tarjetas gana el último repaso.
- **Solo si lo activas:** los 25 PDF más recientes (hasta 3 MB cada uno) y las API keys.
- **No viaja:** los audios, tu firma, el tema ni las voces.
- **Si pierdes un equipo**, crea un código nuevo: el anterior deja de servir.
- El servidor es un proyecto de Supabase con dos tablas y cuatro funciones (`nube/esquema.sql`). Límite: 120 MB por persona.

## 1. Saca tus keys (gratis)

1. **Groq:** entra a console.groq.com/keys, toca *Create API Key* y cópiala (empieza con `gsk_`).
2. **Gemini:** entra a aistudio.google.com/apikey, toca *Create API key* y cópiala (empieza con `AIza`).
3. **Mistral (opcional):** entra a console.mistral.ai/api-keys, crea una key y cópiala.

## 2. Sube el proyecto a GitHub desde Termux

Descarga **ColitaLibre.zip** en el celular y ejecuta en Termux:

```
pkg update -y && pkg install -y git gh unzip
termux-setup-storage
cd ~ && unzip -o ~/storage/downloads/ColitaLibre.zip
cd colita-libre
git config --global user.name "juancnr25"
git config --global user.email "tu-correo@ejemplo.com"
gh auth login
git init -b main && git add . && git commit -m "Colita Libre v1"
gh repo create colita-libre --public --source=. --remote=origin
gh secret set DEBUG_KEYSTORE_B64 < firma/debug.keystore.b64
git push -u origin main
```

- `gh auth login`: elige *GitHub.com → HTTPS → Login with a web browser* y pega el código en el navegador.
- `gh secret set` guarda tu firma fija como secreto del repo. La carpeta `firma/` está en `.gitignore`, así que nunca se sube. **Guarda una copia de `firma/`**: si la pierdes, la próxima APK no podrá instalarse encima de la anterior.
- En Chrome: repo `colita-libre` → **Settings → Pages → Source: GitHub Actions**.

## 3. Descarga e instala la APK

```
gh run watch
gh run download --name Colita-apk --dir ~/storage/downloads
```

Abre **Colita.apk** desde el administrador de archivos y permite instalar desde esa fuente.

**Si instalaste la versión con OpenClaw:** desinstálala primero. Tiene otra firma y Android no deja instalar encima. Si quieres conservar lo que Colita aprendió, exporta antes un respaldo desde *Ajustes → Copia de seguridad* y luego lo importas en la nueva.

Si el workflow *Publicar PWA* falló en el primer push porque Pages aún no estaba activo: `gh workflow run pages.yml`. La PWA queda en `https://juancnr25.github.io/colita-libre/`.

## 4. Primer uso

1. Escribe tu nombre y pega las keys de Groq y Gemini. Toca **Empezar**.
2. Acepta el permiso de micrófono cuando Android lo pida.
3. **Voz de los modos normales:** en Play Store instala o actualiza *Servicios de voz de Google*. En Ajustes de Android busca "texto a voz", elige ese motor y descarga *Español (Estados Unidos)* o *Español (México)* en alta calidad. Luego, en Colita, ve a *Ajustes → Voz y dictado → Probar voz* y sube el tono a 1.20–1.25.

## 5. Hablar con Colita

Toca el botón de voz de la barra para abrir su pantalla. En la caja del chat, tocar el micrófono dicta y mantenerlo presionado manda al soltar.

| Modo | Cómo se usa | Cuándo conviene |
|---|---|---|
| **Mantener** | Presionas el micrófono, hablas, sueltas | El más fiable, también con ruido |
| **Manos libres** | Un toque. Colita escucha, responde y vuelve a escuchar | Cuando tienes las manos ocupadas |
| **En vivo** | Un toque abre la sesión y otro la cierra. Hablas como en una llamada y puedes interrumpirla | Para la conversación más natural |

En cualquier modo, tocar a la gatita la calla.

### Sobre el modo En vivo (léelo)

- Es experimental. Google no documenta con claridad el cupo gratis de sus modelos Live. Si tu cuenta no tiene cupo, Colita te muestra un mensaje y puedes cambiar de modelo en *Ajustes → Modo En vivo*. Empieza por `gemini-2.5-flash-native-audio-latest`, y si falla prueba `gemini-3.8-live`.
- Las sesiones duran unos minutos. Cuando Google avisa el cierre, Colita te lo dice y tocas el micrófono para abrir otra.
- Si en altavoz Colita se interrumpe sola, usa audífonos o activa *Silenciar el micrófono mientras Colita habla*.
- Al cerrar la sesión, Colita resume con Groq o Gemini lo que aprendiste y lo guarda en su memoria.
- En la capa gratis, Google puede usar lo que conversas para mejorar sus productos. No le dictes datos confidenciales del trabajo.
- Consume datos móviles de forma continua mientras la sesión está abierta.

## 6. Límites gratis aproximados

- **Groq:** 100 mensajes y 200 mil tokens al día por modelo (desde el 14 de diciembre de 2026). Colita rota entre tres modelos.
- **Groq, audio:** unos 30 minutos por hora y 2 horas al día con cada uno de los dos modelos de Whisper.
- **Gemini:** cupo diario por proyecto. Si se agota, el aviso te lo indica.

## 7. Actualizar

- Al cambiar la app corre `python3 scripts/version.py 3.0.2` (con el número que toque). Actualiza la versión en todos los archivos, y la prueba `tests/js/v30.mjs` confirma que coincidan.
- Con `git add . && git commit -m "cambio" && git push` se recompila la APK, y con la firma fija la instalas encima sin perder datos.

## Si algo falla

| Síntoma | Qué revisar |
|---|---|
| El workflow sale en rojo | Ejecuta `gh run view --log-failed` y pásame el error |
| "Falló: 401" | La key está mal copiada (revisa espacios al inicio o al final) |
| Siempre aparece el aviso "Sigo con Gemini" | Revisa la key de Groq o espera: llegaste al límite del día |
| En vivo dice "sin cupo" | Cambia el modelo En vivo o usa Manos libres |
| "No se instaló la app" al actualizar | La APK salió con otra firma: confirma que el secreto `DEBUG_KEYSTORE_B64` existe (`gh secret list`) |

## Archivos

| Archivo | Qué hace |
|---|---|
| `www/index.html`, `estilo.css`, `app.js` | Estructura, diseño y lógica principal |
| `www/formato.js`, `graficos.js`, `escenas.js` | Dibujan respuestas, gráficos y los lugares de bloques |
| `www/documentos.js`, `exportar.js` | Editor de documentos y salida a Word y PDF |
| `www/minutas.js` | Grabación, voz a texto y actas |
| `www/tarjetas.js`, `progreso.js`, `buscador.js` | Repaso, progreso y búsqueda |
| `www/biblioteca.js`, `biblio.js`, `cupo.js`, `sync.js`, `enlace.js` | Normas, cupo gratis y memoria compartida con Telegram |
| `www/nube.js`, `equipos.js`, `nube/esquema.sql` | Historial compartido entre equipos: motor cifrado, pantalla y servidor |
| `www/pdf-tools.js`, `pdf-pro.js`, `scan.js` | Herramientas PDF, OCR, firma y escáner |
| `www/phone.js`, `scripts/*.java` | Órdenes del teléfono y escucha de «Colita» (APK) |
| `www/sw.js` | Uso sin internet y archivos compartidos |

## Pruebas

`python3 tests/run_all.py` abre la app en Chrome y revisa todo con servicios simulados. GitHub las corre antes de compilar la APK. No cubren lo que depende de un teléfono real: el micrófono del iPhone, los permisos de Xiaomi ni el sonido de los avisos.

## Bot de Telegram

Colita también vive en Telegram (chat, notas de voz y fotos a PDF) con un Worker gratis de Cloudflare. Código y guía en `bot/README.md`.

## Créditos

Letra Atkinson Hyperlegible Next y Mono (Braille Institute, licencia OFL). Íconos Lucide (ISC). Fórmulas KaTeX (MIT). PDF: pdf.js, pdf-lib. OCR: Tesseract.js.
