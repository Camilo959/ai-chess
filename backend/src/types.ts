/** Color del jugador al que le toca mover. */
export type PlayerColor = 'w' | 'b'

/** Estado agregado de la partida, derivado de la posición actual o de un
 *  desenlace administrativo (FORFEIT/ABORTED) fijado sobre el record. */
export type GameStatus =
  | 'ACTIVE'
  | 'CHECK'
  | 'CHECKMATE'
  | 'STALEMATE'
  | 'DRAW'
  | 'FORFEIT'
  | 'ABORTED'

/**
 * Desenlace administrativo (no surge de la posición de ajedrez):
 * - FORFEIT: una IA agotó sus intentos de producir una jugada legal.
 * - ABORTED: salvaguardas del loop (tope de jugadas/tiempo) o stop manual.
 */
export interface GameOutcome {
  kind: 'FORFEIT' | 'ABORTED'
  /** En FORFEIT: el bando que perdió. */
  loser?: 'white' | 'black'
  reason: string
  at: string
}

/** Vista completa del estado de una partida. La devuelven los tres endpoints. */
export interface GameState {
  id: string
  createdAt: string
  fen: string
  pgn: string
  turn: PlayerColor
  status: GameStatus
  outcome?: GameOutcome
  inCheck: boolean
  isCheckmate: boolean
  isDraw: boolean
  isStalemate: boolean
  /** Jugadas legales disponibles en la posición actual, en notación SAN. */
  legalMoves: string[]
  /** Historial completo de la partida en SAN, en orden. */
  moveHistory: string[]
  /** Providers de IA que juegan cada bando (si la partida es IA-vs-IA). */
  whiteProviderId?: string
  blackProviderId?: string
}

/**
 * Representación serializable de una partida tal como la guarda el GameStore.
 * Guardamos el historial en SAN (no el objeto del motor) para que cualquier
 * implementación del store (memoria, Redis, SQL...) pueda persistirla tal cual
 * y la partida se pueda reconstruir replaneando las jugadas.
 */
/** Razonamiento de una jugada hecha por IA (para replay/análisis futuros). */
export interface MoveReasoning {
  san: string
  by: 'white' | 'black'
  providerId: string
  reasoning?: string
  at: string
}

export interface GameRecord {
  /** UUID v4 — pensado para compartir la partida por link público. */
  id: string
  /** Fecha de creación en ISO 8601. */
  createdAt: string
  /** Historial de jugadas en SAN, en orden. */
  moves: string[]
  /** Desenlace administrativo (FORFEIT/ABORTED); undefined mientras se juega. */
  outcome?: GameOutcome
  /** Providers de IA si la partida la juegan IAs (fijado por start-ai-loop). */
  whiteProviderId?: string
  blackProviderId?: string
  /** Último estado conocido; lo fija gameService al persistir. */
  lastStatus?: GameStatus
  /** Ganador cuando la partida terminó con resultado. */
  winner?: 'white' | 'black' | 'draw'
  finishedAt?: string
  /** Razonamientos de jugadas IA, en orden. */
  moveReasonings?: MoveReasoning[]
}

/** Fila del historial: lo suficiente para listar sin reconstruir la partida. */
export interface GameSummary {
  id: string
  createdAt: string
  finishedAt?: string
  status: GameStatus
  winner?: 'white' | 'black' | 'draw'
  moveCount: number
  whiteProviderId?: string
  blackProviderId?: string
  outcome?: GameOutcome
}

export interface ListGamesOptions {
  /** Default 20, máximo 100. */
  limit?: number
  offset?: number
  providerId?: string
  status?: GameStatus
}

export interface ListGamesResult {
  games: GameSummary[]
  total: number
}

/** Estadísticas agregadas de un provider (perspectiva propia). */
export interface ProviderStats {
  providerId: string
  games: number
  wins: number
  losses: number
  draws: number
  /** Derrotas por jugadas inválidas (subset de losses). */
  forfeits: number
  avgMoves: number
}

export interface HeadToHeadStats {
  white: string
  black: string
  whiteWins: number
  blackWins: number
  draws: number
}

export interface GameStats {
  byProvider: ProviderStats[]
  headToHead: HeadToHeadStats[]
  totals: {
    games: number
    finished: number
    aborted: number
  }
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
