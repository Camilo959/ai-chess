import type { FastifyInstance } from 'fastify'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildApp } from '../src/app.js'
import { createOrchestrator } from '../src/ai/orchestrator.js'
import type { ChessAIProvider } from '../src/ai/provider.js'
import { NullPublisher } from '../src/realtime/gameHub.js'
import { InMemoryGameStore } from '../src/services/gameStore.js'
import { ADMIN, people } from './people.js'

/** Provider que nunca responde: mantiene el loop vivo hasta que alguien lo corte. */
const hanging = (id: string): ChessAIProvider => ({
  id,
  getMove: () => new Promise(() => {}),
})

let app: FastifyInstance | undefined

afterEach(async () => {
  vi.unstubAllEnvs()
  await app?.close()
  app = undefined
})

function setup(opts: { maxConcurrent?: number; rateLimits?: Parameters<typeof buildApp>[0]['rateLimits'] } = {}) {
  const store = new InMemoryGameStore()
  const registry = new Map<string, ChessAIProvider>([
    ['a', hanging('a')],
    ['b', hanging('b')],
  ])
  const orchestrator = createOrchestrator({
    store,
    registry,
    publisher: new NullPublisher(),
    options: { delayMs: 0, maxConcurrent: opts.maxConcurrent ?? 3 },
    log: { info() {}, warn() {}, error() {} },
  })
  app = buildApp({ store, aiRegistry: registry, orchestrator, accounts: people(), rateLimits: opts.rateLimits ?? false })
  return { app, store, orchestrator }
}

const start = (a: FastifyInstance, id: string) =>
  a.inject({
    method: 'POST', headers: ADMIN,
    url: `/games/${id}/start-ai-loop`,
    payload: { whiteProviderId: 'a', blackProviderId: 'b' },
  })

describe('límite de loops IA simultáneos', () => {
  it('responde 429 TOO_MANY_AI_LOOPS al superar maxConcurrent', async () => {
    const { app, store } = setup({ maxConcurrent: 1 })
    const g1 = (await store.create()).id
    const g2 = (await store.create()).id

    expect((await start(app, g1)).statusCode).toBe(202)
    const res = await start(app, g2)
    expect(res.statusCode).toBe(429)
    expect(res.json().error).toBe('TOO_MANY_AI_LOOPS')
  })

  it('dos starts simultáneos no superan el cupo', async () => {
    const { app, store } = setup({ maxConcurrent: 1 })
    const g1 = (await store.create()).id
    const g2 = (await store.create()).id

    const codes = (await Promise.all([start(app, g1), start(app, g2)])).map((r) => r.statusCode).sort()
    expect(codes).toEqual([202, 429])
  })

  it('libera el cupo cuando un loop se detiene', async () => {
    const { app, store, orchestrator } = setup({ maxConcurrent: 1 })
    const g1 = (await store.create()).id
    const g2 = (await store.create()).id

    await start(app, g1)
    await app.inject({ method: 'POST', headers: ADMIN, url: `/games/${g1}/stop-ai-loop` })
    await expect.poll(() => orchestrator.isRunning(g1)).toBe(false)
    expect((await start(app, g2)).statusCode).toBe(202)
  })
})

describe('apagado ordenado', () => {
  it('al cerrar la app, las partidas IA vivas quedan en pausa, sin desenlace', async () => {
    const { app: a, store } = setup()
    const g1 = (await store.create()).id
    await start(a, g1)

    await a.close()
    app = undefined
    const rec = await store.get(g1)
    expect(rec?.outcome).toBeUndefined()
    expect(rec?.lastStatus).toBe('PAUSED')
    expect(rec?.pause?.reason).toBe('RESTART')
  })
})

describe('partidas huérfanas al arrancar', () => {
  it('deja en pausa las partidas IA en curso e intactas las manuales', async () => {
    const store = new InMemoryGameStore()
    const orphan = await store.create()
    orphan.moves.push('e4')
    orphan.whiteProviderId = 'a'
    orphan.blackProviderId = 'b'
    await store.save(orphan)
    const manual = await store.create()
    manual.moves.push('d4')
    await store.save(manual)

    app = buildApp({ store, aiRegistry: new Map(), rateLimits: false, recoverOrphans: true })
    await app.ready()

    expect(await store.get(orphan.id)).toMatchObject({ lastStatus: 'PAUSED', pause: { reason: 'RESTART' }, moves: ['e4'] })
    expect((await store.get(manual.id))?.pause).toBeUndefined()
  })
})

describe('errores de cliente', () => {
  it('un Content-Type no soportado es 415, no 500', async () => {
    const { app } = setup()
    const res = await app.inject({
      method: 'POST',
      url: '/games',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: 'a=1',
    })
    expect(res.statusCode).toBe(415)
    expect(res.json().error).toBe('INVALID_REQUEST')
  })
})

describe('rate-limit por IP', () => {
  it('responde 429 RATE_LIMITED al pasar el límite de la ruta', async () => {
    const { app } = setup({
      rateLimits: {
        createTournament: { max: 100, timeWindow: '1 minute' },
        createGame: { max: 2, timeWindow: '1 minute' },
        move: { max: 100, timeWindow: '1 minute' },
        startAILoop: { max: 100, timeWindow: '1 minute' },
      },
    })

    expect((await app.inject({ method: 'POST', headers: ADMIN, url: '/games' })).statusCode).toBe(201)
    expect((await app.inject({ method: 'POST', headers: ADMIN, url: '/games' })).statusCode).toBe(201)
    const res = await app.inject({ method: 'POST', headers: ADMIN, url: '/games' })
    expect(res.statusCode).toBe(429)
    expect(res.json().error).toBe('RATE_LIMITED')
    // Las rutas sin límite siguen respondiendo.
    expect((await app.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200)
  })
})

describe('TRUST_PROXY', () => {
  /** IP que ve el backend cuando 127.0.0.1 (inject) reenvía a 203.0.113.7. */
  async function seenIp(value: string) {
    vi.stubEnv('TRUST_PROXY', value)
    const { app } = setup()
    app.get('/ip', async (request) => ({ ip: request.ip }))
    const res = await app.inject({ url: '/ip', headers: { 'x-forwarded-for': '203.0.113.7' } })
    return res.json().ip
  }

  it.each([
    ['', '127.0.0.1'],
    ['false', '127.0.0.1'],
    ['true', '203.0.113.7'],
    ['127.0.0.1', '203.0.113.7'],
    ['10.0.0.0/8', '127.0.0.1'],
  ])('con "%s" la IP del cliente es %s', async (value, expected) => {
    expect(await seenIp(value)).toBe(expected)
  })

  it('rechaza un número de saltos con un error claro', () => {
    vi.stubEnv('TRUST_PROXY', '1')
    expect(() => setup()).toThrow(/TRUST_PROXY/)
  })
})
