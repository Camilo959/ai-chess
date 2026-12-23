import { describe, expect, it } from 'vitest'
import { createOrchestrator } from '../src/ai/orchestrator.js'
import { AIProviderError, type ChessAIProvider } from '../src/ai/provider.js'
import { buildApp } from '../src/app.js'
import { createAnalyst } from '../src/engine/analyst.js'
import type { Engine } from '../src/engine/stockfish.js'
import { GameHub } from '../src/realtime/gameHub.js'
import { InMemoryGameStore } from '../src/services/gameStore.js'
import type { GameState } from '../src/types.js'
import { ADMIN, people } from './people.js'

const quiet = { info: () => {}, warn: () => {}, error: () => {} }

/** IA de guion: cada elemento es una jugada, un error o 'think' (no contesta nunca). */
function scripted(...script: (string | Error)[]): ChessAIProvider {
  let turn = 0
  return {
    id: 'bot',
    getMove: async () => {
      const next = script[turn++]
      if (next instanceof Error) throw next
      if (next === undefined || next === 'think') return new Promise(() => {})
      return { move: next, reasoning: `idea ${turn}` }
    },
  }
}

function setup(bot: ChessAIProvider, extra: { store?: InMemoryGameStore; maxConcurrent?: number; onPublish?: (state: GameState) => void } = {}) {
  const store = extra.store ?? new InMemoryGameStore()
  const published: GameState[] = []
  const hub = new GameHub()
  hub.publish = async (_id, state) => {
    published.push(state)
    extra.onPublish?.(state)
  }
  let evaluations = 0
  const engine: Engine = {
    async evaluate() {
      evaluations++
      return { cp: 0 }
    },
    close() {},
  }
  const registry = new Map<string, ChessAIProvider>([
    [bot.id, bot],
    ['rival', { id: 'rival', getMove: () => new Promise<never>(() => {}) }],
  ])
  const orchestrator = createOrchestrator({
    store,
    registry,
    publisher: hub,
    analyst: createAnalyst({ store, engine, log: quiet }),
    log: quiet,
    options: { delayMs: 0, maxConcurrent: extra.maxConcurrent ?? 3, maxMoves: 4 },
  })
  const app = buildApp({ store, aiRegistry: registry, orchestrator, hub, engine, accounts: people() })
  const post = (url: string, payload?: object) => app.inject({ method: 'POST', url, payload, headers: ADMIN })
  return {
    app,
    store,
    orchestrator,
    published,
    post,
    evaluations: () => evaluations,
    state: async (id: string) => (await app.inject(`/games/${id}`)).json(),
    move: (id: string, move: string) => post(`/games/${id}/move`, { move }),
    async start(humanColor: 'white' | 'black') {
      const { id } = await store.create()
      const res = await post(`/games/${id}/start-vs-ai`, { providerId: bot.id, humanColor })
      expect(res.statusCode).toBe(202)
      return id
    },
  }
}

async function until(cond: () => boolean | Promise<boolean>): Promise<void> {
  const deadline = Date.now() + 3000
  while (!(await cond())) {
    if (Date.now() > deadline) throw new Error('condición no alcanzada')
    await new Promise((r) => setTimeout(r, 5))
  }
}

const illegal = () => new AIProviderError('ILLEGAL_MOVE', 'bot', '"Ke2" is not legal.')

