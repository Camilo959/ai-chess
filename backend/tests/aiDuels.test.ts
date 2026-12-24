import { randomBytes } from 'node:crypto'
import { Chess } from 'chess.js'
import type { FastifyInstance } from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { createSecretBox } from '../src/accounts/secrets.js'
import { createOrchestrator } from '../src/ai/orchestrator.js'
import { AIProviderError, type ChessAIMoveInput, type ChessAIProvider } from '../src/ai/provider.js'
import { buildApp } from '../src/app.js'
import { createAIDuels } from '../src/duels/aiDuels.js'
import { InMemoryGameStore } from '../src/services/gameStore.js'
import type { GameState } from '../src/types.js'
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

type Decide = (input: ChessAIMoveInput) => string | Error | undefined
/** Mate del loco: ganan las negras en 4 jugadas. */
const FOOLS = ['f3', 'e5', 'g4', 'Qh4#']
const fools: Decide = ({ pgn }) => {
  const game = new Chess()
  game.loadPgn(pgn)
  return FOOLS[game.history().length]
}
const noQuota = (retryAfterMs?: number) => new AIProviderError('RATE_LIMITED', 'm1', 'sin cuota', { daily: true, retryAfterMs })

/** `m1` es del servicio `uno` y `m2`, de `dos`. Sin `decide`, piensan y no contestan nunca. */
function setup(options: { decide?: Decide; maxConcurrent?: number; expireMs?: number; store?: InMemoryGameStore } = {}) {
  const store = options.store ?? new InMemoryGameStore()
  const asked: (ChessAIMoveInput & { provider: string })[] = []
  const published: GameState[] = []
  const brain: { decide?: Decide } = { decide: options.decide }
  const service = (id: string) => ({ name: id, baseURL: `https://${id}.test/v1`, apiKeyEnvVar: 'NO', keysUrl: `https://${id}.test/keys` })
  const accounts = people({
    secrets: createSecretBox(randomBytes(32).toString('base64')),
    services: { uno: service('uno'), dos: service('dos') },
    fetchImpl: async () => new Response('{}'),
  })
  const model = (id: string, of: string): [string, ChessAIProvider] => [id, {
    id,
    displayName: id.toUpperCase(),
    service: of,
    getMove: async (input) => {
      asked.push({ ...input, provider: id })
      const move = brain.decide?.(input)
      if (move === undefined) return new Promise(() => {})
      if (move instanceof Error) throw move
      return { move, reasoning: 'porque sí' }
    },
  }]
  const registry = new Map([model('m1', 'uno'), model('m2', 'dos')])
  const publisher = { publish: async (_id: string, state: GameState) => void published.push(state) }
  const orchestrator = createOrchestrator({ store, registry, accounts, publisher, log: quiet, options: { delayMs: 0, maxConcurrent: options.maxConcurrent ?? 50 } })
  const aiDuels = createAIDuels({
    store, registry, orchestrator, publisher, accounts, log: quiet, tickMs: 60_000, expireMs: options.expireMs,
    delays: { quotaMs: 0, providerMs: 0, minMs: 0 },
  })
  const app = buildApp({ store, aiRegistry: registry, orchestrator, accounts, aiDuels, rateLimits: false })
  apps.push(app)

  const call = (method: 'GET' | 'POST' | 'PUT', url: string, who?: string, payload?: object) =>
    app.inject({ method, url, payload, headers: who ? as(who) : {} })
  const state = async (id: string): Promise<GameState> => (await call('GET', `/games/${id}`)).json()
  const alias = (who: string, name: string) => call('PUT', '/me/alias', who, { alias: name })
  const create = (who = 'ana', extra: object = {}) =>
    call('POST', '/ai-duels', who, { color: 'white', providerId: 'm1', strategy: 'Ataca al rey', ...extra })
  const join = (made: { gameId: string; invite: string }, who = 'beto', extra: object = {}) =>
    call('POST', `/ai-duels/${made.gameId}/join`, who, { invite: made.invite, providerId: 'm2', strategy: 'Cierra el centro', ...extra })
  const names = () => Promise.all([alias('ana', 'Ana'), alias('beto', 'Beto'), alias('admin', 'Jefe')])
  /** Partida en marcha: ana con blancas y m1, beto con negras y m2. */
  async function duel() {
    await names()
    const made = (await create()).json()
    expect((await join(made)).statusCode).toBe(200)
    return made.gameId as string
  }
  const used = async (who: string) => (await call('GET', '/me', who)).json().daily?.used
  return { store, accounts, asked, published, brain, orchestrator, aiDuels, call, state, alias, create, join, names, duel, used }
}

