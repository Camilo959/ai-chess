import type { FastifyPluginAsync } from 'fastify'
import { toState } from '../chess/gameState.js'
import type { Orchestrator } from '../ai/orchestrator.js'
import type { SeatClaim } from '../duels/duel.js'
import type { Duels } from '../duels/duels.js'
import type { GameHub } from '../realtime/gameHub.js'
import { toLiveMessage } from '../realtime/gameHub.js'
import { getGameView } from '../services/gameService.js'
import type { GameStore } from '../services/gameStore.js'

/** Código de cierre WS (rango privado 4000-4999) para partida inexistente. */
export const WS_GAME_NOT_FOUND = 4404

/** Id de la persona a la que pertenece un token de sesión. Lanza si no vale. */
export type Identify = (token: string) => Promise<string | undefined>

/** `{ kind: 'seat', seat }` o `{ kind: 'seat', session }`: quien juega contra otra persona dice que está. */
async function readClaim(data: string, identify: Identify): Promise<SeatClaim | undefined> {
  try {
    const message = JSON.parse(data)
    if (message?.kind !== 'seat') return undefined
    if (typeof message.seat === 'string') return { key: message.seat }
    if (typeof message.session === 'string') return { userId: await identify(message.session) }
  } catch {
    // mensaje ilegible o sesión caducada: sigue como espectador
  }
  return undefined
}

/**
 * GET /games/:id/live — WebSocket de solo lectura para espectadores.
 * Al conectar envía el snapshot actual (sin carrera con un GET aparte) y
 * después cada jugada que el árbitro aplique. Del cliente solo se atiende el
 * mensaje que dice qué sitio ocupa: toda jugada entra por REST.
 */
export function buildLiveRoutes(store: GameStore, hub: GameHub, orchestrator: Orchestrator, duels: Duels, identify: Identify): FastifyPluginAsync {
  return async (app) => {
    app.get<{ Params: { id: string } }>('/games/:id/live', { websocket: true }, async (socket, request) => {
      const { id } = request.params
      let seated = false
      socket.on('message', (data) => {
        if (seated) return
        void readClaim(String(data), identify)
          .then(async (claim) => {
            if (claim && !seated) seated = await duels.connect(id, claim, socket)
          })
          .catch((err) => app.log.warn(`[live] seat failed game=${id}: ${err}`))
      })
      // Suscribir ANTES de leer: una jugada aplicada entre ambos pasos llega
      // por el hub y el cliente la descarta o aplica según su versión.
      hub.subscribe(id, socket)
      // En cola con los demás cambios: tablas o ausencias no cambian la versión,
      // y un estado viejo que llegara tarde las borraría.
      await duels.locked(id, async () => {
        const view = await getGameView(store, id)
        if (!view) {
          socket.close(WS_GAME_NOT_FOUND, 'game not found')
          return
        }
        const state = { ...toState(view.record, view.game), aiLoopRunning: orchestrator.isRunning(id), aiWait: orchestrator.waitOf(id) }
        socket.send(toLiveMessage(duels.withPresence(state)))
      })
    })
  }
}
