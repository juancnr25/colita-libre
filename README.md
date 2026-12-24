# Colita Libre · tutora con voz, sin OpenClaw

Esta variante funciona solo con tu Xiaomi, sin laptop ni gateway. Usa dos servicios gratuitos:

| Pieza | Servicio | Para qué |
|---|---|---|
| Cerebro principal | **Groq** (`openai/gpt-oss-120b`) | Responde rápido, y en voz eso se nota |
| Respaldo automático | **Gemini** (`gemini-3.5-flash`) | Si Groq falla o llegas a su límite, Colita sigue con Gemini sin cortarte |
| Fotos | **Groq** (`qwen/qwen3.8-27b`) o Gemini | Mirar fotos y leer tablas. En modo SST, solo Groq |
| Alternativa | **Mistral** (`mistral-small-latest`) | Puede ser cerebro principal o respaldo; capa gratis en console.mistral.ai |
| Modo **En vivo** (experimental) | **Gemini Live** | Conversación voz a voz con voz natural; la puedes interrumpir hablando |
| Voz en los otros modos | Motor de voz de Android | Gratis e ilimitada, y funciona sin internet |

## Qué cambió respecto a la versión con OpenClaw

- Ya no tiene OpenClaw, Tailscale ni HTTP local.
- Tiene un proveedor de respaldo configurable (Gemini por defecto) en lugar de solo Groq.
- Agrega un cuarto modo de habla: **En vivo**.
- Los modelos se actualizaron a los vigentes en diciembre de 2026.
- La firma de la APK es fija, así que actualizas sin desinstalar.

## Novedades v2.8: biblioteca de normas, cupo repartido y memoria compartida con Telegram

- **Biblioteca.** Cargas PDF, Word o texto (Ajustes > Biblioteca de normas, o el botón en modo SST). Colita ordena cada norma por artículo, en el teléfono. Lee PDF a dos y tres columnas y reconoce cuando un PDF trae varias normas, como la Ley 29783 con su Reglamento.
- **Respuestas con cita.** Si preguntas por una norma, la IA recibe solo los extractos que encontró la búsqueda. La cita (norma, artículo y página) la arma la app con su índice, no la IA. Una cita inventada se borra, y si la respuesta nombra un artículo que no está en los extractos, Colita te avisa. Tocas el número y lees el texto literal.
- **Búsqueda sin internet.** Funciona sin señal y no gasta IA.
- **Examen.** 5 o 10 preguntas de tus documentos, con el artículo de cada respuesta. Lo que fallas vuelve a salir.
- **Cupo.** Desde el 14 de diciembre de 2026 Groq gratis da 100 mensajes y 200 mil tokens al día por modelo. Colita pasa sola de un modelo a otro (GPT-OSS 120B, Qwen 3.8, GPT-OSS 20B, Gemini Flash-Lite) y muestra lo usado en Ajustes. Las instrucciones que acompañan cada mensaje bajaron casi a la mitad cuando no hablas de archivos.
- **Datos del trabajo.** En modo SST y al usar la biblioteca nada va a Gemini ni a Mistral gratis, porque sus capas gratis pueden usar lo que envías para entrenar. Se cambia en Ajustes.
- **Vínculo con Telegram.** `/vincular` en el bot da un código que se pega en la app. Perfil, memoria, recordatorios y biblioteca quedan iguales en todos tus aparatos. Los recordatorios te llegan por Telegram con la app cerrada, también en iPhone. Las conversaciones no se comparten.
- Pruebas: `tests/js/modulos.mjs` (búsqueda, cupo y memoria) y `tests/v28.py` (la app completa).

## Novedades v2.7: escucha «Colita» con la pantalla apagada (solo APK Android, beta)

- **Interruptor en Ajustes** («Escuchar «Colita»»). Al activarlo arranca un servicio en primer plano con una notificación fija (botón Detener). Al apagarlo se cierra el micrófono.
- **Sin internet y sin enviar audio a nadie.** El reconocimiento corre en el teléfono con Vosk (modelo pequeño en español, dentro de la APK). Dices «Colita», suena un pitido, dices la orden y Colita responde hablando.
- **Órdenes con voz:** música, WhatsApp, llamadas (con confirmación hablada: «¿Llamo a mamá? Di sí o no»), contestar y cortar llamadas, cámara, alarma, temporizador, rutas, abrir apps, «qué hora es» y «qué día es hoy».
- **Guía y estado en vivo** (Ajustes > Guía, permisos y estado): permisos que pide Android y Xiaomi, el último texto oído, la última orden, la respuesta y el nivel del micrófono.
- Para abrir apps con la pantalla apagada Android exige «Mostrar sobre otras apps»; en Xiaomi además «Inicio automático», «Ventanas emergentes en segundo plano» y batería sin restricciones.
- Límites: consume batería, el modelo pequeño entiende peor los títulos de canciones en inglés, WhatsApp abre el chat pero Enviar sigue siendo tu toque, y si usas el micrófono dentro de Colita la escucha en segundo plano se silencia mientras tanto.
- Pruebas: el analizador de órdenes de voz es Java puro y se prueba en CI (`tests/run_java.sh`); la parte web con un teléfono simulado (`tests/v27.py`).

