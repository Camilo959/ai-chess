import type { Chess } from 'chess.js'
import {
  IllegalMoveError,
  applyMove,
  deriveStatus,
  replayGame,
  toState,
} from '../chess/gameState.js'
import type { AIMoveNote, GameOutcome, GamePause, GameRecord, GameState, GameStatus } from '../types.js'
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
export async function getGameView(store: GameStore, id: string): Promise<GameView | undefined> {
  const record = await store.get(id)
  if (!record) return undefined
  return { record, game: replayGame(record.moves) }
}

/** Fija en el record los metadatos de desenlace (winner/status/finishedAt). */
function markTerminal(record: GameRecord, status: GameStatus, winner?: 'white' | 'black' | 'draw') {
  record.lastStatus = status
  if (winner) {
    record.winner = winner
    record.finishedAt = new Date().toISOString()
  }
}

/**
 * Aplica una jugada (SAN o UCI) validada por el árbitro y persiste el historial.
 * Servicio interno compartido por POST /move, POST /ai-move y el loop de la
 * Etapa 4 — nunca HTTP interno.
 *
 * `note` (jugadas de IA) se guarda en la misma escritura que la jugada: el
 * record de un store real es una copia, y lo que se añada fuera se pierde.
 *
 * Lanza: GameOverError, IllegalMoveError. Devuelve undefined si el id no existe.
 */
export async function applyMoveToGame(
  store: GameStore,
  id: string,
  move: string,
  note?: AIMoveNote,
): Promise<GameState | undefined> {
  const view = await getGameView(store, id)
  if (!view) return undefined

  if (view.record.outcome) {
    throw new GameOverError(view.record.outcome.kind)
  }

  if (view.game.isGameOver()) {
    throw new GameOverError(deriveStatus(view.game))
  }

  const by = view.game.turn() === 'w' ? 'white' : 'black'
  const san = applyMove(view.game, move) // IllegalMoveError si no es legal
  view.record.moves.push(san)
  if (note) {
    const notes = (view.record.moveReasonings ??= [])
    notes.push({ ...note, ply: view.record.moves.length, san, by, at: new Date().toISOString() })
  }

  const state = toState(view.record, view.game)
  if (state.isCheckmate) {
    // Tras el mate, `turn` es el bando mateado: el ganador es el otro.
    markTerminal(view.record, 'CHECKMATE', state.turn === 'b' ? 'white' : 'black')
  } else if (state.isDraw || state.isStalemate) {
    markTerminal(view.record, state.status, 'draw')
  } else {
    view.record.lastStatus = state.status
  }

  await store.save(view.record)
  return toState(view.record, view.game)
}

/** Fija un desenlace administrativo y devuelve el snapshot final. */
export async function setGameOutcome(
  store: GameStore,
  id: string,
  outcome: GameOutcome,
): Promise<GameState | undefined> {
  const record = await store.get(id)
  if (!record) return undefined
  record.outcome = outcome
  record.pause = undefined
  record.lastStatus = outcome.kind
  if (outcome.kind === 'FORFEIT') {
    record.winner = outcome.loser === 'white' ? 'black' : 'white'
  } else if (outcome.kind === 'ADJUDICATED') {
    record.winner = outcome.winner
  }
  record.finishedAt = outcome.at
  await store.save(record)
  return toState(record, replayGame(record.moves))
}

/** Pone la partida en pausa (sin desenlace: se puede reanudar). */
export async function setGamePause(store: GameStore, id: string, pause: GamePause): Promise<GameState | undefined> {
  const record = await store.get(id)
  if (!record) return undefined
  record.pause = pause
  record.lastStatus = 'PAUSED'
  await store.save(record)
  return toState(record, replayGame(record.moves))
}

/** Quita la pausa y devuelve la partida a su estado sobre el tablero. */
export async function clearGamePause(store: GameStore, id: string): Promise<GameState | undefined> {
  const view = await getGameView(store, id)
  if (!view) return undefined
  view.record.pause = undefined
  view.record.lastStatus = deriveStatus(view.game)
  await store.save(view.record)
  return toState(view.record, view.game)
}
