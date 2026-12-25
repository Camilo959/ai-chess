import { createHmac, randomBytes } from 'node:crypto'
import { aiServices, type AIService } from '../ai/providers.config.js'
import { ApiFailure } from '../failure.js'
import type { GameRecord } from '../types.js'
import type { AccountStore, KeyUse } from './accountStore.js'
import type { SecretBox } from './secrets.js'
import type { VerifySession } from './session.js'

const KEY_CHECK_TIMEOUT_MS = 10_000
const DAY_MS = 24 * 60 * 60_000
/** Cuánto se guarda en qué partidas se usó cada clave. */
export const KEY_USES_DAYS = 90
const PRUNE_EVERY_MS = 60 * 60_000

export interface User {
  id: string
  /** Usuario de GitHub. */
  login: string
  /** Dueño del servidor: juega sin límite y lleva los torneos. */
  admin: boolean
}

/** De 3 a 20 letras o números, con separadores sueltos en medio. */
const ALIAS = /^[\p{L}\p{N}](?:[\p{L}\p{N}]|[ _.-](?=[\p{L}\p{N}])){2,19}$/u

/** Lo que ve cada persona de su cuenta. Las claves guardadas nunca se devuelven. */
export interface Profile extends User {
  /** Nombre público en las partidas entre las IAs de dos personas. Ausente hasta que lo elige. */
  alias?: string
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
const tomorrow = () => new Date(Date.parse(today()) + DAY_MS).toISOString()
const usesSince = () => new Date(Date.now() - KEY_USES_DAYS * DAY_MS).toISOString()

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
  const logins = new Map<string, Promise<string | undefined>>()
  /** Cuentas que se están borrando: no pueden empezar nada mientras tanto. */
  const leaving = new Set<string>()
  // Sin USER_KEYS_SECRET, las huellas valen hasta que se reinicie el servidor.
  const spare = randomBytes(32)
  const fingerprint = (githubId: string) =>
    secrets?.fingerprint(`github:${githubId}`) ?? createHmac('sha256', spare).update(githubId).digest('hex')
  let timer: ReturnType<typeof setInterval> | undefined

  async function readLogin(userId: string): Promise<string | undefined> {
    const github = await store.github(userId)
    // Si hoy borró una cuenta anterior, siguen contando las partidas que jugó con ella.
    if (github) await store.restoreQuota(userId, today(), fingerprint(github.id))
    return github?.login
  }

  function loginOf(userId: string): Promise<string | undefined> {
    const known = logins.get(userId)
    if (known) return known
    const reading = readLogin(userId)
    const forget = () => {
      if (logins.get(userId) === reading) logins.delete(userId)
    }
    logins.set(userId, reading)
    reading.then((login) => login ?? forget(), forget)
    return reading
  }

  const isAdmin = (login: string | undefined) => Boolean(adminLogin) && login?.toLowerCase() === adminLogin

  /** Quién es el dueño de un token de sesión. */
  async function identify(token: string): Promise<User> {
    const id = await verify(token)
    const login = await loginOf(id)
    // Con otra forma de entrar bastaría crear cuentas sin fin para saltarse el límite.
    if (!login) throw new ApiFailure(403, 'GITHUB_REQUIRED', 'Sign in with GitHub to play.')
    if (leaving.has(id)) throw new ApiFailure(409, 'ACCOUNT_CLOSING', 'This account is being deleted.')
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
    const [keys, used, alias] = await Promise.all([keysOf(user.id), store.gamesOn(user.id, today()), store.alias(user.id)])
    return {
      ...user,
      alias,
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

  /** NFKC: dos apodos que se ven igual no deben diferir solo en cómo se escriben por dentro. */
  async function saveAlias(user: User, text: string): Promise<Profile> {
    const alias = text.normalize('NFKC').trim()
    if (!ALIAS.test(alias)) {
      throw new ApiFailure(400, 'ALIAS_INVALID', 'Use 3 to 20 letters or digits, with single spaces, dots, hyphens or underscores between them.')
    }
    if (!(await store.saveAlias(user.id, alias))) throw new ApiFailure(409, 'ALIAS_TAKEN', `The alias "${alias}" is already taken.`)
    return profile(user)
  }

  /** Partidas de los últimos 90 días en las que se usaron sus claves. */
  function keyUses(user: User, page: { limit: number; offset: number }): Promise<{ uses: KeyUse[]; total: number }> {
    return store.keyUses(user.id, usesSince(), page)
  }

  /** Apunta peticiones hechas con la clave de una persona. */
  function recordUse(userId: string, gameId: string, providerId: string, requests: number): Promise<void> {
    return store.recordUse(userId, { gameId, providerId, requests, at: new Date().toISOString() })
  }

  /** Borra la cuenta y sus datos. `leaveGames` cierra antes sus partidas y le quita de ellas. */
  async function remove(user: User, leaveGames: () => Promise<void>): Promise<void> {
    const github = await store.github(user.id)
    if (!github || leaving.has(user.id)) throw new ApiFailure(409, 'ACCOUNT_CLOSING', 'This account is being deleted.')
    leaving.add(user.id)
    try {
      await leaveGames()
      await store.deleteUser(user.id, today(), fingerprint(github.id))
      logins.delete(user.id) // su sesión sigue firmada un rato: sin esto seguiría valiendo
    } finally {
      leaving.delete(user.id)
    }
  }

  /** Cada hora elimina lo que ya no debe guardarse. */
  function start(): void {
    const prune = () => void store.prune(today(), usesSince()).catch((err) => log.warn(`[accounts] prune failed: ${err}`))
    prune()
    timer = setInterval(prune, PRUNE_EVERY_MS)
    timer.unref()
  }

  const close = (): void => clearInterval(timer)

  /** Sus claves, y si juega sin límite: por tenerlas todas o por ser el administrador. */
  async function means(userId: string, needed: (string | undefined)[]) {
    const keys = new Map([...(await keysOf(userId))].map(([service, { key }]) => [service, key]))
    const hasAll = needed.every((service) => service && keys.has(service))
    return { keys, unlimited: hasAll || isAdmin(await loginOf(userId)) }
  }

  /** Si podría empezar ahora una partida con este servicio. No la cuenta. */
  async function canPlay(userId: string, service: string | undefined): Promise<boolean> {
    return (await means(userId, [service])).unlimited || (await store.gamesOn(userId, today())) < dailyGames
  }

  /**
   * Claves para una partida que usa estos servicios. Si a su dueño le falta alguna,
   * la partida cuenta en su límite diario, una sola vez aunque se pause y se reanude.
   */
  async function access(game: Pick<GameRecord, 'ownerId' | 'serverQuota'>, needed: (string | undefined)[]): Promise<Access> {
    const { ownerId } = game
    if (!ownerId) return { ok: true, keys: new Map() } // torneos: siempre con las del servidor
    const { keys, unlimited } = await means(ownerId, needed)
    if (unlimited || game.serverQuota) return { ok: true, keys }

    const day = today()
    if (!(await store.claimGame(ownerId, day, dailyGames))) return { ok: false, retryAt: tomorrow() }
    return { ok: true, keys, undo: () => store.returnGame(ownerId, day) }
  }

  return {
    identify,
    profile,
    saveKey,
    deleteKey,
    saveAlias,
    aliasOf: (userId: string) => store.alias(userId),
    aliases: (userIds: string[]) => store.aliases(userIds),
    canPlay,
    access,
    keyUses,
    recordUse,
    remove,
    start,
    close,
  }
}

export type Accounts = ReturnType<typeof createAccounts>
