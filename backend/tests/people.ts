import { createAccounts } from '../src/accounts/accounts.js'
import { InMemoryAccountStore } from '../src/accounts/accountStore.js'

/** Personas de prueba: el token de sesión es su propio id. `admin` es el dueño del servidor. */
export const people = (extra: Partial<Parameters<typeof createAccounts>[0]> = {}) =>
  createAccounts({
    store: new InMemoryAccountStore({ admin: 'Dueno', ana: 'ana-gh', beto: 'beto-gh' }),
    verify: async (token) => token,
    adminLogin: 'dueno',
    dailyGames: 2,
    log: { warn: () => {} },
    ...extra,
  })

export const as = (id: string) => ({ authorization: `Bearer ${id}` })
export const ADMIN = as('admin')