describe('apodo', () => {
  it('se guarda, se cambia y sale en el perfil', async () => {
    const { alias, call } = setup()
    expect((await call('GET', '/me', 'ana')).json().alias).toBeUndefined()
    expect((await alias('ana', '  Ana del Río ')).json().alias).toBe('Ana del Río')
    expect((await alias('ana', 'Ana_2')).json().alias).toBe('Ana_2')
    expect((await call('GET', '/me', 'ana')).json().alias).toBe('Ana_2')
  })

  it('no puede repetirse, ni cambiando mayúsculas o la forma de escribirlo', async () => {
    const { alias } = setup()
    await alias('ana', 'Torre')
    for (const same of ['Torre', 'tORRE', 'Ｔorre']) expect((await alias('beto', same)).json().error).toBe('ALIAS_TAKEN')
    expect((await alias('ana', 'TORRE')).statusCode).toBe(200)
  })

  it('rechaza los que no valen', async () => {
    const { alias } = setup()
    for (const bad of ['ab', 'a'.repeat(21), ' a ', 'dos  espacios', '-ana', 'ana.', '<b>ana</b>', 'ana\u200bx', 'ana\nx']) {
      expect((await alias('ana', bad)).json().error, JSON.stringify(bad)).toBe('ALIAS_INVALID')
    }
  })
})

describe('invitación', () => {
  it('exige sesión, apodo, modelo y estrategia', async () => {
    const { call, create, names } = setup()
    expect((await call('POST', '/ai-duels', undefined, { color: 'white', providerId: 'm1', strategy: 'x' })).statusCode).toBe(401)
    expect((await create()).json().error).toBe('ALIAS_REQUIRED')
    await names()
    expect((await create('ana', { providerId: 'nada' })).json().error).toBe('UNKNOWN_AI_PROVIDER')
    expect((await create('ana', { strategy: ' \n\u200b ' })).json().error).toBe('STRATEGY_EMPTY')
    expect((await create('ana', { strategy: 'x'.repeat(301) })).statusCode).toBe(400)
    expect((await create('ana', { strategy: 'x'.repeat(300) })).statusCode).toBe(201)
  })

  it('enseña el modelo del rival, pero no su estrategia, y no gasta nada hasta que entra', async () => {
    const { create, names, state, call, asked, used } = setup()
    await names()
    const { gameId } = (await create()).json()
    const seen = await state(gameId)
    expect(seen.aiDuel).toEqual({ ready: false, openSide: 'black', white: { alias: 'Ana', providerId: 'm1' } })
    expect(JSON.stringify(seen)).not.toContain('Ataca')
    expect(JSON.stringify(seen)).not.toContain('userId')
    expect((await call('GET', '/games')).json().total).toBe(0)
    expect([asked.length, await used('ana')]).toEqual([0, 0])
  })

  it('nadie puede mover ni quedarse la partida mientras espera', async () => {
    const { create, names, call } = setup()
    await names()
    const { gameId } = (await create()).json()
    expect((await call('POST', `/games/${gameId}/move`, 'beto', { move: 'e4' })).json().error).toBe('AI_DUEL_GAME')
    expect((await call('POST', `/games/${gameId}/start-ai-loop`, 'beto', { whiteProviderId: 'm1', blackProviderId: 'm2' })).json().error).toBe('GAME_ALREADY_STARTED')
  })

  it('solo vale una vez, para otra persona y con su clave', async () => {
    const { create, join, names } = setup()
    await names()
    const made = (await create()).json()
    expect((await join(made, 'ana')).json().error).toBe('OWN_INVITATION')
    expect((await join({ ...made, invite: 'otra' })).json().error).toBe('INVITE_INVALID')
    const results = await Promise.all([join(made, 'beto'), join(made, 'admin')])
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409])
    expect((await join(made, 'admin')).json().error).toBe('INVITE_USED')
  })

  it('se puede cancelar, sin resultado, y caduca', async () => {
    const { create, join, names, call, state } = setup()
    await names()
    const made = (await create()).json()
    expect((await call('POST', `/games/${made.gameId}/resign`, 'beto')).json().error).toBe('NOT_YOUR_SEAT')
    expect((await call('POST', `/games/${made.gameId}/resign`, 'ana')).statusCode).toBe(200)
    const after = await state(made.gameId)
    expect(after.outcome?.kind).toBe('ABORTED')
    expect(JSON.stringify(after)).not.toContain('Ataca') // no llegó a jugarse
    expect((await join(made)).json().error).toBe('INVITE_CANCELLED')

    const late = setup({ expireMs: 5 })
    await late.names()
    const old = (await late.create()).json()
    await sleep(20)
    expect((await late.join(old)).json().error).toBe('INVITE_EXPIRED')
  })
})

