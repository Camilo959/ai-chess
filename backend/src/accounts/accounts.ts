import { aiServices, type AIService } from '../ai/providers.config.js'
import { ApiFailure } from '../failure.js'
import type { GameRecord } from '../types.js'
import type { AccountStore } from './accountStore.js'
import type { SecretBox } from './secrets.js'
import type { VerifySession } from './session.js'

const KEY_CHECK_TIMEOUT_MS = 10_000

export interface User {
  id: string
  /** Usuario de GitHub. */
  login: string
  /** Dueño del servidor: juega sin límite y lleva los torneos. */
  admin: boolean
}

/** Lo que ve cada persona de su cuenta. Las claves guardadas nunca se devuelven. */
export interface Profile extends User {
  /** Partidas de hoy con la cuota del servidor. Ausente si no tiene límite. */
  daily?: { limit: number; used: number; resetsAt: string }
  /** `savedAt`: cuándo guardó su clave de ese servicio. */
  services: { id: string; name: string; keysUrl: string; savedAt?: string }[]
  /** false si el servidor no tiene con qué cifrar claves. */
  canSaveKeys: boolean
}

/** Con qué claves juega una partida. */
export type Access =
  | {
      ok: true
      /** Claves del dueño, por servicio. Las que falten las pone el servidor. */
      keys: ReadonlyMap<string, string>
      /** Presente si acaba de contar en el límite diario: lo deshace. */
      undo?: () => Promise<void>
    }
  | { ok: false; retryAt: string }

const today = () => new Date().toISOString().slice(0, 10)
const tomorrow = () => new Date(Date.parse(today()) + 24 * 60 * 60_000).toISOString()

/** Personas con sesión: quiénes son, sus claves de API y cuánto han jugado hoy. */
export function createAccounts(deps: {
  store: AccountStore
  verify: VerifySession
  /** Sin ella no se pueden guardar claves propias. */
  secrets?: SecretBox
  /** Usuario de GitHub del dueño del servidor. */
  adminLogin?: string
  /** Partidas al día con la cuota del servidor. */
  dailyGames: number
  services?: Record<string, AIService>
  fetchImpl?: typeof fetch
  log?: { warn: (msg: string) => void }
}) {
  const { store, verify, secrets, dailyGames } = deps
  const services = deps.services ?? aiServices
  const fetchImpl = deps.fetchImpl ?? fetch
  const log = deps.log ?? console
  const adminLogin = deps.adminLogin?.trim().toLowerCase()
  const logins = new Map<string, string>()

  async function loginOf(userId: string): Promise<string | undefined> {
    const login = logins.get(userId) ?? (await store.githubLogin(userId))
    if (login) logins.set(userId, login)
    return login
  }

  const isAdmin = (login: string | undefined) => Boolean(adminLogin) && login?.toLowerCase() === adminLogin

  /** Quién es el dueño de un token de sesión. */
  async function identify(token: string): Promise<User> {
    const id = await verify(token)
    const login = await loginOf(id)
    // Con otra forma de entrar bastaría crear cuentas sin fin para saltarse el límite.
    if (!login) throw new ApiFailure(403, 'GITHUB_REQUIRED', 'Sign in with GitHub to play.')
    return { id, login, admin: isAdmin(login) }
  }

  const contextOf = (userId: string, service: string) => `${userId}:${service}`

  /** Claves propias que se pueden descifrar. */
  async function keysOf(userId: string): Promise<Map<string, { key: string; savedAt: string }>> {
    const keys = new Map<string, { key: string; savedAt: string }>()
    if (!secrets) return keys
    for (const { service, secret, savedAt } of await store.keys(userId)) {
      try {
        keys.set(service, { key: secrets.open(secret, contextOf(userId, service)), savedAt })
      } catch {
        log.warn(`[accounts] unreadable ${service} key: USER_KEYS_SECRET changed?`)
      }
    }
    return keys
  }

  async function profile(user: User): Promise<Profile> {
    const [keys, used] = await Promise.all([keysOf(user.id), store.gamesOn(user.id, today())])
    return {
      ...user,
      daily: user.admin ? undefined : { limit: dailyGames, used, resetsAt: tomorrow() },
      services: Object.entries(services).map(([id, { name, keysUrl }]) => ({ id, name, keysUrl, savedAt: keys.get(id)?.savedAt })),
      canSaveKeys: Boolean(secrets),
    }
  }

  function serviceNamed(id: string): AIService {
    if (!Object.hasOwn(services, id)) throw new ApiFailure(404, 'UNKNOWN_SERVICE', `Unknown AI service "${id}".`)
    return services[id as keyof typeof services]
  }

  /** Pide la lista de modelos: comprueba la clave sin gastar cuota de jugadas. */
  async function checkKey(service: AIService, key: string): Promise<void> {
    let status = 0 // 0: no contestó
    try {
      const res = await fetchImpl(`${service.baseURL}/models`, {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(KEY_CHECK_TIMEOUT_MS),
      })
      status = res.status
      await res.body?.cancel()
    } catch {}
    if (status >= 200 && status < 300) return
    if (status === 400 || status === 401 || status === 403) {
      throw new ApiFailure(400, 'KEY_REJECTED', `${service.name} rejected the key.`)
    }
    throw new ApiFailure(502, 'KEY_NOT_CHECKED', `${service.name} did not answer, so the key could not be checked.`)
  }

  async function saveKey(user: User, serviceId: string, key: string): Promise<Profile> {
    const service = serviceNamed(serviceId)
    if (!secrets) throw new ApiFailure(503, 'KEYS_DISABLED', 'This server cannot store keys (USER_KEYS_SECRET is not set).')
    await checkKey(service, key)
    await store.saveKey(user.id, serviceId, secrets.seal(key, contextOf(user.id, serviceId)))
    return profile(user)
  }

  async function deleteKey(user: User, serviceId: string): Promise<Profile> {
    serviceNamed(serviceId)
    await store.deleteKey(user.id, serviceId)
    return profile(user)
  }

  /**
   * Claves para una partida que usa estos servicios. Si a su dueño le falta alguna,
   * la partida cuenta en su límite diario, una sola vez aunque se pause y se reanude.
   */
  async function access(game: GameRecord, needed: (string | undefined)[]): Promise<Access> {
    const { ownerId } = game
    if (!ownerId) return { ok: true, keys: new Map() } // torneos: siempre con las del servidor
    const keys = new Map([...(await keysOf(ownerId))].map(([service, { key }]) => [service, key]))
    const hasAll = needed.every((service) => service && keys.has(service))
    if (hasAll || game.serverQuota || isAdmin(await loginOf(ownerId))) return { ok: true, keys }

    const day = today()
    if (!(await store.claimGame(ownerId, day, dailyGames))) return { ok: false, retryAt: tomorrow() }
    return { ok: true, keys, undo: () => store.returnGame(ownerId, day) }
  }

  return { identify, profile, saveKey, deleteKey, access }
}

export type Accounts = ReturnType<typeof createAccounts>
