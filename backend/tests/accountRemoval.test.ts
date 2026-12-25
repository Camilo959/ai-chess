import { randomBytes } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { InMemoryAccountStore } from '../src/accounts/accountStore.js'
import { KEY_USES_DAYS } from '../src/accounts/accounts.js'
import { createSecretBox } from '../src/accounts/secrets.js'
import { createOrchestrator } from '../src/ai/orchestrator.js'
import { AIProviderError, type ChessAIMoveInput, type ChessAIProvider } from '../src/ai/provider.js'
import { buildApp } from '../src/app.js'
import { NullPublisher } from '../src/realtime/gameHub.js'
import { InMemoryGameStore } from '../src/services/gameStore.js'
import { as, people } from './people.js'

const quiet = { info: () => {}, warn: () => {}, error: () => {} }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const apps: FastifyInstance[] = []
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()))
})

async function until(check: () => Promise<boolean> | boolean) {
  for (let i = 0; i < 150; i++) {
    if (await check()) return
    await sleep(20)
  }
  throw new Error('no llegó a cumplirse')
}

/** `ana2` es la misma cuenta de GitHub que `ana`, que vuelve a entrar tras borrarse. */
function setup(decide: (input: ChessAIMoveInput) => string | Error | undefined = () => undefined) {
  const store = new InMemoryGameStore()
  const data = new InMemoryAccountStore({ admin: 'Dueno', ana: 'ana-gh', ana2: 'ana-gh', beto: 'beto-gh' })
  const service = (id: string) => ({ name: id, baseURL: `https://${id}.test/v1`, apiKeyEnvVar: 'NO', keysUrl: `https://${id}.test/keys` })
  const accounts = people({
    store: data,
    secrets: createSecretBox(randomBytes(32).toString('base64')),
    services: { uno: service('uno'), dos: service('dos') },
    fetchImpl: async () => new Response('{}'),
  })
  const model = (id: string, of: string): [string, ChessAIProvider] => [id, {
    id,
    service: of,
    getMove: async (input) => {
      const move = decide(input)
      if (move === undefined) return new Promise(() => {})
      if (move instanceof Error) throw move
      return { move }
    },
  }]
  const registry = new Map([model('m1', 'uno'), model('m2', 'dos')])
  const orchestrator = createOrchestrator({
    store, registry, accounts, publisher: new NullPublisher(), log: quiet, options: { delayMs: 0, retryBaseMs: 0, maxConcurrent: 50 },
  })
  const app = buildApp({ store, aiRegistry: registry, orchestrator, accounts, rateLimits: false })
  apps.push(app)

  const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, who?: string, payload?: object) =>
    app.inject({ method, url, payload, headers: who ? as(who) : {} })
  const start = async (who: string, action: string, payload: object) => {
    const { id } = await store.create()
    const res = await call('POST', `/games/${id}/${action}`, who, payload)
    return { id, status: res.statusCode }
  }
  return {
    app,
    store,
    data,
    accounts,
    orchestrator,
    call,
    state: async (id: string) => (await call('GET', `/games/${id}`)).json(),
    leave: (who: string) => call('DELETE', '/me', who),
    uses: async (who: string, query = '') => (await call('GET', `/me/key-uses${query}`, who)).json(),
    saveKey: (who: string, name: string) => call('PUT', `/me/keys/${name}`, who, { key: `clave-de-${who}` }),
    play: (who: string) => start(who, 'start-ai-loop', { whiteProviderId: 'm1', blackProviderId: 'm2' }),
    versus: (who: string) => start(who, 'start-vs-ai', { providerId: 'm1', humanColor: 'white' }),
    async duel() {
      await call('PUT', '/me/alias', 'ana', { alias: 'Ana' })
      await call('PUT', '/me/alias', 'beto', { alias: 'Beto' })
      const made = (await call('POST', '/ai-duels', 'ana', { color: 'white', providerId: 'm1', strategy: 'Ataca al rey' })).json()
      const res = await call('POST', `/ai-duels/${made.gameId}/join`, 'beto', { invite: made.invite, providerId: 'm2', strategy: 'Cierra el centro' })
      expect(res.statusCode).toBe(200)
      return made.gameId as string
    },
  }
}

const FOOLS = ['f3', 'e5', 'g4', 'Qh4#']
/** Mate del loco. */
const fools = ({ fen }: ChessAIMoveInput) => {
  const [, turn, , , , move] = fen.split(' ')
  return FOOLS[(Number(move) - 1) * 2 + (turn === 'b' ? 1 : 0)]
}

