# AI Chess — Backend (Etapa 1)

API REST que actúa como **árbitro de ajedrez**: mantiene el estado de partidas
con [chess.js](https://github.com/jhlywa/chess.js) y **nunca confía en que el
cliente genere jugadas legales** — toda jugada pasa por la validación del motor.

Esta etapa no incluye ni IAs, ni tiempo real, ni frontend. Solo el núcleo del motor.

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

Variables de entorno (opcionales): `PORT` (por defecto `3000`) y `HOST`
(por defecto `0.0.0.0`).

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

### Formato de respuesta (los tres endpoints devuelven lo mismo)

```jsonc
{
  "id": "3f8b2c1e-...",          // UUID v4
  "createdAt": "2026-08-15T...",
  "fen": "rnbqkbnr/pppp...",     // posición actual
  "pgn": "1. e4 e5 2. Nf3",      // historial en PGN
  "turn": "b",                   // "w" | "b"
  "status": "ACTIVE",            // ACTIVE | CHECK | CHECKMATE | STALEMATE | DRAW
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
| 400  | `GAME_ALREADY_OVER`  | La partida terminó (mate, tablas, ahogado...)     |
| 400  | `INVALID_REQUEST`    | El cuerpo no cumple el schema (falta `move`, ...) |
| 404  | `GAME_NOT_FOUND`     | No existe partida con ese id                      |
| 404  | `UNKNOWN_AI_PROVIDER`| `providerId` no está declarado en la config       |
| 502  | `AI_REQUEST_FAILED`  | Red/HTTP/ falta la API key del proveedor          |
| 502  | `AI_EMPTY_RESPONSE` / `AI_MALFORMED_RESPONSE` | El modelo no respondió algo utilizable |
| 502  | `AI_ILLEGAL_MOVE`    | La jugada del modelo no está en la lista de legales (tablero intacto) |
| 504  | `AI_TIMEOUT`         | El proveedor no respondió dentro del timeout      |
| 500  | `INTERNAL_ERROR`     | Error inesperado del servidor                     |

## Proveedores de IA (Etapa 3)

Cualquier servicio que hable el protocolo **OpenAI-compatible chat
completions** se conecta agregando UNA entrada a
`src/ai/providers.config.ts` + su API key en `.env` (copiada de
`.env.example`). No se escribe código por proveedor: el adaptador único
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

Endpoint temporal de prueba:

```bash
curl -X POST http://localhost:3000/games/<id>/ai-move \
  -H "Content-Type: application/json" \
  -d '{"providerId": "gemini"}'
```

Script manual (llamadas reales, una por proveedor configurado):

```bash
npx tsx scripts/test-ai-move.ts
```

Los tests (`npm test`) mockean todo el HTTP: nunca se gasta cuota real.

## Tests

```bash
npm test
```

Cobertura (Vitest, 38 tests):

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
  ausente, endpoint `/ai-move` (aplicar/502/504/404) y genericidad con una
  tercera entrada de configuración ficticia.

Los tests usan `app.inject()` de Fastify: peticiones HTTP simuladas sin abrir
puertos, cada suite con su app y su store aislados.

## Estructura

```
backend/
├── src/
│   ├── server.ts              # entry point: escucha en el puerto
│   ├── app.ts                 # construye la app Fastify (testeable con inject)
│   ├── routes/
│   │   └── games.routes.ts    # POST /games · /move · /ai-move · GET /games/:id
│   ├── services/
│   │   ├── gameStore.ts       # interfaz GameStore + InMemoryGameStore
│   │   └── gameService.ts     # aplicar jugada (servicio interno compartido)
│   ├── ai/
│   │   ├── provider.ts        # ChessAIProvider + AIProviderError tipado
│   │   ├── openaiCompatible.ts# adaptador único, parametrizado por config
│   │   ├── providers.config.ts# declarar proveedores aquí (no código)
│   │   └── registry.ts        # registro id → provider desde la config
│   ├── chess/
│   │   └── gameState.ts       # wrapper de chess.js: SAN/UCI, snapshot, estado
│   └── types.ts               # tipos compartidos (GameState, GameRecord, ...)
├── scripts/
│   └── test-ai-move.ts        # manual: una llamada real por proveedor
└── tests/
```

### Decisiones de diseño

- **Fastify** sobre Express: validación de entrada con JSON Schema integrada
  (encaja con la filosofía de árbitro: validar en la capa HTTP antes de tocar
  el motor), soporte TypeScript de primera clase y manejo de errores más limpio.
- **Vitest** sobre Jest: soporte nativo de TypeScript y ESM sin configuración
  (chess.js es ESM) y modo watch mucho más rápido.
- **`GameStore` es una interfaz** (`create` / `get` / `save`) con la
  implementación en memoria como una más de las posibles. Cuando llegue la
  persistencia real (Redis, SQLite...) se implementa la interfaz y las rutas
  no cambian.
- **El store guarda el historial en SAN**, no objetos del motor: es
  serializable tal cual y la partida se reconstruye replaneando las jugadas.
- **Todo pasa por chess.js**: la API nunca asume que una jugada es legal; el
  motor la valida y, si es ilegal, el estado no se modifica.
- **Estado en memoria**: al reiniciar el proceso las partidas se pierden.
  Aceptable en la Etapa 1; la interfaz `GameStore` existe precisamente para
  cambiarlo después sin tocar el resto.

## Qué NO incluye esta etapa

Sin IAs (Gemini/DeepSeek vendrán después), sin tiempo real (Portal), sin
frontend y sin persistencia entre reinicios.
