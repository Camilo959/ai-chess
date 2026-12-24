import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import { CLOCKS, type ClockId, type SeatClaim } from '../duels/duel.js'
import type { Duels } from '../duels/duels.js'
import type { RouteLimit, RouteLimits } from '../rateLimits.js'
import type { Side } from '../types.js'
import type { Session } from './session.js'

const createBodySchema = {
  type: 'object',
  required: ['color'],
  properties: {
    color: { type: 'string', enum: ['white', 'black', 'random'] },
    clock: { type: 'string', enum: Object.keys(CLOCKS) },
  },
  additionalProperties: false,
} as const

const joinBodySchema = {
  type: 'object',
  required: ['invite'],
  properties: { invite: { type: 'string', minLength: 1, maxLength: 64 } },
  additionalProperties: false,
} as const

const drawBodySchema = {
  type: 'object',
  required: ['agree'],
  properties: { agree: { type: 'boolean' } },
  additionalProperties: false,
} as const

/** Cuenta de quien pide algo. Jugar con otra persona no la exige: si falla, se sigue sin ella. */
async function accountOf(request: FastifyRequest, session: Session): Promise<string | undefined> {
  if (!request.headers.authorization) return undefined
  return session(request).then((user) => user.id, () => undefined)
}

/** La clave del sitio (cabecera X-Seat) o, si no la trae, la cuenta. */
export async function seatClaim(request: FastifyRequest, session: Session): Promise<SeatClaim> {
  const key = request.headers['x-seat']
  return typeof key === 'string' && key ? { key } : { userId: await accountOf(request, session) }
}

/** Partidas entre dos personas. Mover y rendirse van por las rutas de siempre. */
export function buildDuelRoutes(duels: Duels, session: Session, limits: RouteLimits | false = false): FastifyPluginAsync {
  const limited = (pick: (l: RouteLimits) => RouteLimit) => ({ rateLimit: limits ? pick(limits) : (false as const) })

  return async (app) => {
    /** Devuelve la clave del sitio propio y la de la invitación. No se vuelven a dar. */
    app.post<{ Body: { color: Side | 'random'; clock?: ClockId } }>(
      '/duels',
      { schema: { body: createBodySchema }, config: limited((l) => l.createGame) },
      async (request, reply) => reply.code(201).send(await duels.create({ ...request.body, userId: await accountOf(request, session) })),
    )

    app.post<{ Params: { id: string }; Body: { invite: string } }>(
      '/games/:id/join',
      { schema: { body: joinBodySchema }, config: limited((l) => l.createGame) },
      async (request) => duels.join(request.params.id, { ...request.body, userId: await accountOf(request, session) }),
    )

    /** Qué color lleva quien pregunta: para seguir en otro dispositivo con la misma cuenta. */
    app.get<{ Params: { id: string } }>('/games/:id/seat', async (request) => ({
      color: await duels.seatOf(request.params.id, await seatClaim(request, session)),
    }))

    app.post<{ Params: { id: string }; Body: { agree: boolean } }>(
      '/games/:id/draw',
      { schema: { body: drawBodySchema }, config: limited((l) => l.move) },
      async (request) => {
        await duels.draw(request.params.id, await seatClaim(request, session), request.body.agree)
        return { ok: true }
      },
    )

    app.post<{ Params: { id: string } }>('/games/:id/rematch', { config: limited((l) => l.move) }, async (request) => {
      await duels.rematch(request.params.id, await seatClaim(request, session))
      return { ok: true }
    })
  }
}
