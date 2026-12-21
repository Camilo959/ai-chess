import cors from '@fastify/cors'
import websocket from '@fastify/websocket'
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify'
import { buildAIRegistry } from './ai/registry.js'
import type { ChessAIProvider } from './ai/provider.js'
import { createOrchestrator, type Orchestrator } from './ai/orchestrator.js'
import { buildGameRoutes } from './routes/games.routes.js'
import { InMemoryGameStore, type GameStore } from './services/gameStore.js'
import { PostgresGameStore } from './services/postgresGameStore.js'
import { GameHub } from './realtime/gameHub.js'
import { buildLiveRoutes } from './routes/live.routes.js'

/** Postgres (Supabase) con DATABASE_URL; memoria si falta — degradación elegante. */
function createStore(): GameStore {
  const url = process.env.DATABASE_URL?.trim()
  return url ? new PostgresGameStore(url) : new InMemoryGameStore()
}

export interface BuildAppOptions {
  /** Almacén de partidas. Por defecto, en memoria. */
  store?: GameStore
  /** Registro de proveedores de IA. Por defecto, construido desde providers.config.ts. */
  aiRegistry?: Map<string, ChessAIProvider>
  /** Hub WebSocket de espectadores. Por defecto, uno nuevo con heartbeat. */
  hub?: GameHub
  /** Orquestador del loop IA-vs-IA. Por defecto, publica en el hub. */
  orchestrator?: Orchestrator
  /** Logger de Fastify. Apagado por defecto para no ensuciar la salida de tests. */
  logger?: boolean
  /** Origen permitido en CORS: cadena, lista o true para reflejar cualquiera. */
  corsOrigin?: string | string[] | boolean
}

/** Construye la aplicación Fastify sin abrir puerto (testeable con app.inject). */
export function buildApp(options: BuildAppOptions = {}): FastifyInstance {
  const app = Fastify({ logger: options.logger ?? false })
  const store = options.store ?? createStore()
  const aiRegistry = options.aiRegistry ?? buildAIRegistry()
  const hub = options.hub ?? new GameHub()
  const orchestrator =
    options.orchestrator ??
    createOrchestrator({ store, registry: aiRegistry, publisher: hub, log: app.log })

  hub.startHeartbeat()
  app.addHook('onClose', async () => hub.stopHeartbeat())

  // CORS para el frontend (http://localhost:3001 en dev, configurable al desplegar).
  // Sin await: inject()/listen() esperan la cola de plugins internamente.
  app.register(cors, {
    origin: options.corsOrigin ?? process.env.CORS_ORIGIN ?? 'http://localhost:3001',
  })

  app.get('/health', async () => ({ status: 'ok' }))

  app.register(websocket)
  app.register(buildGameRoutes(store, aiRegistry, orchestrator, hub))
  app.register(buildLiveRoutes(store, hub, orchestrator))

  app.setErrorHandler((error: FastifyError, _request, reply) => {
    // Errores de validación de schema → 400 con el formato de error de la API.
    if (error.validation) {
      return reply.code(400).send({
        error: 'INVALID_REQUEST',
        message: error.message,
      })
    }

    app.log.error(error)
    return reply.code(500).send({
      error: 'INTERNAL_ERROR',
      message: 'Unexpected server error.',
    })
  })

  return app
}
