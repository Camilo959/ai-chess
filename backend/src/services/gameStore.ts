import { randomUUID } from 'node:crypto'
import type {
  GameAnalysis,
  GameRecord,
  GameStats,
  GameStatus,
  GameSummary,
  HeadToHeadStats,
  ListGamesOptions,
  ProviderStats,
  ListGamesResult,
  SideAnalysis,
  StatsOptions,
  Tournament,
  VersusHumans,
} from '../types.js'
import { isReady } from '../duels/aiDuel.js'
import { hasBothPlayers } from '../duels/duel.js'
import { humanSide } from './gameService.js'

/**
 * Abstracción de persistencia de partidas (contrato ASÍNCRONO desde la
 * Etapa 5: un store real como Postgres no puede ser síncrono).
 *
 * - create(): registra y devuelve una partida nueva con id UUID v4.
 * - get(id): registro actual, o undefined si no existe.
 * - save(record): persiste un registro obtenido con create()/get() tras
 *   modificarlo (p. ej. al añadir una jugada a `moves`). Sin save(), los
 *   cambios se pierden: create() y get() devuelven copias.
 * - saveAnalysis(id, analysis): escritura aparte, porque Stockfish termina
 *   cuando la partida quizá ya avanzó y un save() pisaría la última jugada.
 * - list(options): historial paginado con filtros, sin las invitaciones que nadie aceptó.
 * - stats(): agregados para la página de estadísticas.
 * - aiDuelResults(): resultados entre las IAs de dos personas, por id de usuario.
 * - openGamesOf(userId): las que tiene sin terminar, también sus invitaciones.
 * - forgetUser(userId, ghost): quita a una persona de todas sus partidas. En las de su IA
 *   contra la de otra queda `ghost` en su lugar, para que el rival conserve el resultado.
 * - *Tournament(s)(): torneos; listTournaments() da los 50 más recientes primero.
 *
 * Implementaciones: InMemoryGameStore (tests/dev sin DATABASE_URL) y
 * PostgresGameStore (Supabase). Las rutas no conocen la implementación.
 */
export interface GameStore {
  create(): Promise<GameRecord>
  get(id: string): Promise<GameRecord | undefined>
  save(record: GameRecord): Promise<void>
  saveAnalysis(id: string, analysis: GameAnalysis): Promise<void>
  list(options?: ListGamesOptions): Promise<ListGamesResult>
  stats(options?: StatsOptions): Promise<GameStats>
  aiDuelResults(): Promise<HeadToHeadStats[]>
  openGamesOf(userId: string): Promise<string[]>
  forgetUser(userId: string, ghost: string): Promise<void>
  saveTournament(tournament: Tournament): Promise<void>
  getTournament(id: string): Promise<Tournament | undefined>
  listTournaments(): Promise<Tournament[]>
}

/**
 * Implementación en memoria: las partidas se pierden al reiniciar el proceso.
 * Devuelve copias, como una BD, para que los tests detecten un save() olvidado.
 */
export class InMemoryGameStore implements GameStore {
  private readonly games = new Map<string, GameRecord>()
  private readonly tournaments = new Map<string, Tournament>()

  async create(): Promise<GameRecord> {
    const record: GameRecord = {
      // UUID v4 nativo de Node (crypto.randomUUID), sin dependencias extra.
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      moves: [],
    }
    this.games.set(record.id, structuredClone(record))
    return record
  }

  async get(id: string): Promise<GameRecord | undefined> {
    return structuredClone(this.games.get(id))
  }

  async save(record: GameRecord): Promise<void> {
    this.games.set(record.id, { ...structuredClone(record), analysis: this.games.get(record.id)?.analysis })
  }

  async saveAnalysis(id: string, analysis: GameAnalysis): Promise<void> {
    const game = this.games.get(id)
    if (game) game.analysis = structuredClone(analysis)
  }

  async saveTournament(tournament: Tournament): Promise<void> {
    this.tournaments.set(tournament.id, structuredClone(tournament))
  }

  async getTournament(id: string): Promise<Tournament | undefined> {
    return structuredClone(this.tournaments.get(id))
  }

