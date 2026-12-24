import type { FastifyPluginAsync } from 'fastify'
import type { Accounts } from '../accounts/accounts.js'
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

/** La cuenta de quien pregunta: su apodo, su límite de hoy y sus claves de API. */
export function buildAccountRoutes(accounts: Accounts, session: Session, limits: RouteLimits | false = false): FastifyPluginAsync {
  return async (app) => {
    app.get('/me', async (request) => accounts.profile(await session(request)))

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
