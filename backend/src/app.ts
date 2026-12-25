import cors from '@fastify/cors'
import rateLimit from '@fastify/rate-limit'
import websocket from '@fastify/websocket'
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify'
import { createAccounts, type Accounts } from './accounts/accounts.js'
import { PostgresAccountStore } from './accounts/accountStore.js'
import { createLeaveGames } from './accounts/leaveGames.js'
import { createSecretBox } from './accounts/secrets.js'
import { supabaseSessions } from './accounts/session.js'
import { ApiFailure } from './failure.js'
import { buildAIRegistry } from './ai/registry.js'
import type { ChessAIProvider } from './ai/provider.js'
import { createOrchestrator, type Orchestrator } from './ai/orchestrator.js'
import { createAnalyst } from './engine/analyst.js'
import type { Engine } from './engine/stockfish.js'
import { createAIDuels, type AIDuels } from './duels/aiDuels.js'
import { createDuels, type Duels } from './duels/duels.js'
import { buildAIDuelRoutes } from './routes/aiDuels.routes.js'
import { buildDuelRoutes } from './routes/duels.routes.js'
import { buildGameRoutes } from './routes/games.routes.js'
import { InMemoryGameStore, type GameStore } from './services/gameStore.js'
import { PostgresGameStore } from './services/postgresGameStore.js'
import { GameHub } from './realtime/gameHub.js'
import { buildAccountRoutes } from './routes/account.routes.js'
import { buildLiveRoutes } from './routes/live.routes.js'
import { buildSession } from './routes/session.js'
import { buildTournamentRoutes } from './routes/tournaments.routes.js'
import { createTournamentManager, type TournamentManager } from './tournaments/manager.js'
import { routeLimits, type RouteLimits } from './rateLimits.js'

/** Postgres (Supabase) con DATABASE_URL; memoria si falta — degradación elegante. */
function createStore(): GameStore {
  const url = process.env.DATABASE_URL?.trim()
  return url ? new PostgresGameStore(url) : new InMemoryGameStore()
}

/** Login con Supabase, si está configurado. Las cuentas viven en la misma base de datos. */
function createAccountsFromEnv(store: GameStore): Accounts | undefined {
  const { SUPABASE_URL, ADMIN_GITHUB_LOGIN, USER_KEYS_SECRET, DAILY_GAMES_PER_USER } = process.env
  if (!SUPABASE_URL?.trim() || !(store instanceof PostgresGameStore)) return undefined
  const daily = Number(DAILY_GAMES_PER_USER || 2)
  if (!Number.isInteger(daily) || daily < 0) throw new Error(`DAILY_GAMES_PER_USER="${DAILY_GAMES_PER_USER}" is not a whole number.`)
  return createAccounts({
    store: new PostgresAccountStore(store.sql),
    verify: supabaseSessions(SUPABASE_URL.trim()),
    secrets: USER_KEYS_SECRET?.trim() ? createSecretBox(USER_KEYS_SECRET.trim()) : undefined,
    adminLogin: ADMIN_GITHUB_LOGIN,
    dailyGames: daily,
  })
}

export interface BuildAppOptions {
  /** Almacén de partidas. Por defecto, en memoria. */
  store?: GameStore
  /** Registro de proveedores de IA. Por defecto, construido desde providers.config.ts. */
  aiRegistry?: Map<string, ChessAIProvider>
  /** Personas con sesión. Por defecto, desde el entorno; sin ellas nadie puede usar las IAs. */
  accounts?: Accounts
  /** Hub WebSocket de espectadores. Por defecto, uno nuevo con heartbeat. */
  hub?: GameHub
  /** Orquestador del loop IA-vs-IA. Por defecto, publica en el hub. */
  orchestrator?: Orchestrator
  /** Encargado de los torneos. Por defecto, uno nuevo sobre el mismo almacén. */
  tournaments?: TournamentManager
  /** Partidas entre personas. Por defecto, sobre el mismo almacén. */
  duels?: Duels
  /** Partidas entre las IAs de dos personas. Por defecto, sobre el mismo almacén. */
  aiDuels?: AIDuels
  /** Motor que valora las partidas. Sin él no hay análisis ni partidas decididas por ventaja. */
  engine?: Engine
  /** Logger de Fastify. Apagado por defecto para no ensuciar la salida de tests. */
  logger?: boolean
  /** Origen permitido en CORS: cadena, lista o true para reflejar cualquiera. */
  corsOrigin?: string | string[] | boolean
  /** Límites por IP; false los desactiva (tests). Por defecto, desde el entorno. */
  rateLimits?: RouteLimits | false
  /** Al estar listo, recoge las partidas que dejó un proceso anterior: pausa las de IA y espera a las personas. */
  recoverOrphans?: boolean
}

/**
 * Detrás de un proxy (Railway/Render/Fly) la IP real llega en X-Forwarded-For:
 * TRUST_PROXY=<IP/CIDR del proxy, separadas por comas> para que el rate-limit
 * vea al cliente. "true" confía en cualquiera: solo si el backend no es
 * accesible sin pasar por el proxy.
 */