## Novedades v2.6: Colita maneja tu teléfono (solo APK Android)

- **Música.** «Reproduce la canción X en YouTube Music» (o Spotify) le pide al reproductor que busque y suene la canción. Si la app solo abre su búsqueda, Colita lo avisa.
- **WhatsApp.** «Escríbele a mamá que ya llegué» abre el chat con el mensaje escrito; tú tocas Enviar. Busca el nombre en los contactos del teléfono (pide el permiso la primera vez) o te pide el número una vez y lo guarda.
- **Llamadas.** «Llama a mamá» muestra el nombre y el número y espera tu confirmación antes de marcar. «Contesta la llamada», «cuelga» y «rechaza la llamada» funcionan con la app abierta.
- **Cámara, alarmas y rutas.** «Abre la cámara», «graba un video», «ponme una alarma a las 6:30», «temporizador de 10 minutos» (usan el reloj del teléfono) y «cómo llego a…» (abre Maps).
- **Abrir apps.** «Abre WhatsApp», «abre YouTube Music», «abre la calculadora»: busca entre las apps instaladas por nombre.
- **Contactos propios.** «Guarda a mamá como 987 654 321», «olvida a mamá de mis contactos», «mis contactos».
- Las órdenes se entienden en el teléfono, sin gastar IA y sin internet. Si Colita no reconoce la frase, la IA también puede disparar estas acciones, y toda llamada pide confirmación.
- En el iPhone (PWA) no existen: iOS no deja que una web abra otras apps.

## Novedades v2.5: copia de seguridad, OCR, firma, plantillas SST y recordatorios

- **Copia de seguridad.** Ajustes > Guardar copia crea un `.zip` con conversaciones, perfil, memoria, recordatorios, firma y (si quieres) tus PDF. Restaurar suma lo del archivo a lo que ya tienes y deja la conversación más reciente cuando está en los dos lados. Las API keys solo entran si lo marcas. Cada 14 días Colita te lo recuerda al abrir.
- **Compartir hacia Colita.** En la APK, Colita aparece en el menú Compartir de WhatsApp, Galería y Archivos (fotos, PDF y Office). En Android con la PWA instalada también. Safari en iPhone no permite que una web reciba archivos compartidos: ahí se usa el clip.
- **Texto de fotos y PDF escaneados (OCR) sin internet.** «Hazlo buscable» deja el PDF con texto seleccionable y buscable; «sácale el texto» lo muestra para copiar, guardar como .txt o como PDF. El motor (Tesseract, español) viaja dentro de la app. Escritura a mano: no lo lee bien.
- **Foto o PDF a Excel.** «Pásala a Excel» lee la tabla con un modelo que ve (Gemini, OpenAI, Anthropic o, desde la v2.8, Groq), te la muestra editable y baja un `.xlsx` con los números como números. Necesita internet.
- **Firma y sello.** Dibujas tu firma una vez con el dedo; en Mis PDF o escribiendo «fírmalo» eliges página y posición, y puedes agregar un sello con nombre, cargo, lugar y fecha-hora. Funciona con PDF rotados.
- **Plantillas SST.** En el modo SST aparece una tira con AST, charla de 5 minutos, redactar TOP, correo de TOP, reporte diario e incidente. Pides los datos mínimos; lo que falta sale como POR CONFIRMAR. Cada resultado se copia, se guarda en PDF o se comparte.
- **Recordatorios.** «Recuérdame mañana a las 8 revisar el EPP» (también «en 10 minutos», «el viernes a las 3 de la tarde», «el 15 de diciembre»). Se entienden en el teléfono, sin IA. Campana con contador, lista con Hecho, +1 h y Borrar, y «Añadir al calendario» (.ics con alarma). En la APK suenan con la app cerrada; Android puede adelantarlos o retrasarlos uno o dos minutos. En la PWA suenan mientras Colita está abierta; iPhone no permite más.
- **Pruebas automáticas y aviso de versión.** GitHub corre las pruebas (`tests/`) antes de compilar la APK. La APK avisa cuando hay una versión nueva en Releases; la PWA avisa al actualizarse.

