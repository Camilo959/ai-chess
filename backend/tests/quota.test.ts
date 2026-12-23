import { Chess } from 'chess.js'
import type { FastifyInstance } from 'fastify'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildApp } from '../src/app.js'
import { OpenAICompatibleProvider } from '../src/ai/openaiCompatible.js'
import { createOrchestrator, type LoopOptions } from '../src/ai/orchestrator.js'
import { AIProviderError, type ChessAIMoveInput, type ChessAIProvider } from '../src/ai/provider.js'
import { parseDurationMs, readRateLimit } from '../src/ai/rateLimit.js'
import { InMemoryGameStore } from '../src/services/gameStore.js'
import type { GameState } from '../src/types.js'

// Mensajes reales de cada proveedor (recortados).
const GROQ_DAILY =
  'Rate limit reached for model `openai/gpt-oss-120b` in organization `org_abc123` on requests per day (RPD): Limit 100, Used 100, Requested 1. Please try again in 14m24s.'
const GEMINI_DAILY =
  '[{"error":{"code":429,"details":[{"violations":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]},{"retryDelay":"34s"}]}}]'
const GEMINI_MINUTE =
  '[{"error":{"code":429,"details":[{"violations":[{"quotaId":"GenerateRequestsPerMinutePerProjectPerModel-FreeTier"}]},{"retryDelay":"34s"}]}}]'

let app: FastifyInstance | undefined

afterEach(async () => {
  await app?.close()
  app = undefined
})

type Step = string | Error | ((input: ChessAIMoveInput) => string)

/** Provider guionizado: cada llamada consume un paso (SAN o error). */
function scripted(id: string, steps: Step[]) {
  const calls: ChessAIMoveInput[] = []
  const provider: ChessAIProvider = {
    id,
    getMove: async (input) => {
      const step = steps[calls.length]
      calls.push(input)
      if (step === undefined) return new Promise(() => {}) // guion agotado: se queda pensando
      if (step instanceof Error) throw step
      return {
        move: typeof step === 'function' ? step(input) : step,
        reasoning: `${id} ${calls.length}`,
        usage: { promptTokens: 100, completionTokens: 20 },
      }
    },
  }
  return { provider, calls }
}

const limited = (details: { retryAfterMs?: number; daily?: boolean }) =>
  new AIProviderError('RATE_LIMITED', 'x', 'HTTP 429', details)
const illegal = (answer: string) => new AIProviderError('ILLEGAL_MOVE', 'x', `"${answer}" is not legal`, { answer })

function setup(white: Step[], black: Step[], options: Partial<LoopOptions> = {}) {
  const store = new InMemoryGameStore()
  const w = scripted('w', white)
  const b = scripted('b', black)
  const registry = new Map([w, b].map((s) => [s.provider.id, s.provider]))
  const published: GameState[] = []
  const orchestrator = createOrchestrator({
    store,
    registry,
    publisher: { publish: async (_id, state) => void published.push(state) },
    options: { delayMs: 0, retryBaseMs: 0, ...options },
    log: { info() {}, warn() {}, error() {} },
  })
  app = buildApp({ store, aiRegistry: registry, orchestrator, rateLimits: false })
  return { app, store, orchestrator, published, w, b }
}

const post = (a: FastifyInstance, url: string, payload?: object) => a.inject({ method: 'POST', url, payload })
const PAIR = { whiteProviderId: 'w', blackProviderId: 'b' }

describe('lectura de los límites de cuota', () => {
  it.each([
    ['14m24s', 864_000],
    ['2.79s', 2_790],
    ['1h2m', 3_720_000],
    ['577ms', 577],
    ['', undefined],
    ['pronto', undefined],
  ])('parseDurationMs("%s") → %s', (text, expected) => {
    expect(parseDurationMs(text)).toBe(expected)
  })

  it('Groq: límite diario con la espera del mensaje, o la de retry-after si viene', () => {
    expect(readRateLimit(new Headers(), GROQ_DAILY)).toEqual({ daily: true, retryAfterMs: 864_000 })
    expect(readRateLimit(new Headers({ 'retry-after': '7' }), GROQ_DAILY)).toEqual({ daily: true, retryAfterMs: 7_000 })
  })

  it('Gemini: usa retryDelay por minuto, pero no se fía de él si la cuota es diaria', () => {
    expect(readRateLimit(new Headers(), GEMINI_MINUTE)).toEqual({ daily: false, retryAfterMs: 34_000 })
    expect(readRateLimit(new Headers(), GEMINI_DAILY)).toEqual({ daily: true })
  })
})

