import type { AddressInfo } from 'node:net'
import { Chess } from 'chess.js'
import type { FastifyInstance } from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.js'
import { createDuels } from '../src/duels/duels.js'
import { GameHub } from '../src/realtime/gameHub.js'
import { applyMoveToGame } from '../src/services/gameService.js'
import { InMemoryGameStore } from '../src/services/gameStore.js'
import type { GameState, Side } from '../src/types.js'
import { as, people } from './people.js'

const quiet = { info: () => {}, warn: () => {}, error: () => {} }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const apps: FastifyInstance[] = []

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()))
})

/** Se repite hasta que se cumple: los plazos de estas pruebas son de milisegundos. */
async function until(check: () => Promise<boolean> | boolean) {
  for (let i = 0; i < 150; i++) {
    if (await check()) return
    await sleep(20)
  }
  throw new Error('no llegó a cumplirse')
}

/** Socket falso: solo importa si está abierto. */
class Presence {
  readyState = 1
  private listeners: (() => void)[] = []
  on(_event: 'close', listener: () => void) {
    this.listeners.push(listener)
  }
  close() {
    this.readyState = 3
    this.listeners.forEach((l) => l())
  }
}

function setup(options: { absenceMs?: number; noticeMs?: number; blitzMs?: number; store?: InMemoryGameStore } = {}) {
  const store = options.store ?? new InMemoryGameStore()
  const published: GameState[] = []
  const finished: string[] = []
  const hub = new GameHub()
  const send = hub.publish.bind(hub)
  hub.publish = async (id, state) => {
    published.push(state)
    await send(id, state)
  }
  const duels = createDuels({
    store,
    publisher: hub,
    log: quiet,
    onFinished: (id) => finished.push(id),
    absenceMs: options.absenceMs ?? 60_000,
    noticeMs: options.noticeMs ?? 0,
    clocks: {
      '5+0': { initialMs: options.blitzMs ?? 300_000, incrementMs: 0 },
      '10+0': { initialMs: 600_000, incrementMs: 0 },
      '15+10': { initialMs: 900_000, incrementMs: 10_000 },
    },
  })
  const app = buildApp({ store, aiRegistry: new Map(), hub, duels, accounts: people(), rateLimits: false })
  apps.push(app)

  const post = (url: string, payload?: object, headers: Record<string, string> = {}) => app.inject({ method: 'POST', url, payload, headers })
  const seat = (key: string) => ({ 'x-seat': key })
  const state = async (id: string): Promise<GameState> => (await app.inject(`/games/${id}`)).json()

  /** Partida con los dos dentro; `keys` son las claves de cada sitio. */
  async function duel(input: object = {}, moves: string[] = []) {
    const made = (await post('/duels', { color: 'white', ...input })).json()
    const joined = (await post(`/games/${made.gameId}/join`, { invite: made.invite })).json()
    const id: string = made.gameId
    const keys: Record<Side, string> = { white: made.seat, black: joined.seat }
    const move = (side: Side, san: string) => post(`/games/${id}/move`, { move: san }, seat(keys[side]))
    for (const [i, san] of moves.entries()) expect((await move(i % 2 ? 'black' : 'white', san)).statusCode).toBe(200)
    const act = (side: Side, action: string, payload?: object) => post(`/games/${id}/${action}`, payload, seat(keys[side]))
    const connect = async (side: Side) => {
      const socket = new Presence()
      expect(await duels.connect(id, { key: keys[side] }, socket)).toBe(true)
      return socket
    }
    return { id, keys, move, act, connect, invite: made.invite as string }
  }
  return { app, store, duels, published, finished, post, seat, state, duel }
}

