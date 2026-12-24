import type { Sql } from 'postgres'

export interface StoredKey {
  service: string
  /** Clave de API cifrada (ver secrets.ts). */
  secret: string
  savedAt: string
}

/**
 * Datos de las personas con sesión. `day` es la fecha UTC (AAAA-MM-DD).
 *
 * - githubLogin(userId): su usuario de GitHub, o undefined si no entró con GitHub.
 * - claimGame(userId, day, limit): cuenta una partida con la cuota del servidor.
 *   false, sin contarla, si ya llegó al límite.
 * - returnGame(userId, day): deshace claimGame si la partida no llegó a empezar.
 * - saveAlias(userId, alias): false si lo tiene otra persona, sin mirar mayúsculas.
 */
export interface AccountStore {
  githubLogin(userId: string): Promise<string | undefined>
  keys(userId: string): Promise<StoredKey[]>
  saveKey(userId: string, service: string, secret: string): Promise<void>
  deleteKey(userId: string, service: string): Promise<void>
  gamesOn(userId: string, day: string): Promise<number>
  claimGame(userId: string, day: string, limit: number): Promise<boolean>
  returnGame(userId: string, day: string): Promise<void>
  alias(userId: string): Promise<string | undefined>
  aliases(userIds: string[]): Promise<Map<string, string>>
  saveAlias(userId: string, alias: string): Promise<boolean>
}

export class PostgresAccountStore implements AccountStore {
  constructor(private readonly sql: Sql) {}

  // De la identidad, y no de user_metadata: esa la puede cambiar cada usuario.
  async githubLogin(userId: string): Promise<string | undefined> {
    const rows = await this.sql<{ login: string | null }[]>`
      select identity_data->>'user_name' as login from auth.identities where user_id = ${userId} and provider = 'github'`
    return rows[0]?.login ?? undefined
  }

  async keys(userId: string): Promise<StoredKey[]> {
    const rows = await this.sql<{ service: string; secret: string; saved_at: Date }[]>`
      select service, secret, saved_at from user_keys where user_id = ${userId}`
    return rows.map((r) => ({ service: r.service, secret: r.secret, savedAt: r.saved_at.toISOString() }))
  }

  async saveKey(userId: string, service: string, secret: string): Promise<void> {
    await this.sql`
      insert into user_keys (user_id, service, secret) values (${userId}, ${service}, ${secret})
      on conflict (user_id, service) do update set secret = excluded.secret, saved_at = now()`
  }

  async deleteKey(userId: string, service: string): Promise<void> {
    await this.sql`delete from user_keys where user_id = ${userId} and service = ${service}`
  }

  async gamesOn(userId: string, day: string): Promise<number> {
    const rows = await this.sql<{ games: number }[]>`select games from daily_games where user_id = ${userId} and day = ${day}`
    return rows[0]?.games ?? 0
  }

  // Una sola sentencia: dos partidas lanzadas a la vez no pueden pasar del límite.
  async claimGame(userId: string, day: string, limit: number): Promise<boolean> {
    if (limit < 1) return false
    const rows = await this.sql`
      insert into daily_games (user_id, day, games) values (${userId}, ${day}, 1)
      on conflict (user_id, day) do update set games = daily_games.games + 1 where daily_games.games < ${limit}
      returning games`
    return rows.length > 0
  }

  async returnGame(userId: string, day: string): Promise<void> {
    await this.sql`update daily_games set games = games - 1 where user_id = ${userId} and day = ${day} and games > 0`
  }

  async alias(userId: string): Promise<string | undefined> {
    return (await this.aliases([userId])).get(userId)
  }

  async aliases(userIds: string[]): Promise<Map<string, string>> {
    if (!userIds.length) return new Map()
    const rows = await this.sql<{ user_id: string; alias: string }[]>`select user_id, alias from players where user_id in ${this.sql(userIds)}`
    return new Map(rows.map((r) => [r.user_id, r.alias]))
  }

  async saveAlias(userId: string, alias: string): Promise<boolean> {
    try {
      await this.sql`
        insert into players (user_id, alias) values (${userId}, ${alias})
        on conflict (user_id) do update set alias = excluded.alias`
      return true
    } catch (err) {
      if ((err as { code?: string }).code === '23505') return false // índice único: es de otra persona
      throw err
    }
  }
}

/** Para los tests. */
export class InMemoryAccountStore implements AccountStore {
  private readonly saved = new Map<string, Map<string, StoredKey>>()
  private readonly games = new Map<string, number>()
  private readonly names = new Map<string, string>()

  /** `logins`: id de usuario → usuario de GitHub. */
  constructor(private readonly logins: Record<string, string> = {}) {}

  async githubLogin(userId: string): Promise<string | undefined> {
    return this.logins[userId]
  }

  async keys(userId: string): Promise<StoredKey[]> {
    return [...(this.saved.get(userId)?.values() ?? [])]
  }

  async saveKey(userId: string, service: string, secret: string): Promise<void> {
    const mine = this.saved.get(userId) ?? new Map<string, StoredKey>()
    this.saved.set(userId, mine.set(service, { service, secret, savedAt: new Date().toISOString() }))
  }

  async deleteKey(userId: string, service: string): Promise<void> {
    this.saved.get(userId)?.delete(service)
  }

  async gamesOn(userId: string, day: string): Promise<number> {
    return this.games.get(`${userId} ${day}`) ?? 0
  }

  async claimGame(userId: string, day: string, limit: number): Promise<boolean> {
    const used = this.games.get(`${userId} ${day}`) ?? 0
    if (used >= limit) return false
    this.games.set(`${userId} ${day}`, used + 1)
    return true
  }

  async returnGame(userId: string, day: string): Promise<void> {
    this.games.set(`${userId} ${day}`, Math.max(0, (await this.gamesOn(userId, day)) - 1))
  }

  async alias(userId: string): Promise<string | undefined> {
    return this.names.get(userId)
  }

  async aliases(userIds: string[]): Promise<Map<string, string>> {
    return new Map([...this.names].filter(([id]) => userIds.includes(id)))
  }

  async saveAlias(userId: string, alias: string): Promise<boolean> {
    if ([...this.names].some(([id, name]) => id !== userId && name.toLowerCase() === alias.toLowerCase())) return false
    this.names.set(userId, alias)
    return true
  }
}