describe('uso de las claves propias', () => {
  it('una línea por partida, con sus modelos y todas las peticiones, también las falladas', async () => {
    let failed = false
    const { play, saveKey, uses, state } = setup((input) => {
      if (failed) return fools(input)
      failed = true
      return new AIProviderError('REQUEST_FAILED', 'm1', 'se cortó', { retriable: true })
    })
    await saveKey('ana', 'uno')
    await saveKey('ana', 'dos')
    const { id } = await play('ana')
    await until(async () => (await state(id)).isCheckmate)
    expect(await uses('ana')).toEqual({ uses: [{ gameId: id, at: expect.any(String), providerIds: ['m1', 'm2'], requests: 5 }], total: 1 })
    expect(await uses('beto')).toEqual({ uses: [], total: 0 })
  })

  it('lo que gasta la cuota del servidor no sale', async () => {
    const { play, saveKey, uses, state } = setup(fools)
    await saveKey('ana', 'uno')
    const { id } = await play('ana')
    await until(async () => (await state(id)).isCheckmate)
    expect((await uses('ana')).uses).toMatchObject([{ providerIds: ['m1'], requests: 2 }])
  })

  it('entre las IAs de dos personas, a cada una solo lo suyo', async () => {
    const { duel, saveKey, uses, state } = setup(fools)
    await saveKey('ana', 'uno')
    await saveKey('beto', 'dos')
    const id = await duel()
    await until(async () => (await state(id)).isCheckmate)
    expect((await uses('ana')).uses).toMatchObject([{ gameId: id, providerIds: ['m1'], requests: 2 }])
    expect((await uses('beto')).uses).toMatchObject([{ gameId: id, providerIds: ['m2'], requests: 2 }])
  })

  it('por páginas, las últimas primero, y nada de hace más de 90 días', async () => {
    const { data, accounts, uses, call } = setup()
    const ago = (days: number) => new Date(Date.now() - days * 24 * 60 * 60_000).toISOString()
    for (const [gameId, days] of [['a', 3], ['b', 1], ['c', 2], ['vieja', KEY_USES_DAYS + 1]] as const) {
      await data.recordUse('ana', { gameId, providerId: 'm1', requests: 1, at: ago(days) })
    }
    const ids = async (query: string) => (await uses('ana', query)).uses.map((u: { gameId: string }) => u.gameId)
    expect([await ids('?limit=2'), await ids('?limit=2&offset=2')]).toEqual([['b', 'c'], ['a']])
    expect((await uses('ana')).total).toBe(3)
    expect((await call('GET', '/me/key-uses')).statusCode).toBe(401)

    const stored = async () => (await data.keyUses('ana', '', { limit: 9, offset: 0 })).total
    await data.recordUse('ana', { gameId: 'otra vieja', providerId: 'm1', requests: 1, at: ago(KEY_USES_DAYS + 1) })
    accounts.start()
    await until(async () => (await stored()) === 3)
  })
})