describe('partida', () => {
  it('cada IA recibe solo la estrategia de su lado, y todos las ven al terminar', async () => {
    const { duel, asked, published, state, call } = setup({ decide: fools })
    const id = await duel()
    await until(async () => (await state(id)).isCheckmate)
    expect(asked.map((a) => [a.provider, a.color, a.strategy, a.mode])).toEqual(
      [0, 1, 2, 3].map((i) => (i % 2 ? ['m2', 'black', 'Cierra el centro', 'guided'] : ['m1', 'white', 'Ataca al rey', 'guided'])),
    )
    const playing = published.filter((s) => !s.isCheckmate)
    expect(playing.length).toBeGreaterThan(0)
    expect(JSON.stringify(playing)).not.toMatch(/Ataca|Cierra|userId/)
    const final = await state(id)
    expect(final.aiDuel).toEqual({
      ready: true,
      white: { alias: 'Ana', providerId: 'm1', strategy: 'Ataca al rey' },
      black: { alias: 'Beto', providerId: 'm2', strategy: 'Cierra el centro' },
    })
    expect(JSON.stringify(final)).not.toContain('userId')
    const { games } = (await call('GET', '/games')).json()
    expect(games[0]).toMatchObject({ id, players: { white: 'Ana', black: 'Beto' } })
    const pgn = (await call('GET', `/games/${id}/pgn`)).body
    expect(pgn).toContain('[White "Ana (M1)"]')
    expect(pgn).toContain('[Black "Beto (M2)"]')
  })

  it('durante la partida, cada persona solo ve la suya', async () => {
    const { duel, call } = setup()
    const id = await duel()
    expect((await call('GET', `/ai-duels/${id}/mine`, 'ana')).json()).toEqual({ color: 'white', strategy: 'Ataca al rey' })
    expect((await call('GET', `/ai-duels/${id}/mine`, 'beto')).json()).toEqual({ color: 'black', strategy: 'Cierra el centro' })
    expect((await call('GET', `/ai-duels/${id}/mine`, 'admin')).statusCode).toBe(403)
    expect((await call('GET', `/ai-duels/${id}/mine`)).statusCode).toBe(401)
  })

  it('solo se puede rendir, y es una derrota', async () => {
    const { duel, call, state, orchestrator } = setup()
    const id = await duel()
    for (const who of ['ana', 'admin']) {
      expect((await call('POST', `/games/${id}/stop-ai-loop`, who)).json().error).toBe('AI_DUEL_GAME')
      expect((await call('POST', `/games/${id}/resume-ai-loop`, who)).json().error).toBe('AI_DUEL_GAME')
    }
    expect((await call('POST', `/games/${id}/resign`, 'admin')).statusCode).toBe(403)
    expect((await call('POST', `/games/${id}/resign`, 'beto')).statusCode).toBe(200)
    expect((await state(id)).outcome).toMatchObject({ kind: 'RESIGNED', loser: 'black' })
    expect(orchestrator.isRunning(id)).toBe(false)
    expect((await call('POST', `/games/${id}/resign`, 'ana')).json().error).toBe('GAME_ALREADY_OVER')
  })

  it('no cuenta en las estadísticas de los modelos, sino en la clasificación de personas', async () => {
    const { duel, call, state, alias } = setup({ decide: fools })
    const id = await duel()
    await until(async () => (await state(id)).isCheckmate)
    const stats = (await call('GET', '/stats?mode=guided')).json()
    expect([stats.totals.games, stats.byProvider.length, stats.ratings.length, stats.versusHumans.length]).toEqual([0, 0, 0, 0])
    await alias('beto', 'Beto Nuevo')
    const { players } = (await call('GET', '/ai-duels/ranking')).json()
    expect(players).toMatchObject([
      { alias: 'Beto Nuevo', games: 1, wins: 1, draws: 0, losses: 0 },
      { alias: 'Ana', games: 1, wins: 0, draws: 0, losses: 1 },
    ])
    expect(players[0].elo).toBeGreaterThan(players[1].elo)
    expect(JSON.stringify(players)).not.toMatch(/ana-gh|beto-gh|"ana"|"beto"/)
  })
})