## Novedades v2.4: funciona sin internet y guarda tus PDF en el teléfono

- **Herramientas completas sin conexión.** La app guarda desde la primera visita todas las librerías (Word, Excel, PowerPoint, HEIC, visor de PDF, lector de códigos). En iPhone antes se guardaban recién al usarlas. En la APK ya venían dentro.
- **Aviso "Sin internet".** Una barra fina te dice cuándo no hay señal, incluso si el wifi está conectado pero sin salida. Traducir e identificar se ven apagados.
- **Cola de mensajes.** Si escribes sin internet, o la señal se cae a mitad de respuesta, el mensaje queda marcado "En cola" y se envía solo, en orden, cuando vuelve la conexión. Un error de clave o de cupo no se encola: lo ves al instante.
- **Órdenes que no necesitan IA.** Sin internet, "únelas en un solo PDF", "en blanco y negro", "modo Mejorado", "comprímelo", "numera las páginas" o "separa por páginas" se resuelven en el teléfono.
- **Guardar en el teléfono.** Opción en Ajustes para copiar cada PDF convertido a Documentos/Colita (Android) o a tus descargas. En iPhone el botón dice "Guardar en Archivos" y abre la hoja de compartir. Mis PDF tiene "Guardar todos en el teléfono". Si Android bloquea la carpeta, Colita te muestra el motivo y abre la hoja de compartir.
- **Corrección:** al abrir la app con señal débil, el navegador esperaba sin fin; ahora a los 3,5 s abre la copia guardada.

## Novedades v2.3: varias fotos en un solo PDF, rápido y sin trabarse

- **Una sola pasada.** Cada foto se lee ya reducida, se endereza, se comprime con el peso que le toca y se suelta de la memoria antes de la siguiente. 12 fotos de 12 MP: de más de 5 minutos sin terminar a unos 6 segundos. 25 fotos: unos 14 segundos, con unos 90 MB de memoria.
- **Revisión en cuadrícula.** Con varias fotos ves todas las hojas ya enderezadas, con su número de página. Tocas una para mover sus esquinas (con zoom), ↻ la gira, ‹ › cambia su lugar y ✕ la quita. Puedes ordenarlas como las elegiste, por nombre o por la fecha en que se tomaron.
- **Botones que no fallan.** Al subir varias fotos al chat, "Únelas en un solo PDF", "Únelas en blanco y negro", "Únelas en modo Mejorado" y "Un PDF por cada foto" trabajan directo, sin consultar a la IA. Si le escribes y la IA nombra menos fotos de las que subiste, Colita usa todas (salvo que pidas algunas, como "solo la 1 y la 3").
- **Peso y lectura.** Si las fotos pesan más de 2 MB, el PDF apunta a menos de 1 MB sin bajar de unos 120 ppp. Si con muchas páginas eso no alcanza, queda un poco sobre 1 MB, Colita te avisa y te ofrece "Bájalo de 1 MB igual".
- **Corrección:** la compresión podía quedarse pegada para siempre en "Optimizando página 1" cuando una página quedaba apenas sobre su presupuesto. Ya no pasa.
- En la cámara, Galería acepta varias fotos a la vez en modo Documento.

## Novedades v2.2: hojas siempre derechas, revisión de bordes y zoom

- **Sin trapecios al pedirlo por texto.** "Conviértelo a PDF" en el chat ahora endereza la hoja igual que Herramientas PDF: recorta el documento y quita la perspectiva. Las fotos sin documento quedan como están. Si quieres la foto sin enderezar, pide "tal cual".
- **Revisa los bordes antes de convertir.** En el chat, en Herramientas PDF y en la cámara, Colita te muestra cada hoja con sus esquinas marcadas. Las mueves a mano si hace falta, ves el resultado y confirmas. Si cancelas, no se convierte nada (en la cámara vuelves con tus páginas). Se apaga en Herramientas PDF → "Revisar los bordes de cada hoja antes de convertir".
- **Zoom antes y después.** El editor de bordes acerca con dos dedos, doble toque o los botones − y +, con lupa en cada esquina. Los PDF terminados, las fotos adjuntas y los archivos de la cola se abren en un visor con zoom (botón "Ver" en la tarjeta del chat, "Ver con zoom" en Mis PDF, o tocando el nombre del archivo).
- Efecto por defecto: Original (endereza con los colores reales). "Foto tal cual" queda como opción.

