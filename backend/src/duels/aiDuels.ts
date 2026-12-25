import { randomInt } from 'node:crypto'
import type { Accounts } from '../accounts/accounts.js'
import type { Orchestrator, StartLoopResult } from '../ai/orchestrator.js'
import type { ChessAIProvider } from '../ai/provider.js'
import { ApiFailure } from '../failure.js'
import type { GamePublisher } from '../realtime/gameHub.js'
import { setGameOutcome, setGamePause } from '../services/gameService.js'
import type { GameStore } from '../services/gameStore.js'
import { ratings } from '../stats/elo.js'
import { DEFAULT_DELAYS, retryTime, type RetryDelays } from '../tournaments/schedule.js'
import type { AIDuel, GameRecord, GameState, GameSummary, PlayerRating, Side } from '../types.js'
import { EXPIRE_MS, cleanStrategy, isReady, lastProgress, sideOfUser } from './aiDuel.js'
import { fingerprint, isFinished, newKey, other } from './duel.js'
import { createQueues } from './queue.js'

/** Lo que elige cada persona para su IA. */
export interface AIDuelChoice {
  providerId: string
  strategy: string
}

/**
 * La IA de una persona contra la de otra. Cada una elige modelo y estrategia; juegan
 * solo las IAs, cada una con las claves o la cuota de su lado. Si una se queda sin
 * cuota, la partida espera en pausa y sigue sola.
 */
