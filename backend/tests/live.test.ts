import type { FastifyInstance } from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.js'
import { GameHub, type LiveSocket } from '../src/realtime/gameHub.js'
import { WS_GAME_NOT_FOUND } from '../src/routes/live.routes.js'
import { InMemoryGameStore } from '../src/services/gameStore.js'
import type { GameState } from '../src/types.js'

// ---------------------------------------------------------------------------
// Socket falso para probar el hub sin red
// ---------------------------------------------------------------------------

class FakeSocket implements LiveSocket {
  readyState = 1
  sent: string[] = []
  pings = 0
  terminated = false
  private listeners: Record<string, Array<() => void>> = {}

  constructor(private readonly failOnSend = false) {}

  send(data: string): void {
    if (this.failOnSend) throw new Error('broken pipe')
    this.sent.push(data)
  }
  ping(): void {
    this.pings++
  }
  terminate(): void {
    this.terminated = true
  }
  on(event: 'close' | 'pong', listener: () => void): this {
    ;(this.listeners[event] ??= []).push(listener)
    return this
  }
  emit(event: 'close' | 'pong'): void {
    this.listeners[event]?.forEach((l) => l())
  }
}

function fakeState(id: string, moves: string[] = []): GameState {
  return {
    id,
    createdAt: new Date().toISOString(),
    fen: 'x',
    pgn: '',
    turn: 'w',
    status: 'ACTIVE',
    inCheck: false,
    isCheckmate: false,
    isDraw: false,
    isStalemate: false,
    legalMoves: ['e4', 'd4'],
    moveHistory: moves,
  }
}

describe('GameHub', () => {
  it('publica a todos los sockets de la sala, sin legalMoves', async () => {
    const hub = new GameHub()
    const a = new FakeSocket()
    const b = new FakeSocket()
    const other = new FakeSocket()
    hub.subscribe('g1', a)
    hub.subscribe('g1', b)
    hub.subscribe('g2', other)

    await hub.publish('g1', fakeState('g1', ['e4']))

    expect(a.sent).toHaveLength(1)
    expect(b.sent).toHaveLength(1)
    expect(other.sent).toHaveLength(0)
    const msg = JSON.parse(a.sent[0])
    expect(msg.kind).toBe('game-state')
    expect(msg.state.moveHistory).toEqual(['e4'])
    expect(msg.state.legalMoves).toBeUndefined()
  })

  it('limpia la sala cuando el socket se cierra', async () => {
    const hub = new GameHub()
    const a = new FakeSocket()
    hub.subscribe('g1', a)
    expect(hub.count('g1')).toBe(1)
    a.emit('close')
    expect(hub.count('g1')).toBe(0)
    await hub.publish('g1', fakeState('g1'))
    expect(a.sent).toHaveLength(0)
  })

  it('un socket roto o no abierto no afecta a los demás', async () => {
    const hub = new GameHub()
    const broken = new FakeSocket(true)
    const closing = new FakeSocket()
    closing.readyState = 2
    const ok = new FakeSocket()
    hub.subscribe('g1', broken)
    hub.subscribe('g1', closing)
    hub.subscribe('g1', ok)

    await expect(hub.publish('g1', fakeState('g1'))).resolves.toBeUndefined()
    expect(ok.sent).toHaveLength(1)
    expect(closing.sent).toHaveLength(0)
  })

  it('heartbeat: termina el socket que no respondió al ping anterior', () => {
    const hub = new GameHub()
    const alive = new FakeSocket()
    const dead = new FakeSocket()
    hub.subscribe('g1', alive)
    hub.subscribe('g1', dead)

    hub.sweep() // ambos reciben ping
    alive.emit('pong')
    hub.sweep() // dead no respondió

    expect(dead.terminated).toBe(true)
    expect(alive.terminated).toBe(false)
    expect(hub.count('g1')).toBe(1)
  })
})

// ---------------------------------------------------------------------------
// Ruta WebSocket real (app.injectWS)
// ---------------------------------------------------------------------------

describe('GET /games/:id/live', () => {
  let app: FastifyInstance

  afterEach(async () => {
    await app?.close()
  })

  type Msg = { kind: string; state: GameState & { aiLoopRunning?: boolean } }

  /** Conecta y encola mensajes desde onInit (el snapshot inicial llega antes de 'open'). */
  async function connect(path: string) {
    const queue: Msg[] = []
    const waiters: Array<(m: Msg) => void> = []
    const ws = await app.injectWS(path, {}, {
      onInit: (socket) =>
        socket.on('message', (data) => {
          const msg = JSON.parse(data.toString()) as Msg
          const w = waiters.shift()
          if (w) w(msg)
          else queue.push(msg)
        }),
    })
    const next = () => new Promise<Msg>((resolve) => {
      const m = queue.shift()
      if (m) resolve(m)
      else waiters.push(resolve)
    })
    return { ws, next }
  }

  it('envía el snapshot actual al conectar y luego cada jugada manual', async () => {
    const store = new InMemoryGameStore()
    const hub = new GameHub()
    app = buildApp({ store, hub })
    await app.ready()
    const id = (await store.create()).id

    const { ws, next } = await connect(`/games/${id}/live`)
    const initial = await next()
    expect(initial.kind).toBe('game-state')
    expect(initial.state.id).toBe(id)
    expect(initial.state.moveHistory).toEqual([])
    expect(initial.state.aiLoopRunning).toBe(false)

    const res = await app.inject({ method: 'POST', url: `/games/${id}/move`, payload: { move: 'e4' } })
    expect(res.statusCode).toBe(200)
    const update = await next()
    expect(update.state.moveHistory).toEqual(['e4'])

    ws.terminate()
  })

  it('cierra con 4404 si la partida no existe', async () => {
    app = buildApp({ store: new InMemoryGameStore() })
    await app.ready()

    const ws = await app.injectWS('/games/no-existe/live')
    const code = await new Promise<number>((resolve) => ws.once('close', (c) => resolve(c)))
    expect(code).toBe(WS_GAME_NOT_FOUND)
  })
})
