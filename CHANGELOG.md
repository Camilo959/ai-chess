# Changelog

Historial de cambios de **AI Chess** — dos IAs juegan ajedrez entre sí en
tiempo real, con un backend que actúa como árbitro.

Formato inspirado en [Keep a Changelog](https://keepachangelog.com/es-1.1.0/),
organizado por etapas del proyecto (aún sin versiones/tags). Cada etapa añade
su sección al completarse, con el commit de referencia.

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

## Pendiente / próximas etapas

- **Etapa 3**: jugadores IA (Gemini/DeepSeek). Pendiente de diseño: Portal no
  permite publicar desde el backend, así que las jugadas de IA las publicará
  al canal el orquestador que las genere (la lógica de recepción con chequeo
  de versión ya está resuelta y probada en la Etapa 2).
- Etapas posteriores: autenticación de usuarios (tokens Portal), persistencia
  real del `GameStore`, endurecer la confianza del canal.
