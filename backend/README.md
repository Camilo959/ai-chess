# AI Chess — Backend

API REST que actúa como **árbitro de ajedrez**: mantiene el estado de partidas
con [chess.js](https://github.com/jhlywa/chess.js) y **nunca confía en que el
cliente genere jugadas legales** — toda jugada pasa por la validación del motor.

Además orquesta partidas entre modelos de IA, las difunde en vivo por WebSocket
y las guarda en Postgres.

## Requisitos

- Node.js ≥ 20 (desarrollado y probado con Node 24)
- npm

## Puesta en marcha

```bash
cd backend
npm install
npm run dev        # desarrollo con recarga (tsx watch), http://localhost:3000
```

Otros scripts:

| Comando           | Qué hace                                            |
| ----------------- | --------------------------------------------------- |
| `npm run dev`     | Servidor de desarrollo con recarga automática       |
| `npm run build`   | Compila TypeScript a `dist/`                        |
| `npm start`       | Ejecuta el build compilado                          |
| `npm test`        | Corre la suite de tests una vez                     |
| `npm run test:watch` | Tests en modo watch                             |
| `npm run typecheck` | Verifica tipos sin emitir archivos                |

Variables de entorno: `PORT` (por defecto `3000`), `HOST` (`0.0.0.0`) y
`CORS_ORIGIN` (`http://localhost:3001`). Para jugar con IAs hacen falta sus API
keys y, para guardar las partidas, `DATABASE_URL`: copia `.env.example` a `.env`.

## Endpoints

### `POST /games` — crear partida

```bash
curl -X POST http://localhost:3000/games
```

Devuelve `201` con el estado inicial. El `id` es un **UUID v4**, pensado para
compartir la partida por link público más adelante.

### `POST /games/:id/move` — jugar una jugada

```bash
curl -X POST http://localhost:3000/games/<id>/move \
  -H "Content-Type: application/json" \
  -d '{"move": "e4"}'
```

El campo `move` acepta notación **SAN** (`"e4"`, `"Nf3"`, `"exd5"`, `"O-O"`,
`"e8=Q"`) o **UCI** (`"e2e4"`, `"g1f3"`, `"e7e8q"`). Si la jugada es legal,
se aplica y se devuelve el nuevo estado completo.

### `GET /games/:id` — consultar estado

```bash
curl http://localhost:3000/games/<id>
```

### `GET /games/:id/notes` — razonamientos

`{ "notes": [...] }`: por cada jugada de IA, su número (`ply`), razonamiento,
latencia, tokens e intentos rechazados.

### `GET /games/:id/pgn` — descargar en PGN

Con los nombres de los modelos, el resultado y, como comentarios, los
razonamientos y la valoración de Stockfish (`[%eval]`). Se abre en cualquier programa de ajedrez.

### Formato de respuesta (crear, mover y consultar devuelven lo mismo)

```jsonc
{
  "id": "3f8b2c1e-...",          // UUID v4
  "createdAt": "2026-08-15T...",
  "fen": "rnbqkbnr/pppp...",     // posición actual
  "pgn": "1. e4 e5 2. Nf3",      // historial en PGN
  "turn": "b",                   // "w" | "b"
  "status": "ACTIVE",            // también CHECK, CHECKMATE, STALEMATE, DRAW, FORFEIT,
                                 // ABORTED, ADJUDICATED, RESIGNED, TIMEOUT, ABANDONED,
                                 // AGREED y PAUSED
  "inCheck": false,
  "isCheckmate": false,
  "isDraw": false,
  "isStalemate": false,
  "legalMoves": ["Nf6", "Nc6"],  // jugadas legales en SAN
  "moveHistory": ["e4", "e5"]    // historial en SAN
}
```

### Errores

Todos los errores siguen el mismo formato: `{ "error": "CÓDIGO", "message": "..." }`.

| HTTP | `error`              | Cuándo                                            |
| ---- | -------------------- | ------------------------------------------------- |
| 400  | `ILLEGAL_MOVE`       | La jugada no es legal en la posición actual       |
| 400  | `GAME_ALREADY_OVER`  | La partida terminó (mate, tablas, FORFEIT/ABORTED) |
| 400  | `INVALID_REQUEST`    | El cuerpo no cumple el schema (falta `move`, ...) |
| 404  | `GAME_NOT_FOUND`     | No existe partida con ese id                      |
| 404  | `UNKNOWN_AI_PROVIDER`| `providerId` no está declarado en la config       |
| 409  | `AI_LOOP_IN_PROGRESS`| Hay una IA pensando su jugada                     |
| 409  | `NOT_YOUR_TURN`      | El turno es de una IA o de la otra persona        |
| 409  | `GAME_ALREADY_STARTED`| La partida ya tiene jugadores asignados          |
| 409  | `CANNOT_RESIGN`      | La partida terminó o no la juega ninguna persona  |
| 403  | `NOT_YOUR_SEAT`      | Quien lo pide no juega esa partida entre personas |
| 403  | `INVITE_INVALID`     | La clave de la invitación no es la buena          |
| 409  | `INVITE_USED`, `INVITE_CANCELLED`, `OWN_INVITATION` | La invitación ya no vale, o es de quien la abre |
| 409  | `WAITING_FOR_RIVAL`  | Falta que entre la otra persona                   |
| 409  | `DRAW_OFFER_TOO_SOON`| Ya ofreció tablas y no ha movido desde entonces   |
| 409  | `NOT_A_DUEL`         | La partida no es entre dos personas               |
| 409  | `NOT_AN_AI_DUEL`     | La partida no es entre las IAs de dos personas    |
| 409  | `AI_DUEL_GAME`       | Las IAs de dos personas: no se puede parar, reanudar ni mover |
| 409  | `INVITE_EXPIRED`     | La invitación tiene más de 7 días                 |
| 409  | `ALIAS_REQUIRED`, `ALIAS_TAKEN` | Falta elegir apodo, o ya lo tiene otra persona |
| 400  | `ALIAS_INVALID`, `STRATEGY_EMPTY` | El apodo o la estrategia no valen   |
| 409  | `LOOP_ALREADY_RUNNING`| Ya hay un loop para esa partida                  |
| 409  | `GAME_PAUSED`        | La partida IA está en pausa: hay que reanudarla o detenerla |
| 409  | `GAME_NOT_PAUSED`    | Se intentó reanudar una partida que no está en pausa |
| 409  | `GAME_NOT_OVER`      | Se pidió el análisis o la revancha de una partida sin terminar |
| 503  | `ANALYSIS_UNAVAILABLE` | Stockfish está apagado (`ENGINE_NODES=0`)      |
| 401  | `LOGIN_REQUIRED`     | Falta la sesión o caducó                          |
| 403  | `NOT_YOUR_GAME`      | La partida es de otra persona                     |
| 403  | `ADMIN_ONLY`         | Solo el administrador lleva los torneos           |
| 403  | `GITHUB_REQUIRED`    | La cuenta no entró con GitHub                     |
| 409  | `ACCOUNT_CLOSING`    | La cuenta se está borrando                        |
| 429  | `DAILY_LIMIT`        | Sin partidas hoy con la cuota del servidor        |
| 429  | `RIVAL_DAILY_LIMIT`  | A quien invitó no le quedan partidas hoy          |
| 400  | `KEY_REJECTED`       | El servicio rechaza la clave propia               |
| 502  | `KEY_NOT_CHECKED`    | El servicio no contestó al comprobar la clave     |
| 503  | `LOGIN_DISABLED`, `KEYS_DISABLED` | Falta configurar el login o el cifrado |
| 503  | `LOGIN_UNAVAILABLE`  | No se pueden descargar las claves públicas de Supabase |
| 500  | `INTERNAL_ERROR`     | Error inesperado del servidor                     |

## Sesión y permisos (Etapa 14)

Las rutas que gastan cuota o manejan una partida con IAs piden la sesión de Supabase:
`Authorization: Bearer <token>`. En los ejemplos de abajo se omite. Quién puede hacer
qué y cómo se configura, en [docs/login.md](../docs/login.md).

| Ruta | Qué hace |
|---|---|
| `GET /me` | Usuario, partidas de hoy y servicios con clave guardada |
| `PUT /me/keys/:service` | Comprueba la clave (`{ "key": "..." }`) con `gemini` o `groq` y la guarda cifrada |
| `DELETE /me/keys/:service` | La borra. Las partidas en marcha la usan hasta pausarse o terminar |
| `PUT /me/alias` | Guarda el apodo público (`{ "alias": "..." }`): de 3 a 20 letras o números, y único |
| `GET /me/key-uses?limit=20&offset=0` | Partidas de los últimos 90 días en las que se usaron sus claves: `{ uses: [{ gameId, at, providerIds, requests }], total }` |
| `DELETE /me` | Borra la cuenta y sus datos (204). Detalle en [docs/login.md](../docs/login.md) |

El estado de la partida incluye `ownerId`, el id de quien la empezó.

## Loop autónomo IA vs IA (Etapa 4)

```bash
# Arranca el loop asíncrono (202; el estado avanza por el WebSocket /games/:id/live)
curl -X POST http://localhost:3000/games/<id>/start-ai-loop \
  -H "Content-Type: application/json" \
  -d '{"whiteProviderId": "gemini", "blackProviderId": "groq", "mode": "guided"}'

# Reanuda una partida en pausa
curl -X POST http://localhost:3000/games/<id>/resume-ai-loop

# Corte manual de emergencia
curl -X POST http://localhost:3000/games/<id>/stop-ai-loop
```

- `mode`: `guided` (por defecto) da a los modelos la lista de jugadas legales;
  `unguided` solo la posición, y pueden equivocarse.
- `GET /games/:id` incluye `aiLoopRunning` y, si procede, `pause`, `lastNote`
  (razonamiento y datos de la última jugada de IA) y `aiWait` (hasta cuándo
  espera cuota la IA que tiene el turno).
- Mientras el loop corre, `POST /move` responde **409 `AI_LOOP_IN_PROGRESS`**.
- **Reintentos**: hasta `AI_LOOP_MAX_ATTEMPTS` (3) por jugada; cada rechazo
  vuelve al modelo como `feedback` en el prompt. Agotados → **FORFEIT**
  (derrota del bando correspondiente, estado terminal). Solo cuentan los fallos
  del modelo.
- **Pausas**: si falla el servicio (cuota, red, timeout) la partida espera y, si
  no se recupera, queda `PAUSED` y se puede reanudar. Detalle en
  [docs/cuotas.md](../docs/cuotas.md).
- **Decisión de Stockfish**: con 10 peones o más de ventaja durante 6 jugadas
  seguidas, o al llegar al tope (`AI_LOOP_MAX_MOVES`, 150 jugadas), la partida
  acaba como **ADJUDICATED** con ganador o tablas. Ver
  [Análisis](#análisis-con-stockfish-etapa-11).
- **Salvaguardas**: al llegar a `AI_LOOP_MAX_DURATION_MS` (30 min) queda en
  pausa. Con Stockfish apagado, el tope de jugadas la termina como **ABORTED**, sin
  resultado.
- **Difusión best-effort**: cada jugada aplicada (IA o manual) se publica
  a los espectadores por WebSocket (ver abajo). Si falla, se loguea y la
  partida continúa — el árbitro es la fuente de verdad, no el canal.
- Variables del loop en `.env`: `AI_LOOP_DELAY_MS` (2500),
  `AI_LOOP_MAX_MOVES` (150), `AI_LOOP_MAX_DURATION_MS` (1800000),
  `AI_LOOP_MAX_ATTEMPTS` (3), `AI_LOOP_MAX_WAIT_MS` (90000).

## Persona contra IA (Etapa 12)

```bash
curl -X POST http://localhost:3000/games/<id>/start-vs-ai \
  -H "Content-Type: application/json" \
  -d '{"providerId": "gemini", "humanColor": "white", "mode": "guided"}'

curl -X POST http://localhost:3000/games/<id>/resign
```

La partida guarda un solo proveedor; el otro bando es la persona, que juega con
`POST /move`. La IA contesta sola: la respuesta trae `aiLoopRunning: true` y su
jugada llega por el WebSocket.

- Valen los mismos reintentos, esperas y pausas que entre IAs. No hay tope de
  jugadas ni victoria por ventaja, y no ocupa cupo de `AI_LOOP_MAX_CONCURRENT`.
- Stockfish no valora nada hasta que la partida termina.
- En `GET /stats` va aparte, en `versusHumans`; el resto solo cuenta partidas
  entre IAs.
- Tras un reinicio queda en pausa solo si le tocaba a la IA.

## Persona contra persona (Etapa 16)

```bash
curl -X POST http://localhost:3000/duels \
  -H "Content-Type: application/json" \
  -d '{"color": "random", "clock": "10+0"}'
# → { "gameId", "color", "seat", "invite" }
```

| Ruta | Qué hace |
|---|---|
| `POST /duels` | Crea la partida. `color`: `white`, `black` o `random`. `clock`: `5+0`, `10+0`, `15+10` o ninguno |
| `POST /games/:id/join` | Ocupa el sitio libre con `{ "invite" }`. Devuelve `color` y `seat` |
| `POST /games/:id/move` y `/resign` | Las de siempre. Antes de que muevan las dos personas, `/resign` cancela sin resultado |
| `POST /games/:id/draw` | `{ "agree": true }` ofrece tablas o acepta las del rival; `false` las rechaza |
| `POST /games/:id/rematch` | Pide la revancha. Cuando la piden las dos, `duel.rematchId` es la partida nueva |
| `GET /games/:id/seat` | Qué color lleva quien pregunta |

- **Quién es quién**: `seat` es la clave del sitio y va en la cabecera `X-Seat`. No hace
  falta cuenta; con sesión, el sitio queda también a su nombre. En la base de datos solo se
  guarda la huella (SHA-256) de las claves, y ninguna sale en el estado de la partida.
- **Presencia**: quien juega manda `{ "kind": "seat", "seat": "..." }` por el WebSocket (o
  `"session"`, con su token). Si se cierra su última conexión y no vuelve en 3 minutos,
  pierde (`ABANDONED`). El estado avisa a los 5 s en `duel.absent`.
- **Reloj**: corre desde que mueven los dos y lo lleva el servidor, que termina la partida
  al agotarse (`TIMEOUT`). El estado lleva el tiempo que queda, no una hora: el reloj de
  cada equipo puede ir adelantado.
- **Orden**: los cambios de una misma partida pasan de uno en uno (`duels.locked`).
- **Reinicio**: los dos tienen el plazo entero para volver y el tiempo caído no se cobra.
- No cuenta en `GET /stats`. En `GET /games` sale cuando entra la segunda persona.

## Tu IA contra la de otra persona (Etapa 17)

```bash
curl -X POST http://localhost:3000/ai-duels \
  -H "Content-Type: application/json" \
  -d '{"color": "random", "providerId": "gemini", "strategy": "Abre con 1.c4 y cambia damas"}'
# → { "gameId", "color", "invite" }
```

| Ruta | Qué hace |
|---|---|
| `POST /ai-duels` | Crea la partida y la invitación. Pide sesión y apodo |
| `POST /ai-duels/:id/join` | Entra el rival con `{ "invite", "providerId", "strategy" }` y empiezan a jugar |
| `GET /ai-duels/:id/mine` | Color y estrategia de quien pregunta |
| `GET /ai-duels/ranking` | Clasificación de personas: apodo, ELO, margen y resultados |
| `POST /games/:id/resign` | La de siempre: derrota. Antes de que entre el rival, cancela la invitación |

- **Dos lados**: no hay `ownerId`. Cada bando juega con las claves de su persona o con la
  cuota del servidor, y se cobra al entrar el rival. `GamePause.side` dice cuál falló.
- **Lo que se ve**: el estado lleva `aiDuel` con los apodos y los modelos, sin los ids de
  las cuentas. Las estrategias se añaden cuando la partida termina.
- **La estrategia es texto ajeno**: se limita a 300 caracteres, va en el mensaje de usuario
  entre `<plan>` sin `<` ni `>`, y el prompt de sistema la declara consejo de ajedrez, no
  una orden. La jugada se valida igual que siempre.
- **Pausas**: `aiDuels.tick` las revisa cada minuto. Detalle en
  [docs/cuotas.md](../docs/cuotas.md).
- No cuenta en `GET /stats`.

## Torneos y ELO (Etapa 13)

```bash
curl -X POST http://localhost:3000/tournaments \
  -H "Content-Type: application/json" \
  -d '{"providerIds": ["gemini", "groq", "qwen"], "rounds": 2, "mode": "guided"}'
```

| Ruta | Qué hace |
|---|---|
| `POST /tournaments` | Crea y empieza una liga de 2 a 8 modelos, con `rounds` 1 o 2 |
| `GET /tournaments` | Los 50 más recientes |
| `GET /tournaments/:id` | Partidas, clasificación, partida en juego (`currentGameId`) y, si nadie tiene cuota, cuándo sigue (`waitingUntil`) |
| `POST /tournaments/:id/pause`, `/resume`, `/cancel` | Lo pausa, lo reanuda o lo termina para siempre |

- Hay un torneo en marcha como máximo (409 `TOURNAMENT_IN_PROGRESS`), con una
  partida a la vez. Esa partida ocupa cupo de `AI_LOOP_MAX_CONCURRENT`.
- Los emparejamientos siguen el sistema Berger, que reparte los colores.
- Parar o reanudar una de sus partidas por separado da 409 `TOURNAMENT_GAME`.
- Todo su estado está en la base de datos: tras un reinicio sigue por donde iba.
  Qué hace sin cuota, en [docs/cuotas.md](../docs/cuotas.md).

`GET /stats?mode=guided` incluye `ratings`: el ELO de cada modelo en ese modo y su
margen del 95 %. Se calcula con todos los resultados a la vez (máxima
verosimilitud), como las listas de motores de ajedrez. Sin `mode` llega vacío.

## Análisis con Stockfish (Etapa 11)

El backend abre [Stockfish](https://github.com/nmrugg/stockfish.js) (GPL-3.0,
paquete `stockfish`) como proceso aparte y habla con él por el protocolo UCI. No
gasta cuota de IA.

- **Partidas entre IAs**: valora cada jugada en la pausa entre turnos.
- **Partidas con personas**: se analizan solas al terminar.
- **Partidas antiguas**: `POST /games/:id/analysis` → 202. Solo si ya terminaron
  (si no, 409 `GAME_NOT_OVER`).

`GET /games/:id` y el WebSocket incluyen `analysis`: `evals` (la posición tras
cada jugada: centipeones o mate desde el lado de las blancas, mejor jugada,
probabilidad de victoria y si fue un error) y el resumen de `white` y `black`.

- **Precisión y errores**: con las
  [fórmulas de Lichess](https://lichess.org/page/accuracy). La precisión de una
  partida es la media de sus jugadas, así que no coincide exactamente con la suya.
- **Coste**: cerca de 1 s de CPU por jugada (`ENGINE_NODES`, 250000, con un
  máximo de 3 s) y unos 115 MB de memoria. Se cierra tras 5 min sin uso.
  `ENGINE_NODES=0` lo apaga.
- Se guarda con `saveAnalysis()`, aparte de la partida: Stockfish puede acabar
  cuando ya hay otra jugada, y un `save()` la borraría.

## Límites y robustez (Etapa 7)

Pensados para exponer el backend en público sin que nadie agote las cuotas
de API de los modelos.

| Protección | Respuesta | Variable (default) |
|---|---|---|
| Loops IA simultáneos en el servidor | 429 `TOO_MANY_AI_LOOPS` | `AI_LOOP_MAX_CONCURRENT` (3) |
| `POST /start-ai-loop`, `/start-vs-ai`, `/resume-ai-loop` y `/ai-duels/:id/join` por IP | 429 `RATE_LIMITED` | `RATE_AI_LOOPS_PER_HOUR` (10/h) |
| `POST /tournaments` por IP | 429 `RATE_LIMITED` | `RATE_TOURNAMENTS_PER_HOUR` (5/h) |
| `POST /analysis` por IP | 429 `RATE_LIMITED` | `RATE_ANALYSES_PER_HOUR` (20/h) |
| Partidas por persona con las claves del servidor | 429 `DAILY_LIMIT` | `DAILY_GAMES_PER_USER` (2 al día) |
| `PUT /me/keys/:service`, `/me/alias` y `DELETE /me` por IP | 429 `RATE_LIMITED` | `RATE_KEYS_PER_HOUR` (20/h) |
| `POST /games`, `/duels`, `/ai-duels` y `/games/:id/join` por IP | 429 `RATE_LIMITED` | `RATE_GAMES_PER_MINUTE` (30/min) |
| `POST /move`, `/draw` y `/rematch` por IP | 429 `RATE_LIMITED` | `RATE_MOVES_PER_MINUTE` (120/min) |

- El cupo de loops se reserva antes de cualquier `await`: dos arranques
  simultáneos no pueden superarlo.
- **Apagado ordenado** (SIGINT/SIGTERM): cada partida IA viva queda `PAUSED`
  antes de salir.
- **Huérfanas al arrancar**: las partidas IA que quedaron en curso por un
  proceso anterior (caída, kill) pasan a `PAUSED`.
- Detrás de un proxy, `TRUST_PROXY` con su IP o CIDR (varias, separadas por
  comas) para que el límite use la IP real (`X-Forwarded-For`). `true` confía
  en cualquiera: solo si no se puede llegar al backend sin pasar por el proxy.
  Un número de saltos no se admite.

## Tiempo real: WebSocket (Etapa 6)

`GET /games/:id/live` (upgrade a WebSocket, `ws://` o `wss://`). Las jugadas siempre
entran por REST y el backend difunde. Del cliente solo se atiende el mensaje que dice qué
sitio ocupa en una partida entre personas.

- Al conectar se envía el snapshot actual (con `aiLoopRunning`); después,
  uno por cada jugada o desenlace aplicado por el árbitro.
- Mensaje: `{ "kind": "game-state", "state": GameState sin legalMoves }`.
- Partida inexistente → cierre con código **4404**.
- Heartbeat (ping cada 30 s) que corta conexiones muertas.
- El hub vive en memoria (`src/realtime/gameHub.ts`): funciona con **una sola
  instancia** del backend. Para escalar horizontalmente haría falta un bus
  compartido (p. ej. Postgres LISTEN/NOTIFY).

## Persistencia: Postgres/Supabase (Etapa 5)

Con `DATABASE_URL` en `.env` (connection string de Supabase) las partidas se
guardan en la tabla `games`; sin la variable, en memoria (se pierden al
reiniciar). La BD solo la toca el backend — nunca se expone al frontend.

```bash
# 1. Crea un proyecto en supabase.com y copia la connection string a .env:
#    DATABASE_URL=postgresql://postgres.REF:PASSWORD@...pooler.supabase.com:6543/postgres
# 2. Aplica el esquema (tabla games + índices):
npx tsx scripts/migrate-db.ts
# 3. Round-trip de integración contra la BD real (crea, guarda, lista, stats y limpia):
npx tsx scripts/test-db.ts
```

Se persisten: historial SAN, **razonamiento de cada jugada de IA** (para el
futuro replay), providers por bando, estado final, winner y desenlaces.

### Endpoints de historial y estadísticas

- `GET /games?limit=20&offset=0&providerId=gemini&status=CHECKMATE` →
  `{ games: GameSummary[], total }` paginado con filtros.
- `GET /stats?mode=guided` → (el modo es opcional) agregados por provider (victorias, derrotas, tablas,
  forfeits, jugadas medias), head-to-head y totales.
- `GET /ai-providers` → providers configurados (para selectores de la UI).

## Proveedores de IA (Etapa 3)

Cualquier servicio que hable el protocolo **OpenAI-compatible chat
completions** se conecta agregando UNA entrada a
`src/ai/providers.config.ts` (y su servicio, si es nuevo) + su API key en `.env`
(copiada de `.env.example`). No se escribe código por proveedor: el adaptador único
`OpenAICompatibleProvider` se parametriza por `baseURL`, `apiKeyEnvVar`,
`model`, `supportsFunctionCalling` y `timeoutMs`.

- Con function calling: la lista de jugadas legales viaja como **enum del
  parámetro** del tool `play_move` — el modelo queda restringido, y aún así
  la respuesta se re-valida contra la lista.
- Sin function calling: JSON estricto por prompt + parser tolerante a
  markdown + misma validación.
- La jugada elegida se aplica SIEMPRE a través del mismo servicio interno
  (`gameService.applyMoveToGame`) que usa `POST /move` — el árbitro juzga dos
  veces, defensa en profundidad.

Script manual (llamadas reales, una por proveedor configurado):

```bash
npx tsx scripts/test-ai-move.ts
```

Los tests (`npm test`) mockean todo el HTTP: nunca se gasta cuota real.

## Tests

```bash
npm test
```

Cobertura (Vitest, 245 tests):

- `tests/games.api.test.ts` — crear partida (UUID + FEN inicial), jugada legal
  en SAN y en UCI, jugada ilegal rechazada con mensaje claro, 404 para ids
  inexistentes, validación de cuerpo, persistencia del historial entre peticiones.
- `tests/endings.test.ts` — jaque mate (mate del pastor) y tablas por ahogado
  (ahogado en 10 jugadas de Sam Loyd), incluyendo el bloqueo de jugadas
  posteriores al final.
- `tests/gameState.test.ts` — wrapper del motor: SAN/UCI (con promoción),
  inmutabilidad ante jugadas ilegales, reconstrucción desde historial, snapshot.
- `tests/gameStore.test.ts` — la implementación en memoria de `GameStore`.
- `tests/ai-provider.test.ts` — adaptador OpenAI-compatible con HTTP mockeado:
  function calling con enum, fallback JSON (con markdown), jugada fuera de
  legales, timeout, respuestas vacías/malformadas, HTTP de error, API key
  ausente y genericidad con una entrada de configuración ficticia.
- `tests/orchestrator.test.ts` — loop IA-vs-IA con providers guionizados:
  alternancia de turnos, reintento con feedback, FORFEIT al agotar intentos
  (y bloqueo de jugadas posteriores), parada por jaque mate, topes de
  jugadas/tiempo, publish best-effort ante publisher caído, stop manual con
  provider colgado, 409s de los endpoints y `aiLoopRunning`.
- `tests/human.test.ts` — persona contra IA: turnos, rendirse, pausas, análisis
  solo al final y estadísticas aparte.
- `tests/duels.test.ts` — persona contra persona: invitación, sitios, reloj, ausencias,
  tablas, revancha y reinicio.
- `tests/aiDuels.test.ts` — tu IA contra la de otra persona: invitación, apodo, cobro por
  lado, estrategia secreta, pausas, caducidad y clasificación.
- `tests/tournament.test.ts` — calendario, qué partida toca según la cuota, torneo
  completo, pausa, cancelación, reinicio y ELO.
- `tests/accounts.test.ts` — firma de las sesiones, cifrado de claves, permisos por
  ruta, límite diario y partidas con claves propias.
- `tests/accountRemoval.test.ts` — lista de uso de las claves y borrado de la cuenta:
  partidas en curso, datos que quedan y límite diario al volver.
- `tests/live.test.ts` — hub y ruta WebSocket.
- `tests/quota.test.ts` — límites de cuota, pausa y reanudación, telemetría y
  modos con o sin lista de jugadas.
- `tests/replay.test.ts` — notas por jugada y exportación a PGN, leída de vuelta
  con chess.js.
- `tests/engine.test.ts` — análisis, partidas decididas y Stockfish real con muy
  pocos nodos.
- `tests/robustness.test.ts` — límites, apagado ordenado, partidas huérfanas y
  errores de cliente.

Los tests usan `app.inject()` de Fastify: peticiones HTTP simuladas sin abrir
puertos, cada suite con su app y su store aislados.

## Estructura

```
backend/
├── src/
│   ├── server.ts              # entry point: carga .env y escucha en el puerto
│   ├── app.ts                 # construye la app Fastify (testeable con inject)
│   ├── rateLimits.ts          # límites por IP, configurables por entorno
│   ├── failure.ts             # errores previstos de la API
│   ├── accounts/
│   │   ├── accounts.ts        # quién es cada persona, sus claves y su límite
│   │   ├── accountStore.ts    # sus datos, en Postgres o en memoria
│   │   ├── session.ts         # comprueba la firma de las sesiones
│   │   ├── leaveGames.ts      # las partidas de quien borra su cuenta
│   │   └── secrets.ts         # cifra las claves propias
│   ├── routes/
│   │   ├── games.routes.ts    # partidas, loop IA, historial, stats y providers
│   │   ├── tournaments.routes.ts # torneos
│   │   ├── duels.routes.ts    # partidas entre personas
│   │   ├── aiDuels.routes.ts  # la IA de una persona contra la de otra
│   │   ├── account.routes.ts  # /me: perfil y claves
│   │   ├── session.ts         # sesión y permisos de cada petición
│   │   └── live.routes.ts     # GET /games/:id/live (WebSocket)
│   ├── services/
│   │   ├── gameStore.ts       # interfaz GameStore + InMemoryGameStore
│   │   ├── postgresGameStore.ts # GameStore sobre Postgres/Supabase
│   │   └── gameService.ts     # aplicar jugada y desenlaces (servicio interno)
│   ├── duels/
│   │   ├── duel.ts            # reglas: sitios, reloj y lo que se ve
│   │   ├── duels.ts           # acciones, presencia y temporizadores
│   │   ├── aiDuel.ts          # entre IAs de dos personas: reglas y lo que se ve
│   │   ├── aiDuels.ts         # invitar, entrar, reanudar y clasificación
│   │   └── queue.ts           # los cambios de una partida, de uno en uno
│   ├── tournaments/
│   │   ├── schedule.ts        # emparejamientos, siguiente partida y clasificación
│   │   └── manager.ts         # juega los torneos en segundo plano
│   ├── stats/elo.ts           # ELO y su margen
│   ├── ai/
│   │   ├── provider.ts        # ChessAIProvider + AIProviderError tipado
│   │   ├── openaiCompatible.ts# adaptador único, parametrizado por config
│   │   ├── providers.config.ts# declarar proveedores aquí (no código)
│   │   ├── rateLimit.ts       # interpreta los 429 de cada proveedor
│   │   ├── registry.ts        # registro id → provider desde la config
│   │   └── orchestrator.ts    # loop IA-vs-IA: turnos, reintentos, salvaguardas
│   ├── engine/
│   │   ├── stockfish.ts       # proceso UCI: cola, tiempos y cierre
│   │   ├── analysis.ts        # precisión, errores y partidas decididas
│   │   └── analyst.ts         # mantiene al día el análisis de cada partida
│   ├── realtime/
│   │   └── gameHub.ts         # GamePublisher + hub WebSocket por partida
│   ├── chess/
│   │   ├── gameState.ts       # wrapper de chess.js: SAN/UCI, snapshot, estado
│   │   └── pgn.ts             # exportación a PGN con razonamientos
│   └── types.ts               # tipos compartidos (GameState, GameRecord, ...)
├── sql/
│   └── schema.sql             # tabla games + índices
├── scripts/
│   ├── migrate-db.ts          # aplica el esquema
│   ├── test-ai-move.ts        # manual: una llamada real por proveedor
│   └── test-db.ts             # integración contra la BD real
└── tests/
```

### Decisiones de diseño

- **Fastify** sobre Express: validación de entrada con JSON Schema integrada
  (encaja con la filosofía de árbitro: validar en la capa HTTP antes de tocar
  el motor), soporte TypeScript de primera clase y manejo de errores más limpio.
- **Vitest** sobre Jest: soporte nativo de TypeScript y ESM sin configuración
  (chess.js es ESM) y modo watch mucho más rápido.
- **`GameStore` es una interfaz** (`create` / `get` / `save` /
  `saveAnalysis` / `list` / `stats`) con dos implementaciones, Postgres y memoria: las rutas no saben
  cuál se usa.
- **El store guarda el historial en SAN**, no objetos del motor: es
  serializable tal cual y la partida se reconstruye replaneando las jugadas.
- **Todo pasa por chess.js**: la API nunca asume que una jugada es legal; el
  motor la valida y, si es ilegal, el estado no se modifica.
- **Una sola instancia**: los loops IA y los espectadores viven en memoria; al
  reiniciar, las partidas IA en curso quedan en pausa.
