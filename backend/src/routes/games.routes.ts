import type { FastifyPluginAsync, FastifyReply } from 'fastify'
import { Chess } from 'chess.js'
import { IllegalMoveError, deriveStatus, toState } from '../chess/gameState.js'
import { exportPgn } from '../chess/pgn.js'
import { AIProviderError, type ChessAIProvider } from '../ai/provider.js'
import type { Orchestrator } from '../ai/orchestrator.js'
import type { Analyst } from '../engine/analyst.js'
import {
  GameOverError,
  applyMoveToGame,
  getGameView,
} from '../services/gameService.js'
import type { GameStore } from '../services/gameStore.js'
import type { AIMode, GameState, GameStatus } from '../types.js'
import type { GamePublisher } from '../realtime/gameHub.js'
import type { RouteLimit, RouteLimits } from '../rateLimits.js'

const moveBodySchema = {
  type: 'object',
  required: ['move'],
  properties: {
    move: { type: 'string', minLength: 2, maxLength: 7 },
  },
  additionalProperties: false,
} as const

const aiMoveBodySchema = {
  type: 'object',
  required: ['providerId'],
  properties: {
    providerId: { type: 'string', minLength: 1, maxLength: 64 },
  },
  additionalProperties: false,
} as const

const startLoopBodySchema = {
  type: 'object',
  required: ['whiteProviderId', 'blackProviderId'],
  properties: {
    whiteProviderId: { type: 'string', minLength: 1, maxLength: 64 },
    blackProviderId: { type: 'string', minLength: 1, maxLength: 64 },
    mode: { type: 'string', enum: ['guided', 'unguided'] },
  },
  additionalProperties: false,
} as const

const statsQuerySchema = {
  type: 'object',
  properties: { mode: { type: 'string', enum: ['guided', 'unguided'] } },
  additionalProperties: false,
} as const

const listQuerySchema = {
  type: 'object',
  properties: {
    limit: { type: 'integer', minimum: 1, maximum: 100 },
    offset: { type: 'integer', minimum: 0 },
    providerId: { type: 'string', minLength: 1, maxLength: 64 },
    status: { type: 'string', enum: ['ACTIVE', 'CHECK', 'CHECKMATE', 'STALEMATE', 'DRAW', 'FORFEIT', 'ABORTED', 'ADJUDICATED', 'PAUSED'] },
  },
  additionalProperties: false,
} as const

const STATUSES: GameStatus[] = ['ACTIVE', 'CHECK', 'CHECKMATE', 'STALEMATE', 'DRAW', 'FORFEIT', 'ABORTED', 'ADJUDICATED', 'PAUSED']

/** Errores de IA → HTTP. El prefijo AI_ distingue de los errores del jugador. */
const AI_HTTP_STATUS: Record<AIProviderError['code'], number> = {
  REQUEST_FAILED: 502,
  TIMEOUT: 504,
  RATE_LIMITED: 429,
  EMPTY_RESPONSE: 502,
  MALFORMED_RESPONSE: 502,
  ILLEGAL_MOVE: 502,
}

function gameNotFound(reply: FastifyReply, id: string) {
  return reply.code(404).send({
    error: 'GAME_NOT_FOUND',
    message: `No game found with id "${id}".`,
  })
}

function gamePaused(reply: FastifyReply, id: string) {
  return reply.code(409).send({
    error: 'GAME_PAUSED',
    message: `AI game "${id}" is paused. Resume it with POST /games/${id}/resume-ai-loop or end it with POST /games/${id}/stop-ai-loop.`,
  })
}

/**
 * Rutas de partidas. Se construyen con una factoría que cierra sobre el
 * GameStore, el registro de IA y el orquestador inyectados.
 */
