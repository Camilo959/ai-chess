import type { FastifyPluginAsync, FastifyReply } from 'fastify'
import type { RouteLimits } from '../rateLimits.js'
import type { TournamentManager, TournamentResult } from '../tournaments/manager.js'
import type { AIMode } from '../types.js'
import { assertAdmin, type Session } from './session.js'

const createBodySchema = {
  type: 'object',
  required: ['providerIds', 'rounds', 'mode'],
  properties: {
    providerIds: {
      type: 'array',
      items: { type: 'string', minLength: 1, maxLength: 64 },
      minItems: 2,
      maxItems: 8, // 56 partidas a ida y vuelta
      uniqueItems: true,
    },
    rounds: { type: 'integer', enum: [1, 2] },
    mode: { type: 'string', enum: ['guided', 'unguided'] },
  },
  additionalProperties: false,
} as const

/** Los torneos los ve cualquiera, pero los lleva el administrador: gastan toda su cuota. */
export function buildTournamentRoutes(
  tournaments: TournamentManager,
  session: Session,
  limits: RouteLimits | false = false,
): FastifyPluginAsync {
  const answer = (reply: FastifyReply, result: TournamentResult, code = 200) =>
    result.ok
      ? reply.code(code).send(result.tournament)
      : reply.code(result.status).send({ error: result.code, message: result.message })

  return async (app) => {
    app.post<{ Body: { providerIds: string[]; rounds: 1 | 2; mode: AIMode } }>(
      '/tournaments',
      { schema: { body: createBodySchema }, config: { rateLimit: limits ? limits.createTournament : (false as const) } },
      async (request, reply) => {
        assertAdmin(await session(request))
        return answer(reply, await tournaments.create(request.body), 201)
      },
    )

    app.get('/tournaments', async () => ({ tournaments: await tournaments.list() }))

    app.get<{ Params: { id: string } }>('/tournaments/:id', async (request, reply) => answer(reply, await tournaments.get(request.params.id)))

    for (const action of ['pause', 'resume', 'cancel'] as const) {
      app.post<{ Params: { id: string } }>(`/tournaments/:id/${action}`, async (request, reply) => {
        assertAdmin(await session(request))
        return answer(reply, await tournaments[action](request.params.id))
      })
    }
  }
}
