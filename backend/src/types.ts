/** Color del jugador al que le toca mover. */
export type PlayerColor = 'w' | 'b'

/** Estado agregado de la partida, derivado de la posición actual. */
export type GameStatus =
  | 'ACTIVE'
  | 'CHECK'
  | 'CHECKMATE'
  | 'STALEMATE'
  | 'DRAW'

/** Vista completa del estado de una partida. La devuelven los tres endpoints. */
export interface GameState {
  id: string
  createdAt: string
  fen: string
  pgn: string
  turn: PlayerColor
  status: GameStatus
  inCheck: boolean
  isCheckmate: boolean
  isDraw: boolean
  isStalemate: boolean
  /** Jugadas legales disponibles en la posición actual, en notación SAN. */
  legalMoves: string[]
  /** Historial completo de la partida en SAN, en orden. */
  moveHistory: string[]
}

/**
 * Representación serializable de una partida tal como la guarda el GameStore.
 * Guardamos el historial en SAN (no el objeto del motor) para que cualquier
 * implementación del store (memoria, Redis, SQL...) pueda persistirla tal cual
 * y la partida se pueda reconstruir replaneando las jugadas.
 */
export interface GameRecord {
  /** UUID v4 — pensado para compartir la partida por link público. */
  id: string
  /** Fecha de creación en ISO 8601. */
  createdAt: string
  /** Historial de jugadas en SAN, en orden. */
  moves: string[]
}

/** Cuerpo de POST /games/:id/move. */
export interface MoveInput {
  move: string
}

/** Formato del cuerpo de todas las respuestas de error de la API. */
export interface ApiError {
  error: string
  message: string
}
