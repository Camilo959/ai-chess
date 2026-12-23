import { afterEach, describe, expect, it } from 'vitest'
import { createOrchestrator } from '../src/ai/orchestrator.js'
import type { ChessAIProvider } from '../src/ai/provider.js'
import { buildApp } from '../src/app.js'
import { adjudicate, analyse, chancesLost, qualityOf, whiteChances } from '../src/engine/analysis.js'
import { createAnalyst } from '../src/engine/analyst.js'
import { createStockfish, type Engine, type EngineScore } from '../src/engine/stockfish.js'
import { applyMoveToGame, setGameOutcome } from '../src/services/gameService.js'
import { InMemoryGameStore } from '../src/services/gameStore.js'
import type { GameState, PositionEval } from '../src/types.js'

const quiet = { info: () => {}, warn: () => {}, error: () => {} }
const cps = (...values: number[]): PositionEval[] => values.map((cp) => ({ cp }))

/** Motor de mentira: la puntuación (de quien mueve) depende de la posición. */
function fakeEngine(score: (fen: string) => EngineScore = () => ({ cp: 0 })) {
  const asked: string[] = []
  const engine: Engine = {
    async evaluate(fen) {
      asked.push(fen)
      return score(fen)
    },
    close() {},
  }
  return { engine, asked }
}

async function until(cond: () => boolean | Promise<boolean>): Promise<void> {
  const deadline = Date.now() + 3000
  while (!(await cond())) {
    if (Date.now() > deadline) throw new Error('condición no alcanzada')
    await new Promise((r) => setTimeout(r, 10))
  }
}

describe('análisis', () => {
  it('convierte la ventaja en probabilidad de ganar', () => {
    expect(whiteChances({ cp: 0 }, 0)).toBe(50)
    expect(whiteChances({ cp: 300 }, 4)).toBeCloseTo(75.1, 1)
    expect(whiteChances({ mate: -3 }, 4)).toBe(0)
    expect(whiteChances({ mate: 0 }, 33)).toBe(100) // jugada impar: dieron mate las blancas
    expect(whiteChances({ mate: 0 }, 4)).toBe(0)
  })

  it('cuenta los errores en el bando que los comete', () => {
    // Blancas: regalan 4 peones en su 2.ª jugada. Negras: un desliz en la 1.ª.
    const evals = cps(20, 20, 90, -310, -310)
    expect(qualityOf(chancesLost(evals, 2))).toBe('inaccuracy')
    expect(qualityOf(chancesLost(evals, 3))).toBe('blunder')

    const { white, black } = analyse(evals)
    expect(white).toMatchObject({ moves: 2, blunders: 1, mistakes: 0, inaccuracies: 0 })
    expect(black).toMatchObject({ moves: 2, blunders: 0, mistakes: 0, inaccuracies: 1 })
    expect(analyse(evals).evals.map((e) => e.quality)).toEqual([undefined, undefined, 'inaccuracy', 'blunder', undefined])
    expect(white.accuracy).toBeLessThan(black.accuracy)
    expect(black.accuracy).toBeLessThanOrEqual(100)
  })

  it('mejorar la valoración no da más de 100 de precisión', () => {
    expect(analyse(cps(0, 500)).white.accuracy).toBe(100)
  })
})

describe('partidas decididas por Stockfish', () => {
  it('exige 10 peones o mate del mismo bando durante 6 jugadas', () => {
    const lead: PositionEval[] = [{ cp: 1000 }, { cp: 1500 }, { mate: 5 }, { cp: 1200 }, { mate: 3 }, { cp: 2000 }]
    expect(adjudicate(lead, 150)).toEqual({ rule: 'ADVANTAGE', winner: 'white' })
    expect(adjudicate(lead.slice(1), 150)).toBeUndefined()
    expect(adjudicate([...cps(999), ...lead.slice(1)], 150)).toBeUndefined()
    expect(adjudicate(cps(-1000, -1000, -1000, -1000, -1000, -1000), 150)).toEqual({ rule: 'ADVANTAGE', winner: 'black' })
  })

  it('en el tope de jugadas gana quien lleve 3 peones; si no, tablas', () => {
    expect(adjudicate(cps(0, 0, 300), 2)).toEqual({ rule: 'MOVE_LIMIT', winner: 'white' })
    expect(adjudicate(cps(0, 0, -450), 2)).toEqual({ rule: 'MOVE_LIMIT', winner: 'black' })
    expect(adjudicate(cps(0, 0, 299), 2)).toEqual({ rule: 'MOVE_LIMIT', winner: 'draw' })
    expect(adjudicate(cps(0, 0), 2)).toBeUndefined()
  })
})

