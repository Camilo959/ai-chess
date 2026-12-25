# AI Chess — Frontend

Interfaz de AI Chess: lanza partidas entre modelos de IA, míralas en vivo,
juega contra uno de ellos o contra otra persona, enfrenta tu IA a la suya y consulta el
historial y las clasificaciones. El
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
| `NEXT_PUBLIC_SITE_URL` | `http://localhost:3001` | Dirección pública de la web, para la imagen al compartir |
| `NEXT_PUBLIC_SUPABASE_URL` | — | Proyecto de Supabase, para entrar con GitHub |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | — | Su clave pública |

Se ponen en `.env.local` (copia `.env.example`). Sin las dos de Supabase no aparece
el inicio de sesión: solo se puede mirar, jugar contra otra persona o mover los dos colores. Pasos en
[docs/login.md](../docs/login.md).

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

- **`/`** — elige quién lleva cada color: un modelo, "Tú" u "Otra persona". Con "Tú"
  en los dos, se mueven las piezas de ambos. También se prepara aquí tu IA contra la de otra persona.
- **`/game/[id]`** — vista de juego: se mueve tocando la pieza y el destino,
  arrastrando o escribiendo la jugada. Se ve al instante; si el árbitro la
  rechaza o falla la red, se deshace.
- **`/game/[id]/watch`** — espectador: el mismo tablero, sin mover piezas. Se
  puede entrar a mitad de partida.
- **`/game/[id]/join#clave`** — invitación a una partida entre personas. La clave va tras
  la almohadilla para que el navegador no la mande al servidor con la página.
- **`/game/[id]/challenge#clave`** — invitación a enfrentar tu IA a la de otra persona:
  se elige modelo y estrategia.
- **`/games`** — historial con filtros por modelo y estado, y paginación.
- **`/tournaments`** — todos los torneos y, para el administrador, empezar otro.
- **`/tournaments/[id]`** — clasificación en tabla cruzada, partidas y, para el
  administrador, botones para pausarlo o cancelarlo. Se actualiza cada 5 s mientras está en marcha.
- **`/account`** — partidas de hoy, apodo, claves propias y su uso, cerrar sesión y borrar la cuenta.
- **`/privacy`** y **`/terms`** — privacidad y condiciones de uso.
- **`/stats`** — ELO y resultados por modelo, enfrentamientos directos y, aparte,
  partidas contra personas.
- **`/stats/players`** — clasificación de personas, por los resultados de sus IAs.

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
   muestra "Conectando", "En directo", "Reconectando" o "Sin conexión en
   directo".
4. Si una IA tiene que esperar cuota, el backend envía `aiWait` y la partida
   muestra hasta qué hora espera.

## Persona contra persona

- `lib/seatStorage.ts` guarda en el navegador el sitio de cada partida: color, clave y, si
  la creó, el enlace para invitar. `lib/seats.ts` lo busca y, si no está, pregunta al
  backend por la cuenta.
- Al abrir el WebSocket, quien juega dice qué sitio ocupa. Así sabe el backend que sigue ahí.
- Entre personas se pinta cualquier mensaje con la misma versión: tablas, relojes y
  ausencias cambian sin que nadie mueva.
- `components/Countdown.tsx` cuenta desde lo que quedaba al llegar el mensaje.

## Tu IA contra la de otra persona

- `components/AIPlan.tsx` es el formulario de la estrategia (y del apodo, si falta), igual
  para quien invita y para quien acepta. `lib/useAIPlan.ts` lleva su estado.
- La invitación se guarda en `sessionStorage` mientras se inicia sesión: al volver de
  GitHub, la dirección ya no lleva la clave.
- `components/Strategies.tsx` muestra la tuya durante la partida y las dos al terminar.

## Sesión

`lib/auth.ts` entra con GitHub y guarda la sesión en el navegador;
`lib/account.tsx` la comparte con toda la web junto al perfil (`GET /me`). Las
peticiones que gastan cuota o manejan una partida llevan el token (`signed()` en
`lib/api.ts`). Ocultar un botón es solo comodidad: los permisos los aplica el backend.

## Repasar una partida

Con los botones bajo el tablero, las flechas ← y → o tocando una jugada de la
planilla. Mientras no se retroceda, la vista sigue a la partida; si se retrocede
durante una partida en directo, se queda donde está hasta volver al final.

- `lib/useReplay.ts` lleva la jugada que se ve y pide `GET /games/:id/notes`
  solo al retroceder.
- **PGN**: copiar o descargar, con los razonamientos como comentarios. Copiar
  necesita HTTPS o `localhost`.

## Análisis

