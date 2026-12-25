import postgres, { type Sql } from 'postgres'
import { randomUUID } from 'node:crypto'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
import type { GameStore } from './gameStore.js'
import { clampLimit } from './gameStore.js'
import type {
  AIDuel,
  AIMode,
  Duel,
  GameAnalysis,
  GameOutcome,
  GamePause,
  GameRecord,
  GameStats,
  GameStatus,
  GameSummary,
  HeadToHeadStats,
  ListGamesOptions,
  ListGamesResult,
  MoveReasoning,
  StatsOptions,
  Tournament,
  VersusHumans,
} from '../types.js'

/**
 * GameStore sobre Postgres (Supabase en este proyecto). Conexión directa con
 * la connection string en DATABASE_URL — la BD nunca se expone al frontend;
 * el árbitro y las rutas no conocen esta implementación.
 */
export class PostgresGameStore implements GameStore {
  readonly sql: Sql

  constructor(connectionString: string) {
    // max pequeño: proyecto personal, pooler de Supabase.
    this.sql = postgres(connectionString, { max: 5, idle_timeout: 20, prepare: false }) // prepare:false → compatible con el pooler de Supabase (6543)
  }

  /** Serializa a jsonb aceptando tipos de interfaz (sin firma de índice). */
  private json(value: unknown) {
    return this.sql.json(value as never)
  }

