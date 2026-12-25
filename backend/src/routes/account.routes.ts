import type { FastifyPluginAsync } from 'fastify'
import type { Accounts, User } from '../accounts/accounts.js'
import type { RouteLimits } from '../rateLimits.js'
import type { Session } from './session.js'

const keyBodySchema = {
  type: 'object',
  required: ['key'],
  properties: { key: { type: 'string', pattern: '^[\\x21-\\x7e]{10,300}$' } },
  additionalProperties: false,
} as const

const aliasBodySchema = {
  type: 'object',
  required: ['alias'],
  properties: { alias: { type: 'string', minLength: 1, maxLength: 60 } },
  additionalProperties: false,
} as const

const pageSchema = {
  type: 'object',
  properties: {
    limit: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
    offset: { type: 'integer', minimum: 0, default: 0 },
  },
} as const

/** La cuenta de quien pregunta: su apodo, su límite de hoy, sus claves de API y borrarla. */
export function buildAccountRoutes(
  accounts: Accounts,
  leaveGames: (user: User) => Promise<void>,
  session: Session,
  limits: RouteLimits | false = false,
): FastifyPluginAsync {
  return async (app) => {
    app.get('/me', async (request) => accounts.profile(await session(request)))

    /** Borra la cuenta al momento y sin vuelta atrás. */
    app.delete('/me', { config: { rateLimit: limits ? limits.saveKey : (false as const) } }, async (request, reply) => {
      const user = await session(request)
      await accounts.remove(user, () => leaveGames(user))
      return reply.code(204).send()
    })

    app.get<{ Querystring: { limit: number; offset: number } }>(
      '/me/key-uses',
      { schema: { querystring: pageSchema } },
      async (request) => accounts.keyUses(await session(request), request.query),
    )

    app.put<{ Body: { alias: string } }>(
      '/me/alias',
      { schema: { body: aliasBodySchema }, config: { rateLimit: limits ? limits.saveKey : (false as const) } },
      async (request) => accounts.saveAlias(await session(request), request.body.alias),
    )

    app.put<{ Params: { service: string }; Body: { key: string } }>(
      '/me/keys/:service',
      { schema: { body: keyBodySchema }, config: { rateLimit: limits ? limits.saveKey : (false as const) } },
      async (request) => accounts.saveKey(await session(request), request.params.service, request.body.key),
    )

    app.delete<{ Params: { service: string } }>('/me/keys/:service', async (request) =>
      accounts.deleteKey(await session(request), request.params.service),
    )
  }
}
