import { randomUUID } from 'node:crypto'
import type { Orchestrator } from '../ai/orchestrator.js'
import type { ChessAIProvider } from '../ai/provider.js'
import type { GameStore } from '../services/gameStore.js'
import type { AIMode, GameSummary, Tournament, TournamentPairing, TournamentView } from '../types.js'
import { nextStep, roundRobin, standings, type RetryDelays } from './schedule.js'

const DEFAULT_DELAYS: RetryDelays = { quotaMs: 60 * 60_000, providerMs: 15 * 60_000, minMs: 60_000 }
/** Tope de setTimeout: con más, Node dispara al momento. */
const MAX_TIMER_MS = 2 ** 31 - 1

export type TournamentResult = { ok: true; tournament: TournamentView } | { ok: false; status: number; code: string; message: string }

interface Logger {
  info: (msg: string) => void
  warn: (msg: string) => void
}

/**
 * Juega los torneos: una partida a la vez y un torneo a la vez. Si un modelo se
 * queda sin cuota, su partida queda en pausa, sigue con las demás y vuelve a ella
 * cuando se puede. Todo su estado está en la base de datos: tras un reinicio
 * continúa por donde iba.
 */
export function createTournamentManager(deps: {
  store: GameStore
  registry: Map<string, ChessAIProvider>
  orchestrator: Orchestrator
  delays?: Partial<RetryDelays>
  log?: Logger
}) {
  const { store, registry, orchestrator } = deps
  const log = deps.log ?? console
  const delays = { ...DEFAULT_DELAYS, ...deps.delays }
  let closed = false
  let poked = false
  let wake: (() => void) | undefined

  // --- turnos: pausar o cancelar nunca coincide con el arranque de una partida ---
  let queue: Promise<unknown> = Promise.resolve()
  function exclusive<T>(task: () => Promise<T>): Promise<T> {
    const result = queue.then(task)
    queue = result.catch(() => {})
    return result
  }

  function poke(): void {
    poked = true
    wake?.()
  }

  /** Duerme `ms` o hasta el próximo poke(). */
  async function rest(ms: number): Promise<void> {
    if (!poked) {
      let timer: NodeJS.Timeout | undefined
      await new Promise<void>((resolve) => {
        wake = resolve
        if (ms !== Infinity) timer = setTimeout(resolve, Math.min(ms, MAX_TIMER_MS)).unref()
      })
      clearTimeout(timer)
      wake = undefined
    }
    poked = false
  }

  async function running(): Promise<Tournament | undefined> {
    return (await store.listTournaments()).find((t) => t.status === 'RUNNING')
  }

  async function gamesOf(tournament: Tournament): Promise<Map<string, GameSummary>> {
    const { games } = await store.list({ tournamentId: tournament.id, limit: 100 })
    return new Map(games.map((g) => [g.id, g]))
  }

  /** Bucle de fondo. Un fallo (la base de datos caída, por ejemplo) solo lo retrasa. */
  async function run(): Promise<void> {
    while (!closed) {
      let pauseMs: number
      try {
        const tournament = await running()
        pauseMs = tournament ? await advance(tournament) : Infinity
      } catch (err) {
        log.warn(`[tournament] ${err instanceof Error ? err.message : String(err)}`)
        pauseMs = delays.minMs
      }
      if (pauseMs > 0 && !closed) await rest(pauseMs)
    }
  }

  /** Da un paso y devuelve cuánto esperar hasta el siguiente. */
  async function advance(tournament: Tournament): Promise<number> {
    const step = nextStep(tournament, await gamesOf(tournament), Date.now(), delays)
    if (step.kind === 'wait') return Math.max(1, step.until - Date.now())
    if (step.kind === 'done') {
      await exclusive(() => end(tournament.id, 'FINISHED'))
      return 0
    }

    const started = await exclusive(() => play(tournament.id, step.pairing))
    if (started === undefined) return 0 // se pausó o canceló entretanto
    if (!started.ok) return delays.minMs
    await orchestrator.finished(started.gameId)
    return 0
  }

  /** Empieza o reanuda una partida del torneo. undefined si ya no está en marcha. */
  async function play(tournamentId: string, next: TournamentPairing): Promise<{ ok: boolean; gameId: string } | undefined> {
    const tournament = await store.getTournament(tournamentId)
    if (closed || tournament?.status !== 'RUNNING') return undefined

    let { gameId } = next
    if (!gameId) {
      const created = await store.create()
      gameId = created.id
      await store.save({ ...created, tournamentId })
      const pairing = tournament.pairings.find((p) => p.round === next.round && p.white === next.white && p.black === next.black)!
      pairing.gameId = gameId
      await store.saveTournament(tournament)
    }
    const game = await store.get(gameId)
    const result = game?.pause
      ? await orchestrator.resume(gameId)
      : await orchestrator.start(gameId, { whiteProviderId: next.white, blackProviderId: next.black, mode: tournament.mode })
    if (!result.ok) log.warn(`[tournament] game=${gameId} did not start: ${result.code}`)
    return { ok: result.ok, gameId }
  }

  async function end(id: string, status: 'FINISHED' | 'CANCELLED'): Promise<void> {
    const tournament = await store.getTournament(id)
    if (!tournament || tournament.finishedAt) return
    await store.saveTournament({ ...tournament, status, finishedAt: new Date().toISOString() })
    log.info(`[tournament] ${id} ${status}`)
  }

  async function view(tournament: Tournament): Promise<TournamentView> {
    const games = await gamesOf(tournament)
    const current = tournament.pairings.find((p) => p.gameId && orchestrator.isRunning(p.gameId))
    const step = tournament.status === 'RUNNING' && !current ? nextStep(tournament, games, Date.now(), delays) : undefined
    return {
      ...tournament,
      pairings: tournament.pairings.map((p) => {
        const game = p.gameId ? games.get(p.gameId) : undefined
        return { ...p, status: game?.status, winner: game?.winner, moveCount: game?.moveCount, pause: game?.pause }
      }),
      standings: standings(tournament, games),
      currentGameId: current?.gameId,
      waitingUntil: step?.kind === 'wait' ? new Date(step.until).toISOString() : undefined,
    }
  }

  const failure = (status: number, code: string, message: string): TournamentResult => ({ ok: false, status, code, message })
  const success = async (tournament: Tournament): Promise<TournamentResult> => ({ ok: true, tournament: await view(tournament) })
  const notFound = (id: string) => failure(404, 'TOURNAMENT_NOT_FOUND', `No tournament found with id "${id}".`)
  const oneAtATime = () => failure(409, 'TOURNAMENT_IN_PROGRESS', 'Another tournament is running. Pause or cancel it first.')

  function create(input: { providerIds: string[]; rounds: 1 | 2; mode: AIMode }): Promise<TournamentResult> {
    return exclusive(async () => {
      const unknown = input.providerIds.find((id) => !registry.has(id))
      if (unknown) return failure(404, 'UNKNOWN_AI_PROVIDER', `Unknown AI provider "${unknown}".`)
      if (await running()) return oneAtATime()
      const tournament: Tournament = {
        id: randomUUID(),
        createdAt: new Date().toISOString(),
        status: 'RUNNING',
        ...input,
        pairings: roundRobin(input.providerIds, input.rounds),
      }
      await store.saveTournament(tournament)
      poke()
      return success(tournament)
    })
  }

  /** Detiene el torneo. La partida en curso queda guardada y seguirá después. */
  function pause(id: string): Promise<TournamentResult> {
    return exclusive(async () => {
      const tournament = await store.getTournament(id)
      if (!tournament) return notFound(id)
      if (tournament.status !== 'RUNNING') return failure(409, 'TOURNAMENT_NOT_RUNNING', `Tournament "${id}" is not running.`)
      const paused: Tournament = { ...tournament, status: 'PAUSED' }
      await store.saveTournament(paused)
      await Promise.all(tournament.pairings.map((p) => p.gameId && orchestrator.hold(p.gameId)))
      poke()
      return success(paused)
    })
  }

  function resume(id: string): Promise<TournamentResult> {
    return exclusive(async () => {
      const tournament = await store.getTournament(id)
      if (!tournament) return notFound(id)
      if (tournament.status !== 'PAUSED') return failure(409, 'TOURNAMENT_NOT_PAUSED', `Tournament "${id}" is not paused.`)
      if (await running()) return oneAtATime()
      const resumed: Tournament = { ...tournament, status: 'RUNNING' }
      await store.saveTournament(resumed)
      poke()
      return success(resumed)
    })
  }

  /** Termina el torneo para siempre. Lo ya jugado se conserva y cuenta. */
  function cancel(id: string): Promise<TournamentResult> {
    return exclusive(async () => {
      const tournament = await store.getTournament(id)
      if (!tournament) return notFound(id)
      if (tournament.finishedAt) return failure(409, 'TOURNAMENT_OVER', `Tournament "${id}" is already over.`)
      await end(id, 'CANCELLED')
      for (const { gameId } of tournament.pairings) {
        if (!gameId) continue
        await orchestrator.hold(gameId)
        await orchestrator.abandonPaused(gameId)
      }
      poke()
      return success((await store.getTournament(id))!)
    })
  }

  async function get(id: string): Promise<TournamentResult> {
    const tournament = await store.getTournament(id)
    return tournament ? success(tournament) : notFound(id)
  }

  /** Los más recientes primero. */
  async function list(): Promise<TournamentView[]> {
    return Promise.all((await store.listTournaments()).map(view))
  }

  /** Para el bucle. Las partidas en curso las guarda orchestrator.stopAll(). */
  async function close(): Promise<void> {
    closed = true
    poke()
    await exclusive(async () => {})
  }

  return { start: () => void run(), create, pause, resume, cancel, get, list, close }
}

export type TournamentManager = ReturnType<typeof createTournamentManager>
