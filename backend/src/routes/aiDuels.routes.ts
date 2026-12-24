import type { FastifyPluginAsync } from 'fastify'
import { STRATEGY_MAX } from '../duels/aiDuel.js'
import type { AIDuelChoice, AIDuels } from '../duels/aiDuels.js'
import type { RouteLimit, RouteLimits } from '../rateLimits.js'
import type { Side } from '../types.js'
import type { Session } from './session.js'

const choice = {
  providerId: { type: 'string', minLength: 1, maxLength: 64 },
  strategy: { type: 'string', minLength: 1, maxLength: STRATEGY_MAX },
} as const

const createBodySchema = {
  type: 'object',
  required: ['color', 'providerId', 'strategy'],
  properties: { color: { type: 'string', enum: ['white', 'black', 'random'] }, ...choice },
  additionalProperties: false,
} as const

const joinBodySchema = {
  type: 'object',
  required: ['invite', 'providerId', 'strategy'],
  properties: { invite: { type: 'string', minLength: 1, maxLength: 64 }, ...choice },
  additionalProperties: false,
} as const

/** La IA de una persona contra la de otra. Rendirse va por la ruta de siempre. */
export function buildAIDuelRoutes(aiDuels: AIDuels, session: Session, limits: RouteLimits | false = false): FastifyPluginAsync {
  const limited = (pick: (l: RouteLimits) => RouteLimit) => ({ rateLimit: limits ? pick(limits) : (false as const) })

  return async (app) => {
    /** Devuelve la clave de la invitación. No se vuelve a dar. */
    app.post<{ Body: AIDuelChoice & { color: Side | 'random' } }>(
      '/ai-duels',
      { schema: { body: createBodySchema }, config: limited((l) => l.createGame) },
      async (request, reply) => {
        const { id } = await session(request)
        return reply.code(201).send(await aiDuels.create(id, request.body))
      },
    )

    /** Entra el rival y las IAs empiezan a jugar. */
    app.post<{ Params: { id: string }; Body: AIDuelChoice & { invite: string } }>(
      '/ai-duels/:id/join',
      { schema: { body: joinBodySchema }, config: limited((l) => l.startAILoop) },
      async (request) => {
        const { id } = await session(request)
        return aiDuels.join(request.params.id, id, request.body)
      },
    )

    app.get<{ Params: { id: string } }>('/ai-duels/:id/mine', async (request) => {
      const { id } = await session(request)
      return aiDuels.mine(request.params.id, id)
    })

    app.get('/ai-duels/ranking', async () => ({ players: await aiDuels.ranking() }))
  }
}
