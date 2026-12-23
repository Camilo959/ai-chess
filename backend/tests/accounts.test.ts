import { randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { FastifyInstance } from 'fastify'
import { SignJWT, exportJWK, generateKeyPair } from 'jose'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { createAccounts } from '../src/accounts/accounts.js'
import { createSecretBox } from '../src/accounts/secrets.js'
import { supabaseSessions } from '../src/accounts/session.js'
import { createOrchestrator } from '../src/ai/orchestrator.js'
import type { ChessAIMoveInput, ChessAIProvider } from '../src/ai/provider.js'
import { buildApp } from '../src/app.js'
import { NullPublisher } from '../src/realtime/gameHub.js'
import { InMemoryGameStore } from '../src/services/gameStore.js'
import { as, people } from './people.js'

const quiet = { info: () => {}, warn: () => {}, error: () => {} }
const SECRET = randomBytes(32).toString('base64')

describe('sesiones de Supabase', () => {
  let server: Server
  let url: string
  let sign: (claims?: { sub?: string; iss?: string; aud?: string; exp?: string | number }) => Promise<string>

  beforeAll(async () => {
    const { publicKey, privateKey } = await generateKeyPair('ES256')
    const jwks = { keys: [{ ...(await exportJWK(publicKey)), kid: 'k1', alg: 'ES256', use: 'sig' }] }
    server = createServer((req, res) => {
      res.writeHead(req.url === '/auth/v1/.well-known/jwks.json' ? 200 : 404, { 'content-type': 'application/json' })
      res.end(JSON.stringify(jwks))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    sign = ({ sub = 'u1', iss = `${url}/auth/v1`, aud = 'authenticated', exp = '1h' } = {}) =>
      new SignJWT({ role: 'authenticated' }).setProtectedHeader({ alg: 'ES256', kid: 'k1' })
        .setSubject(sub).setIssuer(iss).setAudience(aud).setIssuedAt().setExpirationTime(exp).sign(privateKey)
  })
  afterAll(() => void server.close())

  it('acepta una sesión firmada por el proyecto', async () => {
    expect(await supabaseSessions(`${url}/`)(await sign())).toBe('u1')
  })

  it('rechaza las caducadas, las de otro proyecto y las falsificadas', async () => {
    const verify = supabaseSessions(url)
    const { privateKey: stranger } = await generateKeyPair('ES256')
    const base = () => new SignJWT({}).setSubject('u1').setIssuer(`${url}/auth/v1`).setAudience('authenticated').setExpirationTime('1h')
    const payload = (await sign()).split('.')[1]
    const bad = [
      await sign({ exp: Math.floor(Date.now() / 1000) - 60 }),
      await sign({ iss: 'https://otro.supabase.co/auth/v1' }),
      await sign({ aud: 'anon' }),
      await base().setProtectedHeader({ alg: 'ES256', kid: 'k1' }).sign(stranger),
      await base().setProtectedHeader({ alg: 'HS256', kid: 'k1' }).sign(randomBytes(32)),
      `${Buffer.from('{"alg":"none"}').toString('base64url')}.${payload}.`,
      'no-es-un-token',
    ]
    for (const token of bad) await expect(verify(token)).rejects.toMatchObject({ status: 401, code: 'LOGIN_REQUIRED' })
  })

  it('si no puede leer las claves públicas, no culpa a la sesión', async () => {
    const token = await sign()
    await expect(supabaseSessions('http://127.0.0.1:1')(token)).rejects.toMatchObject({ status: 503 })
    await expect(supabaseSessions(`${url}/otra-ruta`)(token)).rejects.toMatchObject({ status: 503 })
  })
})

describe('cifrado de claves', () => {
  it('descifra lo que cifró y nunca lo repite igual', () => {
    const box = createSecretBox(SECRET)
    const [a, b] = [box.seal('gsk_ñandú', 'ana:groq'), box.seal('gsk_ñandú', 'ana:groq')]
    expect(a).not.toBe(b)
    expect(Buffer.from(a, 'base64').toString('latin1')).not.toContain('gsk_')
    expect([box.open(a, 'ana:groq'), box.open(b, 'ana:groq')]).toEqual(['gsk_ñandú', 'gsk_ñandú'])
  })

  it('no abre la clave de otra persona, una alterada ni la de otro secreto', () => {
    const box = createSecretBox(SECRET)
    const sealed = box.seal('clave', 'ana:groq')
    const altered = Buffer.from(sealed, 'base64')
    altered[altered.length - 1] ^= 1
    expect(() => box.open(sealed, 'beto:groq')).toThrow()
    expect(() => box.open(altered.toString('base64'), 'ana:groq')).toThrow()
    expect(() => box.open('', 'ana:groq')).toThrow()
    expect(() => createSecretBox(randomBytes(32).toString('base64')).open(sealed, 'ana:groq')).toThrow()
  })

  it('exige un secreto de 32 bytes', () => {
    expect(() => createSecretBox('corto')).toThrow(/USER_KEYS_SECRET/)
  })
})

// ---------------------------------------------------------------------------

let app: FastifyInstance | undefined
afterEach(async () => {
  await app?.close()
  app = undefined
})

/** `uno` y `dos` son servicios distintos; sus modelos piensan sin contestar salvo que `answer` diga otra cosa. */
function setup(extra: Partial<Parameters<typeof createAccounts>[0]> & { login?: false; maxConcurrent?: number; answer?: () => Promise<{ move: string }> } = {}) {
  const { login, maxConcurrent, answer, ...options } = extra
  const store = new InMemoryGameStore()
  const asked: { provider: string; apiKey?: string }[] = []
  const service = (id: string) => ({ name: id, baseURL: `https://${id}.test/v1`, apiKeyEnvVar: 'NO', keysUrl: `https://${id}.test/keys` })
  const accounts = login === false ? undefined : people({
    secrets: createSecretBox(SECRET),
    services: { uno: service('uno'), dos: service('dos') },
    fetchImpl: async (_url, init) => new Response('{}', { status: new Headers(init?.headers).get('authorization')?.includes('falsa') ? 401 : 200 }),
    ...options,
  })
  const model = (id: string, of: string): [string, ChessAIProvider] => [id, {
    id,
    service: of,
    getMove: (input: ChessAIMoveInput) => {
      asked.push({ provider: id, apiKey: input.apiKey })
      return answer?.() ?? new Promise(() => {})
    },
  }]
  const registry = new Map([model('m1', 'uno'), model('m2', 'dos')])
  const orchestrator = createOrchestrator({ store, registry, accounts, publisher: new NullPublisher(), log: quiet, options: { delayMs: 0, maxConcurrent: maxConcurrent ?? 50 } })
  app = buildApp({ store, aiRegistry: registry, orchestrator, accounts, rateLimits: false })
  const running = app

  const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, who?: string, payload?: object) =>
    running.inject({ method, url, payload, headers: who ? as(who) : {} })
  return {
    store,
    orchestrator,
    asked,
    call,
    me: async (who: string) => (await call('GET', '/me', who)).json(),
    saveKey: (who: string, name: string, key = `clave-buena-${name}`) => call('PUT', `/me/keys/${name}`, who, { key }),
    /** Crea una partida entre m1 y m2 y la empieza `who`. */
    async play(who: string, white = 'm1', black = 'm2') {
      const { id } = await store.create()
      const res = await call('POST', `/games/${id}/start-ai-loop`, who, { whiteProviderId: white, blackProviderId: black })
      return { id, code: res.statusCode, error: res.json().error }
    },
    /** Partida de `who` (blancas) contra m1. */
    async playVsAI(who: string) {
      const { id } = await store.create()
      const res = await call('POST', `/games/${id}/start-vs-ai`, who, { providerId: 'm1', humanColor: 'white' })
      return { id, code: res.statusCode, error: res.json().error }
    },
  }
}

describe('quién puede hacer qué', () => {
  const AI_GAME = { whiteProviderId: 'm1', blackProviderId: 'm2' }
  const TOURNAMENT = { providerIds: ['m1', 'm2'], rounds: 1, mode: 'guided' }

  it('sin sesión no se gasta cuota ni se toca una partida ajena', async () => {
    const t = setup()
    const { id } = await t.playVsAI('ana')
    const free = (await t.store.create()).id
    const attempts: ['GET' | 'POST' | 'PUT' | 'DELETE', string, object?][] = [
      ['POST', `/games/${free}/start-ai-loop`, AI_GAME],
      ['POST', `/games/${free}/start-vs-ai`, { providerId: 'm1', humanColor: 'black' }],
      ['POST', `/games/${id}/move`, { move: 'e4' }],
      ['POST', `/games/${id}/resign`],
      ['POST', `/games/${id}/resume-ai-loop`],
      ['POST', `/games/${id}/stop-ai-loop`],
      ['POST', '/tournaments', TOURNAMENT],
      ['POST', '/tournaments/x/pause'],
      ['POST', '/tournaments/x/resume'],
      ['POST', '/tournaments/x/cancel'],
      ['GET', '/me'],
      ['PUT', '/me/keys/uno', { key: 'clave-buena-uno' }],
      ['DELETE', '/me/keys/uno'],
    ]
    for (const [method, url, body] of attempts) {
      const res = await t.call(method, url, undefined, body)
      expect([url, res.statusCode, res.json().error]).toEqual([url, 401, 'LOGIN_REQUIRED'])
    }
    expect(t.asked).toEqual([])
    expect((await t.store.get(id))?.moves).toEqual([])
  })

  it('ver sigue siendo público y mover las dos bandas a mano, libre', async () => {
    const t = setup()
    const { id } = await t.play('ana')
    for (const url of ['/games', `/games/${id}`, `/games/${id}/notes`, `/games/${id}/pgn`, '/stats', '/tournaments', '/ai-providers']) {
      expect([url, (await t.call('GET', url)).statusCode]).toEqual([url, 200])
    }
    const manual = (await t.call('POST', '/games')).json().id
    expect((await t.call('POST', `/games/${manual}/move`, undefined, { move: 'e4' })).statusCode).toBe(200)
    expect((await t.call('POST', `/games/${manual}/move`, 'beto', { move: 'e5' })).statusCode).toBe(200)
  })

  it('una partida solo la maneja quien la empezó, ni siquiera el administrador', async () => {
    const t = setup()
    const { id } = await t.playVsAI('ana')
    expect((await t.call('GET', `/games/${id}`)).json().ownerId).toBe('ana')
    for (const who of ['beto', 'admin']) {
      for (const [path, body] of [['move', { move: 'e4' }], ['resign'], ['stop-ai-loop'], ['resume-ai-loop']] as [string, object?][]) {
        const res = await t.call('POST', `/games/${id}/${path}`, who, body)
        expect([path, res.statusCode, res.json().error]).toEqual([path, 403, 'NOT_YOUR_GAME'])
      }
    }
    expect((await t.call('POST', `/games/${id}/move`, 'ana', { move: 'e4' })).statusCode).toBe(200)
    expect((await t.call('POST', `/games/${id}/resign`, 'ana')).statusCode).toBe(200)
  })

  it('nadie se queda con una partida que otros juegan a mano', async () => {
    const t = setup()
    const { id } = await t.store.create()
    await t.call('POST', `/games/${id}/move`, undefined, { move: 'e4' })
    const res = await t.call('POST', `/games/${id}/start-vs-ai`, 'beto', { providerId: 'm1', humanColor: 'white' })
    expect(res.json().error).toBe('GAME_ALREADY_STARTED')
    expect((await t.me('beto')).daily.used).toBe(0)
    expect((await t.call('POST', `/games/${id}/move`, undefined, { move: 'e5' })).statusCode).toBe(200)
  })

  it('las partidas sin dueño las maneja el administrador', async () => {
    const t = setup()
    const old = await t.store.create()
    await t.store.save({ ...old, ...AI_GAME, pause: { reason: 'RESTART', at: old.createdAt } })
    expect((await t.call('POST', `/games/${old.id}/stop-ai-loop`, 'ana')).json().error).toBe('NOT_YOUR_GAME')
    expect((await t.call('POST', `/games/${old.id}/stop-ai-loop`, 'admin')).json()).toEqual({ stopped: true })
  })

  it('los torneos solo los lleva el administrador', async () => {
    const t = setup()
    expect((await t.call('POST', '/tournaments', 'ana', TOURNAMENT)).json().error).toBe('ADMIN_ONLY')
    const created = await t.call('POST', '/tournaments', 'admin', TOURNAMENT)
    expect(created.statusCode).toBe(201)
    const { id } = created.json()
    for (const action of ['pause', 'resume', 'cancel']) {
      expect((await t.call('POST', `/tournaments/${id}/${action}`, 'ana')).statusCode).toBe(403)
      expect((await t.call('POST', `/tournaments/${id}/${action}`, 'admin')).statusCode).toBe(200)
    }
    // Sus partidas no tienen dueño y no cuentan para nadie.
    expect((await t.store.list({ tournamentId: id })).games.length).toBeLessThanOrEqual(1)
  })

  it('hace falta haber entrado con GitHub', async () => {
    const t = setup()
    expect((await t.call('GET', '/me', 'desconocido')).json().error).toBe('GITHUB_REQUIRED')
    expect((await t.play('desconocido')).error).toBe('GITHUB_REQUIRED')
  })

  it('si el servidor no tiene login configurado, se cierra en vez de abrirse', async () => {
    const t = setup({ login: false })
    expect(await t.play('ana')).toMatchObject({ code: 503, error: 'LOGIN_DISABLED' })
    expect((await t.call('POST', '/tournaments', 'admin', TOURNAMENT)).statusCode).toBe(503)
    expect((await t.call('GET', '/games')).statusCode).toBe(200)
  })

  it('sin administrador configurado nadie lo es', async () => {
    const t = setup({ adminLogin: '  ' })
    expect((await t.me('admin')).admin).toBe(false)
  })
})

describe('límite diario', () => {
  it('dos partidas al día con la cuota del servidor, también si se lanzan a la vez', async () => {
    const t = setup()
    const games = await Promise.all([t.play('ana'), t.playVsAI('ana'), t.play('ana'), t.play('ana')])
    expect(games.map((g) => g.code).sort()).toEqual([202, 202, 429, 429])
    expect(games.filter((g) => g.error).map((g) => g.error)).toEqual(['DAILY_LIMIT', 'DAILY_LIMIT'])
    const { daily } = await t.me('ana')
    expect(daily).toMatchObject({ limit: 2, used: 2 })
    expect(Date.parse(daily.resetsAt)).toBeGreaterThan(Date.now())
    // La rechazada no se queda a medias y cada persona tiene su cuenta.
    const rejected = games.find((g) => g.code === 429)!
    expect((await t.store.get(rejected.id))?.whiteProviderId).toBeUndefined()
    expect(t.orchestrator.isRunning(rejected.id)).toBe(false)
    expect((await t.play('beto')).code).toBe(202)
  })

  it('el administrador no tiene límite', async () => {
    const t = setup()
    for (let i = 0; i < 4; i++) expect((await t.play('admin')).code).toBe(202)
    expect((await t.me('admin')).daily).toBeUndefined()
  })

  it('una partida que no llega a empezar no cuenta', async () => {
    const t = setup({ maxConcurrent: 1 })
    expect((await t.play('ana', 'nope')).code).toBe(404)
    await t.play('beto')
    expect((await t.play('ana')).error).toBe('TOO_MANY_AI_LOOPS')
    await t.orchestrator.stopAll()
    const save = t.store.save
    t.store.save = async () => { throw new Error('sin base de datos') }
    expect((await t.play('ana')).code).toBe(500)
    t.store.save = save
    expect((await t.me('ana')).daily.used).toBe(0)
  })

  it('reanudar no vuelve a contar', async () => {
    const t = setup({ dailyGames: 1 })
    const { id } = await t.play('ana')
    await t.orchestrator.hold(id)
    expect((await t.call('POST', `/games/${id}/resume-ai-loop`, 'ana')).statusCode).toBe(202)
    expect((await t.me('ana')).daily.used).toBe(1)
  })
})

describe('claves propias', () => {
  it('se comprueban al guardarlas y nunca se devuelven', async () => {
    const t = setup()
    expect((await t.saveKey('ana', 'uno', 'clave-falsa-123')).json().error).toBe('KEY_REJECTED')
    expect((await t.saveKey('ana', 'uno', 'corta')).statusCode).toBe(400)
    expect((await t.saveKey('ana', 'uno', 'con espacios dentro')).statusCode).toBe(400)
    expect((await t.saveKey('ana', 'constructor')).json().error).toBe('UNKNOWN_SERVICE')
    expect((await t.me('ana')).services.every((s: { savedAt?: string }) => !s.savedAt)).toBe(true)

    const saved = await t.saveKey('ana', 'uno')
    expect(saved.statusCode).toBe(200)
    expect(saved.json().services[0]).toMatchObject({ id: 'uno', keysUrl: 'https://uno.test/keys', savedAt: expect.any(String) })
    expect(saved.body + (await t.call('GET', '/me', 'ana')).body).not.toContain('clave-buena')
    expect((await t.me('beto')).services[0].savedAt).toBeUndefined()

    expect((await t.call('DELETE', '/me/keys/uno', 'ana')).json().services[0].savedAt).toBeUndefined()
  })

  it('si el servicio no contesta, no se guarda a ciegas', async () => {
    const t = setup({ fetchImpl: async () => { throw new Error('sin red') } })
    expect((await t.saveKey('ana', 'uno')).json().error).toBe('KEY_NOT_CHECKED')
  })

  it('sin secreto de cifrado no se pueden guardar', async () => {
    const t = setup({ secrets: undefined })
    expect((await t.me('ana')).canSaveKeys).toBe(false)
    expect((await t.saveKey('ana', 'uno')).json().error).toBe('KEYS_DISABLED')
  })

  it('con todas las que necesita la partida, juega con ellas y sin límite', async () => {
    let turn = 0
    const t = setup({ answer: async () => ({ move: ['f3', 'e5', 'g4', 'Qh4#'][turn++ % 4] }) })
    await t.saveKey('ana', 'uno')
    await t.saveKey('ana', 'dos')
    for (let i = 0; i < 3; i++) {
      const { id, code } = await t.play('ana')
      expect(code).toBe(202)
      await t.orchestrator.finished(id)
    }
    expect(t.asked).toHaveLength(12)
    for (const { provider, apiKey } of t.asked) expect(apiKey).toBe(provider === 'm1' ? 'clave-buena-uno' : 'clave-buena-dos')
    expect((await t.me('ana')).daily.used).toBe(0)
  })

  it('si falta una, esa la pone el servidor y la partida cuenta', async () => {
    const t = setup({ answer: async () => ({ move: 'e4' }) })
    await t.saveKey('ana', 'uno')
    expect((await t.play('ana', 'm1', 'm1')).code).toBe(202)
    expect((await t.me('ana')).daily.used).toBe(0)
    expect((await t.play('ana')).code).toBe(202)
    expect((await t.me('ana')).daily.used).toBe(1)
  })

  it('las partidas de otros no usan mi clave', async () => {
    const t = setup()
    await t.saveKey('ana', 'uno')
    await t.play('beto')
    await expect.poll(() => t.asked).toEqual([{ provider: 'm1', apiKey: undefined }])
  })

  it('empezar con clave propia y borrarla no salta el límite: la partida queda en pausa', async () => {
    const t = setup({ dailyGames: 0 })
    await t.saveKey('ana', 'uno')
    const { id, code } = await t.playVsAI('ana')
    expect(code).toBe(202)
    await t.call('DELETE', '/me/keys/uno', 'ana')

    const moved = (await t.call('POST', `/games/${id}/move`, 'ana', { move: 'e4' })).json()
    expect(moved).toMatchObject({ status: 'PAUSED', pause: { reason: 'LIMIT' }, moveHistory: ['e4'], aiLoopRunning: false })
    expect((await t.call('POST', `/games/${id}/resume-ai-loop`, 'ana')).json().error).toBe('DAILY_LIMIT')
    expect(t.asked).toEqual([])

    await t.saveKey('ana', 'uno')
    expect((await t.call('POST', `/games/${id}/resume-ai-loop`, 'ana')).statusCode).toBe(202)
    await expect.poll(() => t.asked).toEqual([{ provider: 'm1', apiKey: 'clave-buena-uno' }])
  })
})