## Novedades v2.1.4: detección de la hoja más precisa

- La hoja se busca por sus bordes rectos. Cada lado se revisa: adentro debe haber papel más claro que afuera. Así Colita no confunde las líneas de las tablas impresas con el borde, ni un piso gris claro con el papel.
- Si la hoja se sale de la foto, el borde de la foto cuenta como ese lado y no se recorta nada de ese lado (se salva la última línea, como "FIRMA").
- Una foto sin documento (un almacén, una maniobra) no se recorta.
- Probado con un banco de 14 fotos: formulario real de EPP, concreto, madera, mayólica con sombra, tela, escritorio oscuro, mesa blanca, hoja girada, pequeña, desenfocada, cortada abajo y a la derecha, y una foto sin documento.
- La cámara en modo Documento muestra el encuadre completo, igual que la foto que se guarda.

## Novedades v2.1: cámara de Colita y efectos de escaneo

- **Botón de cámara** junto al clip, con cuatro modos:
  - **Documento:** marca la hoja en vivo, avisa cuando está lista y toma varias páginas seguidas. Con "Listo" entrega un PDF escaneado en el chat. Eliges el efecto abajo: Original, Blanco y negro o Mejorado.
  - **Traducir:** fotografías un texto en inglés; Colita recorta la hoja, la limpia y te la traduce al español.
  - **Identificar:** le muestras un objeto y te dice qué es. En el modo SST además señala los riesgos que vea.
  - **Código:** lee QR y códigos de barras en vivo. Muestra el enlace completo antes de abrirlo, la clave de un QR de Wi-Fi y puede buscar un producto por su código.
  - Galería para usar fotos que ya tienes y linterna si tu cámara la tiene.
- **Efectos de escaneo** como el modo Documentos de la cámara Xiaomi, en Herramientas PDF → Convertir:
  - **Original:** recorta la hoja, corrige la perspectiva y conserva los colores.
  - **Blanco y negro:** fondo blanco sin sombras y texto negro definido (recibos, contratos, texto).
  - **Mejorado:** fondo limpio y colores vivos (firmas en tinta azul, sellos, gráficos).
  - La hoja sale derecha y con su proporción real (A4, carta u oficio). Con el botón de bordes ajustas las esquinas a mano, con lupa, y ves el resultado antes de convertir.
- **Efecto de escaneo sobre un PDF** que ya tienes: Mis PDF → menú del archivo → Efecto de escaneo. Si las páginas son fotos de hojas, también las recorta y endereza.
- **Colita ve tus fotos:** sube una foto y pregúntale qué es, qué dice o que la traduzca. Para eso usa Gemini, porque Groq no lee imágenes.
- **Pídeselo conversando:** "escanéala en blanco y negro", "abre la cámara para leer un QR" o "quiero escanear un documento".
- Todo el escaneo y la lectura de códigos ocurre en el teléfono, sin internet.

## Novedades v2.0: Colita más brillante y se adelanta a la jugada

- **Cerebro adaptativo.** En cada mensaje Colita decide cuánto pensar. En la charla responde al toque. Si le pides analizar, comparar, calcular, planificar o "a fondo", razona más antes de hablar (verás "Pensando bien…" o "Pensando a fondo…"). Lo ajustas en Ajustes → Inteligencia: Rápida, Automática o Profunda.
- **Gemini 3.8 Flash para lo difícil.** Si tienes las keys de Groq y Gemini, la charla rápida va por Groq y lo difícil o lo actual va por Gemini 3.8 Flash, el Flash más listo de Google. Si Gemini falla, sigue con Groq sin que hagas nada.
- **Búsqueda en internet.** Cuando preguntas algo que cambia con el tiempo (si una norma sigue vigente, precios, noticias, versiones nuevas), Colita busca en Google con Gemini o en la web con Groq y te muestra las fuentes debajo de la respuesta. Las preguntas cortas de seguimiento siguen buscando.
- **Siguientes jugadas.** Debajo de cada respuesta aparecen 2 o 3 botones con lo que probablemente querrás decir después. Un toque y se envía.
- **Se adelanta con tus archivos.** Si subes un archivo sin escribir nada, Colita te ofrece al instante lo más probable (pasar a PDF, comprimir, sacar una página, unir), sin gastar consultas a la IA.
- **Piensa como asesora.** Busca la meta real detrás de tu pregunta, te avisa de errores, riesgos u oportunidades que no mencionaste, revisa números y normas antes de darlos y te recomienda una opción cuando hay varias.
- **Memoria más útil.** Además de tu nivel, logros y dificultades, recuerda lo que quieres lograr, lo que quedó pendiente y datos estables tuyos (tu trabajo, tus equipos). Al abrir una conversación nueva te propone retomar lo pendiente.
- **Modelos al día.** Gemini 3.8 Flash por defecto (si tenías Gemini 3.5 se cambia solo) y Gemini 3.8 Live en la lista del modo En vivo.