describe('invitación', () => {
  it('no pide cuenta, da un sitio a cada uno y solo vale una vez', async () => {
    const { post, state } = setup()
    const made = await post('/duels', { color: 'black' })
    expect(made.statusCode).toBe(201)
    const { gameId, color, invite } = made.json()
    expect(color).toBe('black')
    expect((await state(gameId)).duel).toMatchObject({ ready: false, openSide: 'white' })

    const joined = await post(`/games/${gameId}/join`, { invite })
    expect(joined.json()).toMatchObject({ gameId, color: 'white' })
    expect((await state(gameId)).duel?.ready).toBe(true)
    expect((await post(`/games/${gameId}/join`, { invite })).json().error).toBe('INVITE_USED')
  })

  it('con dos aceptaciones a la vez, solo entra una', async () => {
    const { post } = setup()
    const { gameId, invite } = (await post('/duels', { color: 'random' })).json()
    const results = await Promise.all([1, 2, 3].map(() => post(`/games/${gameId}/join`, { invite })))
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409, 409])
  })

  it('sin la clave del enlace no se puede entrar', async () => {
    const { post } = setup()
    const { gameId, seat } = (await post('/duels', { color: 'white' })).json()
    expect((await post(`/games/${gameId}/join`, { invite: 'otra' })).json().error).toBe('INVITE_INVALID')
    expect((await post(`/games/${gameId}/join`, { invite: seat })).json().error).toBe('INVITE_INVALID')
    expect((await post('/games/no-existe/join', { invite: 'x' })).statusCode).toBe(404)
  })

  it('las claves nunca salen en el estado, ni en claro ni su huella', async () => {
    const { duel, app, store } = setup()
    const { id, keys, invite } = await duel({}, ['e4'])
    const record = await store.get(id)
    const bodies = await Promise.all([`/games/${id}`, '/games', `/games/${id}/pgn`, `/games/${id}/notes`].map((url) => app.inject(url)))
    const text = bodies.map((r) => r.body).join('\n')
    for (const secret of [keys.white, keys.black, invite, record!.duel!.white!.key, record!.duel!.black!.key]) {
      expect(text).not.toContain(secret)
    }
    expect(JSON.stringify(record)).not.toContain(keys.white) // guardada, solo la huella
  })

  it('no sale en el historial hasta que alguien la acepta', async () => {
    const { post, app } = setup()
    const { gameId, invite } = (await post('/duels', { color: 'white' })).json()
    expect((await app.inject('/games')).json().total).toBe(0)
    await post(`/games/${gameId}/join`, { invite })
    expect((await app.inject('/games')).json().total).toBe(1)
  })

  it('cancelarla la cierra', async () => {
    const { post, seat, state } = setup()
    const { gameId, invite, seat: key } = (await post('/duels', { color: 'white' })).json()
    expect((await post(`/games/${gameId}/move`, { move: 'e4' }, seat(key))).json().error).toBe('WAITING_FOR_RIVAL')
    expect((await post(`/games/${gameId}/resign`, undefined, seat(key))).statusCode).toBe(200)
    expect((await state(gameId)).status).toBe('ABORTED')
    expect((await post(`/games/${gameId}/join`, { invite })).json().error).toBe('INVITE_CANCELLED')
  })

  it('con sesión, el sitio también es de la cuenta; una sesión caducada no estorba', async () => {
    const { post, app } = setup()
    const { gameId, invite } = (await post('/duels', { color: 'white' }, as('ana'))).json()
    expect((await post(`/games/${gameId}/join`, { invite }, as('ana'))).json().error).toBe('OWN_INVITATION')
    expect((await post(`/games/${gameId}/join`, { invite }, as('nadie'))).statusCode).toBe(200)
    const mine = (who: string) => app.inject({ url: `/games/${gameId}/seat`, headers: as(who) })
    expect((await mine('ana')).json()).toEqual({ color: 'white' })
    expect((await mine('beto')).json().error).toBe('NOT_YOUR_SEAT')
    expect((await post(`/games/${gameId}/move`, { move: 'e4' }, as('ana'))).statusCode).toBe(200)
  })
})