describe('fallos del servicio: nadie pierde la partida', () => {
  it('un límite por minuto espera y sigue, aunque se repita más veces que maxAttempts', async () => {
    const short = limited({ retryAfterMs: 1 })
    const { store, orchestrator, w } = setup([short, short, short, short, 'e4'], ['e5'], { maxMoves: 2 })
    const { id } = await store.create()

    await orchestrator.start(id, PAIR)
    await expect.poll(() => orchestrator.isRunning(id)).toBe(false)

    const rec = await store.get(id)
    expect(rec?.moves).toEqual(['e4', 'e5'])
    expect(rec?.outcome?.kind).toBe('ABORTED') // tope de jugadas, no FORFEIT
    expect(w.calls.every((c) => c.feedback === undefined)).toBe(true) // el modelo no tuvo culpa
  })

  it('sin cuota diaria queda PAUSED, se difunde y se reanuda con los mismos modelos y modo', async () => {
    const { app, store, orchestrator, published, w } = setup(
      ['e4', limited({ daily: true, retryAfterMs: 864_000 }), 'Nf3'],
      ['e5', 'Nc6'],
      { maxMoves: 4 },
    )
    const { id } = await store.create()
    expect((await post(app, `/games/${id}/start-ai-loop`, { ...PAIR, mode: 'unguided' })).statusCode).toBe(202)
    await expect.poll(() => orchestrator.isRunning(id)).toBe(false)

    const paused = (await app.inject(`/games/${id}`)).json() as GameState
    expect(paused.status).toBe('PAUSED')
    expect(paused.outcome).toBeUndefined()
    expect(paused.pause).toMatchObject({ reason: 'QUOTA', providerId: 'w', code: 'RATE_LIMITED' })
    expect(Date.parse(paused.pause!.retryAt!)).toBeGreaterThan(Date.now() + 800_000)
    expect(published.at(-1)).toMatchObject({ status: 'PAUSED', aiLoopRunning: false })
    expect((await store.list({ status: 'PAUSED' })).total).toBe(1)

    // En pausa no se puede jugar a mano ni arrancar otra vez con otros modelos.
    expect((await post(app, `/games/${id}/move`, { move: 'd4' })).json().error).toBe('GAME_PAUSED')
    expect((await post(app, `/games/${id}/ai-move`, { providerId: 'w' })).json().error).toBe('GAME_PAUSED')
    expect((await post(app, `/games/${id}/start-ai-loop`, PAIR)).json().error).toBe('GAME_PAUSED')

    expect((await post(app, `/games/${id}/resume-ai-loop`)).statusCode).toBe(202)
    await expect.poll(() => orchestrator.isRunning(id)).toBe(false)
    const rec = await store.get(id)
    expect(rec?.moves).toEqual(['e4', 'e5', 'Nf3', 'Nc6'])
    expect(rec?.pause).toBeUndefined()
    expect(w.calls.every((c) => c.mode === 'unguided')).toBe(true)
    expect(published.find((s) => s.moveHistory.length === 2 && s.status === 'ACTIVE' && s !== published[1])).toMatchObject({
      aiLoopRunning: true,
    })
  })

  it('una espera larga se anuncia a los espectadores y se retira al seguir', async () => {
    const { app, store, orchestrator, published } = setup([limited({ retryAfterMs: 60_000 })], [])
    const { id } = await store.create()
    await orchestrator.start(id, PAIR)
    await expect.poll(() => published.at(-1)?.aiWait).toMatchObject({ providerId: 'w', reason: 'QUOTA' })
    expect((await app.inject(`/games/${id}`)).json()).toMatchObject({ aiLoopRunning: true, aiWait: { providerId: 'w' } })

    orchestrator.stop(id)
    await expect.poll(() => orchestrator.isRunning(id)).toBe(false)
    expect(published.at(-1)).toMatchObject({ status: 'ABORTED', aiLoopRunning: false })
    expect(published.at(-1)?.aiWait).toBeUndefined()
  })

  it('una caída del proveedor se reintenta y, si sigue, pausa sin perder', async () => {
    const down = new AIProviderError('REQUEST_FAILED', 'w', 'HTTP 503', { retriable: true })
    const { store, orchestrator, w } = setup([down, down, down, down], [])
    const { id } = await store.create()
    await orchestrator.start(id, PAIR)
    await expect.poll(() => orchestrator.isRunning(id)).toBe(false)

    const rec = await store.get(id)
    expect(w.calls).toHaveLength(4)
    expect(rec?.pause?.reason).toBe('PROVIDER')
    expect(rec?.winner).toBeUndefined()
  })

  it('un error que repetir no arregla (clave, modelo) pausa a la primera', async () => {
    const { store, orchestrator, w } = setup([new AIProviderError('REQUEST_FAILED', 'w', 'HTTP 401', { retriable: false })], [])
    const { id } = await store.create()
    await orchestrator.start(id, PAIR)
    await expect.poll(() => orchestrator.isRunning(id)).toBe(false)
    expect(w.calls).toHaveLength(1)
    expect((await store.get(id))?.pause?.reason).toBe('PROVIDER')
  })

  it('una partida en pausa se puede dar por terminada; reanudar lo que no está en pausa es 409', async () => {
    const { app, store, orchestrator } = setup([limited({ daily: true })], [])
    const { id } = await store.create()
    expect((await post(app, `/games/${id}/resume-ai-loop`)).json().error).toBe('GAME_NOT_PAUSED')

    await orchestrator.start(id, PAIR)
    await expect.poll(() => orchestrator.isRunning(id)).toBe(false)
    expect((await post(app, `/games/${id}/stop-ai-loop`)).json()).toEqual({ stopped: true })

    const rec = await store.get(id)
    expect(rec?.outcome?.kind).toBe('ABORTED')
    expect(rec?.pause).toBeUndefined()
    expect((await post(app, `/games/${id}/resume-ai-loop`)).statusCode).toBe(409)
  })
})