## Novedades v1.9: conversión de Office con calidad de oficina

Todo sigue funcionando dentro del celular, sin cuentas ni servidores.

**Word (.docx)**
- **Paginación real:** el contenido corre hoja por hoja como en Word. Antes el documento se aplastaba en una sola hoja.
- **Cabecera y pie en cada hoja** (logo, código, edición, fecha) y número de página ("Página 1 de 9") si el documento lo usa.
- **Tablas largas** partidas por filas, repitiendo la fila de títulos si en Word está marcada como "Repetir como fila de encabezado".
- **Saltos de página, "salto de página antes" y "conservar con el siguiente"** respetados: un título no queda solo al final de la hoja.
- **Nada se corta a la derecha:** tablas e imágenes más anchas que la hoja se ajustan al ancho.
- **Secciones horizontales** (anexos, planos, mapas) en hoja horizontal.
- **Fuentes con las mismas medidas que Office:** Carlito (Calibri), Caladea (Cambria) y Liberation (Arial, Times New Roman, Arial Narrow, Courier New). Las líneas cortan donde corta Word.
- **Sin palabras partidas** a la mitad.
- **Viñetas** de Symbol y Wingdings convertidas a sus equivalentes.
- **Imágenes EMF/WMF** (diagramas pegados desde Visio o PowerPoint) convertidas a vectores. Algunos EMF complejos pueden perder rellenos o textos.
- **Aviso** cuando el documento tiene SmartArt, gráficos de Word o formas que el motor del celular no dibuja. Para esos casos, en Word cópialos y pégalos como imagen antes de convertir.

**PowerPoint (.pptx)**
- Tamaño real de la diapositiva (16:9, 4:3, A4) leído del archivo.
- Hereda del patrón los tamaños de letra, viñetas, fuentes del tema, colores y alineación vertical. Antes el texto salía chico y sin viñetas.
- Imágenes EMF y mayor nitidez.

**Excel (.xlsx, .xlsm)**
- Colores de relleno y de letra (incluidos los del tema), bordes reales, negritas, celdas combinadas, anchos de columna y altos de fila.
- **Logos e imágenes** en su celda.
- **Área de impresión, orientación, tamaño de papel, márgenes y "ajustar a una página de ancho"** tal como están configurados en Excel.
- **Filas de títulos repetidas** en cada hoja ("Imprimir títulos").
- Fechas, porcentajes y separadores de miles con formato peruano. El texto largo invade la celda vecina vacía, como en Excel.
- .xls, .ods y .csv siguen con el modo simple.

**Prueba de referencia:** un plan de simulacro de 9 hojas (cabecera con logo, portada con fotos, tabla de 34 filas en 3 hojas, anexos horizontales con mapa y diagrama EMF) se convierte en unos 3 segundos y queda comparable al PDF que genera LibreOffice.

## Novedades v1.8: fotos en su sentido y PDF livianos

**Orientación según cada foto**
- Cada hoja sale vertical u horizontal según su imagen. Si unes fotos mezcladas, cada página respeta la suya.
- Colita lee la rotación que guarda la cámara del celular (EXIF) y corrige las fotos que llegan "acostadas".
- En *Convertir a PDF* puedes forzar *Siempre vertical* o *Siempre horizontal*. En el chat basta decir "ponlas todas verticales".

**Compresión automática con calidad**
- Si el archivo original o el PDF resultante pesa **más de 2 MB**, Colita entrega el PDF **por debajo de 1 MB**.
- Primero intenta reducirlo sin tocar la calidad, conservando el texto seleccionable. Si no basta, reparte el peso entre las páginas: las páginas simples gastan poco y dejan espacio a las fotos. Baja la calidad y la resolución solo lo necesario, desde 200 ppp, y nunca debajo de un mínimo legible.
- Funciona al convertir, unir, extraer, cortar, rotar, numerar y guardar copias, desde el chat y desde las herramientas.
- Pruebas: 3 fotos de 2.6 MB unidas → 662 KB · PDF de 12 MB → página extraída de 909 KB · "comprímelo" sobre 12 MB → 901 KB.
- Puedes apagarlo en *Convertir a PDF → Si pesa más de 2 MB…*. El PDF que importas o adjuntas tal cual no se modifica, solo los resultados.
- "Comprímelo" en el chat usa la misma regla (menos de 1 MB). Si pides "compresión ligera", "media" o "fuerte", usa ese nivel.

