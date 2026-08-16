# AI Chess — Frontend (Etapas 1.5 + 2)

Tablero para jugar contra el backend árbitro (`../backend`) con difusión en
tiempo real vía [Portal](https://useportal.co/) y vista de espectador
compartible. El árbitro sigue siendo el REST: Portal es solo el canal de
difusión del resultado ya validado.

## Requisitos

- El backend corriendo: `cd ../backend && npm install && npm run dev`
  (escucha en `http://localhost:3000`)
- Node.js ≥ 20
- Una app en [useportal.co](https://useportal.co/) con su clave publicable
  (opcional: sin ella la app funciona vía REST con aviso de "tiempo real
  deshabilitado")

## Desarrollo

```bash
cd frontend
npm install
cp .env.example .env.local   # y rellena tu clave de Portal
npm run dev                  # http://localhost:3001
```

Usa el puerto **3001** porque el 3000 lo ocupa el backend.

## Variables de entorno

| Variable                   | Default                  | Para qué                                        |
| -------------------------- | ------------------------ | ----------------------------------------------- |
| `NEXT_PUBLIC_API_URL`      | `http://localhost:3000`  | URL del backend; configúrala al desplegar       |
| `NEXT_PUBLIC_PORTAL_API_KEY` | —                      | Clave PUBLICABLE de Portal (`pk_...`)           |

Ojo: las variables `NEXT_PUBLIC_` se incrustan en el bundle en tiempo de
*build* — al desplegar hay que rebuild con ellas presentes. Si el frontend se
sirve desde otro origen, el backend también necesita `CORS_ORIGIN` (ver
`../backend/README.md`).

## Rutas

- **`/`** — crea una partida (`POST /games`) y redirige a `/game/[id]`.
- **`/game/[id]`** — vista de juego: drag&drop → jugada en UCI al árbitro →
  el snapshot de la respuesta se publica al canal `game:{id}`. Jugada ilegal:
  la pieza vuelve a su casilla y se muestra el mensaje del backend. Enlace
  para compartir la vista de espectador.
- **`/game/[id]/watch`** — espectador: mismo tablero, mismo canal, sin
  drag&drop. El estado inicial llega por `GET /games/:id` (entra a mitad de
  partida y pinta el estado actual); las jugadas siguientes llegan por el
  canal.

## Cómo funciona el tiempo real

Portal solo permite publicar desde clientes (no hay API de servidor — verificado
en su documentación). El flujo:

1. El navegador que mueve envía `POST /games/:id/move` (el árbitro valida).
2. Si responde 200, ese mismo navegador publica al canal `game:{id}` el
   snapshot COMPLETO que devolvió el backend — sin reconstruir nada. Se omite
   `legalMoves` (campo más pesado, sin uso en receptores, límite de 2KB por
   mensaje en Portal).
3. Los demás navegadores reciben el evento con `useChannel` y aplican un
   chequeo de sanidad: versión = `moveHistory.length`; se pinta solo si es
   exactamente `known + 1`; si la versión es menor (eco/backfill) se ignora;
   si hay un salto sospechoso (> +1) se ignora el evento y se re-verifica con
   `GET /games/:id` — el árbitro nunca deja de ser la fuente de verdad.

Los badges muestran el estado del canal (en vivo / reconectando… / degradado).
La reconexión se cura sola: backfill del canal + chequeo de versión.

## Estructura

```
frontend/
├── app/
│   ├── layout.tsx              # html + metadata
│   ├── page.tsx                # crea partida y redirige a /game/[id]
│   ├── game/[id]/page.tsx      # jugar (drag&drop + publish)
│   ├── game/[id]/watch/page.tsx# espectador (solo lectura)
│   └── globals.css             # estilos mínimos
├── components/
│   └── GameView.tsx            # motor compartido: GET inicial, canal,
│                               #   chequeo de versión, drag/publish opcional
└── lib/
    ├── api.ts                  # cliente REST tipado (NEXT_PUBLIC_API_URL)
    └── portal.ts               # cliente Portal anónimo + canal game:{id}
```