export function createAIDuels(deps: {
  store: GameStore
  registry: Map<string, ChessAIProvider>
  orchestrator: Orchestrator
  publisher: GamePublisher
  /** Sin login no hay partidas de este tipo: las rutas ya lo cortan. */
  accounts?: Pick<Accounts, 'aliasOf' | 'aliases' | 'canPlay'>
  /** Cada cuánto se miran las partidas en pausa. */
  tickMs?: number
  expireMs?: number
  delays?: Partial<RetryDelays>
  log?: { info: (msg: string) => void; warn: (msg: string) => void }
}) {
  const { store, registry, orchestrator, publisher, accounts } = deps
  const log = deps.log ?? console
  const tickMs = deps.tickMs ?? 60_000
  const expireMs = deps.expireMs ?? EXPIRE_MS
  const delays = { ...DEFAULT_DELAYS, ...deps.delays }
  const locked = createQueues()
  let timer: ReturnType<typeof setInterval> | undefined
  let ticking: Promise<void> | undefined
  let closed = false

  async function announce(state: GameState | undefined): Promise<void> {
    if (state) await publisher.publish(state.id, state).catch((err) => log.warn(`[ai-duels] publish failed game=${state.id}: ${err}`))
  }

  async function load(gameId: string): Promise<{ record: GameRecord; duel: AIDuel }> {
    const record = await store.get(gameId)
    if (!record) throw new ApiFailure(404, 'GAME_NOT_FOUND', `No game found with id "${gameId}".`)
    if (!record.aiDuel) throw new ApiFailure(409, 'NOT_AN_AI_DUEL', `Game "${gameId}" is not played between the AIs of two people.`)
    return { record, duel: record.aiDuel }
  }

  async function seated(gameId: string, userId: string) {
    const { record, duel } = await load(gameId)
    const side = sideOfUser(duel, userId)
    if (!side) throw new ApiFailure(403, 'NOT_YOUR_SEAT', `You do not play game "${gameId}".`)
    return { record, duel, side }
  }

  /** Comprueba lo que eligió una persona y prepara su sitio. */
  async function prepare(userId: string, choice: AIDuelChoice) {
    const provider = registry.get(choice.providerId)
    if (!provider) throw new ApiFailure(404, 'UNKNOWN_AI_PROVIDER', `Unknown AI provider "${choice.providerId}".`)
    const strategy = cleanStrategy(choice.strategy)
    if (!strategy) throw new ApiFailure(400, 'STRATEGY_EMPTY', 'Write a strategy for your AI.')
    const alias = await accounts?.aliasOf(userId)
    if (!alias) throw new ApiFailure(409, 'ALIAS_REQUIRED', 'Choose an alias first with PUT /me/alias.')
    return { provider, seat: { userId, alias, providerId: provider.id, strategy } }
  }

  async function create(userId: string, input: AIDuelChoice & { color: Side | 'random' }) {
    const { provider, seat } = await prepare(userId, input)
    // La partida se cuenta cuando entra el rival, pero mejor saberlo antes de invitar.
    if (!(await accounts?.canPlay(userId, provider.service))) {
      throw new ApiFailure(429, 'DAILY_LIMIT', "No games left today with the server's quota.")
    }
    const color: Side = input.color === 'random' ? (randomInt(2) ? 'white' : 'black') : input.color
    const invite = newKey()
    const record = await store.create()
    record.aiDuel = { [color]: seat, invite: fingerprint(invite) }
    await store.save(record)
    return { gameId: record.id, color, invite }
  }

  function startFailure(result: Exclude<StartLoopResult, { ok: true }>, joining: Side): ApiFailure {
    const rival = result.code === 'DAILY_LIMIT' && result.side === other(joining)
    return new ApiFailure(result.status, rival ? 'RIVAL_DAILY_LIMIT' : result.code, result.message)
  }

  /** Ocupa el sitio libre y empieza la partida. Si no puede empezar, la invitación sigue valiendo. */
  function join(gameId: string, userId: string, input: AIDuelChoice & { invite: string }): Promise<{ gameId: string; color: Side }> {
    return locked(gameId, async () => {
      const { record, duel } = await load(gameId)
      if (isReady(duel)) throw new ApiFailure(409, 'INVITE_USED', 'Someone already accepted this invitation.')
      if (isFinished(record)) throw new ApiFailure(409, 'INVITE_CANCELLED', 'This invitation was cancelled.')
      if (duel.invite !== fingerprint(input.invite)) throw new ApiFailure(403, 'INVITE_INVALID', 'The invitation link is not valid.')
      if (Date.now() - Date.parse(record.createdAt) > expireMs) throw new ApiFailure(409, 'INVITE_EXPIRED', 'This invitation has expired.')
      if (sideOfUser(duel, userId)) throw new ApiFailure(409, 'OWN_INVITATION', 'This invitation is yours: send it to someone else.')
      const { seat } = await prepare(userId, input)
      const color: Side = duel.white ? 'black' : 'white'
      duel[color] = seat
      duel.invite = undefined
      duel.startedAt = new Date().toISOString()
      record.whiteProviderId = duel.white!.providerId
      record.blackProviderId = duel.black!.providerId
      // Siempre con lista de jugadas: aquí se comparan estrategias, no quién conoce las reglas.
      record.aiMode = 'guided'
      const result = await orchestrator.startPrepared(record)
      if (!result.ok) throw startFailure(result, color)
      return { gameId, color }
    })
  }

  /** Rendirse cuenta como derrota. Antes de que entre el rival, cancela la invitación. */
  function resign(gameId: string, userId: string): Promise<void> {
    return locked(gameId, async () => {
      const { record, duel, side } = await seated(gameId, userId)
      const over = () => new ApiFailure(400, 'GAME_ALREADY_OVER', 'Game is already over.')
      if (isFinished(record)) throw over()
      if (!isReady(duel)) {
        const at = new Date().toISOString()
        return announce(await setGameOutcome(store, gameId, { kind: 'ABORTED', reason: 'cancelled by a player', at }))
      }
      if (!(await orchestrator.resign(gameId, side))) throw over()
    })
  }

  /** El color y la estrategia de quien pregunta: durante la partida nadie más la ve. */
  async function mine(gameId: string, userId: string): Promise<{ color: Side; strategy: string }> {
    const { duel, side } = await seated(gameId, userId)
    return { color: side, strategy: duel[side]!.strategy ?? '' }
  }

  // --- partidas en pausa --------------------------------------------------------

  async function paused(): Promise<GameSummary[]> {
    const games: GameSummary[] = []
    for (let offset = 0; ; offset += 100) {
      const page = await store.list({ status: 'PAUSED', aiDuels: true, limit: 100, offset })
      games.push(...page.games)
      if (offset + 100 >= page.total) break
    }
    // Primero la que más lleva esperando: los sitios del servidor son pocos.
    return games.sort((a, b) => (a.pause?.at ?? '').localeCompare(b.pause?.at ?? ''))
  }

  /** false si el servidor no admite más partidas ahora. */
  function wake(gameId: string): Promise<boolean> {
    return locked(gameId, async () => {
      const record = await store.get(gameId)
      if (closed || !record?.pause) return true
      const now = Date.now()
      if (now - lastProgress(record) >= expireMs) {
        await orchestrator.abandonPaused(gameId, 'no moves for too long')
        return true
      }
      if (retryTime(record.pause, delays) > now) return true
      const result = await orchestrator.resume(gameId)
      if (result.ok) return true
      if (result.code === 'TOO_MANY_AI_LOOPS') return false
      if (result.code === 'DAILY_LIMIT') {
        const at = new Date(now).toISOString()
        await announce(await setGamePause(store, gameId, { reason: 'LIMIT', side: result.side, at, retryAt: result.retryAt }))
      } else log.warn(`[ai-duels] game=${gameId} did not resume: ${result.code}`)
      return true
    })
  }

  async function review(): Promise<void> {
    for (const { id } of await paused()) if (closed || !(await wake(id))) return
  }

  /** Reanuda las que ya pueden seguir y cierra las que llevan demasiado paradas. */
  function tick(): Promise<void> {
    ticking ??= review()
      .catch((err) => log.warn(`[ai-duels] ${err instanceof Error ? err.message : String(err)}`))
      .finally(() => {
        ticking = undefined
      })
    return ticking
  }

  function start(): void {
    void tick()
    timer = setInterval(() => void tick(), tickMs)
    timer.unref()
  }

  async function close(): Promise<void> {
    closed = true
    clearInterval(timer)
    await ticking
  }

  /** Clasificación de personas, por ELO. Quien borró su cuenta no sale, pero cuenta para sus rivales. */
  async function ranking(): Promise<PlayerRating[]> {
    const results = await store.aiDuelResults()
    const names = await accounts?.aliases([...new Set(results.flatMap((r) => [r.white, r.black]))])
    return ratings(results).flatMap(({ providerId: userId, elo, margin, games }) => {
      const alias = names?.get(userId)
      if (!alias) return []
      const row = { alias, elo, margin, games, wins: 0, draws: 0, losses: 0 }
      for (const r of results) {
        if (r.white !== userId && r.black !== userId) continue
        row.wins += r.white === userId ? r.whiteWins : r.blackWins
        row.losses += r.white === userId ? r.blackWins : r.whiteWins
        row.draws += r.draws
      }
      return row
    })
  }

  return { create, join, resign, mine, ranking, tick, start, close }
}

export type AIDuels = ReturnType<typeof createAIDuels>