export function buildGameRoutes(
  store: GameStore,
  aiRegistry: Map<string, ChessAIProvider>,
  orchestrator: Orchestrator,
  publisher: GamePublisher,
  limits: RouteLimits | false = false,
  analyst?: Analyst,
): FastifyPluginAsync {
  /** Config de rate-limit por ruta (vacía si los límites están desactivados). */
  const limited = (pick: (l: RouteLimits) => RouteLimit) => ({ rateLimit: limits ? pick(limits) : (false as const) })

  return async (app) => {
    /** Difunde a los espectadores sin bloquear ni romper la respuesta HTTP. */
    const broadcast = (id: string, state: GameState) => {
      publisher.publish(id, state).catch((err) => app.log.warn(`[live] publish failed game=${id}: ${err}`))
    }

    /** Analiza la partida entera sin hacer esperar a nadie; el avance llega por el WebSocket. */
    const analyseInBackground = (id: string) => {
      const announce = async () => {
        const view = await getGameView(store, id)
        if (view) broadcast(id, toState(view.record, view.game))
      }
      const report = () => void announce().catch((err) => app.log.warn(`[analysis] announce failed game=${id}: ${err}`))
      void analyst?.update(id, report).then(report)
    }

    app.post('/games', { config: limited((l) => l.createGame) }, async (_request, reply) => {
      const record = await store.create()
      const game = new Chess()
      return reply.code(201).send(toState(record, game))
    })

    app.post<{ Params: { id: string }; Body: { move: string } }>(
      '/games/:id/move',
      { schema: { body: moveBodySchema }, config: limited((l) => l.move) },
      async (request, reply) => {
        const { id } = request.params
        const record = await store.get(id)
        if (!record) return gameNotFound(reply, id)
        if (record.pause) return gamePaused(reply, id)

        // Con un loop IA en curso, la partida la llevan las IAs.
        if (orchestrator.isRunning(id)) {
          return reply.code(409).send({
            error: 'AI_LOOP_IN_PROGRESS',
            message: `An AI loop is running for game "${id}". Stop it with POST /games/${id}/stop-ai-loop to play manually.`,
          })
        }

        try {
          const state = await applyMoveToGame(store, id, request.body.move)
          if (!state) return gameNotFound(reply, id)
          broadcast(id, state)
          if (state.isCheckmate || state.isStalemate || state.isDraw) analyseInBackground(id)
          return reply.send(state)
        } catch (error) {
          if (error instanceof IllegalMoveError) {
            return reply.code(400).send({ error: 'ILLEGAL_MOVE', message: error.message })
          }
          if (error instanceof GameOverError) {
            return reply.code(400).send({ error: 'GAME_ALREADY_OVER', message: error.message })
          }
          throw error
        }
      },
    )

    /**
     * TEMPORAL (Etapa 3): pide una jugada a un proveedor de IA y la aplica
     * reutilizando el mismo servicio interno que POST /move.
     */
    app.post<{ Params: { id: string }; Body: { providerId: string } }>(
      '/games/:id/ai-move',
      { schema: { body: aiMoveBodySchema }, config: limited((l) => l.aiMove) },
      async (request, reply) => {
        const { providerId } = request.body
        const provider = aiRegistry.get(providerId)
        if (!provider) {
          return reply.code(404).send({
            error: 'UNKNOWN_AI_PROVIDER',
            message: `No AI provider with id "${providerId}". Configured: ${[...aiRegistry.keys()].join(', ')}.`,
          })
        }

        const view = await getGameView(store, request.params.id)
        if (!view) return gameNotFound(reply, request.params.id)
        if (view.record.pause) return gamePaused(reply, request.params.id)

        if (orchestrator.isRunning(request.params.id)) {
          return reply.code(409).send({
            error: 'AI_LOOP_IN_PROGRESS',
            message: `An AI loop is running for game "${request.params.id}"; individual ai-moves are disabled until it stops.`,
          })
        }

        if (view.game.isGameOver()) {
          return reply.code(400).send({
            error: 'GAME_ALREADY_OVER',
            message: `Game "${view.record.id}" is already over (${deriveStatus(view.game)}); no more moves can be applied.`,
          })
        }

        let result: { move: string; reasoning?: string }
        try {
          result = await provider.getMove({
            fen: view.game.fen(),
            pgn: view.game.pgn(),
            legalMoves: view.game.moves(),
            color: view.game.turn() === 'w' ? 'white' : 'black',
          })
        } catch (error) {
          if (error instanceof AIProviderError) {
            return reply.code(AI_HTTP_STATUS[error.code]).send({
              error: `AI_${error.code}`,
              message: `[${error.providerId}] ${error.message}`,
            })
          }
          throw error
        }

        // El adaptador ya validó contra legalMoves; esto es defensa en
        // profundidad: el mismo árbitro vuelve a juzgar al aplicar.
        try {
          const state = await applyMoveToGame(store, request.params.id, result.move)
          if (!state) return gameNotFound(reply, request.params.id)
          broadcast(request.params.id, state)
          return reply.send(state)
        } catch (error) {
          if (error instanceof IllegalMoveError) {
            return reply.code(502).send({
              error: 'AI_ILLEGAL_MOVE',
              message: `[${provider.id}] The model returned "${result.move}", which the referee rejected: ${error.message}`,
            })
          }
          if (error instanceof GameOverError) {
            return reply.code(400).send({ error: 'GAME_ALREADY_OVER', message: error.message })
          }
          throw error
        }
      },
    )

    /** Arranca el loop IA-vs-IA asíncrono (202: el estado avanza por canal/polling). */
    app.post<{ Params: { id: string }; Body: { whiteProviderId: string; blackProviderId: string; mode?: AIMode } }>(
      '/games/:id/start-ai-loop',
      { schema: { body: startLoopBodySchema }, config: limited((l) => l.startAILoop) },
      async (request, reply) => {
        const result = await orchestrator.start(request.params.id, request.body)
        if (!result.ok) {
          return reply.code(result.status).send({ error: result.code, message: result.message })
        }
        return reply.code(202).send({
          started: true,
          gameId: request.params.id,
          whiteProviderId: request.body.whiteProviderId,
          blackProviderId: request.body.blackProviderId,
          mode: request.body.mode ?? 'guided',
        })
      },
    )

    /** Reanuda una partida IA en pausa. Comparte límite con start: gasta la misma cuota. */
    app.post<{ Params: { id: string } }>(
      '/games/:id/resume-ai-loop',
      { config: limited((l) => l.startAILoop) },
      async (request, reply) => {
        const result = await orchestrator.resume(request.params.id)
        if (!result.ok) {
          return reply.code(result.status).send({ error: result.code, message: result.message })
        }
        return reply.code(202).send({ resumed: true, gameId: request.params.id })
      },
    )

    /** Corte manual de un loop en curso o de una partida en pausa. */
    app.post<{ Params: { id: string } }>('/games/:id/stop-ai-loop', async (request, reply) => {
      const { id } = request.params
      if (!(await store.get(id))) return gameNotFound(reply, id)
      const stopped = orchestrator.stop(id) || (await orchestrator.abandonPaused(id))
      return reply.send({ stopped })
    })

    app.get<{ Params: { id: string } }>('/games/:id', async (request, reply) => {
      const view = await getGameView(store, request.params.id)
      if (!view) return gameNotFound(reply, request.params.id)
      const { id } = request.params
      return reply.send({ ...toState(view.record, view.game), aiLoopRunning: orchestrator.isRunning(id), aiWait: orchestrator.waitOf(id) })
    })

    /** Notas de todas las jugadas de IA. El estado de la partida solo lleva la última. */
    app.get<{ Params: { id: string } }>('/games/:id/notes', async (request, reply) => {
      const record = await store.get(request.params.id)
      if (!record) return gameNotFound(reply, request.params.id)
      return reply.send({ notes: record.moveReasonings ?? [] })
    })

    /** Analiza una partida terminada que no lo esté (las anteriores a la Etapa 11, por ejemplo). */
    app.post<{ Params: { id: string } }>(
      '/games/:id/analysis',
      { config: limited((l) => l.analysis) },
      async (request, reply) => {
        const { id } = request.params
        const view = await getGameView(store, id)
        if (!view) return gameNotFound(reply, id)
        if (!analyst) {
          return reply.code(503).send({ error: 'ANALYSIS_UNAVAILABLE', message: 'Stockfish is disabled on this server (ENGINE_NODES=0).' })
        }
        if (!view.record.outcome && !view.game.isGameOver()) {
          return reply.code(409).send({ error: 'GAME_NOT_OVER', message: `Game "${id}" is still being played.` })
        }
        analyseInBackground(id)
        return reply.code(202).send({ analyzing: true, gameId: id })
      },
    )

    app.get<{ Params: { id: string } }>('/games/:id/pgn', async (request, reply) => {
      const record = await store.get(request.params.id)
      if (!record) return gameNotFound(reply, request.params.id)
      const nameOf = (id: string | undefined) => (id ? (aiRegistry.get(id)?.displayName ?? id) : 'Jugador')
      return reply
        .type('application/x-chess-pgn; charset=utf-8')
        .header('content-disposition', `attachment; filename="ai-chess-${record.id.slice(0, 8)}.pgn"`)
        .send(exportPgn(record, nameOf))
    })

    /** Historial paginado con filtros (Etapa 5). */
    app.get<{ Querystring: { limit?: number; offset?: number; providerId?: string; status?: string } }>(
      '/games',
      { schema: { querystring: listQuerySchema } },
      async (request, reply) => {
        const q = request.query
        const status = q.status && STATUSES.includes(q.status as GameStatus) ? (q.status as GameStatus) : undefined
        const result = await store.list({ limit: q.limit, offset: q.offset, providerId: q.providerId, status })
        return reply.send(result)
      },
    )

    /** Estadísticas agregadas; con ?mode=, solo las partidas IA de ese modo. */
    app.get<{ Querystring: { mode?: AIMode } }>('/stats', { schema: { querystring: statsQuerySchema } }, async (request) => {
      return store.stats({ mode: request.query.mode })
    })

    /** Providers de IA configurados (para selectores de la UI). */
    app.get('/ai-providers', async () => {
      return {
        providers: [...aiRegistry.values()].map((p) => ({ id: p.id, displayName: p.displayName ?? p.id })),
      }
    })
  }
}
