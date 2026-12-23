import type { FastifyInstance } from 'fastify'
import { describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.js'
import { createOrchestrator } from '../src/ai/orchestrator.js'
import { AIProviderError, type ChessAIProvider, type ChessAIMoveInput } from '../src/ai/provider.js'
import { InMemoryGameStore } from '../src/services/gameStore.js'
import type { GamePublisher } from '../src/realtime/gameHub.js'
import type { GameState } from '../src/types.js'
import { ADMIN, people } from './people.js'

// ---------------------------------------------------------------------------
// Helpers: providers guionizados, publisher falso, app con todo inyectado
// ---------------------------------------------------------------------------

interface FakeProvider {
  provider: ChessAIProvider
  calls: ChessAIMoveInput[]
}

/** decide devuelve SAN o lanza; recibe el input completo y el nº de llamada. */
function fakeProvider(id: string, decide: (input: ChessAIMoveInput, call: number) => string): FakeProvider {
  const calls: ChessAIMoveInput[] = []
  return {
    calls,
    provider: {
      id,
      getMove: async (input) => {
        calls.push(input)
        const result = decide(input, calls.length)
        if (result instanceof Error) throw result
        return { move: result, reasoning: `call ${calls.length}` }
      },
    },
  }
}

function illegal(move: string): AIProviderError {
  return new AIProviderError('ILLEGAL_MOVE', 'fake', `"${move}" is not a legal move in the current position.`)
}

interface RecordedPublisher extends GamePublisher {
  published: { gameId: string; state: GameState }[]
}

function fakePublisher(fail = false): RecordedPublisher {
  const published: RecordedPublisher['published'] = []
  return {
    published,
    async publish(gameId, state) {
      if (fail) throw new Error('publisher is down')
      published.push({ gameId, state })
    },
  }
}

/** Sonda que espera a que la condición sea true (poll corto, sin timers reales largos). */
async function until(cond: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!cond() && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 10))
  }
  if (!cond()) throw new Error('condición no alcanzada en ' + timeoutMs + 'ms')
}

/** Guion progresivo: la jugada nº `call` del provider. */
const script = (moves: string[]) => (_input: ChessAIMoveInput, call: number) => moves[call - 1]

function buildTestApp(deps: {
  white: FakeProvider
  black: FakeProvider
  publisher?: RecordedPublisher
  options?: { delayMs?: number; maxMoves?: number; maxDurationMs?: number; maxAttempts?: number }
}) {
  const store = new InMemoryGameStore()
  const publisher = deps.publisher ?? fakePublisher()
  const registry = new Map<string, ChessAIProvider>([
    [deps.white.provider.id, deps.white.provider],
    [deps.black.provider.id, deps.black.provider],
  ])
  const orchestrator = createOrchestrator({
    store,
    registry,
    publisher,
    options: { delayMs: 0, ...deps.options },
  })
  const app = buildApp({ store, aiRegistry: registry, orchestrator, accounts: people() })
  return { app, store, publisher, orchestrator }
}

async function newGame(store: InMemoryGameStore): Promise<string> {
  return (await store.create()).id
}

async function getState(app: FastifyInstance, id: string): Promise<GameState & { aiLoopRunning: boolean }> {
  const res = await app.inject({ method: 'GET', url: `/games/${id}` })
  expect(res.statusCode).toBe(200)
  return res.json()
}

// ---------------------------------------------------------------------------

