import { afterEach, describe, expect, it } from 'vitest'
import { Chess } from 'chess.js'
import { createOrchestrator } from '../src/ai/orchestrator.js'
import { AIProviderError, type ChessAIProvider } from '../src/ai/provider.js'
import { buildApp } from '../src/app.js'
import { InMemoryGameStore } from '../src/services/gameStore.js'
import { ratings } from '../src/stats/elo.js'
import { createTournamentManager } from '../src/tournaments/manager.js'
import { nextStep, roundRobin } from '../src/tournaments/schedule.js'
import type { GameSummary, Tournament, TournamentPairing } from '../src/types.js'
import { ADMIN, people } from './people.js'

const quiet = { info: () => {}, warn: () => {}, error: () => {} }
const MATE = ['f3', 'e5', 'g4', 'Qh4#'] // ganan negras

async function until(cond: () => boolean | Promise<boolean>): Promise<void> {
  const deadline = Date.now() + 4000
  while (!(await cond())) {
    if (Date.now() > deadline) throw new Error('condición no alcanzada')
    await new Promise((r) => setTimeout(r, 5))
  }
}

describe('calendario', () => {
  const count = (pairs: TournamentPairing[], side: 'white' | 'black', id: string) => pairs.filter((p) => p[side] === id).length

  it.each([2, 3, 4, 5, 6, 7, 8])('%i modelos a una vuelta: cada pareja una vez y colores repartidos', (n) => {
    const ids = Array.from({ length: n }, (_, i) => `m${i}`)
    const pairs = roundRobin(ids, 1)
    expect(pairs).toHaveLength((n * (n - 1)) / 2)
    expect(new Set(pairs.map((p) => [p.white, p.black].sort().join())).size).toBe(pairs.length)
    for (const id of ids) expect(Math.abs(count(pairs, 'white', id) - count(pairs, 'black', id))).toBeLessThanOrEqual(1)
    // Nadie juega dos veces en la misma ronda.
    for (const p of pairs) {
      const round = pairs.filter((q) => q.round === p.round).flatMap((q) => [q.white, q.black])
      expect(new Set(round).size).toBe(round.length)
    }
  })

  it('a ida y vuelta, cada pareja juega una vez con cada color', () => {
    const pairs = roundRobin(['a', 'b', 'c', 'd', 'e'], 2)
    expect(pairs).toHaveLength(20)
    expect(new Set(pairs.map((p) => `${p.white}-${p.black}`)).size).toBe(20)
    expect(pairs.at(-1)?.round).toBe(10)
  })
})

describe('qué partida toca', () => {
  const now = Date.parse('2026-12-22T12:00:00Z')
  const minutesAgo = (m: number) => new Date(now - m * 60_000).toISOString()
  const delays = { quotaMs: 3_600_000, providerMs: 900_000, minMs: 60_000 }
  const pairings = [
    { round: 1, white: 'a', black: 'b', gameId: 'g1' },
    { round: 1, white: 'c', black: 'd' },
    { round: 2, white: 'a', black: 'c' },
  ]
  const tournament = { providerIds: ['a', 'b', 'c', 'd'], pairings } as Tournament
  const games = (g1: Partial<GameSummary>) => new Map([['g1', { id: 'g1', ...g1 } as GameSummary]])

  it('un modelo sin cuota no frena las partidas de los demás', () => {
    const pause = { reason: 'QUOTA', providerId: 'a', at: minutesAgo(5) } as const
    expect(nextStep(tournament, games({ pause }), now, delays)).toEqual({ kind: 'play', pairing: pairings[1] })
  })

  it('vuelve a la partida en pausa cuando se cumple el plazo', () => {
    const pause = { reason: 'QUOTA', providerId: 'a', at: minutesAgo(20), retryAt: minutesAgo(1) } as const
    expect(nextStep(tournament, games({ pause }), now, delays)).toEqual({ kind: 'play', pairing: pairings[0] })
  })

  it('una pausa ajena a los modelos se reanuda ya', () => {
    expect(nextStep(tournament, games({ pause: { reason: 'RESTART', at: minutesAgo(0) } }), now, delays)).toEqual({ kind: 'play', pairing: pairings[0] })
  })

  it('si nadie puede jugar, espera al primero que vuelva', () => {
    const only = { ...tournament, pairings: [pairings[0], pairings[2]] }
    const pause = { reason: 'QUOTA', providerId: 'a', at: minutesAgo(10) } as const
    expect(nextStep(only, games({ pause }), now, delays)).toEqual({ kind: 'wait', until: now + 50 * 60_000 })
    const down = { reason: 'PROVIDER', providerId: 'a', at: minutesAgo(10) } as const
    expect(nextStep(only, games({ pause: down }), now, delays)).toEqual({ kind: 'wait', until: now + 5 * 60_000 })
  })

  it('acaba cuando no queda ninguna, también si alguna terminó sin resultado', () => {
    const only = { ...tournament, pairings: [pairings[0]] }
    expect(nextStep(only, games({ finishedAt: minutesAgo(1) }), now, delays)).toEqual({ kind: 'done' })
  })
})

