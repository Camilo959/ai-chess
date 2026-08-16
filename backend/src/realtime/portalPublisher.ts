import { Portal } from '@portalsdk/core'
import type { GameState } from '../types.js'

/**
 * Publicación de snapshots al canal `game:{id}` de Portal, con el MISMO sobre
 * que publica el frontend ({ kind: "game-state", state }) para que los
 * receptores actuales funcionen sin cambios. El orquestador nunca llama a
 * Portal directamente: solo conoce esta interfaz (swappable en tests).
 */
export interface GamePublisher {
  publish(gameId: string, state: GameState): Promise<void>
}

/** Sin PORTAL_API_KEY: no-op — el juego avanza igual por REST/polling. */
export class NullPublisher implements GamePublisher {
  async publish(): Promise<void> {}
}

/**
 * Portal desde Node — viabilidad verificada empíricamente (Etapa 4, Paso 0):
 * el paquete es un cliente WebSocket de JS puro (partysocket) sin APIs de
 * navegador, y un cliente Node publica/recibe contra el servidor de Portal.
 */
export class PortalGamePublisher implements GamePublisher {
  private readonly apiKey: string
  private client?: Portal
  private readonly acquired = new Set<string>()

  constructor(apiKey: string) {
    this.apiKey = apiKey
  }

  async publish(gameId: string, state: GameState): Promise<void> {
    this.client ??= new Portal({ apiKey: this.apiKey })
    const channel = this.client.channel(`game:${gameId}`)
    if (!this.acquired.has(gameId)) {
      channel.acquire()
      this.acquired.add(gameId)
    }
    // Mismo recorte que el frontend: legalMoves no viaja (límite 2KB por mensaje).
    const { legalMoves: _omit, ...slim } = state
    await channel.send({ content: { kind: 'game-state', state: slim } })
  }
}

/** Editor por defecto según el entorno: Portal con PORTAL_API_KEY, null si falta. */
export function createDefaultPublisher(): GamePublisher {
  const apiKey = process.env.PORTAL_API_KEY?.trim()
  return apiKey ? new PortalGamePublisher(apiKey) : new NullPublisher()
}
