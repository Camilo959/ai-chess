import { Chess } from 'chess.js'
import { publicAIDuel } from '../duels/aiDuel.js'
import { publicDuel } from '../duels/duel.js'
import type { GameRecord, GameState, GameStatus } from '../types.js'

/** Jugada ilegal o ilegible: la razón por la que POST /move responde 400. */
export class IllegalMoveError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'IllegalMoveError'
  }
}

/** Formato UCI: casilla de origen + destino + promoción opcional (e2e4, e7e8q). */
const UCI_PATTERN = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/

/** Reconstruye la partida desde la posición inicial replaneando el historial SAN. */
export function replayGame(moves: readonly string[]): Chess {
  const game = new Chess()
  for (const san of moves) {
    game.move(san)
  }
  return game
}

/**
 * Aplica una jugada en notación SAN ("Nf3", "exd5", "O-O") o UCI ("g1f3", "e7e8q").
 * chess.js actúa como árbitro: si la jugada no es legal en la posición actual,
 * lanza IllegalMoveError sin modificar el estado.
 * Devuelve la jugada normalizada en SAN.
 */
export function applyMove(game: Chess, move: string): string {
  const raw = move.trim()

  if (raw.length === 0) {
    throw new IllegalMoveError('Move cannot be empty.')
  }

  // SAN primero (notación humana). Si no funciona, probamos UCI abajo.
  try {
    return game.move(raw).san
  } catch {
    // No era SAN legal en esta posición; puede ser UCI.
  }

  const uci = UCI_PATTERN.exec(raw)
  if (!uci) {
    throw new IllegalMoveError(
      `"${raw}" is not a valid move in this game. Provide a legal move in SAN (e.g. "Nf3", "exd5", "O-O") or UCI (e.g. "g1f3", "e7e8q").`,
    )
  }

  const [, from, to, promotion] = uci
  try {
    return game.move({ from, to, promotion }).san
  } catch {
    throw new IllegalMoveError(
      `"${raw}" is not a legal move in the current position.`,
    )
  }
}

/** Estado agregado de la partida. El orden importa: el mate también es jaque. */
export function deriveStatus(game: Chess): GameStatus {
  if (game.isCheckmate()) return 'CHECKMATE'
  if (game.isStalemate()) return 'STALEMATE'
  if (game.isDraw()) return 'DRAW'
  if (game.isCheck()) return 'CHECK'
  return 'ACTIVE'
}

/** Snapshot serializable del estado de la partida para las respuestas de la API. */
export function toState(record: GameRecord, game: Chess): GameState {
  return {
    id: record.id,
    createdAt: record.createdAt,
    fen: game.fen(),
    pgn: game.pgn(),
    turn: game.turn(),
    // Un desenlace administrativo o una pausa pisan el estado de la posición.
    status: record.outcome?.kind ?? (record.pause ? 'PAUSED' : deriveStatus(game)),
    outcome: record.outcome,
    inCheck: game.isCheck(),
    isCheckmate: game.isCheckmate(),
    isDraw: game.isDraw(),
    isStalemate: game.isStalemate(),
    legalMoves: game.moves(),
    moveHistory: [...record.moves],
    ownerId: record.ownerId,
    whiteProviderId: record.whiteProviderId,
    blackProviderId: record.blackProviderId,
    aiMode: record.aiMode,
    tournamentId: record.tournamentId,
    pause: record.pause,
    lastNote: record.moveReasonings?.at(-1),
    analysis: record.analysis,
    duel: publicDuel(record),
    aiDuel: publicAIDuel(record),
  }
}