  async create(): Promise<GameRecord> {
    const record: GameRecord = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      moves: [],
    }
    await this.sql`
      insert into games (id, created_at, moves, move_reasonings, status)
      values (${record.id}, ${record.createdAt}, ${this.json([])}, ${this.json([])}, 'ACTIVE')
    `
    return record
  }

  async get(id: string): Promise<GameRecord | undefined> {
    // La columna es uuid: un id con otro formato haría fallar la query (500);
    // no puede existir, así que es un simple "no encontrada" (404).
    if (!UUID_RE.test(id)) return undefined
    const rows = (await this.sql`select * from games where id = ${id}`) as unknown as GameRow[]
    return rows[0] ? rowToRecord(rows[0]) : undefined
  }

  async save(record: GameRecord): Promise<void> {
    await this.sql`
      insert into games (id, created_at, finished_at, moves, move_reasonings, status, winner, white_provider_id, black_provider_id, outcome, ai_mode, tournament_id, owner_id, server_quota, pause, duel, ai_duel)
      values (
        ${record.id},
        ${record.createdAt},
        ${record.finishedAt ?? null},
        ${this.json(record.moves)},
        ${this.json(record.moveReasonings ?? [])},
        ${record.outcome?.kind ?? record.lastStatus ?? 'ACTIVE'},
        ${record.winner ?? null},
        ${record.whiteProviderId ?? null},
        ${record.blackProviderId ?? null},
        ${record.outcome ? this.json(record.outcome) : null},
        ${record.aiMode ?? null},
        ${record.tournamentId ?? null},
        ${record.ownerId ?? null},
        ${record.serverQuota ?? false},
        ${record.pause ? this.json(record.pause) : null},
        ${record.duel ? this.json(record.duel) : null},
        ${record.aiDuel ? this.json(record.aiDuel) : null}
      )
      on conflict (id) do update set
        finished_at = excluded.finished_at,
        moves = excluded.moves,
        move_reasonings = excluded.move_reasonings,
        status = excluded.status,
        winner = excluded.winner,
        white_provider_id = excluded.white_provider_id,
        black_provider_id = excluded.black_provider_id,
        outcome = excluded.outcome,
        ai_mode = excluded.ai_mode,
        tournament_id = excluded.tournament_id,
        owner_id = excluded.owner_id,
        server_quota = excluded.server_quota,
        pause = excluded.pause,
        duel = excluded.duel,
        ai_duel = excluded.ai_duel
    `
  }

  async saveAnalysis(id: string, analysis: GameAnalysis): Promise<void> {
    await this.sql`update games set analysis = ${this.json(analysis)} where id = ${id}`
  }

  async saveTournament(t: Tournament): Promise<void> {
    await this.sql`
      insert into tournaments (id, created_at, data) values (${t.id}, ${t.createdAt}, ${this.json(t)})
      on conflict (id) do update set data = excluded.data
    `
  }

  async getTournament(id: string): Promise<Tournament | undefined> {
    if (!UUID_RE.test(id)) return undefined
    const rows = (await this.sql`select data from tournaments where id = ${id}`) as unknown as { data: Tournament }[]
    return rows[0]?.data
  }

  async listTournaments(): Promise<Tournament[]> {
    const rows = (await this.sql`select data from tournaments order by created_at desc limit 50`) as unknown as { data: Tournament }[]
    return rows.map((r) => r.data)
  }

  async list(options: ListGamesOptions = {}): Promise<ListGamesResult> {
    const limit = clampLimit(options.limit)
    const offset = Math.max(0, options.offset ?? 0)
    const providerId = options.providerId ?? null
    const status = options.status ?? null
    const tournamentId = options.tournamentId ?? null
    const matches = this.sql`
      (${providerId}::text is null or white_provider_id = ${providerId} or black_provider_id = ${providerId})
      and (${status}::text is null or status = ${status})
      and (${tournamentId}::uuid is null or tournament_id = ${tournamentId})
      and (duel is not null or not ${options.duels ?? false}::boolean)
      and (duel is null or (duel->'white' is not null and duel->'black' is not null))
      and (ai_duel is not null or not ${options.aiDuels ?? false}::boolean)
      and (ai_duel is null or (ai_duel->'white' is not null and ai_duel->'black' is not null))`

    // Sin razonamientos ni análisis: pesan y el historial no los muestra.
    const rows = (await this.sql`
      select id, created_at, finished_at, status, winner, white_provider_id, black_provider_id, outcome, ai_mode, pause,
             jsonb_array_length(moves) as move_count,
             ai_duel is not null as is_ai_duel, ai_duel->'white'->>'alias' as white_alias, ai_duel->'black'->>'alias' as black_alias
      from games
      where ${matches}
      order by created_at desc
      limit ${limit} offset ${offset}
    `) as unknown as SummaryRow[]

    const totals = (await this.sql`
      select count(*)::int as total from games where ${matches}
    `) as unknown as Array<{ total: number }>

    return { games: rows.map(rowToSummary), total: totals[0]?.total ?? 0 }
  }

  async stats(options: StatsOptions = {}): Promise<GameStats> {
    const mode = options.mode ?? null
    // La clasificación solo usa partidas entre IAs: contra una persona, o con la estrategia
    // de una, el resultado no depende solo del modelo.
    const betweenAIs = this.sql`ai_duel is null and white_provider_id is not null and black_provider_id is not null and (${mode}::text is null or ai_mode = ${mode})`

    // Una fila por (provider, lado); agregamos en JS: pocas filas y queda claro.
    const providerRows = (await this.sql`
      select side_provider as provider_id,
             count(*)::int as games,
             sum(case when winner = side then 1 else 0 end)::int as wins,
             sum(case when winner is not null and winner <> 'draw' and winner <> side then 1 else 0 end)::int as losses,
             sum(case when winner = 'draw' then 1 else 0 end)::int as draws,
             sum(case when outcome->>'kind' = 'FORFEIT' and outcome->>'loser' = side then 1 else 0 end)::int as forfeits,
             avg(case when winner is not null then jsonb_array_length(moves) end) as avg_moves
      from games,
           lateral (values (white_provider_id, 'white'), (black_provider_id, 'black')) as sides(side_provider, side)
      where ${betweenAIs}
      group by side_provider
      order by games desc
    `) as unknown as Array<{
      provider_id: string
      games: number
      wins: number
      losses: number
      draws: number
      forfeits: number
      avg_moves: string | number | null
    }>

    // Telemetría por jugada: solo las notas que la llevan (partidas desde la Etapa 8).
    const noteRows = (await this.sql`
      select note->>'providerId' as provider_id,
             count(*)::int as ai_moves,
             avg((note->>'latencyMs')::numeric) as avg_latency,
             avg((note->'usage'->>'promptTokens')::numeric + (note->'usage'->>'completionTokens')::numeric) as avg_tokens,
             sum((select count(*) from jsonb_array_elements(coalesce(note->'rejected', '[]')) r where r->>'code' = 'ILLEGAL_MOVE'))::int as illegal
      from games, lateral jsonb_array_elements(move_reasonings) as note
      where note->>'latencyMs' is not null and ${betweenAIs}
      group by 1
    `) as unknown as Array<{
      provider_id: string
      ai_moves: number
      avg_latency: string | null
      avg_tokens: string | null
      illegal: number
    }>

    const analysisRows = (await this.sql`
      select side_provider as provider_id,
             sum((analysis->side->>'moves')::int)::int as moves,
             sum((analysis->side->>'accuracy')::numeric * (analysis->side->>'moves')::int) as accuracy_sum,
             sum((analysis->side->>'mistakes')::int)::int as mistakes,
             sum((analysis->side->>'blunders')::int)::int as blunders
      from games,
           lateral (values (white_provider_id, 'white'), (black_provider_id, 'black')) as sides(side_provider, side)
      where analysis is not null and ${betweenAIs}
      group by side_provider
    `) as unknown as Array<{ provider_id: string; moves: number; accuracy_sum: string; mistakes: number; blunders: number }>

    // Los intentos que costaron la partida no tienen jugada: viven en el desenlace.
    const forfeitRows = (await this.sql`
      select case when outcome->>'loser' = 'white' then white_provider_id else black_provider_id end as provider_id,
             sum((select count(*) from jsonb_array_elements(coalesce(outcome->'rejected', '[]')) r where r->>'code' = 'ILLEGAL_MOVE'))::int as illegal
      from games
      where outcome->>'kind' = 'FORFEIT' and ${betweenAIs}
      group by 1
    `) as unknown as Array<{ provider_id: string | null; illegal: number }>

    const headRows = (await this.sql`
      select white_provider_id as white, black_provider_id as black,
             sum(case when winner = 'white' then 1 else 0 end)::int as white_wins,
             sum(case when winner = 'black' then 1 else 0 end)::int as black_wins,
             sum(case when winner = 'draw' then 1 else 0 end)::int as draws
      from games
      where winner is not null and ${betweenAIs}
      group by white_provider_id, black_provider_id
      order by count(*) desc -- Postgres no admite alias dentro de expresiones del ORDER BY
    `) as unknown as Array<{
      white: string
      black: string
      white_wins: number
      black_wins: number
      draws: number
    }>

    const totalsRows = (await this.sql`
      select count(*)::int as games,
             sum(case when winner is not null then 1 else 0 end)::int as finished,
             sum(case when outcome->>'kind' = 'ABORTED' then 1 else 0 end)::int as aborted
      from games
      where ${betweenAIs}
    `) as unknown as Array<{ games: number; finished: number; aborted: number }>

    const versusHumans = (await this.sql`
      select coalesce(white_provider_id, black_provider_id) as "providerId",
             count(*)::int as games,
             count(*) filter (where winner = case when white_provider_id is null then 'black' else 'white' end)::int as wins,
             count(*) filter (where winner = case when white_provider_id is null then 'white' else 'black' end)::int as losses,
             count(*) filter (where winner = 'draw')::int as draws
      from games
      where (white_provider_id is null) <> (black_provider_id is null) and (${mode}::text is null or ai_mode = ${mode})
      group by 1
      order by games desc
    `) as unknown as VersusHumans[]

    const telemetryOf = (providerId: string) => {
      const notes = noteRows.find((n) => n.provider_id === providerId)
      const lost = forfeitRows.find((f) => f.provider_id === providerId)
      const engine = analysisRows.find((a) => a.provider_id === providerId)
      return {
        aiMoves: notes?.ai_moves ?? 0,
        avgLatencyMs: Math.round(Number(notes?.avg_latency ?? 0)),
        avgTokens: Math.round(Number(notes?.avg_tokens ?? 0)),
        illegalAttempts: (notes?.illegal ?? 0) + (lost?.illegal ?? 0),
        analyzedMoves: engine?.moves ?? 0,
        accuracy: engine?.moves ? Math.round((Number(engine.accuracy_sum) / engine.moves) * 10) / 10 : 0,
        mistakes: engine?.mistakes ?? 0,
        blunders: engine?.blunders ?? 0,
      }
    }

    return {
      byProvider: providerRows.map((r) => ({
        ...telemetryOf(r.provider_id),
        providerId: r.provider_id,
        games: r.games,
        wins: r.wins,
        losses: r.losses,
        draws: r.draws,
        forfeits: r.forfeits,
        avgMoves: r.avg_moves === null ? 0 : Math.round(Number(r.avg_moves) * 10) / 10,
      })),
      headToHead: headRows.map((r) => ({
        white: r.white,
        black: r.black,
        whiteWins: r.white_wins,
        blackWins: r.black_wins,
        draws: r.draws,
      })),
      versusHumans: [...versusHumans],
      totals: {
        games: totalsRows[0]?.games ?? 0,
        finished: totalsRows[0]?.finished ?? 0,
        aborted: totalsRows[0]?.aborted ?? 0,
      },
    }
  }

  async aiDuelResults(): Promise<HeadToHeadStats[]> {
    const rows = await this.sql<HeadToHeadStats[]>`
      select ai_duel->'white'->>'userId' as white, ai_duel->'black'->>'userId' as black,
             count(*) filter (where winner = 'white')::int as "whiteWins",
             count(*) filter (where winner = 'black')::int as "blackWins",
             count(*) filter (where winner = 'draw')::int as draws
      from games
      where winner is not null and ai_duel is not null
      group by 1, 2`
    return [...rows]
  }

  async openGamesOf(userId: string): Promise<string[]> {
    const rows = await this.sql<{ id: string }[]>`
      select id from games
      where finished_at is null
        and (owner_id = ${userId}
          or ${userId} in (duel->'white'->>'userId', duel->'black'->>'userId', ai_duel->'white'->>'userId', ai_duel->'black'->>'userId'))`
    return rows.map((r) => r.id)
  }

  async forgetUser(userId: string, ghost: string): Promise<void> {
    await this.sql.begin(async (tx) => {
      await tx`update games set owner_id = null where owner_id = ${userId}`
      for (const side of ['white', 'black']) {
        await tx`update games set duel = duel #- ${[side, 'userId']}::text[] where duel->${side}->>'userId' = ${userId}`
        await tx`
          update games
          set ai_duel = jsonb_set(ai_duel, ${[side]}::text[], (ai_duel->${side}) - 'alias' - 'strategy' || jsonb_build_object('userId', ${ghost}::text))
          where ai_duel->${side}->>'userId' = ${userId}`
      }
    })
  }

  async close(): Promise<void> {
    await this.sql.end({ timeout: 5 })
  }
}