describe('orchestrator: loop IA-vs-IA', () => {
  it('alterna turnos empezando por blancas', async () => {
    const white = fakeProvider('white-ai', script(['e4', 'Nf3', 'd4']))
    const black = fakeProvider('black-ai', script(['e5', 'Nc6', 'Nf6']))
    const { app, store, orchestrator } = buildTestApp({ white, black, options: { maxMoves: 3 } })
    const id = await newGame(store)

    expect(await orchestrator.start(id, { whiteProviderId: 'white-ai', blackProviderId: 'black-ai' })).toEqual({ ok: true })
    await until(() => !orchestrator.isRunning(id))

    const state = await getState(app, id)
    expect(state.moveHistory).toEqual(['e4', 'e5', 'Nf3'])
    expect(state.status).toBe('ABORTED') // tope de jugadas
    expect(white.calls.map((c) => c.color)).toEqual(['white', 'white']) // plies 1 y 3
    expect(black.calls.map((c) => c.color)).toEqual(['black']) // ply 2
  })

  it('reintenta con feedback cuando la IA devuelve una jugada ilegal', async () => {
    const white = fakeProvider('white-ai', (_input, call) => {
      if (call === 1) throw illegal('Ke2')
      return 'd4'
    })
    const black = fakeProvider('black-ai', () => 'd5')
    const { app, store, orchestrator } = buildTestApp({ white, black, options: { maxMoves: 2 } })
    const id = await newGame(store)

    await orchestrator.start(id, { whiteProviderId: 'white-ai', blackProviderId: 'black-ai' })
    await until(() => !orchestrator.isRunning(id))

    expect(white.calls.length).toBeGreaterThanOrEqual(2)
    expect(white.calls[0].feedback).toBeUndefined()
    expect(white.calls[1].feedback).toContain('Ke2')
    const state = await getState(app, id)
    expect(state.moveHistory).toEqual(['d4', 'd5'])
  })

  it('declara FORFEIT al agotar los intentos y bloquea jugadas posteriores', async () => {
    const white = fakeProvider('white-ai', () => {
      throw illegal('Ke2')
    })
    const black = fakeProvider('black-ai', () => 'e5')
    const { app, store, orchestrator, publisher } = buildTestApp({
      white,
      black,
      options: { maxAttempts: 3, maxMoves: 10 },
    })
    const id = await newGame(store)

    await orchestrator.start(id, { whiteProviderId: 'white-ai', blackProviderId: 'black-ai' })
    await until(() => !orchestrator.isRunning(id))

    expect(white.calls.length).toBe(3)
    expect(white.calls[2].feedback).toContain('ILLEGAL_MOVE')

    const state = await getState(app, id)
    expect(state.status).toBe('FORFEIT')
    expect(state.outcome?.loser).toBe('white')
    expect(state.outcome?.reason).toContain('white-ai')
    expect(state.moveHistory).toEqual([])

    // El forfeit es terminal también para humanos y para la IA suelta.
    const human = await app.inject({ method: 'POST', headers: ADMIN, url: `/games/${id}/move`, payload: { move: 'e4' } })
    expect(human.statusCode).toBe(400)
    expect(human.json().error).toBe('GAME_ALREADY_OVER')

    // Y el estado final se publicó al canal.
    expect(publisher.published.at(-1)?.state.status).toBe('FORFEIT')
  })

  it('detiene el loop por jaque mate sin fijar outcome', async () => {
    // Mate del pastor: blancas colaboran, negras rematan (SAN con '#' de mate).
    const white = fakeProvider('white-ai', script(['f3', 'g4']))
    const black = fakeProvider('black-ai', script(['e5', 'Qh4']))
    const { app, store, orchestrator, publisher } = buildTestApp({ white, black, options: { maxMoves: 50 } })
    const id = await newGame(store)

    await orchestrator.start(id, { whiteProviderId: 'white-ai', blackProviderId: 'black-ai' })
    await until(() => !orchestrator.isRunning(id))

    const state = await getState(app, id)
    expect(state.status).toBe('CHECKMATE')
    expect(state.moveHistory).toEqual(['f3', 'e5', 'g4', 'Qh4#'])
    expect(state.outcome).toBeUndefined()
    expect(publisher.published.length).toBe(4)
    expect(publisher.published.at(-1)?.state.isCheckmate).toBe(true)

    // Razonamientos y providers quedan persistidos en el record (Etapa 5).
    const saved = await store.get(id)
    expect(saved?.moveReasonings).toHaveLength(4)
    expect(saved?.moveReasonings?.[0]).toMatchObject({ san: 'f3', by: 'white', providerId: 'white-ai' })
    expect(saved?.moveReasonings?.[1]).toMatchObject({ san: 'e5', by: 'black', providerId: 'black-ai' })
    expect(saved?.winner).toBe('black')
    expect(saved?.whiteProviderId).toBe('white-ai')
    expect(saved?.blackProviderId).toBe('black-ai')
  })

  it('para por tope de jugadas con ABORTED y publica el desenlace', async () => {
    const white = fakeProvider('white-ai', script(['e4', 'Nf3']))
    const black = fakeProvider('black-ai', script(['e5', 'Nc6']))
    const { app, store, orchestrator, publisher } = buildTestApp({ white, black, options: { maxMoves: 4 } })
    const id = await newGame(store)

    await orchestrator.start(id, { whiteProviderId: 'white-ai', blackProviderId: 'black-ai' })
    await until(() => !orchestrator.isRunning(id))

    const state = await getState(app, id)
    expect(state.moveHistory).toEqual(['e4', 'e5', 'Nf3', 'Nc6'])
    expect(state.status).toBe('ABORTED')
    expect(state.outcome?.reason).toContain('move limit')
    expect(publisher.published.at(-1)?.state.status).toBe('ABORTED')
  })

  it('al llegar al tope de tiempo queda en pausa, sin perder lo jugado', async () => {
    const white = fakeProvider('white-ai', () => 'e4')
    const black = fakeProvider('black-ai', () => 'e5')
    const { app, store, orchestrator } = buildTestApp({ white, black, options: { maxDurationMs: 0 } })
    const id = await newGame(store)

    await orchestrator.start(id, { whiteProviderId: 'white-ai', blackProviderId: 'black-ai' })
    await until(() => !orchestrator.isRunning(id))

    const state = await getState(app, id)
    expect(state).toMatchObject({ status: 'PAUSED', pause: { reason: 'TIME' } })
    expect(state.outcome).toBeUndefined()
    expect(white.calls.length).toBe(0)
  })

  it('un fallo del publisher es best-effort: la partida continúa', async () => {
    // Mate del pastor completo con publisher que SIEMPRE falla.
    const white = fakeProvider('white-ai', script(['f3', 'g4']))
    const black = fakeProvider('black-ai', script(['e5', 'Qh4']))
    const { app, store, orchestrator, publisher } = buildTestApp({
      white,
      black,
      publisher: fakePublisher(true),
      options: { maxMoves: 50 },
    })
    const id = await newGame(store)

    await orchestrator.start(id, { whiteProviderId: 'white-ai', blackProviderId: 'black-ai' })
    await until(() => !orchestrator.isRunning(id))

    const state = await getState(app, id)
    expect(state.status).toBe('CHECKMATE') // el árbitro procesó todo igual
    expect(state.moveHistory).toEqual(['f3', 'e5', 'g4', 'Qh4#'])
    expect(publisher.published.length).toBe(0)
  })
})

