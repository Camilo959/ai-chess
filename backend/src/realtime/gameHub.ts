import type { GameState } from '../types.js'

/**
 * Difusión de snapshots de una partida a sus espectadores. El orquestador y
 * las rutas solo conocen esta interfaz (swappable en tests).
 */
export interface GamePublisher {
  publish(gameId: string, state: GameState): Promise<void>
}

/** No-op: útil en tests que no miran la difusión. */
export class NullPublisher implements GamePublisher {
  async publish(): Promise<void> {}
}

/** Mensaje que viaja por el WebSocket: el snapshot del árbitro sin legalMoves. */
export interface LiveMessage {
  kind: 'game-state'
  state: Omit<GameState, 'legalMoves'>
}

/** Lo mínimo de un socket `ws` que usa el hub (permite sockets falsos en tests). */
export interface LiveSocket {
  readonly readyState: number
  send(data: string): void
  ping(): void
  terminate(): void
  on(event: 'close', listener: () => void): unknown
  on(event: 'pong', listener: () => void): unknown
}

const OPEN = 1

export function toLiveMessage(state: GameState): string {
  const { legalMoves: _omit, ...slim } = state
  const message: LiveMessage = { kind: 'game-state', state: slim }
  return JSON.stringify(message)
}

/**
 * Hub en memoria: salas por partida (`gameId → sockets`). Reemplaza a Portal
 * (Etapa 6): el backend es la ÚNICA fuente de difusiones, el navegador solo
 * escucha. Vive en el proceso → una sola instancia del backend; para varias
 * haría falta un bus compartido (p. ej. Postgres LISTEN/NOTIFY).
 */
export class GameHub implements GamePublisher {
  private readonly rooms = new Map<string, Set<LiveSocket>>()
  private readonly alive = new WeakMap<LiveSocket, boolean>()
  private heartbeat?: ReturnType<typeof setInterval>

  /** Suscribe un socket a una partida; se limpia solo al cerrarse. */
  subscribe(gameId: string, socket: LiveSocket): void {
    let room = this.rooms.get(gameId)
    if (!room) {
      room = new Set()
      this.rooms.set(gameId, room)
    }
    room.add(socket)
    this.alive.set(socket, true)
    socket.on('pong', () => this.alive.set(socket, true))
    socket.on('close', () => this.unsubscribe(gameId, socket))
  }

  private unsubscribe(gameId: string, socket: LiveSocket): void {
    const room = this.rooms.get(gameId)
    if (!room) return
    room.delete(socket)
    if (room.size === 0) this.rooms.delete(gameId)
  }

  /** Espectadores conectados a una partida. */
  count(gameId: string): number {
    return this.rooms.get(gameId)?.size ?? 0
  }

  /** Best-effort: un socket roto nunca afecta a los demás ni a la partida. */
  async publish(gameId: string, state: GameState): Promise<void> {
    const room = this.rooms.get(gameId)
    if (!room || room.size === 0) return
    const data = toLiveMessage(state)
    for (const socket of room) {
      if (socket.readyState !== OPEN) continue
      try {
        socket.send(data)
      } catch {
        // socket muerto: el heartbeat o su 'close' lo limpiará
      }
    }
  }

  /** Ping periódico: termina los sockets que no respondieron al anterior. */
  startHeartbeat(intervalMs = 30_000): void {
    if (this.heartbeat) return
    this.heartbeat = setInterval(() => this.sweep(), intervalMs)
    this.heartbeat.unref?.()
  }

  stopHeartbeat(): void {
    if (this.heartbeat) clearInterval(this.heartbeat)
    this.heartbeat = undefined
  }

  /** Un ciclo del heartbeat (expuesto para tests). */
  sweep(): void {
    for (const [gameId, room] of this.rooms) {
      for (const socket of room) {
        if (!this.alive.get(socket)) {
          socket.terminate()
          this.unsubscribe(gameId, socket)
          continue
        }
        this.alive.set(socket, false)
        try {
          socket.ping()
        } catch {
          // se terminará en el próximo ciclo
        }
      }
    }
  }
}