describe('jugar', () => {
  it('cada uno mueve solo su color y en su turno', async () => {
    const { duel, post } = setup()
    const { id, move } = await duel()
    expect((await post(`/games/${id}/move`, { move: 'e4' })).json().error).toBe('NOT_YOUR_SEAT')
    expect((await move('black', 'e5')).json().error).toBe('NOT_YOUR_TURN')
    expect((await move('white', 'Ke4')).json().error).toBe('ILLEGAL_MOVE')
    expect((await move('white', 'e4')).json().moveHistory).toEqual(['e4'])
    expect((await move('white', 'd4')).json().error).toBe('NOT_YOUR_TURN')
  })

  it('no se le puede meter una IA', async () => {
    const { duel, post } = setup()
    const { id } = await duel()
    const res = await post(`/games/${id}/start-ai-loop`, { whiteProviderId: 'a', blackProviderId: 'b' }, as('ana'))
    expect(res.json().error).toBe('GAME_ALREADY_STARTED')
  })

  it('el mate termina la partida y la manda a analizar', async () => {
    const { duel, state, finished } = setup()
    const { id, act } = await duel({}, ['f3', 'e5', 'g4', 'Qh4'])
    expect(await state(id)).toMatchObject({ isCheckmate: true })
    expect(finished).toEqual([id])
    expect((await act('white', 'resign')).json().error).toBe('GAME_ALREADY_OVER')
  })

  it('rendirse da la victoria al rival; antes de mover los dos, solo cancela', async () => {
    const { duel, state, store } = setup()
    const early = await duel({}, ['e4'])
    await early.act('black', 'resign')
    expect((await state(early.id)).outcome).toMatchObject({ kind: 'ABORTED' })
    expect((await store.get(early.id))?.winner).toBeUndefined()

    const late = await duel({}, ['e4', 'e5'])
    await late.act('black', 'resign')
    expect((await state(late.id)).outcome).toMatchObject({ kind: 'RESIGNED', loser: 'black' })
    expect((await store.get(late.id))?.winner).toBe('white')
  })

  it('no cuenta en las estadísticas de los modelos', async () => {
    const { duel, app } = setup()
    await duel({}, ['f3', 'e5', 'g4', 'Qh4'])
    expect((await app.inject('/stats')).json()).toMatchObject({ byProvider: [], versusHumans: [], totals: { games: 0 } })
  })
})

describe('tablas', () => {
  it('se ofrecen y se aceptan', async () => {
    const { duel, state, store } = setup()
    const { id, act } = await duel({}, ['e4', 'e5'])
    await act('white', 'draw', { agree: true })
    expect((await state(id)).duel?.drawOffer).toBe('white')
    await act('white', 'draw', { agree: true }) // insistir no las acepta en nombre del otro
    expect((await state(id)).outcome).toBeUndefined()
    await act('black', 'draw', { agree: true })
    expect((await state(id)).status).toBe('AGREED')
    expect((await store.get(id))?.winner).toBe('draw')
  })

  it('se rechazan al decir que no o al mover, y no se puede insistir sin mover', async () => {
    const { duel, state } = setup()
    const { id, act, move } = await duel({}, ['e4', 'e5'])
    await act('white', 'draw', { agree: true })
    await act('black', 'draw', { agree: false })
    expect((await state(id)).duel?.drawOffer).toBeUndefined()
    expect((await act('white', 'draw', { agree: true })).json().error).toBe('DRAW_OFFER_TOO_SOON')

    await move('white', 'Nf3')
    await act('black', 'draw', { agree: true })
    await move('black', 'Nc6') // quien ofrece puede mover: la oferta sigue
    expect((await state(id)).duel?.drawOffer).toBe('black')
    await move('white', 'Bb5')
    expect((await state(id)).duel?.drawOffer).toBeUndefined()
  })
})