describe('orchestrator: control manual y endpoints', () => {
  it('stop corta incluso con un proveedor colgado y fija ABORTED', async () => {
    const hanging = {
      provider: {
        id: 'hang-ai',
        getMove: () => new Promise<{ move: string }>(() => {}), // nunca resuelve
      } as ChessAIProvider,
      calls: [] as ChessAIMoveInput[],
    }
    const { app, store, orchestrator } = buildTestApp({
      white: hanging,
      black: fakeProvider('black-ai', () => 'e5'),
      options: { maxMoves: 10 },
    })
    const id = await newGame(store)

    await orchestrator.start(id, { whiteProviderId: 'hang-ai', blackProviderId: 'black-ai' })
    await until(() => orchestrator.isRunning(id))
    expect(orchestrator.stop(id)).toBe(true)
    await until(() => !orchestrator.isRunning(id))

    const state = await getState(app, id)
    expect(state.status).toBe('ABORTED')
    expect(state.outcome?.reason).toContain('stopped manually')
  })

  it('POST /move responde 409 AI_LOOP_IN_PROGRESS mientras el loop corre', async () => {
    const hanging = {
      provider: {
        id: 'hang-ai',
        getMove: () => new Promise<{ move: string }>(() => {}),
      } as ChessAIProvider,
      calls: [] as ChessAIMoveInput[],
    }
    const { app, store, orchestrator } = buildTestApp({
      white: hanging,
      black: fakeProvider('black-ai', () => 'e5'),
      options: { maxMoves: 10 },
    })
    const id = await newGame(store)

    const start = await app.inject({
      method: 'POST', headers: ADMIN,
      url: `/games/${id}/start-ai-loop`,
      payload: { whiteProviderId: 'hang-ai', blackProviderId: 'black-ai' },
    })
    expect(start.statusCode).toBe(202)
    expect(start.json().started).toBe(true)

    await until(() => orchestrator.isRunning(id))

    const human = await app.inject({ method: 'POST', headers: ADMIN, url: `/games/${id}/move`, payload: { move: 'e4' } })
    expect(human.statusCode).toBe(409)
    expect(human.json().error).toBe('AI_LOOP_IN_PROGRESS')

    const during = await getState(app, id)
    expect(during.aiLoopRunning).toBe(true)

    const stop = await app.inject({ method: 'POST', headers: ADMIN, url: `/games/${id}/stop-ai-loop` })
    expect(stop.statusCode).toBe(200)
    expect(stop.json().stopped).toBe(true)
    await until(() => !orchestrator.isRunning(id))
  })

  it('segundo start responde 409 LOOP_ALREADY_RUNNING; stop sin loop stopped:false', async () => {
    const hanging = {
      provider: {
        id: 'hang-ai',
        getMove: () => new Promise<{ move: string }>(() => {}),
      } as ChessAIProvider,
      calls: [] as ChessAIMoveInput[],
    }
    const { app, store } = buildTestApp({
      white: hanging,
      black: fakeProvider('black-ai', () => 'e5'),
      options: { maxMoves: 10 },
    })
    const id = await newGame(store)

    const stopNone = await app.inject({ method: 'POST', headers: ADMIN, url: `/games/${id}/stop-ai-loop` })
    expect(stopNone.statusCode).toBe(200)
    expect(stopNone.json().stopped).toBe(false)

    const first = await app.inject({
      method: 'POST', headers: ADMIN,
      url: `/games/${id}/start-ai-loop`,
      payload: { whiteProviderId: 'hang-ai', blackProviderId: 'black-ai' },
    })
    expect(first.statusCode).toBe(202)

    const second = await app.inject({
      method: 'POST', headers: ADMIN,
      url: `/games/${id}/start-ai-loop`,
      payload: { whiteProviderId: 'hang-ai', blackProviderId: 'black-ai' },
    })
    expect(second.statusCode).toBe(409)
    expect(second.json().error).toBe('LOOP_ALREADY_RUNNING')

    await app.inject({ method: 'POST', headers: ADMIN, url: `/games/${id}/stop-ai-loop` })
  })

  it('valida provider y partida antes de arrancar', async () => {
    const white = fakeProvider('white-ai', () => 'e4')
    const black = fakeProvider('black-ai', () => 'e5')
    const { app, store } = buildTestApp({ white, black })
    const id = await newGame(store)

    const badProvider = await app.inject({
      method: 'POST', headers: ADMIN,
      url: `/games/${id}/start-ai-loop`,
      payload: { whiteProviderId: 'no-existe', blackProviderId: 'black-ai' },
    })
    expect(badProvider.statusCode).toBe(404)
    expect(badProvider.json().error).toBe('UNKNOWN_AI_PROVIDER')

    const badGame = await app.inject({
      method: 'POST', headers: ADMIN,
      url: '/games/00000000-0000-4000-8000-000000000000/start-ai-loop',
      payload: { whiteProviderId: 'white-ai', blackProviderId: 'black-ai' },
    })
    expect(badGame.statusCode).toBe(404)
    expect(badGame.json().error).toBe('GAME_NOT_FOUND')
  })
})