## Novedades v1.7: pídele a Colita tus PDF conversando

Ya no necesitas entrar a las herramientas: le hablas o escribes y Colita lo hace en el chat.

- **Clip** al lado del cuadro de texto: adjuntas fotos, Word, PowerPoint, Excel o PDF. Cada archivo recibe una etiqueta (A1, A2…) para que Colita sepa de cuál hablas.
- Si pides algo y falta el archivo ("convierte esta foto a PDF"), Colita te lo pide y te muestra el botón **Subir archivo**. Lo eliges y ella sigue sola.
- Te entrega el resultado como **tarjeta** con miniatura, páginas y peso, y botones **Guardar**, **Compartir** y **Abrir** (editor).
- Encadenas pedidos: "ahora comprímelo", "ponle número de página", "únelo con el de ayer". Colita también ve tus PDF recientes de *Mis PDF* (L1, L2…).

Ejemplos que entiende:

| Le dices | Hace |
|---|---|
| "Convierte esto a PDF" + foto | PDF de la imagen |
| "De este PDF solo quiero la página 3" | PDF con esa página |
| "Sácame de la 2 a la 5 y la última" | PDF con páginas 2-5 y la final |
| "Quítale la página 4" | copia sin esa página |
| "Sepáralo hoja por hoja" | un PDF por página |
| "Une estas tres fotos en un solo PDF" | un PDF con las tres |
| "Comprímelo para mandarlo por correo" | compresión media |
| "Ponle Página 1 de N abajo a la derecha" | numeración |
| "Gíralo" | rota 90° |
| "Llámalo Informe de inspección muelle" | renombra |
| "Quiero firmarlo" | abre el editor en esa página |

Si le pides páginas de un Word o una foto, Colita lo convierte a PDF primero. En modo *En vivo* estas acciones no están disponibles: usa Mantener, Manos libres o Texto.

## Novedades v1.6: más edición de PDF

En **Mis PDF**, el menú ⋮ de cada archivo suma dos opciones, y el editor de página suma una herramienta:

- **Cambiar texto** (en *Editar página*): las líneas con texto real se marcan en celeste. Tocas una, escribes el texto nuevo y Colita tapa el original con el mismo color de fondo y escribe el nuevo con el color del texto original, en Helvetica (con opción de negrita). Si el texto nuevo no cabe en la hoja, achica la letra. Deja el campo vacío para borrar la línea.
  - Funciona en PDF generados desde Word, Excel o sistemas. En escaneos y fotos no hay texto que leer: allí usa *Tapar* y luego *Texto*.
  - El texto original queda debajo, oculto. Si es un dato sensible, aplica después **Comprimir → Media o Fuerte**, que convierte la página en imagen y lo elimina del todo.
- **Comprimir**: *Ligera* reorganiza el archivo y conserva el texto seleccionable. *Media* (150 ppp) y *Fuerte* (100 ppp) convierten las páginas en imagen. En una prueba con fotos, un PDF de 11.9 MB quedó en 1.7 MB. Te muestra el antes y el después.
- **Numerar páginas**: formatos `1`, `Página 1`, `Página 1 de 9` o `1 / 9`; abajo al centro, abajo a la derecha o arriba a la derecha; tres tamaños; puedes empezar en otro número y saltarte la carátula. Respeta las páginas giradas.
- Cada operación te pregunta si quieres **reemplazar el original** o crear una **copia nueva**.

## Novedades v1.5: herramientas PDF

Toca el ícono de documento en la cabecera (al lado del parlante).

**Convertir a PDF** (todo dentro del celular, sin internet):

| Tipo | Extensiones |
|---|---|
| Word | .docx, .docm, .dotx, .dotm |
| PowerPoint | .pptx, .pptm, .ppsx, .potx |
| Excel | .xlsx, .xlsm, .xlsb, .xls, .ods, .csv, .tsv |
| Imágenes | .jpg, .jpeg, .png, .webp, .gif, .bmp, .heic/.heif (iPhone), .tif/.tiff (multipágina), .svg, .avif, .ico |
| Texto | .txt, .md, .json, .xml, .html, .log |
| PDF | se importa tal cual (sirve para unir) |

