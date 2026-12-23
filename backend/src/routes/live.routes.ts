import type { FastifyPluginAsync } from 'fastify'
import { toState } from '../chess/gameState.js'
import type { Orchestrator } from '../ai/orchestrator.js'
import type { GameHub } from '../realtime/gameHub.js'
import { toLiveMessage } from '../realtime/gameHub.js'
import { getGameView } from '../services/gameService.js'
import type { GameStore } from '../services/gameStore.js'

/** Código de cierre WS (rango privado 4000-4999) para partida inexistente. */
export const WS_GAME_NOT_FOUND = 4404

/**
 * GET /games/:id/live — WebSocket de solo lectura para espectadores.
 * Al conectar envía el snapshot actual (sin carrera con un GET aparte) y
 * después cada jugada que el árbitro aplique. Los mensajes del cliente se
 * ignoran: toda jugada entra por REST.
 */
export function buildLiveRoutes(store: GameStore, hub: GameHub, orchestrator: Orchestrator): FastifyPluginAsync {
  return async (app) => {
    app.get<{ Params: { id: string } }>('/games/:id/live', { websocket: true }, async (socket, request) => {
      const { id } = request.params
      // Suscribir ANTES de leer: una jugada aplicada entre ambos pasos llega
      // por el hub y el cliente la descarta o aplica según su versión.
      hub.subscribe(id, socket)
      const view = await getGameView(store, id)
      if (!view) {
        socket.close(WS_GAME_NOT_FOUND, 'game not found')
        return
      }
      const state = { ...toState(view.record, view.game), aiLoopRunning: orchestrator.isRunning(id), aiWait: orchestrator.waitOf(id) }
      socket.send(toLiveMessage(state))
    })
  }
}