describe('claves y cuota de cada lado', () => {
  it('quien tiene clave la usa; el otro gasta la del servidor y una partida del día', async () => {
    const { names, create, join, call, asked, used, state } = setup({ decide: fools })
    await names()
    await call('PUT', '/me/keys/uno', 'ana', { key: 'clave-de-ana' })
    // Beto tiene clave, pero de otro servicio: no le sirve para m2.
    await call('PUT', '/me/keys/uno', 'beto', { key: 'clave-de-beto' })
    const made = (await create()).json()
    await join(made)
    await until(async () => (await state(made.gameId)).isCheckmate)
    expect(asked.map((a) => a.apiKey)).toEqual(['clave-de-ana', undefined, 'clave-de-ana', undefined])
    expect([await used('ana'), await used('beto')]).toEqual([0, 1])
  })

  it('con el mismo modelo, cada lado usa la clave de su persona', async () => {
    const { names, create, join, call, asked, state } = setup({ decide: fools })
    await names()
    await call('PUT', '/me/keys/uno', 'ana', { key: 'clave-de-ana' })
    await call('PUT', '/me/keys/uno', 'beto', { key: 'clave-de-beto' })
    const made = (await create()).json()
    await join(made, 'beto', { providerId: 'm1' })
    await until(async () => (await state(made.gameId)).isCheckmate)
    expect(asked.map((a) => a.apiKey)).toEqual(['clave-de-ana', 'clave-de-beto', 'clave-de-ana', 'clave-de-beto'])
  })

  it('sin partidas hoy no se puede invitar ni aceptar, y a la otra persona no se le cobra', async () => {
    const { names, create, join, accounts, used, state } = setup()
    await names()
    const made = (await create()).json()
    const spend = async (ownerId: string) => {
      while ((await accounts.access({ ownerId }, ['uno'])).ok);
    }
    await spend('beto')
    expect((await create('beto')).json().error).toBe('DAILY_LIMIT')
    expect((await join(made)).json().error).toBe('DAILY_LIMIT')
    expect(await used('ana')).toBe(0)
    // La invitación sigue valiendo para quien sí pueda.
    expect((await state(made.gameId)).aiDuel?.ready).toBe(false)
    await spend('ana')
    expect((await join(made, 'admin')).json().error).toBe('RIVAL_DAILY_LIMIT')
  })

  it('si el servidor está lleno, la invitación sigue valiendo y no se cobra', async () => {
    const { names, create, join, call, used, store } = setup({ maxConcurrent: 1 })
    await names()
    const other = await store.create()
    await call('POST', `/games/${other.id}/start-ai-loop`, 'admin', { whiteProviderId: 'm1', blackProviderId: 'm2' })
    const made = (await create()).json()
    expect((await join(made)).json().error).toBe('TOO_MANY_AI_LOOPS')
    expect([await used('ana'), await used('beto')]).toEqual([0, 0])
    await call('POST', `/games/${other.id}/stop-ai-loop`, 'admin')
    await until(async () => (await join(made)).statusCode === 200)
  })
})