describe('persona contra IA', () => {
  it('con blancas mueve la persona y contesta la IA', async () => {
    const t = setup(scripted('e5', 'Nc6'))
    const id = await t.start('white')
    expect(await t.state(id)).toMatchObject({ aiLoopRunning: false, blackProviderId: 'bot', moveHistory: [] })

    const res = await t.move(id, 'e4')
    expect(res.json()).toMatchObject({ moveHistory: ['e4'], aiLoopRunning: true })
    await until(async () => (await t.state(id)).moveHistory.length === 2)
    expect(await t.state(id)).toMatchObject({ aiLoopRunning: false, lastNote: { san: 'e5', reasoning: 'idea 1' } })

    // Los espectadores ven las dos jugadas en orden y saben a quién le toca.
    const live = t.published.map((s) => [s.moveHistory.length, (s as GameState & { aiLoopRunning: boolean }).aiLoopRunning])
    expect(live).toEqual([[1, true], [2, false]])
  })

  it('con negras abre la IA', async () => {
    const t = setup(scripted('d4', 'c4'))
    const id = await t.start('black')
    await until(async () => (await t.state(id)).moveHistory.length === 1)
    expect((await t.move(id, 'd5')).statusCode).toBe(200)
    await until(async () => (await t.state(id)).moveHistory.length === 3)
  })

  it('se puede contestar en el instante en que se difunde la jugada de la IA', async () => {
    const answers: Promise<number>[] = []
    const t = setup(scripted('d4', 'think'), {
      onPublish: (s) => {
        if (s.moveHistory.length === 1) answers.push(t.move(s.id, 'd5').then((r) => r.statusCode))
      },
    })
    const id = await t.start('black')
    await until(() => answers.length === 1)
    expect(await answers[0]).toBe(200)
    await new Promise((r) => setTimeout(r, 20))
    expect(t.orchestrator.isRunning(id)).toBe(true) // el cierre del turno anterior no libera el nuevo
  })

  it('nadie mueve por la IA', async () => {
    const t = setup(scripted('think'))
    const id = await t.start('white')
    await t.move(id, 'e4')
    expect((await t.move(id, 'e5')).json().error).toBe('AI_LOOP_IN_PROGRESS')

    // Su turno, pero sin estar pensando (por ejemplo, si se retiró el modelo).
    const record = await t.store.create()
    await t.store.save({ ...record, whiteProviderId: 'gone' })
    expect((await t.move(record.id, 'e4')).json().error).toBe('NOT_YOUR_TURN')
  })

  it('los jugadores no se cambian a mitad de partida', async () => {
    const t = setup(scripted('e5'))
    const id = await t.start('white')
    const again = await t.post(`/games/${id}/start-ai-loop`, { whiteProviderId: 'rival', blackProviderId: 'bot' })
    expect(again.statusCode).toBe(409)
    expect(again.json().error).toBe('GAME_ALREADY_STARTED')
  })

  it('valida el modelo y el color', async () => {
    const t = setup(scripted())
    const { id } = await t.store.create()
    expect((await t.post(`/games/${id}/start-vs-ai`, { providerId: 'nope', humanColor: 'white' })).statusCode).toBeGreaterThanOrEqual(400)
    expect((await t.post(`/games/${id}/start-vs-ai`, { providerId: 'bot', humanColor: 'red' })).statusCode).toBe(400)
    expect((await t.post('/games/nope/start-vs-ai', { providerId: 'bot', humanColor: 'white' })).statusCode).toBe(404)
    expect((await t.state(id)).blackProviderId).toBeUndefined()
  })

  it('no ocupa cupo de partidas entre IAs', async () => {
    const t = setup(scripted('think'), { maxConcurrent: 1 })
    const id = await t.start('white')
    await t.move(id, 'e4')
    const rivals = { whiteProviderId: 'rival', blackProviderId: 'rival' }
    expect(await t.orchestrator.start((await t.store.create()).id, rivals)).toEqual({ ok: true })
    expect(await t.orchestrator.start((await t.store.create()).id, rivals)).toMatchObject({ code: 'TOO_MANY_AI_LOOPS' })
    const another = await t.start('white')
    expect((await t.move(another, 'e4')).json().aiLoopRunning).toBe(true)
    await t.orchestrator.stopAll()
  })
})

describe('final de una partida contra IA', () => {
  it('Stockfish calla durante la partida, no hay tope de jugadas y se analiza al terminar', async () => {
    const t = setup(scripted('e5', 'Nc6', 'Nf6')) // maxMoves es 4
    const id = await t.start('white')
    for (const [i, move] of ['e4', 'Bc4', 'Qh5'].entries()) {
      await t.move(id, move)
      await until(async () => (await t.state(id)).moveHistory.length === 2 * i + 2)
    }
    expect(t.evaluations()).toBe(0)
    expect((await t.state(id)).analysis).toBeUndefined()

    expect((await t.move(id, 'Qxf7#')).json()).toMatchObject({ status: 'CHECKMATE', aiLoopRunning: false })
    await until(async () => (await t.state(id)).analysis?.evals.length === 8)
    expect((await t.store.stats()).versusHumans).toEqual([{ providerId: 'bot', games: 1, wins: 0, losses: 1, draws: 0 }])
  })

  it('si el mate lo da la IA, también se analiza', async () => {
    const t = setup(scripted('e5', 'Qh4#'))
    const id = await t.start('white')
    await t.move(id, 'f3')
    await until(async () => (await t.state(id)).moveHistory.length === 2)
    await t.move(id, 'g4')
    await until(async () => (await t.state(id)).analysis?.evals.length === 5)
    expect((await t.state(id)).status).toBe('CHECKMATE')
    expect((await t.store.get(id))?.winner).toBe('black')
  })

  it('tres jugadas ilegales de la IA dan la victoria a la persona', async () => {
    const t = setup(scripted(illegal(), illegal(), illegal()))
    const id = await t.start('white')
    await t.move(id, 'e4')
    await until(async () => (await t.state(id)).status === 'FORFEIT')
    expect((await t.store.get(id))?.winner).toBe('white')
  })

  it('rendirse en el turno propio y mientras piensa la IA', async () => {
    const t = setup(scripted('e5', 'think'))
    const id = await t.start('white')
    await t.move(id, 'e4')
    await until(async () => (await t.state(id)).moveHistory.length === 2)
    expect((await t.post(`/games/${id}/resign`)).json()).toEqual({ resigned: true })
    expect(await t.state(id)).toMatchObject({ status: 'RESIGNED', outcome: { loser: 'white' } })
    expect((await t.store.get(id))?.winner).toBe('black')
    expect((await t.post(`/games/${id}/resign`)).json().error).toBe('CANNOT_RESIGN')

    const pgn = (await t.app.inject(`/games/${id}/pgn`)).body
    expect(pgn).toContain('[Result "0-1"]')
    expect(pgn).toContain('[Termination "normal"]')

    const other = await t.start('white')
    await t.move(other, 'e4')
    expect(t.orchestrator.isRunning(other)).toBe(true)
    expect((await t.post(`/games/${other}/resign`)).statusCode).toBe(200)
    expect(await t.state(other)).toMatchObject({ status: 'RESIGNED', aiLoopRunning: false, moveHistory: ['e4'] })
    expect((await t.app.inject('/games?status=RESIGNED')).json().total).toBe(2)
  })

  it('una partida entre IAs no se puede rendir', async () => {
    const t = setup(scripted('think'))
    const { id } = await t.store.create()
    await t.orchestrator.start(id, { whiteProviderId: 'bot', blackProviderId: 'rival' })
    expect((await t.post(`/games/${id}/resign`)).statusCode).toBe(409)
    expect((await t.post('/games/nope/resign')).statusCode).toBe(404)
    await t.orchestrator.stopAll()
  })
})

