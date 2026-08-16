import type { FastifyPluginAsync, FastifyReply } from 'fastify'
import { Chess } from 'chess.js'
import { IllegalMoveError, deriveStatus, toState } from '../chess/gameState.js'
import { AIProviderError, type ChessAIProvider } from '../ai/provider.js'
import {
  GameOverError,
  applyMoveToGame,
  getGameView,
} from '../services/gameService.js'
import type { GameStore } from '../services/gameStore.js'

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

/** Errores de IA → HTTP. El prefijo AI_ distingue de los errores del jugador. */
const AI_HTTP_STATUS: Record<AIProviderError['code'], number> = {
  REQUEST_FAILED: 502,
  TIMEOUT: 504,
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

/**
 * Rutas de partidas. Se construyen con una factoría que cierra sobre el
 * GameStore y el registro de proveedores de IA inyectados.
 */
export function buildGameRoutes(
  store: GameStore,
  aiRegistry: Map<string, ChessAIProvider>,
): FastifyPluginAsync {
  return async (app) => {
    app.post('/games', async (_request, reply) => {
      const record = store.create()
      const game = new Chess()
      return reply.code(201).send(toState(record, game))
    })

    app.post<{ Params: { id: string }; Body: { move: string } }>(
      '/games/:id/move',
      { schema: { body: moveBodySchema } },
      async (request, reply) => {
        try {
          const state = applyMoveToGame(store, request.params.id, request.body.move)
          if (!state) return gameNotFound(reply, request.params.id)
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
      { schema: { body: aiMoveBodySchema } },
      async (request, reply) => {
        const { providerId } = request.body
        const provider = aiRegistry.get(providerId)
        if (!provider) {
          return reply.code(404).send({
            error: 'UNKNOWN_AI_PROVIDER',
            message: `No AI provider with id "${providerId}". Configured: ${[...aiRegistry.keys()].join(', ')}.`,
          })
        }

        const view = getGameView(store, request.params.id)
        if (!view) return gameNotFound(reply, request.params.id)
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
          const state = applyMoveToGame(store, request.params.id, result.move)
          if (!state) return gameNotFound(reply, request.params.id)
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

    app.get<{ Params: { id: string } }>('/games/:id', async (request, reply) => {
      const view = getGameView(store, request.params.id)
      if (!view) return gameNotFound(reply, request.params.id)
      return reply.send(toState(view.record, view.game))
    })
  }
}
