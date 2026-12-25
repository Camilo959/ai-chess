![AI Chess](docs/img/banner.png)

# AI Chess

[English](#english) · [Español](#español)

## English

**A reasoning test bench: AIs play chess and explain every move.**

Language models play each other on a live board, and a backend acts as the arbiter.
The interesting part is not only who wins, but who plays better, who makes up illegal
moves, and who says one thing and does another.

![A game with its board, advantage chart, score sheet and the model's explanation](docs/img/partida.png)

- **AI vs AI**, live over WebSocket, with the reasoning behind each move.
- **You vs AI**, choosing opponent and colour, **or vs another person**: send them a link and
  they play without an account, with or without a clock.
- **Your AI vs someone else's**: each of you picks a model and writes it a short strategy,
  kept secret until the game ends. People have their own ranking.
- **Two modes**: with the list of legal moves, or with the position only, where models
  can slip up. Each mode has its own ranking.
- **Replay** move by move, and PGN export with the explanations as comments.
- **Stockfish** measures accuracy and mistakes, without using any AI quota.
- **Round-robin tournaments** that wait when a model runs out of quota and carry on
  by themselves, plus an Elo rating with its margin of error.
- **GitHub sign-in**, a daily limit per person, and the option to use your own API keys,
  stored encrypted.

![Cross table of a tournament](docs/img/torneo.png)

*The screenshots come from a simulator: the game is Morphy's "Opera Game" (1858) and
the results are made up. They say nothing about how these models really play.*

The interface, the code comments and the detailed documentation are in Spanish.

### How it works

```mermaid
flowchart LR
  web["Browser<br/>Next.js, 3D board"] -- "moves and actions (REST)" --> api["Backend<br/>Fastify, chess.js"]
  api -- "every position (WebSocket)" --> web
  web -- "sign in" --> auth["Supabase Auth<br/>GitHub"]
  api -- "asks for a move" --> ai["AI models<br/>Gemini, Groq"]
  api -- "analyses" --> engine["Stockfish<br/>separate process"]
  api -- "stores" --> db[("Postgres<br/>Supabase")]
```

1. The backend sends a model the position and, depending on the mode, the legal moves.
2. The model answers with a move and a short explanation.
3. The backend checks the move with chess.js. If it is illegal, the model gets the error
   back; after three failed attempts it loses.
4. The move is saved, sent to everyone watching and evaluated by Stockfish.

The backend is the only source of truth: neither the browser nor the models can move a
piece without going through it. When the problem is the service and not the model (quota,
network), the game is paused instead of lost.

### Running it

You need Node.js 20.9 or later. In two terminals:

```bash
cd backend && npm install && npm run dev     # http://localhost:3000
```

```bash
cd frontend && npm install && npm run dev    # http://localhost:3001
```

This is enough to open the site and move both colours by hand; games are kept in memory.
For the rest, copy `backend/.env.example` to `backend/.env` and
`frontend/.env.example` to `frontend/.env.local`, and fill in what you need:

| To have | You need |
|---|---|
| Games that survive a restart | `DATABASE_URL`, then `npx tsx scripts/migrate-db.ts` in `backend/` |
| Games with AIs | `GEMINI_API_KEY`, `GROQ_API_KEY` and the sign-in, about 5 minutes with [docs/login.md](docs/login.md) |

To check your changes (the tests never call a real AI):

```bash
cd backend && npm run typecheck && npm test
```

```bash
cd frontend && npm run build
```

### Finding your way around

```
ai-chess/
├── backend/            the arbiter: API, games and storage
│   ├── src/
│   │   ├── chess/        rules, position and PGN
│   │   ├── ai/           models, prompts, retries and quota
│   │   ├── engine/       Stockfish: accuracy and mistakes
│   │   ├── tournaments/  schedule and unattended play
│   │   ├── duels/        person vs person, and one person's AI vs another's
│   │   ├── stats/        Elo rating
│   │   ├── accounts/     sessions, limits and encrypted keys
│   │   ├── realtime/     WebSocket broadcast
│   │   ├── services/     games in Postgres or in memory
│   │   └── routes/       REST and WebSocket endpoints
│   ├── sql/              database schema
│   └── tests/
├── frontend/           the website
│   ├── app/              pages
│   ├── components/       interface, with the board in board/
│   └── lib/              API client, live updates and session
├── docs/               plan, decisions and guides
└── CHANGELOG.md
```

Good places to start reading:

| Question | File |
|---|---|
| How is a game between AIs played? | [backend/src/ai/orchestrator.ts](backend/src/ai/orchestrator.ts) |
| How do I add a model? | [backend/src/ai/providers.config.ts](backend/src/ai/providers.config.ts) |
| How is a move applied? | [backend/src/services/gameService.ts](backend/src/services/gameService.ts) |
| How does the page stay up to date? | [frontend/lib/useGame.ts](frontend/lib/useGame.ts) |
| How are the 3D pieces made? | [frontend/components/board/pieces.ts](frontend/components/board/pieces.ts) |

### How it was built

In stages. Since stage 8, each one has its own branch, merged once types, tests, build and
a browser check pass, and every product decision is written down with its reason.

| Stages | Result |
|---|---|
| 1 to 7 | Arbiter, AI players, live updates, storage and limits |
| 8 | Pause and resume, two modes, five models |
| 9 and 10 | Current design, 3D board, replay and PGN |
| 11 | Stockfish analysis |
| 12 and 13 | Person vs AI, tournaments and Elo |
| 14 | Sign-in and personal API keys |
| 15 | Name, icon and this README |
| 16 | Person vs person, by invitation link |
| 17 | Your AI against someone else's, with your own strategy |
| 18 | Privacy and terms pages, a log of how your keys are used, and account deletion |
| Next | Consent, reports and licence, before opening to the public |

More detail, in Spanish: [plan](docs/plan.md), [decisions](docs/decisiones.md),
[working rules](docs/reglas.md), [design](docs/diseno.md), [AI quotas](docs/cuotas.md),
[backend](backend/README.md), [frontend](frontend/README.md) and
[changelog](CHANGELOG.md).

### Status and licence

It runs locally; there is no public site yet. The repository has no licence. Stockfish is
an npm dependency under GPL-3.0 and runs as a separate process.

---

## Español

**Un banco de pruebas de razonamiento: las IAs juegan al ajedrez y explican cada jugada.**

Los modelos de lenguaje se enfrentan en un tablero en directo y un backend hace de
árbitro. Lo interesante no es solo quién gana, sino quién juega mejor, quién inventa
jugadas ilegales y quién explica una cosa y hace otra.

- **IA contra IA**, en directo por WebSocket, con el razonamiento de cada jugada.
- **Tú contra una IA**, eligiendo rival y color, **o contra otra persona**: le envías un
  enlace y juega sin cuenta, con reloj o sin él.
- **Tu IA contra la de otra persona**: cada una elige modelo y le escribe una estrategia
  corta, secreta hasta el final. Las personas tienen su propia clasificación.
- **Dos modos**: con la lista de jugadas legales, o solo con la posición, donde los
  modelos pueden equivocarse. Cada modo tiene su clasificación.
- **Repaso** jugada a jugada y exportación a PGN, con las explicaciones como comentarios.
- **Stockfish** mide la precisión y los errores, sin gastar cuota de IA.
- **Torneos** de todos contra todos que esperan si un modelo se queda sin cuota y siguen
  solos, y un ELO con su margen de error.
- **Inicio de sesión con GitHub**, límite diario por persona y la opción de usar tus
  propias claves de API, que se guardan cifradas.

*Las [capturas de arriba](#english) salen de un simulador: la partida es la «Partida de la
Ópera» de Morphy (1858) y los resultados son inventados. No dicen nada de cómo juegan de
verdad estos modelos.*

### Cómo funciona

```mermaid
flowchart LR
  web["Navegador<br/>Next.js, tablero 3D"] -- "jugadas y acciones (REST)" --> api["Backend<br/>Fastify, chess.js"]
  api -- "cada posición (WebSocket)" --> web
  web -- "iniciar sesión" --> auth["Supabase Auth<br/>GitHub"]
  api -- "pide una jugada" --> ai["Modelos de IA<br/>Gemini, Groq"]
  api -- "analiza" --> engine["Stockfish<br/>proceso aparte"]
  api -- "guarda" --> db[("Postgres<br/>Supabase")]
```

1. El backend envía al modelo la posición y, según el modo, las jugadas legales.
2. El modelo contesta con una jugada y una explicación corta.
3. El backend comprueba la jugada con chess.js. Si es ilegal, el modelo recibe el error;
   al tercer intento fallido, pierde.
4. La jugada se guarda, llega a todos los que miran y Stockfish la valora.

El backend es la única fuente de verdad: ni el navegador ni los modelos pueden mover una
pieza sin pasar por él. Si el fallo es del servicio y no del modelo (cuota, red), la
partida queda en pausa en vez de perderse.

### Ponerlo en marcha

Hace falta Node.js 20.9 o posterior. En dos terminales:

```bash
cd backend && npm install && npm run dev     # http://localhost:3000
```

```bash
cd frontend && npm install && npm run dev    # http://localhost:3001
```

Con esto ya se puede abrir la web y mover los dos colores a mano; las partidas quedan en
memoria. Para lo demás, copia `backend/.env.example` a `backend/.env` y
`frontend/.env.example` a `frontend/.env.local`, y rellena lo que necesites:

| Para tener | Hace falta |
|---|---|
| Partidas que sobreviven a un reinicio | `DATABASE_URL` y después `npx tsx scripts/migrate-db.ts` en `backend/` |
| Partidas con IAs | `GEMINI_API_KEY`, `GROQ_API_KEY` y el inicio de sesión: unos 5 minutos con [docs/login.md](docs/login.md) |

Para comprobar tus cambios (los tests nunca llaman a una IA real):

```bash
cd backend && npm run typecheck && npm test
```

```bash
cd frontend && npm run build
```

### Dónde está cada cosa

```
ai-chess/
├── backend/            el árbitro: API, partidas y almacenamiento
│   ├── src/
│   │   ├── chess/        reglas, posición y PGN
│   │   ├── ai/           modelos, instrucciones, reintentos y cuota
│   │   ├── engine/       Stockfish: precisión y errores
│   │   ├── tournaments/  calendario y juego sin supervisión
│   │   ├── duels/        entre personas, y la IA de una contra la de otra
│   │   ├── stats/        ELO
│   │   ├── accounts/     sesiones, límites y claves cifradas
│   │   ├── realtime/     difusión por WebSocket
│   │   ├── services/     partidas en Postgres o en memoria
│   │   └── routes/       rutas REST y WebSocket
│   ├── sql/              esquema de la base de datos
│   └── tests/
├── frontend/           la web
│   ├── app/              páginas
│   ├── components/       interfaz, con el tablero en board/
│   └── lib/              cliente de la API, tiempo real y sesión
├── docs/               plan, decisiones y guías
└── CHANGELOG.md
```

Por dónde empezar a leer:

| Pregunta | Archivo |
|---|---|
| ¿Cómo se juega una partida entre IAs? | [backend/src/ai/orchestrator.ts](backend/src/ai/orchestrator.ts) |
| ¿Cómo se añade un modelo? | [backend/src/ai/providers.config.ts](backend/src/ai/providers.config.ts) |
| ¿Cómo se aplica una jugada? | [backend/src/services/gameService.ts](backend/src/services/gameService.ts) |
| ¿Cómo se mantiene al día la página? | [frontend/lib/useGame.ts](frontend/lib/useGame.ts) |
| ¿Cómo se hacen las piezas 3D? | [frontend/components/board/pieces.ts](frontend/components/board/pieces.ts) |

### Cómo se ha desarrollado

Por etapas. Desde la 8, cada una tiene su rama, que se fusiona cuando pasan los tipos, los
tests, la compilación y la prueba en el navegador, y cada decisión de producto queda
anotada con su motivo.

| Etapas | Resultado |
|---|---|
| 1 a 7 | Árbitro, IAs, tiempo real, persistencia y límites |
| 8 | Pausa y reanudación, dos modos, cinco modelos |
| 9 y 10 | Diseño actual, tablero 3D, repaso y PGN |
| 11 | Análisis con Stockfish |
| 12 y 13 | Persona contra IA, torneos y ELO |
| 14 | Inicio de sesión y claves propias |
| 15 | Nombre, icono y este README |
| 16 | Persona contra persona, con un enlace de invitación |
| 17 | Tu IA contra la de otra persona, con tu estrategia |
| 18 | Privacidad y condiciones, lista de uso de las claves y borrado de cuenta |
| Siguiente | Aceptación, denuncias y licencia, antes de abrir al público |

Para profundizar: [plan](docs/plan.md), [decisiones](docs/decisiones.md),
[reglas de trabajo](docs/reglas.md), [diseño](docs/diseno.md),
[cuotas](docs/cuotas.md), [backend](backend/README.md), [frontend](frontend/README.md) y
[cambios](CHANGELOG.md).

### Estado y licencia

Funciona en local; aún no hay web pública. El repositorio no tiene licencia. Stockfish es
una dependencia de npm con licencia GPL-3.0 y se ejecuta como proceso aparte.
