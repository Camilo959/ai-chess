import type { Sql } from 'postgres'

export interface StoredKey {
  service: string
  /** Clave de API cifrada (ver secrets.ts). */
  secret: string
  savedAt: string
}

/** Una partida en la que se usaron claves propias. */
export interface KeyUse {
  gameId: string
  /** Última petición. */
  at: string
  providerIds: string[]
  requests: number
}

/**
 * Datos de las personas con sesión. `day` es la fecha UTC (AAAA-MM-DD).
 *
 * - github(userId): su cuenta de GitHub, o undefined si no entró con GitHub.
 * - claimGame(userId, day, limit): cuenta una partida con la cuota del servidor.
 *   false, sin contarla, si ya llegó al límite.
 * - returnGame(userId, day): deshace claimGame si la partida no llegó a empezar.
 * - saveAlias(userId, alias): false si lo tiene otra persona, sin mirar mayúsculas.
 * - recordUse(userId, use): suma peticiones hechas con su clave en una partida.
 * - keyUses(userId, since, page): sus partidas con clave propia, las últimas primero.
 * - deleteUser(userId, day, fingerprint): borra su cuenta y sus datos, salvo sus partidas
 *   (ver GameStore.forgetUser). Las contadas en `day` quedan a nombre de la huella.
 * - restoreQuota(userId, day, fingerprint): se las devuelve si vuelve a entrar ese día.
 * - prune(day, since): elimina las huellas anteriores a `day` y los usos anteriores a `since`.
 */
export interface AccountStore {
  github(userId: string): Promise<{ id: string; login: string } | undefined>
  keys(userId: string): Promise<StoredKey[]>
  saveKey(userId: string, service: string, secret: string): Promise<void>
  deleteKey(userId: string, service: string): Promise<void>
  gamesOn(userId: string, day: string): Promise<number>
  claimGame(userId: string, day: string, limit: number): Promise<boolean>
  returnGame(userId: string, day: string): Promise<void>
  alias(userId: string): Promise<string | undefined>
  aliases(userIds: string[]): Promise<Map<string, string>>
  saveAlias(userId: string, alias: string): Promise<boolean>
  recordUse(userId: string, use: { gameId: string; providerId: string; requests: number; at: string }): Promise<void>
  keyUses(userId: string, since: string, page: { limit: number; offset: number }): Promise<{ uses: KeyUse[]; total: number }>
  deleteUser(userId: string, day: string, fingerprint: string): Promise<void>
  restoreQuota(userId: string, day: string, fingerprint: string): Promise<void>
  prune(day: string, since: string): Promise<void>
}

export class PostgresAccountStore implements AccountStore {
  constructor(private readonly sql: Sql) {}

