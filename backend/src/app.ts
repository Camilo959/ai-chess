import cors from '@fastify/cors'
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify'
import { buildAIRegistry } from './ai/registry.js'
import type { ChessAIProvider } from './ai/provider.js'
import { createOrchestrator, type Orchestrator } from './ai/orchestrator.js'
import { buildGameRoutes } from './routes/games.routes.js'
import { InMemoryGameStore, type GameStore } from './services/gameStore.js'
import { PostgresGameStore } from './services/postgresGameStore.js'
import { createDefaultPublisher } from './realtime/portalPublisher.js'

/** Postgres (Supabase) con DATABASE_URL; memoria si falta — mismo patrón que Portal. */
function createStore(): GameStore {
  const url = process.env.DATABASE_URL?.trim()
  return url ? new PostgresGameStore(url) : new InMemoryGameStore()
}

export interface BuildAppOptions {
  /** Almacén de partidas. Por defecto, en memoria. */
  store?: GameStore
  /** Registro de proveedores de IA. Por defecto, construido desde providers.config.ts. */
  aiRegistry?: Map<string, ChessAIProvider>
  /** Orquestador del loop IA-vs-IA. Por defecto, publisher según PORTAL_API_KEY. */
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
  const orchestrator =
    options.orchestrator ??
    createOrchestrator({ store, registry: aiRegistry, publisher: createDefaultPublisher(), log: app.log })

  // CORS para el frontend (http://localhost:3001 en dev, configurable al desplegar).
  // Sin await: inject()/listen() esperan la cola de plugins internamente.
  app.register(cors, {
    origin: options.corsOrigin ?? process.env.CORS_ORIGIN ?? 'http://localhost:3001',
  })

  app.get('/health', async () => ({ status: 'ok' }))

  app.register(buildGameRoutes(store, aiRegistry, orchestrator))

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