describe('borrar la cuenta', () => {
  it('elimina sus datos y su sesión deja de valer', async () => {
    const { leave, saveKey, call, data, duel } = setup()
    await saveKey('ana', 'uno')
    await duel()
    expect((await call('DELETE', '/me')).statusCode).toBe(401)
    expect((await leave('ana')).statusCode).toBe(204)
    expect((await call('GET', '/me', 'ana')).json().error).toBe('GITHUB_REQUIRED')
    expect((await leave('ana')).json().error).toBe('GITHUB_REQUIRED')
    expect(await data.keys('ana')).toEqual([])
    expect(await data.alias('ana')).toBeUndefined()
    expect((await data.keyUses('ana', '', { limit: 9, offset: 0 })).total).toBe(0)
    // Su apodo queda libre.
    expect((await call('PUT', '/me/alias', 'beto', { alias: 'Ana' })).statusCode).toBe(200)
  })

  it('contra otra persona pierde, y la partida se conserva sin su apodo ni su estrategia', async () => {
    const { leave, duel, state, call, store } = setup()
    const id = await duel()
    expect((await leave('ana')).statusCode).toBe(204)

    const after = await state(id)
    expect(after.outcome).toMatchObject({ kind: 'RESIGNED', loser: 'white' })
    expect(after.aiDuel).toEqual({ ready: true, white: { providerId: 'm1' }, black: { alias: 'Beto', providerId: 'm2', strategy: 'Cierra el centro' } })
    expect(JSON.stringify(await store.get(id))).not.toMatch(/"ana"|Ana|Ataca/)
    expect((await call('GET', `/games/${id}/pgn`)).body).toContain('[White "Cuenta borrada (m1)"]')
    expect((await call('GET', '/games')).json().games[0].players).toEqual({ black: 'Beto' })
    // El rival conserva su victoria; quien se fue no sale.
    const { players } = (await call('GET', '/ai-duels/ranking')).json()
    expect(players).toMatchObject([{ alias: 'Beto', games: 1, wins: 1 }])
  })

  it('sus partidas contra las IAs se cierran sin resultado y las ajenas siguen', async () => {
    const { leave, play, versus, state, store, orchestrator } = setup()
    const [own, human, other] = [await play('ana'), await versus('ana'), await play('beto')]
    expect([own.status, human.status, other.status]).toEqual([202, 202, 202])
    const paused = await store.create()
    await store.save({
      ...paused, ownerId: 'ana', whiteProviderId: 'm1', blackProviderId: 'm2', lastStatus: 'PAUSED', pause: { reason: 'QUOTA', at: paused.createdAt },
    })

    expect((await leave('ana')).statusCode).toBe(204)
    for (const { id } of [own, human, paused]) {
      const after = await state(id)
      expect([after.status, after.winner, after.ownerId]).toEqual(['ABORTED', undefined, undefined])
      expect(orchestrator.isRunning(id)).toBe(false)
    }
    expect((await state(other.id)).status).toBe('ACTIVE')
    expect(orchestrator.isRunning(other.id)).toBe(true)
  })

  it('en persona contra persona, pierde si ya jugaban y cancela sus invitaciones', async () => {
    const { app, leave, call, state, store } = setup()
    const make = async () => (await call('POST', '/duels', 'ana', { color: 'white' })).json()
    const [playing, waiting] = [await make(), await make()]
    const { seat } = (await call('POST', `/games/${playing.gameId}/join`, undefined, { invite: playing.invite })).json()
    const move = (headers: Record<string, string>, text: string) =>
      app.inject({ method: 'POST', url: `/games/${playing.gameId}/move`, headers, payload: { move: text } })
    expect((await move(as('ana'), 'e4')).statusCode).toBe(200)
    expect((await move({ 'x-seat': seat }, 'e5')).statusCode).toBe(200)

    expect((await leave('ana')).statusCode).toBe(204)
    expect((await state(playing.gameId)).outcome).toMatchObject({ kind: 'RESIGNED', loser: 'white' })
    expect((await state(waiting.gameId)).outcome.kind).toBe('ABORTED')
    expect((await store.get(playing.gameId))?.duel?.white?.userId).toBeUndefined()
  })

  it('una invitación entre IAs sin aceptar se cancela y no guarda la estrategia', async () => {
    const { leave, call, store } = setup()
    await call('PUT', '/me/alias', 'ana', { alias: 'Ana' })
    const { gameId } = (await call('POST', '/ai-duels', 'ana', { color: 'black', providerId: 'm1', strategy: 'Ataca al rey' })).json()
    expect((await leave('ana')).statusCode).toBe(204)
    const record = await store.get(gameId)
    expect(record?.outcome?.kind).toBe('ABORTED')
    expect(JSON.stringify(record)).not.toMatch(/"ana"|Ana|Ataca/)
  })

  it('volver a entrar el mismo día no da más partidas, y la huella no dice de quién es', async () => {
    const { leave, play, call, data } = setup()
    await play('ana')
    await leave('ana')
    expect((await call('GET', '/me', 'ana2')).json().daily).toMatchObject({ limit: 2, used: 1 })
    expect([(await play('ana2')).status, (await play('ana2')).status]).toEqual([202, 429])

    await leave('ana2')
    const kept = () => JSON.stringify([...(data as unknown as { deleted: Map<string, number> }).deleted])
    expect(kept()).toMatch(/^\[\["[0-9a-f]{64} \d{4}-\d\d-\d\d",2\]\]$/)
    await data.prune('2999-01-01', '')
    expect(kept()).toBe('[]')
  })

  it('si algo falla, la cuenta sigue y se puede repetir', async () => {
    const { leave, data, call, saveKey } = setup()
    await saveKey('ana', 'uno')
    const real = data.deleteUser.bind(data)
    data.deleteUser = async () => {
      throw new Error('sin base de datos')
    }
    expect((await leave('ana')).statusCode).toBe(500)
    expect((await call('GET', '/me', 'ana')).json().services[0].savedAt).toBeDefined()
    data.deleteUser = real
    expect((await leave('ana')).statusCode).toBe(204)
  })

  it('mientras se borra no se puede empezar nada', async () => {
    const { leave, data, play } = setup()
    const real = data.deleteUser.bind(data)
    let release: (() => void) | undefined
    data.deleteUser = async (...args) => {
      await new Promise<void>((resolve) => (release = resolve))
      return real(...args)
    }
    const leaving = leave('ana').then((res) => res.statusCode)
    await until(() => Boolean(release))
    expect((await play('ana')).status).toBe(409)
    release!()
    expect(await leaving).toBe(204)
  })
})
