import { randomUUID } from 'node:crypto'
import type { Orchestrator } from '../ai/orchestrator.js'
import type { AIDuels } from '../duels/aiDuels.js'
import type { Duels } from '../duels/duels.js'
import { ApiFailure } from '../failure.js'
import type { GameStore } from '../services/gameStore.js'
import type { User } from './accounts.js'

/**
 * Lo que pasa con las partidas de quien borra su cuenta. Las que tiene en curso se cierran:
 * contra otra persona es una derrota, para que irse no libre de ella; las demás quedan sin
 * resultado. Todas se conservan, pero sin nada que lleve hasta esa persona.
 */
export function createLeaveGames(deps: { store: GameStore; orchestrator: Orchestrator; duels: Duels; aiDuels: AIDuels }) {
  const { store, orchestrator, duels, aiDuels } = deps

  async function leave(gameId: string, userId: string): Promise<void> {
    const record = await store.get(gameId)
    if (record?.duel) return duels.resign(gameId, { userId })
    if (record?.aiDuel) return aiDuels.resign(gameId, userId)
    return orchestrator.abort(gameId, 'stopped manually')
  }

  return async ({ id }: User): Promise<void> => {
    for (const gameId of await store.openGamesOf(id)) {
      await leave(gameId, id).catch((err) => {
        // Terminó sola justo antes.
        if (!(err instanceof ApiFailure && err.code === 'GAME_ALREADY_OVER')) throw err
      })
    }
    await store.forgetUser(id, randomUUID())
  }
}