describe('ELO', () => {
  const row = (white: string, black: string, whiteWins: number, blackWins: number, draws = 0) => ({ white, black, whiteWins, blackWins, draws })

  it('ordena por fuerza, con media de 1500 y sin infinitos', () => {
    const [first, second, third] = ratings([row('a', 'b', 3, 0), row('b', 'c', 3, 0), row('a', 'c', 3, 0)])
    expect([first.providerId, second.providerId, third.providerId]).toEqual(['a', 'b', 'c'])
    expect(second.elo).toBe(1500)
    expect(first.elo + third.elo).toBeCloseTo(3000, -1)
    expect(first.elo).toBeLessThan(2300)
    expect(first.games).toBe(6)
  })

  it('con muchas partidas se acerca a la fórmula del ELO y baja el margen', () => {
    const few = ratings([row('a', 'b', 3, 1)])
    const many = ratings([row('a', 'b', 300, 100)])
    expect(many[0].elo - many[1].elo).toBeGreaterThan(185) // 75 % de puntos son 191 de diferencia
    expect(many[0].elo - many[1].elo).toBeLessThanOrEqual(191)
    expect(many[0].margin).toBeLessThan(few[0].margin / 2)
  })

  it('no depende del orden ni cuenta partidas contra sí mismo', () => {
    const rows = [row('a', 'b', 2, 1), row('c', 'a', 0, 2, 1), row('b', 'c', 1, 1, 1)]
    expect(ratings([...rows].reverse())).toEqual(ratings(rows))
    expect(ratings([row('a', 'a', 5, 0)])).toEqual([])
  })
})

// ---------------------------------------------------------------------------

const cleanups: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const close of cleanups.splice(0)) await close()
})

type Brain = (played: number) => string | Error | Promise<string>

/** App completa con modelos guionizados; por defecto todos siguen el mate del loco. */
function setup(brains: Record<string, Brain> = {}, store = new InMemoryGameStore()) {
  const calls: string[] = []
  const registry = new Map<string, ChessAIProvider>(
    ['a', 'b', 'c'].map((id) => [
      id,
      {
        id,
        getMove: async ({ fen }) => {
          const board = new Chess(fen)
          const played = (board.moveNumber() - 1) * 2 + (board.turn() === 'b' ? 1 : 0)
          calls.push(id)
          const move = brains[id] ? await brains[id](played) : MATE[played]
          if (move instanceof Error) throw move
          return { move }
        },
      },
    ]),
  )
  const orchestrator = createOrchestrator({
    store,
    registry,
    publisher: { publish: async () => {} },
    log: quiet,
    options: { delayMs: 0, retryBaseMs: 1 },
  })
  const tournaments = createTournamentManager({ store, registry, orchestrator, log: quiet, delays: { quotaMs: 40, providerMs: 40, minMs: 40 } })
  const app = buildApp({ store, aiRegistry: registry, orchestrator, tournaments, accounts: people(), recoverOrphans: true })
  cleanups.push(() => app.close())
  const call = async (method: 'GET' | 'POST', url: string, payload?: object) => {
    const res = await app.inject({ method, url, payload, headers: ADMIN })
    return { code: res.statusCode, ...res.json() }
  }
  return { app, store, calls, orchestrator, call, create: (body: object = {}) => call('POST', '/tournaments', { providerIds: ['a', 'b', 'c'], rounds: 1, mode: 'guided', ...body }) }
}

