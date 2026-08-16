import Fastify, { type FastifyError, type FastifyInstance } from 'fastify'
import { buildGameRoutes } from './routes/games.routes.js'
import { InMemoryGameStore, type GameStore } from './services/gameStore.js'

export interface BuildAppOptions {
  /** Almacén de partidas. Por defecto, en memoria. */
  store?: GameStore
  /** Logger de Fastify. Apagado por defecto para no ensuciar la salida de tests. */
  logger?: boolean
}

/**
 * Construye la aplicación Fastify sin abrir puerto. Separado de server.ts
 * para que los tests usen app.inject() sin red real.
 */
export function buildApp(options: BuildAppOptions = {}): FastifyInstance {
  const app = Fastify({ logger: options.logger ?? false })
  const store = options.store ?? new InMemoryGameStore()

  app.get('/health', async () => ({ status: 'ok' }))

  app.register(buildGameRoutes(store))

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