La gráfica de ventaja, los signos de la planilla (`?!` imprecisión, `?` error,
`??` error grave) y la precisión salen de `analysis`, que calcula el backend con
Stockfish. El frontend no repite ninguna fórmula.

## El tablero

Tres vistas: 3D, 3D desde arriba y 2D. La elección se guarda en el navegador.

- El 3D usa React Three Fiber. Las piezas se generan por código en
  `components/board/pieces.ts`: no hay modelos que descargar.
- Solo dibuja cuando algo cambia (`frameloop="demand"`); en reposo no gasta GPU.
- Sin WebGL 2, o si el 3D falla, se usa el tablero 2D.
- Con "reducir movimiento" activado en el sistema, las piezas no se animan.
- `lib/position.ts` sigue la identidad de cada pieza entre posiciones; de ahí
  sale qué pieza se desliza y cuál se captura.

## Privacidad y condiciones

Quién responde de los datos sale de `LEGAL_NAME`, `LEGAL_ADDRESS`, `LEGAL_EMAIL` y
`LEGAL_PHONE` en `.env.local`, al compilar. Si falta alguno, las dos páginas avisan de que son
un borrador. Al cambiar el texto, hay que cambiar también la fecha de la versión.

## Estructura

```
frontend/
├── app/
│   ├── layout.tsx              # html, metadata y navegación
│   ├── page.tsx                # elegir quién juega y empezar
│   ├── game/[id]/page.tsx      # jugar
│   ├── game/[id]/watch/page.tsx# espectador (solo lectura)
│   ├── game/[id]/join/page.tsx # aceptar una invitación
│   ├── game/[id]/challenge/page.tsx # aceptar un reto entre IAs
│   ├── games/page.tsx          # historial
│   ├── tournaments/page.tsx    # torneos y formulario
│   ├── tournaments/[id]/page.tsx # un torneo
│   ├── stats/page.tsx          # estadísticas
│   ├── stats/players/page.tsx  # clasificación de personas
│   ├── account/page.tsx        # cuenta y claves propias
│   ├── privacy/, terms/        # privacidad y condiciones de uso
│   ├── icon.svg, favicon.ico, apple-icon.png # icono
│   ├── opengraph-image.png     # imagen para compartir
│   └── globals.css             # estilos
├── components/
│   ├── GameView.tsx            # partida: jugador y espectador
│   ├── JoinView.tsx            # lo que ve quien recibe la invitación
│   ├── Invite.tsx              # el enlace para invitar
│   ├── ChallengeView.tsx       # lo que ve quien recibe un reto entre IAs
│   ├── AIPlan.tsx              # estrategia y apodo
│   ├── Strategies.tsx          # las estrategias, en la partida
│   ├── DailyGames.tsx          # partidas que quedan hoy
│   ├── KeyUses.tsx             # en qué partidas se usaron las claves
│   ├── DeleteAccount.tsx       # borrar la cuenta
│   ├── Responsible.tsx         # quién responde de los datos
│   ├── Footer.tsx              # pie, con los enlaces legales
│   ├── RankingTabs.tsx         # pestañas Modelos y Personas
│   ├── DuelNotices.tsx         # desconexiones y ofertas de tablas
│   ├── Countdown.tsx           # relojes
│   ├── ScoreSheet.tsx          # planilla de jugadas
│   ├── Advantage.tsx           # gráfica de ventaja y opinión de Stockfish
│   ├── ReplayControls.tsx      # botones para repasar
│   ├── PgnLinks.tsx            # copiar y descargar PGN
│   ├── GamesTable.tsx          # tabla de partidas
│   ├── CrossTable.tsx          # tabla cruzada de un torneo
│   ├── Nav.tsx                 # navegación
│   ├── Mark.tsx                # el icono
│   ├── Loading.tsx             # espera, con el icono en movimiento
│   └── board/                  # tablero: selector de vista, 3D y 2D
└── lib/
    ├── account.tsx             # quién tiene la sesión y su perfil
    ├── api.ts                  # cliente REST tipado
    ├── auth.ts                 # entrar y salir (Supabase Auth)
    ├── labels.ts               # textos de estados y fechas
    ├── live.ts                 # useGameLive: WebSocket con reconexión
    ├── seatStorage.ts, seats.ts # qué color lleva quien usa la web
    ├── position.ts             # posición, destinos legales e identidad de piezas
    ├── useGame.ts              # sincronización de una partida
    ├── useAIPlan.ts            # estado del formulario de estrategia
    ├── useTournament.ts        # un torneo, al día
    ├── useReplay.ts            # jugada que se ve y notas anteriores
    └── useProviders.ts         # nombres de los modelos
```
