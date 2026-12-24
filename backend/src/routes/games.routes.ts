import type { FastifyPluginAsync, FastifyReply } from 'fastify'
import { Chess } from 'chess.js'
import { IllegalMoveError, toState } from '../chess/gameState.js'
import { exportPgn } from '../chess/pgn.js'
import type { ChessAIProvider } from '../ai/provider.js'
import type { Orchestrator } from '../ai/orchestrator.js'
import type { Analyst } from '../engine/analyst.js'
import { ratings } from '../stats/elo.js'
import {
  GameOverError,
  aiToMove,
  applyMoveToGame,
  getGameView,
} from '../services/gameService.js'
import type { GameStore } from '../services/gameStore.js'
import type { AIMode, GameState, GameStatus } from '../types.js'
import type { GamePublisher } from '../realtime/gameHub.js'
import type { RouteLimit, RouteLimits } from '../rateLimits.js'
import type { AIDuels } from '../duels/aiDuels.js'
import type { Duels } from '../duels/duels.js'
import { seatClaim } from './duels.routes.js'
import { assertOwner, type Session } from './session.js'

const moveBodySchema = {
  type: 'object',
  required: ['move'],
  properties: {
    move: { type: 'string', minLength: 2, maxLength: 7 },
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

const startVersusBodySchema = {
  type: 'object',
  required: ['providerId', 'humanColor'],
  properties: {
    providerId: { type: 'string', minLength: 1, maxLength: 64 },
    humanColor: { type: 'string', enum: ['white', 'black'] },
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
    status: { type: 'string', enum: ['ACTIVE', 'CHECK', 'CHECKMATE', 'STALEMATE', 'DRAW', 'FORFEIT', 'ABORTED', 'ADJUDICATED', 'RESIGNED', 'TIMEOUT', 'ABANDONED', 'AGREED', 'PAUSED'] },
  },
  additionalProperties: false,
} as const

const STATUSES: GameStatus[] = ['ACTIVE', 'CHECK', 'CHECKMATE', 'STALEMATE', 'DRAW', 'FORFEIT', 'ABORTED', 'ADJUDICATED', 'RESIGNED', 'TIMEOUT', 'ABANDONED', 'AGREED', 'PAUSED']

/** Sus partidas las gobierna el torneo: pararlas por separado lo dejaría cojo. */
function tournamentGame(reply: FastifyReply, id: string) {
  return reply.code(409).send({ error: 'TOURNAMENT_GAME', message: `Game "${id}" belongs to a tournament. Pause or cancel the tournament.` })
}

/** Juegan solo las IAs, y tras una pausa sigue sola: pararla libraría de la derrota a quien pierde. */
function aiDuelGame(reply: FastifyReply, id: string) {
  return reply.code(409).send({ error: 'AI_DUEL_GAME', message: `Game "${id}" is played by the AIs of two people. They can only resign.` })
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
  session: Session,
  duels: Duels,
  aiDuels: AIDuels,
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
        if (record.aiDuel) return aiDuelGame(reply, id)
        // Sin IA mueve cualquiera; con ella, solo quien creó la partida.
        if (record.whiteProviderId || record.blackProviderId) assertOwner(record, await session(request))
        if (record.pause) return gamePaused(reply, id)

        // Con un loop IA en curso, la partida la llevan las IAs.
        if (orchestrator.isRunning(id)) {
          return reply.code(409).send({
            error: 'AI_LOOP_IN_PROGRESS',
            message: `An AI loop is running for game "${id}". Stop it with POST /games/${id}/stop-ai-loop to play manually.`,
          })
        }

        // Nadie mueve por la IA, aunque aún no esté pensando.
        const aiPlayer = aiToMove(record, record.moves.length)
        if (aiPlayer && !record.outcome) {
          return reply.code(409).send({ error: 'NOT_YOUR_TURN', message: `It is the turn of the AI player "${aiPlayer}".` })
        }

        try {
          if (record.duel) return reply.send(await duels.move(id, await seatClaim(request, session), request.body.move))
          const state = await applyMoveToGame(store, id, request.body.move)
          if (!state) return gameNotFound(reply, id)
          let paused: GameState | undefined
          if (state.isCheckmate || state.isStalemate || state.isDraw) orchestrator.analyseInBackground(id)
          else paused = await orchestrator.reply(id)
          const live = { ...(paused ?? state), aiLoopRunning: orchestrator.isRunning(id) }
          broadcast(id, live)
          return reply.send(live)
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

    /** Arranca el loop IA-vs-IA asíncrono (202: el estado avanza por canal/polling). */
    app.post<{ Params: { id: string }; Body: { whiteProviderId: string; blackProviderId: string; mode?: AIMode } }>(
      '/games/:id/start-ai-loop',
      { schema: { body: startLoopBodySchema }, config: limited((l) => l.startAILoop) },
      async (request, reply) => {
        const { id: ownerId } = await session(request)
        const result = await orchestrator.start(request.params.id, { ...request.body, ownerId })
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

    /** Una persona contra una IA. Si la IA lleva blancas, empieza a pensar ya. */
    app.post<{ Params: { id: string }; Body: { providerId: string; humanColor: 'white' | 'black'; mode?: AIMode } }>(
      '/games/:id/start-vs-ai',
      { schema: { body: startVersusBodySchema }, config: limited((l) => l.startAILoop) },
      async (request, reply) => {
        const { id: ownerId } = await session(request)
        const { providerId, humanColor, mode } = request.body
        const side = humanColor === 'white' ? { blackProviderId: providerId } : { whiteProviderId: providerId }
        const result = await orchestrator.start(request.params.id, { ...side, mode, ownerId })
        if (!result.ok) {
          return reply.code(result.status).send({ error: result.code, message: result.message })
        }
        return reply.code(202).send({ started: true, gameId: request.params.id, providerId, humanColor, mode: mode ?? 'guided' })
      },
    )

    /** Se rinde una persona: contra una IA, contra otra persona o en nombre de su IA. */
    app.post<{ Params: { id: string } }>('/games/:id/resign', async (request, reply) => {
      const { id } = request.params
      const record = await store.get(id)
      if (!record) return gameNotFound(reply, id)
      if (record.duel) {
        await duels.resign(id, await seatClaim(request, session))
        return reply.send({ resigned: true })
      }
      if (record.aiDuel) {
        await aiDuels.resign(id, (await session(request)).id)
        return reply.send({ resigned: true })
      }
      assertOwner(record, await session(request))
      if (await orchestrator.resign(id)) return reply.send({ resigned: true })
      return reply.code(409).send({ error: 'CANNOT_RESIGN', message: `Game "${id}" is over or is not played against an AI.` })
    })

    /** Reanuda una partida IA en pausa. Comparte límite con start: gasta la misma cuota. */
    app.post<{ Params: { id: string } }>(
      '/games/:id/resume-ai-loop',
      { config: limited((l) => l.startAILoop) },
      async (request, reply) => {
        const { id } = request.params
        const record = await store.get(id)
        if (!record) return gameNotFound(reply, id)
        if (record.tournamentId) return tournamentGame(reply, id)
        if (record.aiDuel) return aiDuelGame(reply, id)
        assertOwner(record, await session(request))
        const result = await orchestrator.resume(id)
        if (!result.ok) {
          return reply.code(result.status).send({ error: result.code, message: result.message })
        }
        return reply.code(202).send({ resumed: true, gameId: id })
      },
    )

    /** Corte manual de un loop en curso o de una partida en pausa. */
    app.post<{ Params: { id: string } }>('/games/:id/stop-ai-loop', async (request, reply) => {
      const { id } = request.params
      const record = await store.get(id)
      if (!record) return gameNotFound(reply, id)
      if (record.tournamentId) return tournamentGame(reply, id)
      if (record.aiDuel) return aiDuelGame(reply, id)
      assertOwner(record, await session(request))
      const stopped = orchestrator.stop(id) || (await orchestrator.abandonPaused(id))
      return reply.send({ stopped })
    })

    app.get<{ Params: { id: string } }>('/games/:id', async (request, reply) => {
      const view = await getGameView(store, request.params.id)
      if (!view) return gameNotFound(reply, request.params.id)
      const { id } = request.params
      const state = { ...toState(view.record, view.game), aiLoopRunning: orchestrator.isRunning(id), aiWait: orchestrator.waitOf(id) }
      return reply.send(duels.withPresence(state))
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
        orchestrator.analyseInBackground(id, view.record.duel && duels.refresh)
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

    /** Estadísticas agregadas; con ?mode=, solo las partidas de ese modo, y su ELO. */
    app.get<{ Querystring: { mode?: AIMode } }>('/stats', { schema: { querystring: statsQuerySchema } }, async (request) => {
      const { mode } = request.query
      const stats = await store.stats({ mode })
      // Cada modo tiene su clasificación: mezclarlos daría un ELO sin sentido.
      return { ...stats, ratings: mode ? ratings(stats.headToHead) : [] }
    })

    /** Providers de IA configurados (para selectores de la UI). */
    app.get('/ai-providers', async () => {
      return {
        providers: [...aiRegistry.values()].map((p) => ({ id: p.id, displayName: p.displayName ?? p.id, service: p.service })),
      }
    })
  }
}
