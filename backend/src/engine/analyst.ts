import { Chess } from 'chess.js'
import type { GameStore } from '../services/gameStore.js'
import type { GameAnalysis, PositionEval } from '../types.js'
import { analyse } from './analysis.js'
import type { Engine } from './stockfish.js'

/** Cada cuántas posiciones se guarda y se anuncia un análisis largo. */
const SAVE_EVERY = 8

/**
 * Mantiene al día las valoraciones de cada partida. Solo calcula las posiciones
 * que faltan, así que sirve igual tras cada jugada que para una partida entera.
 */
export function createAnalyst(deps: { store: GameStore; engine: Engine; log?: { warn: (msg: string) => void } }) {
  const { store, engine, log = console } = deps
  const running = new Map<string, Promise<GameAnalysis | undefined>>()

  async function evaluate(game: Chess): Promise<PositionEval> {
    // El motor no conoce el historial: las tablas por repetición las ve el árbitro.
    if (game.isCheckmate()) return { mate: 0 }
    if (game.isGameOver()) return { cp: 0 }
    const { cp, mate, best } = await engine.evaluate(game.fen())
    const sign = game.turn() === 'w' ? 1 : -1
    return {
      ...(mate !== undefined ? { mate: sign * mate } : { cp: sign * (cp ?? 0) || 0 }), // || 0 evita -0
      best: best ? toSan(game, best) : undefined,
    }
  }

  async function run(gameId: string, onProgress?: () => void): Promise<GameAnalysis | undefined> {
    const record = await store.get(gameId)
    if (!record) return undefined
    if (record.analysis?.evals.length === record.moves.length + 1) return record.analysis

    const evals: PositionEval[] = [...(record.analysis?.evals ?? [])]
    const game = new Chess()
    for (const san of record.moves.slice(0, evals.length)) game.move(san)
    for (let unsaved = 1; evals.length <= record.moves.length; unsaved++) {
      evals.push(await evaluate(game))
      const next = record.moves[evals.length - 1]
      if (next) game.move(next)
      if (unsaved % SAVE_EVERY === 0 && next) {
        await store.saveAnalysis(gameId, analyse(evals))
        onProgress?.()
      }
    }
    const analysis = analyse(evals)
    await store.saveAnalysis(gameId, analysis)
    return analysis
  }

  return {
    isRunning: (gameId: string) => running.has(gameId),
    /** Nunca lanza: sin análisis la partida sigue. undefined si no se pudo. */
    update(gameId: string, onProgress?: () => void): Promise<GameAnalysis | undefined> {
      const existing = running.get(gameId)
      if (existing) return existing
      const work = run(gameId, onProgress)
        .catch((err) => {
          log.warn(`[analysis] game=${gameId} failed: ${err instanceof Error ? err.message : String(err)}`)
          return undefined
        })
        .finally(() => running.delete(gameId))
      running.set(gameId, work)
      return work
    },
  }
}

export type Analyst = ReturnType<typeof createAnalyst>

function toSan(game: Chess, uci: string): string | undefined {
  try {
    const move = game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
    game.undo()
    return move.san
  } catch {
    return undefined
  }
}