// --- mapeo fila ↔ record ----------------------------------------------------

interface SummaryRow {
  id: string
  created_at: string | Date
  finished_at: string | Date | null
  move_count: number
  status: string
  winner: 'white' | 'black' | 'draw' | null
  white_provider_id: string | null
  black_provider_id: string | null
  outcome: GameOutcome | null
  ai_mode: AIMode | null
  pause: GamePause | null
  is_ai_duel: boolean
  white_alias: string | null
  black_alias: string | null
}

interface GameRow extends Omit<SummaryRow, 'move_count' | 'is_ai_duel' | 'white_alias' | 'black_alias'> {
  ai_duel: AIDuel | null
  tournament_id: string | null
  duel: Duel | null
  owner_id: string | null
  server_quota: boolean
  moves: string[]
  move_reasonings: MoveReasoning[]
  analysis: GameAnalysis | null
}

function iso(value: string | Date | null | undefined): string | undefined {
  if (value === null || value === undefined) return undefined
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString()
}

function rowToRecord(row: GameRow): GameRecord {
  return {
    id: row.id,
    createdAt: iso(row.created_at)!,
    moves: Array.isArray(row.moves) ? row.moves : [],
    moveReasonings: Array.isArray(row.move_reasonings) ? row.move_reasonings : [],
    lastStatus: row.status as GameStatus,
    winner: row.winner ?? undefined,
    finishedAt: iso(row.finished_at),
    whiteProviderId: row.white_provider_id ?? undefined,
    blackProviderId: row.black_provider_id ?? undefined,
    aiMode: row.ai_mode ?? undefined,
    tournamentId: row.tournament_id ?? undefined,
    ownerId: row.owner_id ?? undefined,
    serverQuota: row.server_quota || undefined,
    duel: row.duel ?? undefined,
    aiDuel: row.ai_duel ?? undefined,
    pause: row.pause ?? undefined,
    outcome: row.outcome ?? undefined,
    analysis: row.analysis ?? undefined,
  }
}

function rowToSummary(row: SummaryRow): GameSummary {
  return {
    id: row.id,
    createdAt: iso(row.created_at)!,
    finishedAt: iso(row.finished_at),
    status: row.status as GameStatus,
    winner: row.winner ?? undefined,
    moveCount: row.move_count,
    whiteProviderId: row.white_provider_id ?? undefined,
    blackProviderId: row.black_provider_id ?? undefined,
    aiMode: row.ai_mode ?? undefined,
    pause: row.pause ?? undefined,
    outcome: row.outcome ?? undefined,
    players: row.is_ai_duel ? { white: row.white_alias ?? undefined, black: row.black_alias ?? undefined } : undefined,
  }
}