  // De la identidad, y no de user_metadata: esa la puede cambiar cada usuario.
  async github(userId: string): Promise<{ id: string; login: string } | undefined> {
    const rows = await this.sql<{ id: string; login: string | null }[]>`
      select provider_id as id, identity_data->>'user_name' as login from auth.identities where user_id = ${userId} and provider = 'github'`
    const [row] = rows
    return row?.login ? { id: row.id, login: row.login } : undefined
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

  async recordUse(userId: string, use: { gameId: string; providerId: string; requests: number; at: string }): Promise<void> {
    await this.sql`
      insert into key_uses (user_id, game_id, provider_id, requests, last_at)
      values (${userId}, ${use.gameId}, ${use.providerId}, ${use.requests}, ${use.at})
      on conflict (user_id, game_id, provider_id)
      do update set requests = key_uses.requests + excluded.requests, last_at = excluded.last_at`
  }

  async keyUses(userId: string, since: string, page: { limit: number; offset: number }): Promise<{ uses: KeyUse[]; total: number }> {
    const mine = this.sql`from key_uses where user_id = ${userId} and last_at >= ${since}`
    const [rows, totals] = await Promise.all([
      this.sql<{ game_id: string; at: Date; provider_ids: string[]; requests: number }[]>`
        select game_id, max(last_at) as at, array_agg(provider_id order by provider_id) as provider_ids, sum(requests)::int as requests
        ${mine} group by game_id order by at desc, game_id limit ${page.limit} offset ${page.offset}`,
      this.sql<{ total: number }[]>`select count(distinct game_id)::int as total ${mine}`,
    ])
    return {
      uses: rows.map((r) => ({ gameId: r.game_id, at: r.at.toISOString(), providerIds: r.provider_ids, requests: r.requests })),
      total: totals[0].total,
    }
  }

  // Todo o nada: si algo falla, la cuenta sigue entera y se puede volver a intentar.
  async deleteUser(userId: string, day: string, fingerprint: string): Promise<void> {
    await this.sql.begin(async (tx) => {
      await tx`
        insert into deleted_quota (fingerprint, day, games)
        select ${fingerprint}, day, games from daily_games where user_id = ${userId} and day = ${day} and games > 0
        on conflict (fingerprint, day) do update set games = deleted_quota.games + excluded.games`
      await tx`delete from daily_games where user_id = ${userId}`
      await tx`delete from user_keys where user_id = ${userId}`
      await tx`delete from key_uses where user_id = ${userId}`
      await tx`delete from players where user_id = ${userId}`
      // Supabase borra en cascada identidades y sesiones, pero no estas dos: guardan su
      // token de GitHub y su correo.
      await tx`delete from auth.flow_state where user_id = ${userId}`
      await tx`delete from auth.audit_log_entries where payload->>'actor_id' = ${userId}`
      await tx`delete from auth.users where id = ${userId}`
    })
  }

  // Una sola sentencia: dos peticiones a la vez no pueden sumarlas dos veces.
  async restoreQuota(userId: string, day: string, fingerprint: string): Promise<void> {
    await this.sql`
      with old as (delete from deleted_quota where fingerprint = ${fingerprint} and day = ${day} returning games)
      insert into daily_games (user_id, day, games) select ${userId}, ${day}, games from old
      on conflict (user_id, day) do update set games = daily_games.games + excluded.games`
  }

  async prune(day: string, since: string): Promise<void> {
    await this.sql`delete from deleted_quota where day < ${day}`
    await this.sql`delete from key_uses where last_at < ${since}`
  }
}

/** Para los tests. */
export class InMemoryAccountStore implements AccountStore {
  private readonly saved = new Map<string, Map<string, StoredKey>>()
  private readonly games = new Map<string, number>()
  private readonly names = new Map<string, string>()
  private readonly logins: Map<string, string>
  /** `usuario partida modelo` → uso. */
  private readonly used = new Map<string, { userId: string; gameId: string; providerId: string; requests: number; at: string }>()
  /** `huella día` → partidas. */
  private readonly deleted = new Map<string, number>()

  /** `logins`: id de usuario → usuario de GitHub. Con el mismo, son dos cuentas de una persona. */
  constructor(logins: Record<string, string> = {}) {
    this.logins = new Map(Object.entries(logins))
  }

  async github(userId: string): Promise<{ id: string; login: string } | undefined> {
    const login = this.logins.get(userId)
    return login ? { id: login, login } : undefined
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

  async recordUse(userId: string, use: { gameId: string; providerId: string; requests: number; at: string }): Promise<void> {
    const key = `${userId} ${use.gameId} ${use.providerId}`
    this.used.set(key, { ...use, userId, requests: use.requests + (this.used.get(key)?.requests ?? 0) })
  }

  async keyUses(userId: string, since: string, page: { limit: number; offset: number }): Promise<{ uses: KeyUse[]; total: number }> {
    const games = new Map<string, KeyUse>()
    for (const { gameId, providerId, requests, at, userId: owner } of this.used.values()) {
      if (owner !== userId || at < since) continue
      const use = games.get(gameId) ?? { gameId, at, providerIds: [], requests: 0 }
      games.set(gameId, {
        gameId,
        at: at > use.at ? at : use.at,
        providerIds: [...use.providerIds, providerId].sort(),
        requests: use.requests + requests,
      })
    }
    const all = [...games.values()].sort((a, b) => b.at.localeCompare(a.at))
    return { uses: all.slice(page.offset, page.offset + page.limit), total: all.length }
  }

  async deleteUser(userId: string, day: string, fingerprint: string): Promise<void> {
    const played = await this.gamesOn(userId, day)
    const key = `${fingerprint} ${day}`
    if (played) this.deleted.set(key, played + (this.deleted.get(key) ?? 0))
    for (const name of [...this.games.keys()]) if (name.startsWith(`${userId} `)) this.games.delete(name)
    for (const name of [...this.used.keys()]) if (name.startsWith(`${userId} `)) this.used.delete(name)
    this.saved.delete(userId)
    this.names.delete(userId)
    this.logins.delete(userId)
  }

  async restoreQuota(userId: string, day: string, fingerprint: string): Promise<void> {
    const key = `${fingerprint} ${day}`
    const played = this.deleted.get(key)
    if (!played) return
    this.deleted.delete(key)
    this.games.set(`${userId} ${day}`, played + (this.games.get(`${userId} ${day}`) ?? 0))
  }

  async prune(day: string, since: string): Promise<void> {
    for (const key of [...this.deleted.keys()]) if (key.split(' ')[1] < day) this.deleted.delete(key)
    for (const [key, use] of [...this.used]) if (use.at < since) this.used.delete(key)
  }
}