describe('sin cuota a mitad de partida', () => {
  /** Las blancas mueven y las negras se quedan sin cuota. */
  const blackOut: Decide = (input) => (input.color === 'white' ? fools(input) : noQuota())
  const isPaused = (get: () => Promise<GameState>) => until(async () => Boolean((await get()).pause))

  it('espera en pausa, dice de quién es la culpa y sigue sola sin volver a cobrar', async () => {
    const { duel, state, brain, aiDuels, used } = setup({ decide: blackOut })
    const id = await duel()
    await isPaused(() => state(id))
    expect((await state(id)).pause).toMatchObject({ reason: 'QUOTA', side: 'black', providerId: 'm2' })
    brain.decide = fools
    await aiDuels.tick()
    await until(async () => (await state(id)).isCheckmate)
    expect([await used('ana'), await used('beto')]).toEqual([1, 1])
  })

  it('no se adelanta a la hora que da el proveedor', async () => {
    const { duel, state, aiDuels, asked } = setup({ decide: (input) => (input.color === 'white' ? 'f3' : noQuota(3_600_000)) })
    const id = await duel()
    await isPaused(() => state(id))
    const before = asked.length
    await aiDuels.tick()
    expect([asked.length, Boolean((await state(id)).pause)]).toEqual([before, true])
  })

  it('en pausa también se puede rendir', async () => {
    const { duel, state, call } = setup({ decide: blackOut })
    const id = await duel()
    await isPaused(() => state(id))
    await call('POST', `/games/${id}/resign`, 'ana')
    expect(await state(id)).toMatchObject({ status: 'RESIGNED', outcome: { loser: 'white' } })
    expect((await state(id)).pause).toBeUndefined()
  })

  it('tras demasiado tiempo sin jugadas se cierra sin resultado', async () => {
    const { duel, state, aiDuels, call } = setup({ decide: blackOut, expireMs: 400 })
    const id = await duel()
    await isPaused(() => state(id))
    await sleep(450)
    await aiDuels.tick()
    expect((await state(id)).outcome).toMatchObject({ kind: 'ABORTED' })
    expect((await call('GET', '/ai-duels/ranking')).json().players).toEqual([])
  })

  it('si alguien borra su clave y no le quedan partidas, espera a mañana', async () => {
    const { names, create, join, call, accounts, state, aiDuels } = setup({ decide: blackOut })
    await names()
    await call('PUT', '/me/keys/dos', 'beto', { key: 'clave-de-beto' })
    const made = (await create()).json()
    await join(made)
    await isPaused(() => state(made.gameId))
    await accounts.deleteKey({ id: 'beto', login: 'beto-gh', admin: false }, 'dos')
    while ((await accounts.access({ ownerId: 'beto' }, ['dos'])).ok);
    await aiDuels.tick()
    const { pause } = await state(made.gameId)
    expect(pause).toMatchObject({ reason: 'LIMIT', side: 'black' })
    expect(Date.parse(pause!.retryAt!)).toBeGreaterThan(Date.now())
  })

  it('al reiniciar el servidor, la partida sigue sola', async () => {
    const first = setup()
    const id = await first.duel()
    await until(() => first.asked.length === 1)
    await apps.splice(0)[0].close()
    expect((await first.store.get(id))?.pause?.reason).toBe('RESTART')

    const second = setup({ store: first.store, decide: fools })
    await second.names()
    await until(async () => (await second.state(id)).isCheckmate)
  })
})

describe('el servidor lleno al reanudar', () => {
  it('lo deja para la próxima vuelta', async () => {
    const { duel, state, brain, aiDuels, call, store } = setup({ maxConcurrent: 1, decide: () => noQuota() })
    const id = await duel()
    await until(async () => Boolean((await state(id)).pause))
    brain.decide = undefined
    const other = await store.create()
    await call('POST', `/games/${other.id}/start-ai-loop`, 'admin', { whiteProviderId: 'm1', blackProviderId: 'm2' })
    await aiDuels.tick()
    expect((await state(id)).pause?.reason).toBe('QUOTA')
    await call('POST', `/games/${other.id}/stop-ai-loop`, 'admin')
    await until(async () => {
      await aiDuels.tick()
      return !(await state(id)).pause
    })
  })
})
