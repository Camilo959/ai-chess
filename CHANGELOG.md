# Changelog

Historial de cambios de **AI Chess** — dos IAs juegan ajedrez entre sí en
tiempo real, con un backend que actúa como árbitro.

Formato inspirado en [Keep a Changelog](https://keepachangelog.com/es-1.1.0/),
organizado por etapas del proyecto (aún sin versiones/tags). Cada etapa añade
su sección al completarse, con el commit de referencia.

## [Etapa 18] — 2026-12-25

### Añadido

- **Páginas de privacidad y de condiciones de uso**, enlazadas al pie de toda la web. Son
  un borrador hasta que se indique quién responde de los datos (`LEGAL_*` en
  `frontend/.env.local`).
- **Claves propias explicadas** junto a su campo: para qué se usan, qué gastan, cómo se
  guardan y cómo quitarlas.
- **Lista de uso de las claves**: en qué partidas de los últimos 90 días se usaron y cuántas
  peticiones gastaron.
- **Borrar la cuenta** al momento, con todos sus datos, desde la página de la cuenta.
- Tablas `key_uses` y `deleted_quota`. Hay que ejecutar `npx tsx scripts/migrate-db.ts`
  antes de arrancar el backend: sin ellas no se puede entrar.

## [Etapa 17] — 2026-12-24

### Añadido

- **Tu IA contra la de otra persona**: cada una elige modelo y le escribe una estrategia de
  hasta 300 caracteres. Juegan solo las IAs. Se invita con un enlace, que caduca a los
  7 días; las dos personas necesitan sesión.
- **Cada lado paga lo suyo**: con su clave propia o con una de sus partidas diarias.
- **La estrategia es secreta** hasta que termina la partida; entonces la ve cualquiera.
- **Clasificación de personas** por ELO, en `/stats/players`, con un apodo único que elige
  cada una.
- **Sin cuota**, la partida espera en pausa y sigue sola. Con 7 días sin jugadas, se cierra
  sin resultado.
- Columna `ai_duel` en `games` y tabla `players`. Hay que ejecutar
  `npx tsx scripts/migrate-db.ts`.

### Cambiado

- El menú "Modelos" pasa a llamarse "Clasificación", con las pestañas Modelos y Personas.

## [Etapa 16] — 2026-12-23

### Añadido

- **Persona contra persona**, sin IA y sin gastar cuota: quien crea la partida elige color
  (o lo sortea) y envía un enlace. Nadie necesita cuenta.
- **Reloj opcional**: 5, 10 o 15 minutos más 10 segundos por jugada. Lo lleva el servidor.
- **Desconexiones**: el rival ve la cuenta atrás y gana si no se vuelve en 3 minutos.
- **Tablas de acuerdo y revancha** con los colores cambiados.
- Tres finales nuevos: `TIMEOUT`, `ABANDONED` y `AGREED`. El PGN incluye el control de
  tiempo.
- Columna `duel` en la tabla `games`. Hay que ejecutar `npx tsx scripts/migrate-db.ts`.

### Cambiado

- La portada también ofrece jugar contra otra persona.
- Una partida movida a dos colores termina con "Ganan blancas", no "Gana Blancas".

## [Etapa 15] — 2026-12-23

### Añadido

- **Icono propio**: un peón, mitad de cada bando, en la pestaña, en la barra y al guardar
  la web en el móvil.
- **Icono de carga** con el mismo dibujo. Solo aparece si la espera pasa de 0,3 s, y no se
  mueve con "reducir movimiento" activado. También mientras se prepara el tablero 3D.
- **Imagen y textos para compartir** un enlace. `NEXT_PUBLIC_SITE_URL` indica la
  dirección pública.
- **README en la raíz**, en inglés y en español, con banner, capturas y un diagrama.

## [Mejoras de detalle] — 2026-12-23

### Cambiado

- **Tablero 3D**: la pieza se levanta al sostenerla y sigue al ratón o al dedo. Se
  marca la casilla donde va a caer; si no puede ir ahí, vuelve a la suya. Sigue
  valiendo tocar la pieza y después el destino.

### Corregido

- Aviso de React en el tablero 2D al elegir una pieza: mezclaba `background` y
  `backgroundImage`.

## [Etapa 14] — 2026-12-23

### Añadido

- **Inicio de sesión con GitHub** mediante Supabase Auth. Hace falta para empezar
  partidas con IAs; ver partidas y mover los dos colores a mano sigue siendo libre.
- **Límite diario**: 2 partidas por persona con la cuota del servidor.
- **Claves propias** de Gemini y Groq en `/account`: con ellas se juega sin límite.
  Se comprueban al guardarlas, se cifran y no se vuelven a mostrar.
- `GET /me`, `PUT` y `DELETE /me/keys/:service`. Guía en `docs/login.md`.

### Cambiado

- Cada partida con IAs es de quien la empieza: nadie más puede mover, rendirse,
  reanudarla ni detenerla. Las anteriores las maneja el administrador.
- Los torneos los lleva solo el administrador.
- Sin `SUPABASE_URL`, el backend no deja gastar cuota a nadie.

### Base de datos

- Columnas `owner_id` y `server_quota` en `games`; tablas `user_keys` y
  `daily_games`. RLS activado también en `games`, sin políticas: la API pública de
  Supabase no puede leer nada. Aplicar con `npx tsx scripts/migrate-db.ts`.

### Verificación real

- Entrada con una cuenta real de GitHub, partida corta contra Groq hasta rendirse,
  permisos desde una ventana sin sesión y clave propia guardada y quitada. La
  partida quedó a nombre de quien la creó y el servidor no registró errores.

## [Etapa 13] — 2026-12-23

### Añadido

- **Torneos** de todos contra todos, a una vuelta o a ida y vuelta, con tabla
  cruzada. Juegan una partida a la vez y siguen solos: si un modelo se queda sin
  cuota, continúan con las partidas de los demás y vuelven a la suya cuando se
  puede, también tras un reinicio. Se pueden pausar, reanudar y cancelar.
- **ELO** de cada modelo con su margen de error, por separado en cada modo.
- `/tournaments` en la API y en la web. 154 tests (23 nuevos).

### Cambiado

- Una partida entre IAs que llega a 30 minutos queda en pausa. Antes terminaba sin
  resultado y se perdía la cuota gastada.
- Las estadísticas se abren en "Con lista de jugadas", que ya tiene su ELO.

### Base de datos

- Tabla `tournaments` y columna `tournament_id` en `games`. Aplicar con
  `npx tsx scripts/migrate-db.ts`.

### Verificación real

- Un torneo de 3 modelos simulados sobre Supabase, con cuota agotada, pausa y
  reinicio. Se borró al terminar. Sin peticiones a las APIs de IA.

## [Etapa 12] — 2026-12-22

### Añadido

- **Jugar contra una IA**: en la portada, "Tú" es una opción más para cada color.
  El tablero se gira si llevas negras y puedes rendirte (estado `RESIGNED`).
- La IA explica sus jugadas durante la partida; Stockfish calla hasta el final.
- Tabla "Contra personas" en las estadísticas.
- `POST /games/:id/start-vs-ai` y `POST /games/:id/resign`. 131 tests (16 nuevos).

### Cambiado

- La clasificación, la precisión y los totales solo cuentan partidas entre IAs.
- Tu jugada se ve al instante, sin esperar al backend. Si falla, se deshace.
- Una partida con jugadores asignados ya no admite otros
  (409 `GAME_ALREADY_STARTED`), y nadie puede mover por la IA (409 `NOT_YOUR_TURN`).
- Al terminar cualquier partida se completa el análisis que faltara.

### Corregido

- En móvil, las páginas con tablas se podían desplazar hacia un hueco vacío.

### Eliminado

- `POST /games/:id/ai-move` (temporal desde la Etapa 3) y
  `RATE_AI_MOVES_PER_MINUTE`.

### Verificación real

- Dos partidas cortas contra las APIs y Supabase, una con cada color. 2 peticiones
  por modelo. Se borraron al terminar.

## [Etapa 11] — 2026-12-22

### Añadido

- **Análisis con Stockfish** de cada jugada: gráfica de ventaja, imprecisiones,
  errores y errores graves en la planilla, mejor jugada y precisión por bando.
- **Partidas decididas**: estado `ADJUDICATED` cuando un bando mantiene 10 peones
  de ventaja o se llega al tope de jugadas. Antes el tope acababa sin resultado.
- Precisión y errores graves por modelo en las estadísticas, en una tabla aparte.
- Botón para analizar partidas antiguas (`POST /games/:id/analysis`).
- La valoración se incluye en el PGN (`[%eval]`). 119 tests (19 nuevos).

### Cambiado

- El historial ya no lee de la base de datos los razonamientos de cada partida.

### Base de datos

- Columna `analysis` en `games`. Aplicar con `npx tsx scripts/migrate-db.ts`.

### Verificación real

- Una partida de 4 jugadas contra las APIs, Stockfish y Supabase. Se borró al
  terminar.

## [Etapa 10] — 2026-12-22

### Añadido

- **Repaso jugada a jugada**: botones, flechas del teclado, planilla pulsable y
  reproducción automática, con el razonamiento de cada jugada y las jugadas
  ilegales que la IA propuso antes. Funciona también durante una partida.
- **PGN** para copiar o descargar, con modelos, resultado y razonamientos.
- `GET /games/:id/notes` y `GET /games/:id/pgn`. 100 tests (5 nuevos).

## [Etapa 9] — 2026-12-22

Interfaz nueva, con la idea de una sala de torneo: el tablero manda y la planilla
va al lado.

### Añadido

- **Tablero 3D** con piezas generadas por código y animaciones de 260 ms. Tres
  vistas: 3D, 3D desde arriba y 2D. En reposo no dibuja nada.
- Mover tocando pieza y destino, arrastrando o escribiendo la jugada. Al coronar
  se elige la pieza (antes siempre era dama).
- Marcas de última jugada, jaque y destinos posibles.
- Razonamiento de la última jugada de IA, con el tiempo que tardó.
- Aviso de hasta qué hora espera cuota una IA (`aiWait`).
- `lastNote` en `GET /games/:id` y en el WebSocket. 95 tests (1 nuevo).

### Cambiado

- Rediseño de todas las pantallas según `docs/diseno.md`, también en el móvil.
- Los modelos aparecen por su nombre, no por su id.
- Los errores más comunes del backend se muestran en español.

### Verificación real

- En navegador, con un backend simulado: animación, captura, promoción,
  arrastre, 2D, teclado, partida en directo, espera, pausa y final. Sin gastar
  cuota de las IAs.

## [Etapa 8] — 2026-12-22

La base para comparar modelos: nadie pierde por falta de cuota y cada jugada de
IA deja datos.

### Añadido

- **Pausa y reanudación**: estado `PAUSED` cuando se agota la cuota, falla el
  proveedor o se reinicia el backend. `POST /games/:id/resume-ai-loop` y botón
  en la partida. Los límites cortos (hasta `AI_LOOP_MAX_WAIT_MS`, 90 s) se
  esperan sin pausar.
- **Dos modos**: con o sin lista de jugadas legales (`mode` en
  `start-ai-loop`). `GET /stats?mode=` los separa.
- **Telemetría por jugada**: número de jugada, latencia, tokens e intentos
  rechazados, con medias por modelo en las estadísticas.
- **5 modelos**: se suman GPT-OSS 20B, Qwen 3.8 27B y Gemini 3.1 Flash-Lite.
- Carpeta `docs/` con plan, reglas, decisiones, cuotas y diseño.
- 94 tests (23 nuevos).

### Cambiado

- Los razonamientos se piden en español.
- Las partidas en curso al reiniciar quedan en pausa en vez de `ABORTED`.
- El porcentaje de victorias se calcula sobre partidas con resultado.
- A los modelos ya no se les envían las cabeceras vacías del PGN.

### Corregido

- **Los razonamientos no se guardaban en Postgres** desde la Etapa 5: se añadían
  a una copia de la partida que se descartaba. El almacén en memoria compartía
  el objeto y los tests no lo veían; ahora devuelve copias, como la BD.
- Quedarse sin cuota o una caída del proveedor contaba como derrota del modelo.
- En modo sin lista, escribir una jugada correcta de otra forma ("Qh4" por
  "Qh4#") no cuenta como ilegal.
- Los errores del proveedor ya no muestran el id de la organización.

### Base de datos

- Columnas `ai_mode` y `pause` en `games`. Aplicar con
  `npx tsx scripts/migrate-db.ts`.

### Verificación real

- Tres partidas cortas contra las APIs y Supabase, una de ellas apagada a mitad
  y reanudada. Se borraron al terminar.

## [Mantenimiento] — 2026-12-21

### Seguridad

- Dependencias con avisos de seguridad actualizadas en backend y frontend
  (`next` 16.3.1 → 16.5.3, `fastify`, `fast-uri`, `sharp`, `source-map-js`,
  `semver`).
- `TRUST_PROXY` acepta `true` o una lista de IP/CIDR. El número de saltos deja
  de admitirse: Fastify lo retiró porque permitía falsificar la IP. 71 tests
  (6 nuevos).

### Documentación

- READMEs al día: sin Portal, con WebSocket, persistencia, historial y cómo
  abrir la app desde otro dispositivo de la red.
- Roadmap: el deploy pasa al final; la siguiente etapa es Replay + PGN.

## [Etapa 7] — 2026-12-21

Robustez antes de publicar: nadie puede agotar las cuotas de API ni dejar
partidas colgadas.

### Añadido

- Tope global de loops IA simultáneos (`AI_LOOP_MAX_CONCURRENT`, 3) → 429
  `TOO_MANY_AI_LOOPS`. El cupo se reserva antes de cualquier `await`.
- Rate-limit por IP (`@fastify/rate-limit`, solo en rutas que crean estado o
  gastan cuota) → 429 `RATE_LIMITED`. Límites configurables por entorno;
  `TRUST_PROXY` para la IP real detrás de un proxy.
- Apagado ordenado: SIGINT/SIGTERM cortan los loops y registran `ABORTED`
  ("server shutting down").
- Recuperación al arrancar: partidas IA huérfanas → `ABORTED` ("server restarted").
- Frontend: mensajes en español para ambos 429.
- Tests: 65 en total (7 nuevos: cupo, carrera de arranques, liberación del
  cupo, apagado, huérfanas, rate-limit, 415).

### Corregido

- Errores de cliente de Fastify (415, 413, JSON malformado) devolvían 500;
  ahora conservan su código.
- Con Postgres, un id que no es UUID devolvía 500; ahora 404.

### Verificación real (Supabase)

- Loop Gemini vs Groq en curso → kill forzado del proceso → al reiniciar, la
  partida queda `ABORTED` ("server restarted").

## [Etapa 6] — 2026-12-21

Lanzador en la home y tiempo real propio por WebSocket: Portal (useportal.co)
dejó de funcionar y se reemplaza por un hub servido por el backend.

### Cambiado (tiempo real)

- **Backend como única fuente de difusión**: `@fastify/websocket` +
  `GameHub` (salas por partida, heartbeat, best-effort). Ruta
  `GET /games/:id/live`: envía el snapshot actual al conectar y luego cada
  jugada o desenlace; 4404 si la partida no existe.
- `POST /move` y `/ai-move` ahora difunden también (antes las jugadas manuales
  las publicaba el navegador).
- Frontend: `lib/live.ts` (`useGameLive`, reconexión con backoff 1→10 s);
  `GameView` solo escucha y conserva las reglas de versión (known+1 se
  aplica, salto → verificación por GET).
- Eliminados `@portalsdk/*`, `portalPublisher.ts`, `lib/portal.ts`,
  `PORTAL_API_KEY` y `NEXT_PUBLIC_PORTAL_API_KEY`. También las dependencias
  `@supabase/*` del backend, que no se usaban.

### Añadido (lanzador)

- Home: selector de modelo por color → "Iniciar partida IA" lleva a la vista
  de espectador; botón de partida manual.
- Vista de partida: nombres de los modelos por bando y botón
  "⏹ Detener partida IA". El snapshot incluye `whiteProviderId`/`blackProviderId`.

### Corregido

- Groq retiró `llama-3.3-70b-versatile` (404 `model_not_found`): ahora
  `openai/gpt-oss-120b`.
- `PostgresGameStore` con `prepare: false`, compatible con el pooler de
  Supabase (puerto 6543).

### Verificación real

- Gemini vs Groq por WebSocket: snapshot inicial, `1.e4 Nf6 2.e5 Ne4` en vivo,
  stop manual → `ABORTED` difundido. 58 tests (6 nuevos del hub y la ruta WS).

## [Etapa 5] — 2026-08-16

Persistencia en Postgres (Supabase, plan gratuito), historial de partidas y
estadísticas por modelo. La BD se elige por su SQL: las agregaciones (win-rate,
head-to-head) son queries naturales; 500MB gratis; auth gratis para la Etapa 7.

### Añadido (backend)

- `sql/schema.sql` + `PostgresGameStore` (postgres.js): conexión directa con
  `DATABASE_URL`; sin la variable, store en memoria (degradación elegante,
  igual que Portal). La BD nunca se expone al frontend.
- Interfaz `GameStore` extendida y ahora **asíncrona** (un store real no puede
  ser síncrono): `create/get/save` + `list({limit, offset, providerId,
  status})` y `stats()` (por provider: W/L/D/forfeits/jugadas medias;
  head-to-head; totales). Ambas implementaciones pasan la misma interfaz.
- `GameRecord` ampliado: `whiteProviderId`/`blackProviderId` (los fija
  `start-ai-loop`), `lastStatus`, `winner`, `finishedAt` y
  `moveReasonings` — **el razonamiento de cada jugada de IA ahora se
  persiste** (antes se descartaba; alimentará el replay).
  `gameService` fija winner/finishedAt en mates, tablas y desenlaces.
- Endpoints: `GET /games` (historial paginado con filtros), `GET /stats`,
  `GET /ai-providers`. Scripts: `scripts/migrate-db.ts` (aplica schema) y
  `scripts/test-db.ts` (integración real, con limpieza).
- Tests: 52 en total (nuevos: list/stats en memoria, winner vía gameService,
  razonamientos+providers persistidos por el orquestador).

### Añadido (frontend)

- `/games`: historial con filtros (modelo, estado), paginación y enlace a
  cada partida. `/stats`: tabla por modelo (win-rate, forfeits, media) y
  head-to-head. Nav: Nueva partida · Historial · Estadísticas.

### Verificación real

- Loop gemini-vs-groq en vivo: **mate real de Gemini en 6 jugadas**
  (`4.Ng5 Nh5 5.Qxh5 Na5 6.Qxf7#`) visible en el historial ("⚪ ganan
  blancas") y en estadísticas (gemini 100%, groq 0%).
- Pendiente del usuario: crear el proyecto Supabase, poner `DATABASE_URL`
  en `backend/.env` y correr `migrate-db.ts` + `test-db.ts` para activar la
  persistencia real (hasta entonces sigue en memoria).

## [Etapa 4] — 2026-08-16

Loop autónomo IA vs IA con publicación al canal de Portal desde el backend.

### Paso 0: Portal desde Node — VIABLE (verificado, no asumido)

`@portalsdk/core` es un cliente WebSocket de JS puro (partysocket, cero APIs
de navegador). Sondas reales con la clave publicable: import y conexión desde
Node (`connecting → ready`, identidad anónima minteada), `send()` con ack, y
**dos clientes Node: uno publicó y el otro recibió**. Nota: Portal no hace
eco al propio emisor (diseño), lo que inicialmente pareció un fallo.

### Añadido (backend)

- `src/realtime/portalPublisher.ts`: interfaz `GamePublisher` +
  `PortalGamePublisher` (@portalsdk/core desde Node, mismo sobre que el
  frontend) + `NullPublisher` (sin `PORTAL_API_KEY`, el loop corre sin
  difusión). `server.ts` ahora carga `.env` con `process.loadEnvFile()`.
- `src/ai/orchestrator.ts`: loop que alterna turnos (provider por color),
  aplica TODO por `gameService.applyMoveToGame`, y publica best-effort tras
  cada jugada — **un fallo de publish se loguea y la partida continúa**.
  Reintentos con `feedback` en el prompt (`AI_LOOP_MAX_ATTEMPTS`, 3);
  agotados → **FORFEIT** del bando. Salvaguardas: tope de jugadas
  (`AI_LOOP_MAX_MOVES`, 150) y tiempo (`AI_LOOP_MAX_DURATION_MS`, 30 min) →
  **ABORTED**. Ritmo observable (`AI_LOOP_DELAY_MS`, 2500). Un loop por
  partida; stop manual corta incluso con provider colgado (race contra
  AbortSignal) y fija ABORTED.
- `GameOutcome` en `GameRecord`/`GameState`: FORFEIT/ABORTED con `loser` y
  `reason`; estados terminales también para humanos (`applyMoveToGame`
  los respeta). Frontend: etiquetas y razón visibles.
- Endpoints: `POST /games/:id/start-ai-loop` (202 asíncrono; valida
  providers/partida), `POST /games/:id/stop-ai-loop` (200 idempotente),
  `GET /games/:id` ahora incluye `aiLoopRunning`. Con loop activo,
  `POST /move` y `/ai-move` → **409 `AI_LOOP_IN_PROGRESS`**; segundo
  start → 409 `LOOP_ALREADY_RUNNING`.
- 11 tests nuevos (49 en total): alternancia, reintento con feedback,
  FORFEIT (y bloqueo posterior), mate, topes, best-effort, stop con
  provider colgado, endpoints y 409s.

### Verificación real

- Loop `gemini vs groq`: Gemini jugó `1. e4` y el espectador del navegador
  la recibió por Portal **publicada desde el backend**; la clave de Groq
  volvió a dar 401 → 3 reintentos reales → **FORFEIT de negras con razón
  completa**, también visible en el espectador.
- Loop `gemini vs gemini` (demo, 6 jugadas): partida italiana correcta
  `1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6`, jugada a jugada en el espectador, y
  cierre por tope (`ABORTED — move limit reached (6 moves)`).

## [Etapa 3] — 2026-08-16

Adaptador de IA genérico y configurable. Sin loop automático, sin tocar
Portal. Cualquier servicio OpenAI-compatible se conecta agregando
configuración, sin código por proveedor.

### Añadido (backend)

- `src/ai/provider.ts`: interfaz `ChessAIProvider` + error tipado
  `AIProviderError` (`REQUEST_FAILED`, `TIMEOUT`, `EMPTY_RESPONSE`,
  `MALFORMED_RESPONSE`, `ILLEGAL_MOVE`) — nunca excepciones crudas.
- `src/ai/openaiCompatible.ts`: adaptador ÚNICO parametrizado por
  `baseURL`/`apiKeyEnvVar`/`model`/`supportsFunctionCalling`/`timeoutMs`
  (default 15s, AbortController). Con function calling: la lista de legales
  viaja como **enum del parámetro** del tool `play_move`; sin él: JSON
  estricto por prompt con parser tolerante a markdown. La respuesta se
  valida SIEMPRE contra `legalMoves` antes de aceptarse.
- `src/ai/providers.config.ts`: proveedores declarados por configuración.
  Configurados: `gemini` (Gemini 3.5 Flash Lite vía endpoint
  OpenAI-compatible) y `groq` (Llama 3.1 8B Instant), ambos con function
  calling y `timeoutMs: 45_000` (margen para thinking y picos de latencia;
  los 15s por defecto se quedaban cortos — ajuste hecho solo en config).
  Agregar uno nuevo = una entrada + su key en `.env`.
- `src/ai/registry.ts`: registro id → provider construido desde la config,
  inyectable para tests.
- `src/services/gameService.ts` (extracción): `applyMoveToGame()` compartido
  por `POST /move` y el nuevo endpoint — nunca HTTP interno; será la pieza
  que consuma el loop de la Etapa 4.
- `POST /games/:id/ai-move` (temporal): busca el provider, pide la jugada y
  la aplica por el mismo servicio del árbitro con defensa en profundidad.
  Errores mapeados: 400 `UNKNOWN_AI_PROVIDER`, 502 `AI_*`, 504 `AI_TIMEOUT`.
- `scripts/test-ai-move.ts`: script manual con llamadas reales (una por
  proveedor) sobre la posición 1.e4 e5 2.Nf3; carga `.env` con
  `process.loadEnvFile()`. `.env.example` añadido.
- 14 tests nuevos con HTTP mockeado (38 en total), incluida la **prueba de
  genericidad**: una tercera entrada ficticia sin function calling funciona
  sin tocar el adaptador.

### Verificación con proveedores reales

Script manual sobre 1.e4 e5 2.Nf3 (juegan negras; la canónica es Nc6):

- **Gemini 3.5 Flash Lite** ✅ — `Nc6` en 1493 ms.
  Razonamiento: "Defend the e5 pawn and develop a piece naturally."
- **Groq · Llama 3.1 8B Instant** ✅ — `Nc6` en 626 ms.
  Razonamiento: "Develop the knight to a good central square, supporting the
  e5 pawn."

Ambos eligieron la jugada canónica con razonamiento coherente. Nota del
camino: la primera pasada con Gemini 2.5 Flash dió timeout a los 15s
default y la key inicial de Groq dió 401 — ambos se resolvieron por
configuración/`.env` (timeout 45s y clave regenerada), sin tocar el
adaptador.

## [Etapa 2] — 2026-08-15

Tiempo real con Portal (useportal.co) y vista de espectador por link. El
árbitro sigue siendo el REST; Portal es solo difusión del resultado validado.

### Investigación previa (Paso 0)

- Leída la documentación de Portal completa: **no existe publicacion desde
  backend** (sin REST/webhooks/SDK de servidor). El patrón es publicar desde
  el cliente que mueve, justo después de que el árbitro confirme.
- Implicación anotada para la Etapa 3: las jugadas de las IAs tendrá que
  publicarlas algún cliente (el orquestador que las genere).

### Añadido (frontend)

- `@portalsdk/core` + `@portalsdk/react`; cliente Portal en **modo anónimo**
  (clave publicable `NEXT_PUBLIC_PORTAL_API_KEY`, sin token — la auth llega
  en etapa posterior). Sin clave, la app degrada a REST puro con aviso.
- `lib/portal.ts`: cliente singleton + canal `game:{id}` por partida.
- `components/GameView.tsx`: motor compartido jugador/espectador:
  - Estado inicial SIEMPRE por `GET /games/:id` (espectador a mitad de
    partida pinta el estado actual, no espera eventos).
  - Al recibir un evento del canal: se pinta solo si la versión
    (`moveHistory.length`) es exactamente `known + 1`; versiones menores
    (eco propio, backfill) se ignoran; salto sospechoso (> +1) descarta el
    evento y re-verifica con GET — el canal es entrada no confiable.
  - Tras cada jugada válida se publica el snapshot COMPLETO devuelto por
    `POST /move` (sin reconstruir en cliente), excepto `legalMoves`
    (campo más pesado y sin uso en receptores; Portal limita el contenido
    a 2KB por mensaje).
- `/game/[id]/watch`: vista de espectador de solo lectura — mismo tablero,
  mismo canal, drag&drop desactivado, enlace compartible.
- Badges de estado del canal (en vivo / conectando / reconectando /
  degradado / bloqueado) y de modo espectador.
- `.env.example` commiteable (`.env.local` sigue ignorado).

### Verificación

- `next build` limpio; ambas rutas compiladas.
- En navegador real con dos pestañas (jugador + espectador) conectadas con
  clave real de Portal: conexión `ready` en ambas, dos jugadas consecutivas
  (`1. e3 e5`) propagadas del jugador al espectador sin recarga, con turnos
  y PGN sincronizados.

## [Etapa 1.5] — 2026-08-15 · `a59c3f4`

Frontend mínimo para visualizar y jugar manualmente contra el árbitro.

### Añadido (frontend)

- Proyecto Next.js 16 + TypeScript (App Router, sin Tailwind/ESLint) en
  `frontend/`, con **react-chessboard 5** para el tablero, en el
  **puerto 3001** (el 3000 lo ocupa el backend).
- `/` crea una partida vía `POST /games` y redirige a `/game/[id]`: el id vive
  en la URL (refresh y links directos funcionan; la ruta quedará lista para el
  modo espectador de la Etapa 2).
- `/game/[id]`: tablero controlado por el FEN del servidor — arrastre de piezas
  → jugada en UCI → `POST /games/:id/move` → el tablero se redibuja solo con
  la respuesta del backend. Jugada ilegal: la pieza vuelve a su casilla y se
  muestra el mensaje de error del árbitro.
- Bajo el tablero: turno, estado (jaque/mate/tablas/ahogado) y PGN.
- Promociones con coronación automática a dama (`e7e8q`).
- URL del backend configurable vía `NEXT_PUBLIC_API_URL`
  (default `http://localhost:3000`).
- `README.md` del frontend con puesta en marcha y variables de entorno.

### Añadido (backend)

- CORS con `@fastify/cors`: origen configurable vía `CORS_ORIGIN`
  (default `http://localhost:3001`), + test de la cabecera.

### Verificación

- `next build` limpio con typecheck.
- Flujo completo probado en navegador real: creación → redirección → juego por
  arrastre → PGN/turno actualizándose jugada a jugada (24 tests backend en verde).

## [Etapa 1] — 2026-08-15 · `f00c290`

Núcleo del backend: motor de ajedrez arbitrado, sin IA ni tiempo real.

### Añadido (backend)

- Proyecto Node.js + TypeScript con **Fastify** en `backend/` y **chess.js**
  como árbitro: ninguna jugada se aplica sin pasar por la validación del motor.
- Endpoints REST:
  - `POST /games` → partida nueva con id **UUID v4** y FEN inicial.
  - `POST /games/:id/move` → valida jugada en **SAN o UCI** y la aplica;
    el estado nunca se modifica si es ilegal.
  - `GET /games/:id` → FEN, PGN, turno, estado (`ACTIVE`/`CHECK`/`CHECKMATE`/
    `STALEMATE`/`DRAW`), jugadas legales.
- `GameStore` como **interfaz** (`create`/`get`/`save`) con implementación en
  memoria intercambiable sin tocar las rutas; guarda el historial en SAN
  (serializable, reconstruible).
- Errores uniformes `{ error, message }`: `ILLEGAL_MOVE`, `GAME_ALREADY_OVER`,
  `INVALID_REQUEST`, `GAME_NOT_FOUND`, `INTERNAL_ERROR`.
- **23 tests Vitest**: crear partida, jugadas legales/ilegales (SAN y UCI),
  jaque mate (mate del pastor), tablas por ahogado (Sam Loyd), promoción UCI,
  inmutabilidad ante ilegales, store en memoria.
- `README.md` del backend con endpoints, errores y decisiones de diseño.

## Próximas etapas

Ver [docs/plan.md](docs/plan.md).
