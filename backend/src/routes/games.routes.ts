import { Chess } from 'chess.js'
import type { FastifyPluginAsync, FastifyReply } from 'fastify'
import {
  IllegalMoveError,
  applyMove,
  deriveStatus,
  replayGame,
  toState,
} from '../chess/gameState.js'
import type { GameStore } from '../services/gameStore.js'

const moveBodySchema = {
  type: 'object',
  required: ['move'],
  properties: {
    move: { type: 'string', minLength: 2, maxLength: 7 },
  },
  additionalProperties: false,
} as const

function gameNotFound(reply: FastifyReply, id: string) {
  return reply.code(404).send({
    error: 'GAME_NOT_FOUND',
    message: `No game found with id "${id}".`,
  })
}

/**
 * Rutas de partidas. Se construyen con una factoría que cierra sobre el
 * GameStore inyectado (en memoria hoy, otra implementación mañana), de modo
 * que las rutas nunca dependen de la persistencia concreta.
 */
export function buildGameRoutes(store: GameStore): FastifyPluginAsync {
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
        const record = store.get(request.params.id)
        if (!record) {
          return gameNotFound(reply, request.params.id)
        }

        const game = replayGame(record.moves)

        if (game.isGameOver()) {
          return reply.code(400).send({
            error: 'GAME_ALREADY_OVER',
            message: `Game "${record.id}" is already over (${deriveStatus(game)}); no more moves can be applied.`,
          })
        }

        let san: string
        try {
          san = applyMove(game, request.body.move)
        } catch (error) {
          if (error instanceof IllegalMoveError) {
            return reply.code(400).send({ error: 'ILLEGAL_MOVE', message: error.message })
          }
          throw error
        }

        record.moves.push(san)
        store.save(record)

        return reply.send(toState(record, game))
      },
    )

    app.get<{ Params: { id: string } }>('/games/:id', async (request, reply) => {
      const record = store.get(request.params.id)
      if (!record) {
        return gameNotFound(reply, request.params.id)
      }
      const game = replayGame(record.moves)
      return reply.send(toState(record, game))
    })
  }
}