- Eliges varios archivos, los ordenas con las flechas y sacas **un solo PDF** o **uno por archivo**.
- Hoja A4, Carta, Oficio o del tamaño de la imagen; con o sin margen. Excel en horizontal o vertical, con la fila de títulos repetida en cada hoja.
- Las fotos respetan la orientación del celular (EXIF).
- Word, PowerPoint y Excel salen como imagen de alta resolución: se ven igual que en pantalla, pero el texto no se puede seleccionar. Las fuentes raras o las animaciones de PowerPoint pueden variar.
- **.doc, .ppt, .odt, .rtf** (formatos antiguos): necesitan la opción avanzada **CloudConvert** (API key gratis con cupo diario). Si no, ábrelos en Office y guárdalos como .docx o .pptx.

**Mis PDF** (biblioteca dentro de Colita):
- Importar PDF, unir varios, renombrar, duplicar, eliminar.
- **Guardar en el teléfono**: queda en *Documentos/Colita/*. **Compartir**: WhatsApp, Gmail, Drive, etc.

**Editor de páginas** (toca un PDF):
- Selecciona páginas con un toque y luego: **rotar**, **mover**, **duplicar**, **eliminar**, **extraer** a un PDF nuevo, **insertar** archivos o una página en blanco, **deshacer**.
- **Cortar**: escribe rangos como `1-3, 5, 8-fin` y elige un PDF con esas páginas, un PDF por rango, cada página aparte o cada N páginas.
- **Editar página**: agrega texto, firma o trazos a mano, **tapa** datos con un rectángulo blanco o **resalta** en amarillo. Elige color y grosor.
- **Guardar**: reemplaza el original o crea una copia.
- El botón Atrás de Android cierra la ventana que tengas encima antes de salir de la app.

## Novedades v1.4

- **Nueva mascota: gatita voxel** (blanca, atigrada en gris, orejas rosadas, bigotes y cola rayada). Mueve la cola todo el tiempo, sacude las orejas y mueve los bigotes al hablar. Emociones: feliz con corazón y patita que saluda, celebra saltando con las patitas arriba, sorprendida con orejas paradas, triste con orejas caídas y lágrimas azules, se cae mareada, curiosa con "?", enfocada y dormida.
- **Tamaño de letra** de los mensajes en *Ajustes → Apariencia*: Chica, Normal, Grande y Muy grande.

## Novedades v1.3

- **Nueva mascota: pingüina voxel** (bloques negro, blanco y naranja). Reacciona según la conversación: feliz con saltitos, celebra saltando con las aletas arriba, se sorprende con ojos grandes, se pone triste con lágrima, se cae mareada cuando se equivoca. Mueve el pico al hablar, ladea la cabeza con un "?" cuando te escucha, frunce las cejas al pensar y se duerme con zetas tras 90 s sin uso.
- **Tema negro en negro puro** (#000000), también en la barra del sistema, el ícono y la pantalla de inicio.
- Íconos de la app con la pingüina.

## Novedades v1.2

- **Colita reacciona con el cuerpo** según la conversación: sonríe y da saltitos (alegre), salta para celebrar tus logros, se asombra con un dato curioso, se pone triste si le cuentas algo difícil y se cae mareada cuando se equivoca. El modelo elige la emoción con una etiqueta oculta; si no la pone, Colita la deduce del texto (también en modo En vivo).
- Si falla la conexión con la IA, Colita se cae. Tócala para que salte o se asombre; al quinto toque se marea.

## Novedades v1.1

- **Mistral** como proveedor: pega su key al empezar o en *Ajustes → API keys*. Todas las keys quedan juntas en esa sección.
- **Botón de voz** en la cabecera (el parlante): activa o silencia a Colita al instante. En silencio solo te escribe; el botón de cada mensaje sigue leyéndolo si lo tocas. En modo En vivo, silenciarla muestra solo el texto.
- **Temas** claro, negro y verde neón en *Ajustes → Apariencia*.
- **Ajuste a la pantalla**: respeta la barra de estado y la de navegación en Android (Capacitor 9, `insetsHandling: css`) y en iPhone, y con el teclado abierto esconde la mascota para que el chat y la caja de texto queden a la vista.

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

**Si instalaste la versión con OpenClaw:** desinstálala primero. Tiene otra firma y Android no deja instalar encima. Si quieres conservar lo que Colita aprendió, exporta antes un respaldo desde *Ajustes → Exportar respaldo* y luego lo importas en la nueva.

Si el workflow *Publicar PWA* falló en el primer push porque Pages aún no estaba activo: `gh workflow run pages.yml`. La PWA queda en `https://juancnr25.github.io/colita-libre/`.

## 4. Primer uso

1. Escribe tu nombre y pega las keys de Groq y Gemini. Toca **Empezar**.
2. Acepta el permiso de micrófono cuando Android lo pida.
3. **Voz de los modos normales:** en Play Store instala o actualiza *Servicios de voz de Google*. En Ajustes de Android busca "texto a voz", elige ese motor y descarga *Español (Estados Unidos)* o *Español (México)* en alta calidad. Luego, en Colita, ve a *Ajustes → Voz → Probar voz* y sube el tono a 1.20–1.25.

## 5. Los cuatro modos de habla

| Modo | Cómo se usa | Cuándo conviene |
|---|---|---|
| **Mantener** | Presionas el micrófono, hablas, sueltas | El más fiable, también con ruido |
| **Manos libres** | Un toque. Colita escucha, responde y vuelve a escuchar | Cuando tienes las manos ocupadas |
| **En vivo** | Un toque abre la sesión y otro la cierra. Hablas como en una llamada y puedes interrumpirla | Para la conversación más natural |
| **Texto** | Escribes y ella responde con voz | Cuando no puedes hablar en voz alta |

En cualquier modo, tocar a la gatita la calla.

### Sobre el modo En vivo (léelo)

- Es experimental. Google no documenta con claridad el cupo gratis de sus modelos Live. Si tu cuenta no tiene cupo, Colita te muestra un mensaje y puedes cambiar de modelo en *Ajustes → Modo En vivo*. Empieza por `gemini-2.5-flash-native-audio-latest`, y si falla prueba `gemini-3.8-live`.
- Las sesiones duran unos minutos. Cuando Google avisa el cierre, Colita te lo dice y tocas el micrófono para abrir otra.
- Si en altavoz Colita se interrumpe sola, usa audífonos o activa *Silenciar el micrófono mientras Colita habla*.
- Al cerrar la sesión, Colita resume con Groq o Gemini lo que aprendiste y lo guarda en su memoria.
- En la capa gratis, Google puede usar lo que conversas para mejorar sus productos. No le dictes datos confidenciales del trabajo.
- Consume datos móviles de forma continua mientras la sesión está abierta.

## 6. Límites gratis aproximados

- **Groq gpt-oss-120b:** alrededor de 1 000 solicitudes al día. Para conversar te sobra.
- **Gemini:** cupo diario por proyecto. Si se agota, el aviso te lo indica.

## 7. Actualizar

- Si cambias `www/index.html`, sube `CACHE` en `www/sw.js` (`colita-libre-v7`…).
- Con `git add . && git commit -m "cambio" && git push` se recompila la APK, y con la firma fija la instalas encima sin perder datos.

## Si algo falla

| Síntoma | Qué revisar |
|---|---|
| El workflow sale en rojo | Ejecuta `gh run view --log-failed` y pásame el error |
| "Falló: 401" | La key está mal copiada (revisa espacios al inicio o al final) |
| Siempre aparece el aviso "Sigo con Gemini" | Revisa la key de Groq o espera: llegaste al límite del día |
| En vivo dice "sin cupo" | Cambia el modelo En vivo o usa Manos libres |
| "No se instaló la app" al actualizar | La APK salió con otra firma: confirma que el secreto `DEBUG_KEYSTORE_B64` existe (`gh secret list`) |

### v2.7.1 · Enseñarle tu voz
El modelo de voz pequeño no trae la palabra «colita». En Ajustes > Guía, toca «Enseñarle mi voz» y di «Colita» cinco veces: Colita guarda cómo te oye Android y desde entonces responde solo a esas formas. «Olvidar lo aprendido» las borra.

### v2.7.2 · Más sensible
Amplificación automática del micrófono (×2 a ×10), «Colita» reconocida por parecido (cola, cola ita, coli ta…), y las órdenes ignoran hasta 3 palabras sueltas al inicio. Si no entiende, Colita dice qué oyó.

### v2.7.3 · PDF en iPhone 8
El visor de PDF (pdf.js 6) usa funciones de JavaScript que iOS 16 o anterior no tiene (`Promise.withResolvers` y otras). `www/vendor/pdfjs/shim.mjs` las define solo si faltan, tanto en la página como en el worker, así que en iOS 17+ y Android no cambia nada. Prueba: `tests/oldios.py`.

### Bot de Telegram
Colita también vive en Telegram (chat, notas de voz y fotos a PDF) con un Worker gratis de Cloudflare. Código y guía de puesta en marcha en `bot/README.md`.