describe('reloj', () => {
  it('no corre hasta que mueven los dos y suma el incremento', async () => {
    const { duel, state } = setup()
    const { id, move } = await duel({ clock: '15+10' }, ['e4'])
    expect((await state(id)).duel?.clock).toMatchObject({ white: 900_000, black: 900_000, running: false })
    await move('black', 'e5')
    expect((await state(id)).duel?.clock?.running).toBe(true)
    await sleep(60)
    const after = (await move('white', 'Nf3')).json().duel.clock
    expect(after.white).toBeGreaterThan(909_000)
    expect(after.white).toBeLessThan(909_960)
  })

  it('quien agota su tiempo pierde, sin que nadie pregunte', async () => {
    const { duel, state, store, finished } = setup({ blitzMs: 120 })
    const { id, move } = await duel({ clock: '5+0' }, ['e4', 'e5'])
    await until(() => finished.includes(id))
    const end = await state(id)
    expect(end.outcome).toMatchObject({ kind: 'TIMEOUT', loser: 'white' })
    expect(end.duel?.clock).toMatchObject({ white: 0, black: 120, running: false })
    expect((await store.get(id))?.winner).toBe('black')
    expect((await move('white', 'Nf3')).json().error).toBe('GAME_ALREADY_OVER')
  })

  it('si al rival solo le queda el rey, son tablas', async () => {
    const { duel, store, finished } = setup({ blitzMs: 1500 })
    const { id } = await duel({ clock: '5+0' }, ['e4', 'e5'])
    // Partida al azar, con semilla fija, en la que solo capturan las blancas: el negro acaba con el rey.
    const bare = new Chess()
    const line: string[] = []
    let seed = 7
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const count = (color: 'w' | 'b') => bare.board().flat().filter((p) => p?.color === color).length
    while (!bare.isGameOver() && !(count('b') === 1 && bare.turn() === 'w')) {
      const moves = bare.moves({ verbose: true })
      const captures = bare.turn() === 'w' ? moves.filter((m) => m.captured) : moves.filter((m) => !m.captured)
      const pool = captures.length ? captures : moves
      line.push(bare.move(pool[Math.floor(random() * pool.length)].san).san)
    }
    expect(count('b')).toBe(1)
    const record = (await store.get(id))!
    await store.save({ ...record, moves: line })
    await until(() => finished.includes(id))
    const end = (await store.get(id))!
    expect(end.outcome).toMatchObject({ kind: 'TIMEOUT', winner: 'draw' })
    expect(end.winner).toBe('draw')
  })
})

describe('ausencias', () => {
  it('quien se desconecta y no vuelve pierde; el rival ve la cuenta atrás', async () => {
    const { duel, state, published, finished } = setup({ absenceMs: 150 })
    const { id, connect } = await duel({}, ['e4', 'e5'])
    await connect('white')
    const black = await connect('black')
    black.close()
    await until(() => published.at(-1)?.duel?.absent?.black !== undefined)
    expect(published.at(-1)?.duel?.absent?.white).toBeUndefined()
    await until(() => finished.includes(id))
    expect((await state(id)).outcome).toMatchObject({ kind: 'ABANDONED', loser: 'black' })
  })

  it('volver a tiempo lo anula, y otra pestaña abierta cuenta', async () => {
    const { duel, state, published } = setup({ absenceMs: 150 })
    const { id, connect } = await duel({}, ['e4', 'e5'])
    await connect('white')
    const first = await connect('black')
    first.close()
    await sleep(60)
    const second = await connect('black')
    expect(published.at(-1)?.duel?.absent).toBeUndefined()
    await connect('black')
    second.close()
    await sleep(250)
    expect((await state(id)).outcome).toBeUndefined()
  })

  it('si nadie llegó a mover, se cancela sin resultado', async () => {
    const { duel, state, store } = setup({ absenceMs: 80 })
    const { id, connect } = await duel({}, ['e4'])
    await connect('white')
    await until(async () => Boolean((await state(id)).outcome))
    expect((await state(id)).outcome?.kind).toBe('ABORTED')
    expect((await store.get(id))?.winner).toBeUndefined()
  })

  it('mientras falta el rival no pasa nada por irse', async () => {
    const { post, duels, state } = setup({ absenceMs: 30 })
    const { gameId, seat, invite } = (await post('/duels', { color: 'white' })).json()
    const socket = new Presence()
    await duels.connect(gameId, { key: seat }, socket)
    socket.close()
    await sleep(100)
    expect((await state(gameId)).outcome).toBeUndefined()
    expect((await post(`/games/${gameId}/join`, { invite })).statusCode).toBe(200)
  })

  it('tras reiniciar el servidor los dos tienen el plazo entero, y si no vuelven no pierde nadie', async () => {
    const store = new InMemoryGameStore()
    const old = setup({ store })
    const { id, keys } = await old.duel({ clock: '10+0' }, ['e4', 'e5'])
    const record = (await store.get(id))!
    record.duel!.clock!.startedAt = Date.now() - 3_600_000 // una hora caído
    await store.save(record)
    old.duels.close()

    const back = setup({ store, absenceMs: 150 })
    expect(await back.duels.recover()).toBe(1)
    expect((await back.state(id)).duel?.clock?.white).toBeGreaterThan(590_000)
    await until(async () => Boolean((await back.state(id)).outcome))
    expect((await back.state(id)).outcome).toMatchObject({ kind: 'ABORTED', reason: 'both players left' })
    expect(await back.duels.connect(id, { key: keys.white }, new Presence())).toBe(true)
  })
})