  async listTournaments(): Promise<Tournament[]> {
    return structuredClone([...this.tournaments.values()].reverse().slice(0, 50))
  }

  async list(options: ListGamesOptions = {}): Promise<ListGamesResult> {
    const limit = clampLimit(options.limit)
    const offset = Math.max(0, options.offset ?? 0)

    const all = [...this.games.values()]
      .filter((g) => (options.providerId ? g.whiteProviderId === options.providerId || g.blackProviderId === options.providerId : true))
      .filter((g) => (options.status ? recordStatus(g) === options.status : true))
      .filter((g) => (options.duels ? Boolean(g.duel) : true))
      .filter((g) => (options.aiDuels ? Boolean(g.aiDuel) : true))
      .filter((g) => (!g.duel || hasBothPlayers(g.duel)) && (!g.aiDuel || isReady(g.aiDuel)))
      .filter((g) => (options.tournamentId ? g.tournamentId === options.tournamentId : true))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))

    return {
      games: all.slice(offset, offset + limit).map(toSummary),
      total: all.length,
    }
  }

  async stats(options: StatsOptions = {}): Promise<GameStats> {
    const ofMode = [...this.games.values()].filter((g) => !options.mode || g.aiMode === options.mode)
    const all = ofMode.filter((g) => g.whiteProviderId && g.blackProviderId && !g.aiDuel)
    const finished = all.filter((g) => g.winner !== undefined)

    const providers = new Set<string>()
    for (const g of all) {
      if (g.whiteProviderId) providers.add(g.whiteProviderId)
      if (g.blackProviderId) providers.add(g.blackProviderId)
    }

    const byProvider = [...providers]
      .map((providerId) => providerAggregates(all, providerId))
      .sort((a, b) => b.games - a.games)

    return {
      byProvider,
      headToHead: headToHead(finished, (g) => [g.whiteProviderId, g.blackProviderId]),
      versusHumans: versusHumans(ofMode),
      totals: {
        games: all.length,
        finished: finished.length,
        aborted: all.filter((g) => g.outcome?.kind === 'ABORTED').length,
      },
    }
  }

  async aiDuelResults(): Promise<HeadToHeadStats[]> {
    return headToHead([...this.games.values()], (g) => [g.aiDuel?.white?.userId, g.aiDuel?.black?.userId])
  }

  async openGamesOf(userId: string): Promise<string[]> {
    return [...this.games.values()]
      .filter((g) => !g.finishedAt)
      .filter((g) => [g.ownerId, g.duel?.white?.userId, g.duel?.black?.userId, g.aiDuel?.white?.userId, g.aiDuel?.black?.userId].includes(userId))
      .map((g) => g.id)
  }

  async forgetUser(userId: string, ghost: string): Promise<void> {
    for (const g of this.games.values()) {
      if (g.ownerId === userId) g.ownerId = undefined
      for (const side of ['white', 'black'] as const) {
        const seat = g.duel?.[side]
        if (seat?.userId === userId) seat.userId = undefined
        const ai = g.aiDuel?.[side]
        if (ai?.userId === userId) g.aiDuel![side] = { userId: ghost, providerId: ai.providerId, serverQuota: ai.serverQuota }
      }
    }
  }
}

// --- helpers compartibles ---------------------------------------------------

/** Resultados por pareja y color. */
function headToHead(games: GameRecord[], playersOf: (g: GameRecord) => (string | undefined)[]): HeadToHeadStats[] {
  const rows = new Map<string, HeadToHeadStats>()
  for (const g of games) {
    const [white, black] = playersOf(g)
    if (!g.winner || !white || !black) continue
    const key = `${white}|${black}`
    const row = rows.get(key) ?? { white, black, whiteWins: 0, blackWins: 0, draws: 0 }
    rows.set(key, row)
    if (g.winner === 'white') row.whiteWins++
    else if (g.winner === 'black') row.blackWins++
    else row.draws++
  }
  return [...rows.values()]
}