describe('analista', () => {
  it('guarda las valoraciones desde el lado de las blancas y solo calcula lo que falta', async () => {
    const store = new InMemoryGameStore()
    const { engine, asked } = fakeEngine((fen) => (fen.includes(' b ') ? { cp: 40, best: 'e7e5' } : { mate: 2, best: 'g1f3' }))
    const analyst = createAnalyst({ store, engine, log: quiet })
    const { id } = await store.create()

    await applyMoveToGame(store, id, 'e4')
    await analyst.update(id)
    expect((await store.get(id))?.analysis?.evals).toEqual([
      { mate: 2, best: 'Nf3', chances: 100 },
      { cp: -40, best: 'e5', chances: 46.3, quality: 'blunder' }, // tenía mate y lo pierde
    ])

    await applyMoveToGame(store, id, 'e5')
    await analyst.update(id)
    expect(asked).toHaveLength(3)
    expect((await store.get(id))?.analysis?.evals).toHaveLength(3)
  })

  it('no pregunta al motor por un mate', async () => {
    const store = new InMemoryGameStore()
    const { engine, asked } = fakeEngine((fen) => (fen.includes('PPPPP2P') ? { mate: 1 } : { cp: 0 })) // tras g4
    const { id } = await store.create()
    for (const san of ['f3', 'e5', 'g4', 'Qh4#']) await applyMoveToGame(store, id, san)
    const analysis = await createAnalyst({ store, engine, log: quiet }).update(id)
    expect(asked).toHaveLength(4)
    expect(analysis?.evals.at(-1)).toEqual({ mate: 0, chances: 0 })
    expect(analysis?.white.blunders).toBe(1) // g4 permite el mate
  })

  it('una jugada guardada durante el análisis no se pierde, ni el análisis al guardar', async () => {
    const store = new InMemoryGameStore()
    const { id } = await store.create()
    const stale = (await store.get(id))!
    await applyMoveToGame(store, id, 'e4')
    await store.saveAnalysis(id, analyse(cps(10, 20)))
    expect((await store.get(id))?.moves).toEqual(['e4'])
    await store.save({ ...stale, moves: ['e4', 'e5'] })
    expect((await store.get(id))?.analysis?.evals).toHaveLength(2)
  })

  it('si el motor falla devuelve undefined sin lanzar', async () => {
    const store = new InMemoryGameStore()
    const { id } = await store.create()
    const engine: Engine = { evaluate: () => Promise.reject(new Error('roto')), close() {} }
    expect(await createAnalyst({ store, engine, log: quiet }).update(id)).toBeUndefined()
  })
})

describe('partida de IAs con Stockfish', () => {
  /** Los dos mueven caballos de un lado a otro. */
  function play(score: (fen: string) => EngineScore, maxMoves = 40) {
    const store = new InMemoryGameStore()
    const published: GameState[] = []
    const shuffle = (id: string, moves: string[]): ChessAIProvider => {
      let n = 0
      return { id, getMove: async () => ({ move: moves[n++ % moves.length] }) }
    }
    const registry = new Map([
      ['w', shuffle('w', ['Nf3', 'Nc3', 'Ng1', 'Nb1', 'Na3', 'Rb1'])],
      ['b', shuffle('b', ['Nf6', 'Nc6', 'Ng8', 'Nb8', 'Na6', 'Rb8'])],
    ])
    const { engine } = fakeEngine(score)
    const orchestrator = createOrchestrator({
      store,
      registry,
      publisher: { publish: async (_id, state) => void published.push(state) },
      analyst: createAnalyst({ store, engine, log: quiet }),
      options: { delayMs: 0, maxMoves },
      log: quiet,
    })
    const run = async () => {
      const { id } = await store.create()
      await orchestrator.start(id, { whiteProviderId: 'w', blackProviderId: 'b' })
      await until(() => !orchestrator.isRunning(id))
      return (await store.get(id))!
    }
    return { run, published, store }
  }

  it('termina con ganador cuando la ventaja se mantiene', async () => {
    // Negras ganando siempre: la puntuación es de quien mueve.
    const { run, published } = play((fen) => ({ cp: fen.includes(' b ') ? 1200 : -1200 }))
    const record = await run()
    expect(record.outcome).toMatchObject({ kind: 'ADJUDICATED', rule: 'ADVANTAGE', winner: 'black' })
    expect(record.winner).toBe('black')
    expect(record.moves).toHaveLength(5) // con la posición inicial, 6 valoraciones seguidas
    expect(published.at(-1)).toMatchObject({ status: 'ADJUDICATED', aiLoopRunning: false })
    expect(published.at(-1)?.analysis?.evals).toHaveLength(6)
  })

  it('en el tope de jugadas da tablas si está igualada', async () => {
    const { run } = play(() => ({ cp: 0 }), 4)
    const record = await run()
    expect(record.outcome).toMatchObject({ kind: 'ADJUDICATED', rule: 'MOVE_LIMIT', winner: 'draw' })
    expect(record.winner).toBe('draw')
  })

  it('las estadísticas suman la precisión de cada modelo', async () => {
    const { run, store } = play(() => ({ cp: 0 }), 4)
    await run()
    const { byProvider } = await store.stats()
    expect(byProvider.find((p) => p.providerId === 'w')).toMatchObject({ analyzedMoves: 2, accuracy: 100, blunders: 0, draws: 1 })
  })
})