describe('pausas contra IA', () => {
  it('sin cuota queda en pausa y al reanudar contesta', async () => {
    const quota = new AIProviderError('RATE_LIMITED', 'bot', 'daily quota', { daily: true })
    const t = setup(scripted(quota, 'e5'))
    const id = await t.start('white')
    await t.move(id, 'e4')
    await until(async () => (await t.state(id)).status === 'PAUSED')
    expect((await t.move(id, 'd4')).json().error).toBe('GAME_PAUSED')
    expect((await t.post(`/games/${id}/resume-ai-loop`)).statusCode).toBe(202)
    await until(async () => (await t.state(id)).moveHistory.length === 2)
    expect(await t.state(id)).toMatchObject({ status: 'ACTIVE', aiLoopRunning: false })
  })

  it('tras un reinicio solo se pausan las que esperaban a la IA', async () => {
    const before = setup(scripted('e5', 'think'))
    const mine = await before.start('white')
    const thinking = await before.start('white')
    await before.move(mine, 'e4')
    await until(async () => (await before.state(mine)).moveHistory.length === 2)
    await before.move(thinking, 'e4')

    // Proceso nuevo sobre las mismas partidas, sin apagado ordenado.
    const after = setup(scripted('exd4'), { store: before.store })
    expect(await after.orchestrator.recoverOrphans()).toBe(1)
    expect((await after.state(thinking)).status).toBe('PAUSED')
    expect((await after.move(mine, 'd4')).statusCode).toBe(200)
  })

  it('el apagado ordenado pausa la que espera a la IA', async () => {
    const t = setup(scripted('think'))
    const id = await t.start('white')
    await t.move(id, 'e4')
    await t.orchestrator.stopAll()
    expect(await t.state(id)).toMatchObject({ status: 'PAUSED', pause: { reason: 'RESTART' } })
  })
})

describe('estadísticas', () => {
  it('las partidas contra personas no cuentan en la clasificación', async () => {
    const t = setup(scripted())
    const save = async (white: string | undefined, black: string | undefined, winner?: 'white' | 'black' | 'draw') => {
      const record = await t.store.create()
      await t.store.save({ ...record, whiteProviderId: white, blackProviderId: black, aiMode: 'guided', winner })
    }
    await save('bot', undefined, 'white')
    await save(undefined, 'bot', 'white')
    await save(undefined, 'bot', 'draw')
    await save(undefined, 'rival')
    await save(undefined, undefined, 'white')
    await save('bot', 'rival', 'black')

    const stats = await t.store.stats({ mode: 'guided' })
    expect(stats.versusHumans).toEqual([
      { providerId: 'bot', games: 3, wins: 1, losses: 1, draws: 1 },
      { providerId: 'rival', games: 1, wins: 0, losses: 0, draws: 0 },
    ])
    expect(stats.totals).toMatchObject({ games: 1, finished: 1 })
    expect(stats.byProvider.find((p) => p.providerId === 'bot')).toMatchObject({ games: 1, wins: 0, losses: 1 })
    expect((await t.store.stats({ mode: 'unguided' })).versusHumans).toEqual([])
  })
})