export function toSummary(g: GameRecord): GameSummary {
  return {
    id: g.id,
    createdAt: g.createdAt,
    finishedAt: g.finishedAt,
    status: recordStatus(g),
    winner: g.winner,
    moveCount: g.moves.length,
    whiteProviderId: g.whiteProviderId,
    blackProviderId: g.blackProviderId,
    aiMode: g.aiMode,
    pause: g.pause,
    outcome: g.outcome,
    players: g.aiDuel?.white && g.aiDuel.black && { white: g.aiDuel.white.alias, black: g.aiDuel.black.alias },
  }
}

function recordStatus(g: GameRecord): GameStatus {
  return g.outcome?.kind ?? g.lastStatus ?? 'ACTIVE'
}

function versusHumans(games: GameRecord[]): VersusHumans[] {
  const rows = new Map<string, VersusHumans>()
  for (const g of games) {
    const human = humanSide(g)
    if (!human) continue
    const providerId = (g.whiteProviderId ?? g.blackProviderId)!
    const row = rows.get(providerId) ?? { providerId, games: 0, wins: 0, losses: 0, draws: 0 }
    rows.set(providerId, row)
    row.games++
    if (g.winner === 'draw') row.draws++
    else if (g.winner === human) row.losses++
    else if (g.winner) row.wins++
  }
  return [...rows.values()].sort((a, b) => b.games - a.games)
}

/** Bandos que llevó un modelo: los dos si jugó contra sí mismo. */
function sidesOf(g: GameRecord, providerId: string): ('white' | 'black')[] {
  return (['white', 'black'] as const).filter((s) => (s === 'white' ? g.whiteProviderId : g.blackProviderId) === providerId)
}

/** winner/losses/draws/forfeits/avgMoves de un provider sobre los records. */
function providerAggregates(games: GameRecord[], providerId: string): ProviderStats {
  const mine = games.filter((g) => g.whiteProviderId === providerId || g.blackProviderId === providerId)
  const finished = mine.filter((g) => g.winner !== undefined)

  const side = (g: GameRecord) => (g.whiteProviderId === providerId ? 'white' : 'black')
  let wins = 0
  let losses = 0
  let draws = 0
  let forfeits = 0
  for (const g of finished) {
    if (g.winner === 'draw') draws++
    else if (g.winner === side(g)) wins++
    else {
      losses++
      if (g.outcome?.kind === 'FORFEIT' && g.outcome.loser === side(g)) forfeits++
    }
  }

  const notes = games.flatMap((g) => g.moveReasonings ?? []).filter((n) => n.providerId === providerId && n.latencyMs !== undefined)
  const rejected = [
    ...notes.flatMap((n) => n.rejected ?? []),
    ...finished.filter((g) => g.outcome?.loser === side(g)).flatMap((g) => g.outcome?.rejected ?? []),
  ]
  const sides = mine.flatMap((g) => (g.analysis ? sidesOf(g, providerId).map((s) => g.analysis![s]) : []))
  const total = (pick: (s: SideAnalysis) => number) => sides.reduce((sum, s) => sum + pick(s), 0)
  const analyzedMoves = total((s) => s.moves)
  const average = (values: number[]) => (values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : 0)

  return {
    aiMoves: notes.length,
    avgLatencyMs: average(notes.map((n) => n.latencyMs!)),
    avgTokens: average(notes.filter((n) => n.usage).map((n) => n.usage!.promptTokens + n.usage!.completionTokens)),
    illegalAttempts: rejected.filter((r) => r.code === 'ILLEGAL_MOVE').length,
    analyzedMoves,
    accuracy: analyzedMoves ? Math.round((total((s) => s.accuracy * s.moves) / analyzedMoves) * 10) / 10 : 0,
    mistakes: total((s) => s.mistakes),
    blunders: total((s) => s.blunders),
    providerId,
    games: mine.length,
    wins,
    losses,
    draws,
    forfeits,
    avgMoves: finished.length ? Math.round((finished.reduce((acc, g) => acc + g.moves.length, 0) / finished.length) * 10) / 10 : 0,
  }
}

export function clampLimit(limit: number | undefined): number {
  if (limit === undefined) return 20
  return Math.min(100, Math.max(1, Math.floor(limit)))
}
