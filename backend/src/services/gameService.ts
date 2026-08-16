import type { Chess } from 'chess.js'
import {
  IllegalMoveError,
  applyMove,
  deriveStatus,
  replayGame,
  toState,
} from '../chess/gameState.js'
import type { GameOutcome, GameRecord, GameState, GameStatus } from '../types.js'
import type { GameStore } from './gameStore.js'

/** La partida ya terminó; no se pueden aplicar más jugadas. */
export class GameOverError extends Error {
  readonly status: GameStatus

  constructor(status: GameStatus) {
    super(`Game is already over (${status}).`)
    this.name = 'GameOverError'
    this.status = status
  }
}

export interface GameView {
  record: GameRecord
  game: Chess
}

/** Carga una partida reconstruyéndola desde el historial. undefined si no existe. */
export function getGameView(store: GameStore, id: string): GameView | undefined {
  const record = store.get(id)
  if (!record) return undefined
  return { record, game: replayGame(record.moves) }
}

/**
 * Aplica una jugada (SAN o UCI) validada por el árbitro y persiste el historial.
 * Servicio interno compartido por POST /move y POST /ai-move (y por el futuro
 * loop de la Etapa 4) — nunca HTTP interno.
 *
 * Lanza: GameOverError, IllegalMoveError. Devuelve undefined si el id no existe.
 */
export function applyMoveToGame(store: GameStore, id: string, move: string): GameState | undefined {
  const view = getGameView(store, id)
  if (!view) return undefined

  if (view.record.outcome) {
    throw new GameOverError(view.record.outcome.kind)
  }

  if (view.game.isGameOver()) {
    throw new GameOverError(deriveStatus(view.game))
  }

  const san = applyMove(view.game, move) // IllegalMoveError si no es legal
  view.record.moves.push(san)
  store.save(view.record)
  return toState(view.record, view.game)
}

/** Fija un desenlace administrativo (FORFEIT/ABORTED) y devuelve el snapshot final. */
export function setGameOutcome(
  store: GameStore,
  id: string,
  outcome: GameOutcome,
): GameState | undefined {
  const record = store.get(id)
  if (!record) return undefined
  record.outcome = outcome
  store.save(record)
  return toState(record, replayGame(record.moves))
}