describe('revancha', () => {
  it('cuando la piden los dos, empieza otra con los colores cambiados y las mismas claves', async () => {
    const { duel, state, post, seat } = setup()
    const { id, keys, act } = await duel({ clock: '15+10' }, ['e4', 'e5'])
    expect((await act('white', 'rematch')).json().error).toBe('GAME_NOT_OVER')
    await act('white', 'resign')
    await act('white', 'rematch')
    await act('white', 'rematch')
    expect((await state(id)).duel).toMatchObject({ rematchBy: 'white' })
    expect((await state(id)).duel?.rematchId).toBeUndefined()
    await act('black', 'rematch')
    const next = (await state(id)).duel!.rematchId!
    expect((await state(next)).duel).toMatchObject({ ready: true, clock: { white: 900_000, running: false } })
    expect((await post(`/games/${next}/move`, { move: 'd4' }, seat(keys.white))).json().error).toBe('NOT_YOUR_TURN')
    expect((await post(`/games/${next}/move`, { move: 'd4' }, seat(keys.black))).statusCode).toBe(200)
    await act('black', 'rematch') // pedirla otra vez no crea otra más
    expect((await state(id)).duel!.rematchId).toBe(next)
  })

  it('una invitación cancelada no tiene revancha', async () => {
    const { post, seat } = setup()
    const { gameId, seat: key } = (await post('/duels', { color: 'white' })).json()
    await post(`/games/${gameId}/resign`, undefined, seat(key))
    expect((await post(`/games/${gameId}/rematch`, undefined, seat(key))).json().error).toBe('GAME_NOT_OVER')
  })
})

describe('PGN', () => {
  it('lleva el control de tiempo y cómo terminó', async () => {
    const { duel, app, finished } = setup({ blitzMs: 100 })
    const { id } = await duel({ clock: '5+0' }, ['e4', 'e5'])
    await until(() => finished.includes(id))
    const pgn = (await app.inject(`/games/${id}/pgn`)).body
    expect(pgn).toContain('[TimeControl "0.1"]')
    expect(pgn).toContain('[Termination "time forfeit"]')
    expect(pgn).toContain('[Result "0-1"]')
  })
})

describe('en directo', () => {
  it('el socket dice qué sitio ocupa; quien solo mira no cuenta como presente', async () => {
    const { app, duel, published } = setup()
    const { id, keys } = await duel({}, ['e4', 'e5'])
    await app.listen({ port: 0, host: '127.0.0.1' })
    const { port } = app.server.address() as AddressInfo
    const open = async (hello?: object) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/games/${id}/live`)
      const messages: GameState[] = []
      ws.onmessage = (e) => messages.push(JSON.parse(String(e.data)).state)
      await new Promise((r) => (ws.onopen = r))
      if (hello) ws.send(JSON.stringify(hello))
      await until(() => messages.length > 0)
      return { ws, messages }
    }
    const absent = async () => (await app.inject(`/games/${id}`)).json().duel.absent ?? {}
    const viewer = await open()
    await open({ kind: 'seat', seat: 'falsa' })
    expect(Object.keys(await absent()).sort()).toEqual(['black', 'white'])
    const white = await open({ kind: 'seat', seat: keys.white })
    await until(async () => (await absent()).white === undefined)
    expect((await absent()).black).toBeGreaterThan(0)
    white.ws.close()
    await until(async () => (await absent()).white !== undefined)
    await until(() => viewer.messages.at(-1)?.duel?.absent?.white !== undefined)
    expect(published.length).toBeGreaterThan(0)
  })
})

describe('partidas anteriores', () => {
  it('las de mover los dos colores siguen siendo libres', async () => {
    const { store, post, state } = setup()
    const { id } = await store.create()
    await applyMoveToGame(store, id, 'e4')
    expect((await post(`/games/${id}/move`, { move: 'e5' })).statusCode).toBe(200)
    expect((await state(id)).duel).toBeUndefined()
    expect((await post(`/games/${id}/draw`, { agree: true })).json().error).toBe('NOT_A_DUEL')
  })
})
