# AI Chess — Frontend (Etapa 1.5)

Tablero mínimo para jugar manualmente contra el backend árbitro (`../backend`).
Sin IA, sin websockets: el tablero se actualiza con la respuesta REST de cada
jugada.

## Requisitos

- El backend corriendo: `cd ../backend && npm install && npm run dev`
  (escucha en `http://localhost:3000`)
- Node.js ≥ 20

## Desarrollo

```bash
cd frontend
npm install
npm run dev      # http://localhost:3001
```

Usa el puerto **3001** porque el 3000 lo ocupa el backend.

## Variables de entorno

| Variable             | Default                  | Para qué                                      |
| -------------------- | ------------------------ | --------------------------------------------- |
| `NEXT_PUBLIC_API_URL`| `http://localhost:3000`  | URL del backend; configúrala al desplegar     |

Ejemplo en `.env.local` (o en tu plataforma de despliegue):

```
NEXT_PUBLIC_API_URL=https://api.tu-dominio.com
```

Ojo: `NEXT_PUBLIC_` se incrusta en el bundle en tiempo de *build*, no de
runtime — al desplegar hay que rebuild con la variable presente.

Si el frontend se sirve desde otro origen, el backend también necesita su
variable `CORS_ORIGIN` con ese origen (ver `../backend/README.md`).

## Cómo funciona

- **`/`** crea una partida (`POST /games`) y redirige a **`/game/[id]`**: el
  id vive en la URL, así el refresh y los links directos funcionan. Esta ruta
  se reutilizará tal cual para el modo espectador cuando integremos Portal.
- Arrastra las piezas: la jugada viaja en UCI a `POST /games/:id/move` y el
  tablero se redibuja con el FEN de la respuesta.
- **Jugada ilegal**: el FEN no cambia y la pieza vuelve a su casilla; el
  mensaje de error del backend se muestra en rojo bajo el tablero.
- Bajo el tablero: turno, estado (jaque / mate / tablas) y el PGN.
- Promociones: corona automática a dama.

## Estructura

```
frontend/
├── app/
│   ├── layout.tsx          # html + metadata
│   ├── page.tsx            # crea partida y redirige a /game/[id]
│   ├── game/[id]/page.tsx  # tablero + estado + PGN
│   └── globals.css         # estilos mínimos
└── lib/
    └── api.ts              # cliente HTTP tipado (NEXT_PUBLIC_API_URL)
```