describe('telemetría por jugada', () => {
  it('guarda la nota con su número de jugada, aunque antes hubiera jugadas manuales', async () => {
    const { app, store, orchestrator } = setup([illegal('Ke3'), 'Nf3'], ['Nc6'], { maxMoves: 4 })
    const { id } = await store.create()
    await post(app, `/games/${id}/move`, { move: 'e4' })
    await post(app, `/games/${id}/move`, { move: 'e5' })
    await orchestrator.start(id, PAIR)
    await expect.poll(() => orchestrator.isRunning(id)).toBe(false)

    expect((await app.inject(`/games/${id}`)).json().lastNote).toMatchObject({ ply: 4, san: 'Nc6', reasoning: 'b 1' })
    const notes = (await store.get(id))!.moveReasonings!
    expect(notes.map((n) => [n.ply, n.san, n.by])).toEqual([
      [3, 'Nf3', 'white'],
      [4, 'Nc6', 'black'],
    ])
    expect(notes[0]).toMatchObject({
      reasoning: 'w 2',
      usage: { promptTokens: 100, completionTokens: 20 },
      rejected: [{ code: 'ILLEGAL_MOVE', answer: 'Ke3' }],
    })
    expect(notes[0].latencyMs).toEqual(expect.any(Number))
  })

  it('las estadísticas separan los modos y suman los intentos que costaron la partida', async () => {
    const { app, store, orchestrator } = setup(['e4', illegal('Ke3'), illegal('Ke4'), illegal('Ke5')], ['e5'])
    const { id } = await store.create()
    await orchestrator.start(id, { ...PAIR, mode: 'unguided' })
    await expect.poll(() => orchestrator.isRunning(id)).toBe(false)
    expect((await store.get(id))?.outcome).toMatchObject({ kind: 'FORFEIT', loser: 'white' })

    const free = (await app.inject('/stats?mode=unguided')).json()
    const white = free.byProvider.find((p: { providerId: string }) => p.providerId === 'w')
    expect(white).toMatchObject({ aiMoves: 1, avgTokens: 120, illegalAttempts: 3, forfeits: 1 })
    expect((await app.inject('/stats?mode=guided')).json().byProvider).toEqual([])
    expect((await app.inject('/stats?mode=otro')).statusCode).toBe(400)
  })
})