function trustProxyFromEnv(): boolean | string {
  const raw = process.env.TRUST_PROXY?.trim()
  if (!raw || raw === 'false') return false
  if (raw === 'true') return true
  // Fastify ya no confía en un nº de saltos (era falsificable) y "1" se leería
  // como una IP: mejor fallar al arrancar que limitar a todos como un cliente.
  if (/^\d+$/.test(raw)) {
    throw new Error(`TRUST_PROXY="${raw}" is not supported: use "true" or the proxy IP/CIDR list.`)
  }
  return raw
}

/** Construye la aplicación Fastify sin abrir puerto (testeable con app.inject). */
export function buildApp(options: BuildAppOptions = {}): FastifyInstance {
  const app = Fastify({ logger: options.logger ?? false, trustProxy: trustProxyFromEnv() })
  const limits = options.rateLimits === undefined ? routeLimits() : options.rateLimits
  const store = options.store ?? createStore()
  const aiRegistry = options.aiRegistry ?? buildAIRegistry()
  const accounts = options.accounts ?? createAccountsFromEnv(store)
  const session = buildSession(accounts)
  const hub = options.hub ?? new GameHub()
  const analyst = options.engine && createAnalyst({ store, engine: options.engine, log: app.log })
  const orchestrator =
    options.orchestrator ??
    createOrchestrator({ store, registry: aiRegistry, publisher: hub, analyst, accounts, log: app.log })

  const duels: Duels =
    options.duels ??
    createDuels({ store, publisher: hub, onFinished: (id) => orchestrator.analyseInBackground(id, duels.refresh), log: app.log })
  const aiDuels =
    options.aiDuels ?? createAIDuels({ store, registry: aiRegistry, orchestrator, publisher: hub, accounts, log: app.log })
  const tournaments = options.tournaments ?? createTournamentManager({ store, registry: aiRegistry, orchestrator, log: app.log })

  hub.startHeartbeat()
  app.addHook('onClose', async () => {
    hub.stopHeartbeat()
    accounts?.close()
    duels.close()
    await tournaments.close()
    await aiDuels.close()
    // Cada partida IA viva queda guardada en pausa antes de que el proceso termine.
    await orchestrator.stopAll()
    options.engine?.close()
  })

  app.addHook('onReady', async () => {
    if (options.recoverOrphans) {
      await orchestrator.recoverOrphans()
      await duels.recover()
    }
    // Después: cada uno reanuda sus partidas en pausa.
    tournaments.start()
    aiDuels.start()
    accounts?.start()
  })

  // CORS para el frontend (http://localhost:3001 en dev, configurable al desplegar).
  // Sin await: inject()/listen() esperan la cola de plugins internamente.
  app.register(cors, {
    origin: options.corsOrigin ?? process.env.CORS_ORIGIN ?? 'http://localhost:3001',
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
  })

  app.get('/health', async () => ({ status: 'ok' }))

  // Solo las rutas con config.rateLimit se limitan (global: false).
  app.register(rateLimit, {
    global: false,
    errorResponseBuilder: (_request, context) => ({
      statusCode: 429,
      error: 'RATE_LIMITED',
      message: `Too many requests (limit ${context.max}); retry in ${context.after}.`,
    }),
  })
  // Los clientes solo mandan un mensaje corto para decir qué sitio ocupan.
  app.register(websocket, { options: { maxPayload: 8 * 1024 } })
  app.register(buildGameRoutes(store, aiRegistry, orchestrator, hub, session, duels, aiDuels, limits, analyst))
  app.register(buildDuelRoutes(duels, session, limits))
  app.register(buildAIDuelRoutes(aiDuels, session, limits))
  app.register(buildTournamentRoutes(tournaments, session, limits))
  if (accounts) {
    const leaveGames = createLeaveGames({ store, orchestrator, duels, aiDuels })
    app.register(buildAccountRoutes(accounts, leaveGames, session, limits))
  }
  app.register(buildLiveRoutes(store, hub, orchestrator, duels, async (token) => (await accounts?.identify(token))?.id))

  app.setErrorHandler((error: FastifyError | ApiFailure, _request, reply) => {
    if (error instanceof ApiFailure) return reply.code(error.status).send({ error: error.code, message: error.message })

    // Errores de validación de schema → 400 con el formato de error de la API.
    if (error.validation) {
      return reply.code(400).send({
        error: 'INVALID_REQUEST',
        message: error.message,
      })
    }

    // Rate-limit (lanzado por @fastify/rate-limit con el cuerpo de errorResponseBuilder).
    if (error.statusCode === 429) {
      return reply.code(429).send({ error: 'RATE_LIMITED', message: error.message })
    }

    // Otros errores de cliente de Fastify (415 media type, 413 body grande,
    // JSON malformado...) conservan su código en vez de volverse un 500.
    if (error.statusCode && error.statusCode >= 400 && error.statusCode < 500) {
      return reply.code(error.statusCode).send({ error: 'INVALID_REQUEST', message: error.message })
    }

    app.log.error(error)
    return reply.code(500).send({
      error: 'INTERNAL_ERROR',
      message: 'Unexpected server error.',
    })
  })

  return app
}
