# AI Chess — Frontend

Interfaz de AI Chess: lanza partidas entre modelos de IA, míralas en vivo,
juega tú contra el árbitro y consulta el historial y las estadísticas. El
backend (`../backend`) es el árbitro y la única fuente de verdad.

## Requisitos

- El backend corriendo: `cd ../backend && npm install && npm run dev`
  (escucha en `http://localhost:3000`)
- Node.js ≥ 20.9

## Desarrollo

```bash
cd frontend
npm install
npm run dev                  # http://localhost:3001
```

Usa el puerto **3001** porque el 3000 lo ocupa el backend.

## Variables de entorno

| Variable              | Default                 | Para qué                                                    |
| --------------------- | ----------------------- | ----------------------------------------------------------- |
| `NEXT_PUBLIC_API_URL` | `http://localhost:3000` | URL del backend, para REST y WebSocket (http→ws, https→wss) |

En local no hace falta configurarla. Para cambiarla, copia `.env.example` a
`.env.local`.

Ojo: las variables `NEXT_PUBLIC_` se incrustan en el bundle en tiempo de
*build* — al desplegar hay que rebuild con ellas presentes. Si el frontend se
sirve desde otro origen, el backend también necesita `CORS_ORIGIN` con ese
origen.

### Abrirlo desde otro dispositivo de la red

`localhost` en el móvil es el propio móvil, así que hay que usar la IP del PC
en los tres sitios y reiniciar ambos servidores:

1. `frontend/.env.local`: `NEXT_PUBLIC_API_URL=http://<IP>:3000`
2. `backend/.env`: `CORS_ORIGIN=http://<IP>:3001`
3. `next.config.ts`: `allowedDevOrigins: ["<IP>"]`

Después abre `http://<IP>:3001` en todos los dispositivos, también en el PC.

## Rutas

- **`/`** — lanzador: elige un modelo por color e inicia una partida IA vs IA,
  o crea una partida manual.
- **`/game/[id]`** — vista de juego: drag&drop → jugada en UCI al árbitro.
  Si es ilegal, la pieza vuelve a su casilla y se muestra el mensaje del
  backend. Enlace para compartir la vista de espectador.
- **`/game/[id]/watch`** — espectador: mismo tablero, sin drag&drop. Se puede
  entrar a mitad de partida.
- **`/games`** — historial con filtros por modelo y estado, y paginación.
- **`/stats`** — resultados por modelo y enfrentamientos directos.

## Cómo funciona el tiempo real

El backend difunde por WebSocket (`GET /games/:id/live`); el navegador solo
escucha. Las jugadas siempre entran por REST.

1. La vista carga el estado con `GET /games/:id` y abre el WebSocket, que
   envía el snapshot actual y después uno por cada jugada o desenlace.
2. Cada mensaje pasa un chequeo de versión (`moveHistory.length`): se pinta si
   es exactamente `known + 1`, o si es la misma versión con otro estado
   (abandono o partida detenida). Los demás mensajes iguales o anteriores se
   ignoran; si hay un salto, se vuelve a pedir la partida con `GET /games/:id`.
3. Si la conexión cae, reconecta con espera creciente (1 → 10 s). El indicador
   muestra "conectando…", "en vivo", "reconectando…" o "sin tiempo real".

## Estructura

```
frontend/
├── app/
│   ├── layout.tsx              # html, metadata y navegación
│   ├── page.tsx                # lanzador IA vs IA / partida manual
│   ├── game/[id]/page.tsx      # jugar (drag&drop)
│   ├── game/[id]/watch/page.tsx# espectador (solo lectura)
│   ├── games/page.tsx          # historial
│   ├── stats/page.tsx          # estadísticas
│   └── globals.css             # estilos
├── components/
│   └── GameView.tsx            # motor compartido jugador/espectador
└── lib/
    ├── api.ts                  # cliente REST tipado
    ├── labels.ts               # textos de estados
    └── live.ts                 # useGameLive: WebSocket con reconexión
```