describe('adaptador: modos y respuestas', () => {
  const CFG = {
    id: 't',
    displayName: 'T',
    baseURL: 'https://api.test.local/v1',
    apiKeyEnvVar: 'TEST_AI_API_KEY',
    model: 'm',
    supportsFunctionCalling: true,
  }
  const MATE_IN_ONE: ChessAIMoveInput = {
    fen: 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq g3 0 2',
    pgn: '1. f3 e5 2. g4',
    legalMoves: ['Qh4#', 'Nc6', 'd5'],
    color: 'black',
  }
  const play = (move: string) =>
    new Response(
      JSON.stringify({
        choices: [{ message: { tool_calls: [{ function: { name: 'play_move', arguments: JSON.stringify({ move }) } }] } }],
        usage: { prompt_tokens: 10, completion_tokens: 5 },
      }),
    )

  beforeEach(() => {
    vi.stubEnv('TEST_AI_API_KEY', 'k')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('sin lista, la petición no revela las jugadas legales', async () => {
    const fetchImpl = vi.fn(async (_url: unknown, _init?: RequestInit) => play('Nc6'))
    const provider = new OpenAICompatibleProvider(CFG, { fetchImpl: fetchImpl as unknown as typeof fetch })

    await provider.getMove({ ...MATE_IN_ONE, mode: 'unguided' })
    await provider.getMove(MATE_IN_ONE)
    const [unguided, guided] = fetchImpl.mock.calls.map(([, init]) => String(init?.body))
    expect(unguided).not.toContain('Qh4#')
    expect(unguided).not.toContain('enum')
    expect(guided).toContain('Qh4#')
  })

  it('no gasta tokens en las cabeceras vacías del PGN', async () => {
    const fetchImpl = vi.fn(async (_url: unknown, _init?: RequestInit) => play('Nc6'))
    const provider = new OpenAICompatibleProvider(CFG, { fetchImpl: fetchImpl as unknown as typeof fetch })
    const chess = new Chess()
    for (const san of ['f3', 'e5', 'g4']) chess.move(san)
    await provider.getMove({ ...MATE_IN_ONE, pgn: chess.pgn() })
    const body = String(fetchImpl.mock.calls[0][1]?.body)
    expect(body).toContain('Moves so far: 1. f3 e5 2. g4\\n')
    expect(body).not.toContain('Event')
  })

  it.each([
    ['Qh4', 'Qh4#'],
    ['d8h4', 'Qh4#'],
    ['2... Qh4!', 'Qh4#'],
    ['Nc6', 'Nc6'],
  ])('acepta "%s" como %s: escribirla distinto no es jugar ilegal', async (answer, san) => {
    const provider = new OpenAICompatibleProvider(CFG, { fetchImpl: async () => play(answer) })
    await expect(provider.getMove({ ...MATE_IN_ONE, mode: 'unguided' })).resolves.toMatchObject({
      move: san,
      usage: { promptTokens: 10, completionTokens: 5 },
    })
  })

  it('una jugada imposible es ILLEGAL_MOVE y conserva la respuesta', async () => {
    const provider = new OpenAICompatibleProvider(CFG, { fetchImpl: async () => play('Ke4') })
    await expect(provider.getMove({ ...MATE_IN_ONE, mode: 'unguided' })).rejects.toMatchObject({
      code: 'ILLEGAL_MOVE',
      details: { answer: 'Ke4' },
    })
  })

  it('clasifica los errores HTTP y no filtra la organización', async () => {
    const failWith = (status: number, body: string) =>
      new OpenAICompatibleProvider(CFG, { fetchImpl: async () => new Response(body, { status }) })
        .getMove(MATE_IN_ONE)
        .catch((e: AIProviderError) => e) as Promise<AIProviderError>

    const quota = await failWith(429, GROQ_DAILY)
    expect(quota).toMatchObject({ code: 'RATE_LIMITED', details: { daily: true, retryAfterMs: 864_000 } })
    expect(quota.message).not.toContain('org_abc123')

    const badCall = await failWith(400, '{"error":{"code":"tool_use_failed","failed_generation":"Ke9"}}')
    expect(badCall).toMatchObject({ code: 'MALFORMED_RESPONSE', details: { answer: 'Ke9' } })
    expect(badCall.isModelFault).toBe(true)

    expect((await failWith(503, 'busy')).details.retriable).toBe(true)
    expect((await failWith(401, 'bad key')).details.retriable).toBe(false)
  })
})