const quota = () => new AIProviderError('RATE_LIMITED', 'x', 'daily quota', { daily: true })
const never = () => new Promise<string>(() => {})

describe('torneo', () => {
  it('juega todas las partidas, una a una, y publica la tabla', async () => {
    let playing = 0
    let most = 0
    const slow: Brain = async (played) => {
      most = Math.max(most, ++playing)
      await new Promise((r) => setTimeout(r, 1))
      playing--
      return MATE[played]
    }
    const t = setup({ a: slow, b: slow, c: slow })
    const created = await t.create({ rounds: 2, mode: 'unguided' })
    expect(created).toMatchObject({ code: 201, status: 'RUNNING', rounds: 2 })
    expect(created.pairings).toHaveLength(6)

    await until(async () => (await t.call('GET', `/tournaments/${created.id}`)).status === 'FINISHED')
    const done = await t.call('GET', `/tournaments/${created.id}`)
    expect(most).toBe(1)
    expect(done.pairings.every((p: { winner: string; moveCount: number }) => p.winner === 'black' && p.moveCount === 4)).toBe(true)
    // Siempre ganan las negras: a ida y vuelta, todos empatan a 2 puntos.
    expect(done.standings).toHaveLength(3)
    for (const row of done.standings) expect(row).toMatchObject({ played: 4, wins: 2, losses: 2, points: 2 })
    expect((await t.call('GET', '/tournaments')).tournaments.map((x: { id: string }) => x.id)).toEqual([created.id])

    const game = await t.call('GET', `/games/${done.pairings[0].gameId}`)
    expect(game).toMatchObject({ tournamentId: created.id, aiMode: 'unguided' })
    const stats = await t.call('GET', '/stats?mode=unguided')
    expect(stats.ratings.map((r: { elo: number }) => r.elo)).toEqual([1500, 1500, 1500])
    expect((await t.call('GET', '/stats')).ratings).toEqual([])
  })

  it('sin cuota sigue con las demás partidas y termina la pendiente después', async () => {
    let failures = 2
    const t = setup({ a: (played) => (failures-- > 0 ? quota() : MATE[played]) })
    const { id } = await t.create()
    await until(async () => (await t.call('GET', `/tournaments/${id}`)).status === 'FINISHED')
    const { pairings } = await t.call('GET', `/tournaments/${id}`)
    expect(pairings.every((p: { winner?: string }) => p.winner === 'black')).toBe(true)
    // La partida entre b y c se jugó mientras a esperaba.
    const lastOfA = t.calls.lastIndexOf('a')
    expect(t.calls.slice(0, lastOfA).filter((x) => x !== 'a').length).toBeGreaterThanOrEqual(4)
  })

  it('avisa de cuándo lo volverá a intentar', async () => {
    const t = setup({ a: quota, b: quota, c: quota })
    const { id } = await t.create({ providerIds: ['a', 'b'] })
    await until(async () => Boolean((await t.call('GET', `/tournaments/${id}`)).waitingUntil))
  })

  it('se pausa con la partida guardada y se reanuda en ella', async () => {
    let stuck = true
    const t = setup({ b: (played) => (stuck ? never() : MATE[played]) })
    const { id } = await t.create({ providerIds: ['a', 'b'] })
    await until(async () => Boolean((await t.call('GET', `/tournaments/${id}`)).currentGameId))
    const { currentGameId } = await t.call('GET', `/tournaments/${id}`)

    // Sus partidas no se paran ni se reanudan por separado.
    expect((await t.call('POST', `/games/${currentGameId}/stop-ai-loop`)).error).toBe('TOURNAMENT_GAME')
    expect((await t.create()).error).toBe('TOURNAMENT_IN_PROGRESS')

    expect(await t.call('POST', `/tournaments/${id}/pause`)).toMatchObject({ code: 200, status: 'PAUSED' })
    expect(await t.call('GET', `/games/${currentGameId}`)).toMatchObject({ status: 'PAUSED', pause: { reason: 'MANUAL' }, aiLoopRunning: false })
    expect((await t.call('POST', `/games/${currentGameId}/resume-ai-loop`)).error).toBe('TOURNAMENT_GAME')
    expect((await t.call('POST', `/tournaments/${id}/pause`)).error).toBe('TOURNAMENT_NOT_RUNNING')

    stuck = false
    expect((await t.call('POST', `/tournaments/${id}/resume`)).status).toBe('RUNNING')
    await until(async () => (await t.call('GET', `/tournaments/${id}`)).status === 'FINISHED')
    expect((await t.call('GET', `/tournaments/${id}`)).pairings[0]).toMatchObject({ gameId: currentGameId, winner: 'black' })
    expect((await t.call('POST', `/tournaments/${id}/resume`)).error).toBe('TOURNAMENT_NOT_PAUSED')
  })

  it('al cancelar, lo jugado cuenta y lo pendiente se cierra sin resultado', async () => {
    const t = setup({ c: never })
    const { id } = await t.create()
    const view = () => t.call('GET', `/tournaments/${id}`)
    await until(async () => (await t.store.list({ tournamentId: id })).games.some((g) => !g.finishedAt) && t.calls.includes('c'))
    expect((await t.call('POST', `/tournaments/${id}/cancel`)).status).toBe('CANCELLED')
    const { games } = await t.store.list({ tournamentId: id })
    expect(games.every((g) => g.finishedAt)).toBe(true)
    expect(games.some((g) => g.status === 'ABORTED')).toBe(true)
    expect((await view()).currentGameId).toBeUndefined()
    expect((await t.call('POST', `/tournaments/${id}/cancel`)).error).toBe('TOURNAMENT_OVER')
    expect((await t.create({ providerIds: ['a', 'b'] })).code).toBe(201) // queda sitio para otro
  })

  it('tras un reinicio continúa por donde iba', async () => {
    const before = setup({ b: never })
    const { id } = await before.create({ providerIds: ['a', 'b'], rounds: 2 })
    await until(() => before.calls.includes('b'))
    await before.app.close()
    expect((await before.store.list({ tournamentId: id })).games[0].pause?.reason).toBe('RESTART')

    const after = setup({}, before.store)
    await after.app.ready()
    await until(async () => (await after.call('GET', `/tournaments/${id}`)).status === 'FINISHED')
    expect((await after.store.list({ tournamentId: id })).total).toBe(2) // sin partidas repetidas
  })

  it('valida los datos', async () => {
    const t = setup()
    expect((await t.create({ providerIds: ['a'] })).code).toBe(400)
    expect((await t.create({ providerIds: ['a', 'a'] })).code).toBe(400)
    expect((await t.create({ rounds: 3 })).code).toBe(400)
    expect((await t.create({ providerIds: ['a', 'nope'] })).error).toBe('UNKNOWN_AI_PROVIDER')
    expect((await t.call('GET', '/tournaments/nope')).error).toBe('TOURNAMENT_NOT_FOUND')
    expect((await t.call('POST', '/tournaments/nope/pause')).code).toBe(404)
  })
})
