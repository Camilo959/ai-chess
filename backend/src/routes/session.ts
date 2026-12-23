import type { FastifyRequest } from 'fastify'
import type { Accounts, User } from '../accounts/accounts.js'
import { ApiFailure } from '../failure.js'
import type { GameRecord } from '../types.js'

/** Quién hace la petición, según su cabecera Authorization. Lanza ApiFailure sin sesión. */
export type Session = (request: FastifyRequest) => Promise<User>

export function buildSession(accounts: Accounts | undefined): Session {
  return async (request) => {
    // Sin login configurado se cierra, no se abre: cualquiera gastaría la cuota.
    if (!accounts) {
      throw new ApiFailure(503, 'LOGIN_DISABLED', 'Login is not configured on this server (SUPABASE_URL and DATABASE_URL).')
    }
    const token = /^Bearer (\S+)$/i.exec(request.headers.authorization ?? '')?.[1]
    if (!token) throw new ApiFailure(401, 'LOGIN_REQUIRED', 'Sign in with GitHub first.')
    return accounts.identify(token)
  }
}

/** Solo quien creó una partida la maneja. Las que no tienen dueño, el administrador. */
export function assertOwner(game: GameRecord, user: User): void {
  if (game.ownerId ? game.ownerId !== user.id : !user.admin) {
    throw new ApiFailure(403, 'NOT_YOUR_GAME', `Game "${game.id}" belongs to someone else.`)
  }
}

export function assertAdmin(user: User): void {
  if (!user.admin) throw new ApiFailure(403, 'ADMIN_ONLY', 'Only the server owner can do this.')
}