describe('POST /games/:id/analysis', () => {
  const post = (app: ReturnType<typeof buildApp>, id: string) => app.inject({ method: 'POST', url: `/games/${id}/analysis` })

  it('analiza una partida terminada y la incluye en el estado', async () => {
    const store = new InMemoryGameStore()
    const app = buildApp({ store, aiRegistry: new Map(), engine: fakeEngine().engine, rateLimits: false })
    const { id } = await store.create()
    await applyMoveToGame(store, id, 'e4')
    expect((await post(app, id)).statusCode).toBe(409)

    await setGameOutcome(store, id, { kind: 'ABORTED', reason: 'x', at: new Date().toISOString() })
    expect((await post(app, id)).statusCode).toBe(202)
    await until(async () => Boolean((await store.get(id))?.analysis))
    const state = (await app.inject({ method: 'GET', url: `/games/${id}` })).json()
    expect(state.analysis.evals).toHaveLength(2)
    expect((await post(app, 'nada')).statusCode).toBe(404)
  })

  it('una partida manual se analiza sola al terminar', async () => {
    const store = new InMemoryGameStore()
    const app = buildApp({ store, aiRegistry: new Map(), engine: fakeEngine().engine, rateLimits: false })
    const { id } = await store.create()
    for (const move of ['f3', 'e5', 'g4', 'Qh4#']) await app.inject({ method: 'POST', url: `/games/${id}/move`, payload: { move } })
    await until(async () => (await store.get(id))?.analysis?.evals.length === 5)
  })

  it('sin motor responde 503', async () => {
    const store = new InMemoryGameStore()
    const app = buildApp({ store, aiRegistry: new Map(), rateLimits: false })
    expect((await post(app, (await store.create()).id)).statusCode).toBe(503)
  })
})

describe('Stockfish de verdad', () => {
  let engine: Engine | undefined
  afterEach(() => engine?.close())

  it('encuentra el mate y atiende varias posiciones en orden', async () => {
    engine = createStockfish({ nodes: 2000 })
    const [mate, mated, even] = await Promise.all([
      engine.evaluate('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1'),
      engine.evaluate('6k1/8/6K1/8/8/8/8/R7 b - - 0 1'),
      engine.evaluate('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'),
    ])
    expect(mate).toEqual({ mate: 1, best: 'a1a8' })
    expect(mated.mate).toBeLessThan(0)
    expect(Math.abs(even.cp!)).toBeLessThan(100)
  }, 20_000)

  it('al cerrarse rechaza lo pendiente y vuelve a abrirse si se le pide', async () => {
    engine = createStockfish({ nodes: 2000 })
    const fen = '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1'
    const pending = engine.evaluate(fen)
    engine.close()
    await expect(pending).rejects.toThrow('closed')
    expect(await engine.evaluate(fen)).toEqual({ mate: 1, best: 'a1a8' })
  }, 20_000)

  it('un motor colgado se da por perdido', async () => {
    engine = createStockfish({ nodes: 2000, timeoutMs: 1 })
    await expect(engine.evaluate('8/8/8/8/8/4k3/8/4K2R w K - 0 1')).rejects.toThrow('did not answer')
  }, 20_000)
})
