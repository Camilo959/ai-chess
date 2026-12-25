/** Color del jugador al que le toca mover. */
export type PlayerColor = 'w' | 'b'

export type Side = 'white' | 'black'

/** Estado agregado de la partida, derivado de la posición actual o de un
 *  desenlace administrativo (GameOutcome) fijado sobre el record. */
export type GameStatus =
  | 'ACTIVE'
  | 'CHECK'
  | 'CHECKMATE'
  | 'STALEMATE'
  | 'DRAW'
  | 'FORFEIT'
  | 'ABORTED'
  | 'ADJUDICATED'
  | 'RESIGNED'
  | 'TIMEOUT'
  | 'ABANDONED'
  | 'AGREED'
  | 'PAUSED'

/**
 * Cómo juegan las IAs una partida:
 * - guided: reciben la lista de jugadas legales y eligen una.
 * - unguided: solo reciben la posición; pueden proponer jugadas ilegales.
 * Cada modo tiene su propia clasificación.
 */
export type AIMode = 'guided' | 'unguided'

export type AIErrorCode =
  | 'REQUEST_FAILED'
  | 'TIMEOUT'
  | 'RATE_LIMITED'
  | 'EMPTY_RESPONSE'
  | 'MALFORMED_RESPONSE'
  | 'ILLEGAL_MOVE'

export interface TokenUsage {
  promptTokens: number
  completionTokens: number
}

/** Respuesta de una IA que no se pudo jugar (ilegal, vacía o ilegible). */
export interface RejectedAttempt {
  code: AIErrorCode
  /** Lo que respondió el modelo, recortado. */
  answer?: string
}

/**
 * Partida IA en pausa: el modelo no tuvo la culpa, así que nadie pierde.
 * - QUOTA: cuota agotada. - PROVIDER: el proveedor no responde o rechaza la petición.
 * - RESTART: el backend se apagó con la partida en curso. - TIME: llegó al tope de tiempo.
 * - MANUAL: se pausó el torneo al que pertenece.
 * - LIMIT: su dueño ya no tiene claves propias ni partidas para hoy.
 */
export interface GamePause {
  reason: 'QUOTA' | 'PROVIDER' | 'RESTART' | 'TIME' | 'MANUAL' | 'LIMIT'
  /** Modelo que falló y con qué error, en QUOTA y PROVIDER. */
  providerId?: string
  /** Bando que no puede seguir, en QUOTA, PROVIDER y LIMIT. */
  side?: Side
  code?: AIErrorCode
  at: string
  /** Cuándo se podría reanudar, si el proveedor lo indicó. */
  retryAt?: string
}

/** Una IA no ha contestado aún porque su servicio pide esperar (cuota o caída). */
export interface AIWait {
  providerId: string
  reason: 'QUOTA' | 'PROVIDER'
  until: string
}

/**
 * Desenlace administrativo (no surge de la posición de ajedrez):
 * - FORFEIT: una IA agotó sus intentos de producir una jugada legal.
 * - ADJUDICATED: la decidió Stockfish (ventaja aplastante o tope de jugadas).
 * - RESIGNED: se rindió una persona.
 * - TIMEOUT: a una persona se le acabó el reloj. Tablas si al rival solo le quedaba el rey.
 * - ABANDONED: una persona se desconectó y no volvió a tiempo.
 * - AGREED: tablas de acuerdo entre dos personas.
 * - ABORTED: tope de jugadas sin Stockfish, stop manual, torneo cancelado, partida
 *   entre personas que se cortó antes de que movieran las dos o partida entre las IAs
 *   de dos personas que pasó demasiados días parada.
 */
export interface GameOutcome {
  kind: 'FORFEIT' | 'ABORTED' | 'ADJUDICATED' | 'RESIGNED' | 'TIMEOUT' | 'ABANDONED' | 'AGREED'
  /** En FORFEIT, RESIGNED, TIMEOUT y ABANDONED: el bando que perdió. */
  loser?: 'white' | 'black'
  /** En ADJUDICATED, el resultado y su regla. En AGREED y en un TIMEOUT sin perdedor, 'draw'. */
  winner?: 'white' | 'black' | 'draw'
  rule?: 'ADVANTAGE' | 'MOVE_LIMIT'
  reason: string
  at: string
  /** En FORFEIT: los intentos rechazados que costaron la partida. */
  rejected?: RejectedAttempt[]
}

/** Valoración de una posición por Stockfish, siempre desde el lado de las blancas. */
export interface PositionEval {
  /** Centipeones. Ausente si hay mate forzado. */
  cp?: number
  /** Jugadas hasta el mate: positivo si lo dan las blancas. 0: ya es mate. */
  mate?: number
  /** Mejor jugada en esta posición, en SAN. */
  best?: string
}

export type MoveQuality = 'inaccuracy' | 'mistake' | 'blunder'

export interface AnalyzedPosition extends PositionEval {
  /** Probabilidad (0 a 100) de que ganen las blancas. */
  chances: number
  /** Solo si la jugada que llevó a esta posición fue un error. */
  quality?: MoveQuality
}

export interface SideAnalysis {
  /** Jugadas analizadas. */
  moves: number
  /** De 0 a 100: media de la precisión de sus jugadas. */
  accuracy: number
  inaccuracies: number
  mistakes: number
  blunders: number
}

export interface GameAnalysis {
  /** evals[n] es la posición tras n jugadas. Puede ir por detrás de la partida. */
  evals: AnalyzedPosition[]
  white: SideAnalysis
  black: SideAnalysis
}

/** Sitio de una persona: la huella de la clave que guarda su navegador y, si tenía sesión, su cuenta. */
export interface DuelSeat {
  key: string
  userId?: string
}

export interface DuelClock {
  initialMs: number
  /** Lo que gana cada bando al mover. */
  incrementMs: number
  /** Milisegundos de cada bando al empezar el turno actual. */
  white: number
  black: number
  /** Cuándo empezó el turno actual (epoch). Ausente hasta que mueven los dos. */
  startedAt?: number
}

/** Partida entre dos personas, sin IA, con un dueño por color. Nunca sale tal cual por la API. */
export interface Duel {
  white?: DuelSeat
  black?: DuelSeat
  /** Huella de la invitación. Ausente una vez usada. */
  invite?: string
  clock?: DuelClock
  drawOffer?: Side
  /** En qué jugada ofreció tablas cada uno por última vez. */
  lastDrawOffer?: Partial<Record<Side, number>>
  /** Quién pidió la revancha, y la partida que salió de ella. */
  rematchBy?: Side
  rematchId?: string
}

/** Lo que se ve de una partida entre personas. Los tiempos son los que quedan al enviarse. */
export interface DuelState {
  /** Ya están las dos personas. */
  ready: boolean
  /** Color libre mientras falta el rival. */
  openSide?: Side
  clock?: { initialMs: number; incrementMs: number; white: number; black: number; running: boolean }
  /** Milisegundos que le quedan a quien se ha desconectado antes de perder. */
  absent?: Partial<Record<Side, number>>
  drawOffer?: Side
  rematchBy?: Side
  rematchId?: string
}

/** Lo que eligió una persona para que su IA juegue por ella. */
export interface AIDuelSeat {
  /** Si borró su cuenta, un id al azar que no lleva a nadie: el resultado sigue contando para el rival. */
  userId: string
  /** Su apodo cuando entró en la partida. Ausente si borró su cuenta. */
  alias?: string
  providerId: string
  /** La escribe una persona: para el modelo es un consejo, nunca una orden. Ausente si borró su cuenta. */
  strategy?: string
  /** Ya contó en el límite diario de esta persona. */
  serverQuota?: boolean
}

/** La IA de una persona contra la de otra. Nunca sale tal cual por la API. */
export interface AIDuel {
  white?: AIDuelSeat
  black?: AIDuelSeat
  /** Huella de la invitación. Ausente una vez usada. */
  invite?: string
  /** Cuándo entró el rival. */
  startedAt?: string
}

/** Lo que se ve de cada lado. La estrategia, solo al terminar. */
export type AIDuelPlayer = Pick<AIDuelSeat, 'alias' | 'providerId' | 'strategy'>

/** Lo que se ve de una partida entre las IAs de dos personas. */
export interface AIDuelState {
  /** Ya están las dos personas. */
  ready: boolean
  /** Color libre mientras falta el rival. */
  openSide?: Side
  white?: AIDuelPlayer
  black?: AIDuelPlayer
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
  /** Id de quien creó la partida: solo esa persona puede jugarla, pausarla o detenerla. */
  ownerId?: string
  /** Providers de IA que juegan cada bando. Con uno solo, el otro lo lleva una persona. */
  whiteProviderId?: string
  blackProviderId?: string
  aiMode?: AIMode
  tournamentId?: string
  /** Presente solo mientras la partida IA está en pausa. */
  pause?: GamePause
  /** Nota de la última jugada hecha por una IA. */
  lastNote?: MoveReasoning
  analysis?: GameAnalysis
  /** Presente solo en las partidas entre dos personas. */
  duel?: DuelState
  /** Presente solo en las partidas entre las IAs de dos personas. */
  aiDuel?: AIDuelState
  /** Los dos siguientes los añaden las rutas y el orquestador: el árbitro no los conoce. */
  aiLoopRunning?: boolean
  aiWait?: AIWait
}

/**
 * Representación serializable de una partida tal como la guarda el GameStore.
 * Guardamos el historial en SAN (no el objeto del motor) para que cualquier
 * implementación del store (memoria, Redis, SQL...) pueda persistirla tal cual
 * y la partida se pueda reconstruir replaneando las jugadas.
 */
/** Lo que aporta la IA sobre su jugada: razonamiento y telemetría. */
export interface AIMoveNote {
  providerId: string
  reasoning?: string
  /** Tiempo del intento aceptado (sin esperas de cuota ni intentos rechazados). */
  latencyMs?: number
  /** Tokens del intento aceptado más los de los rechazados. */
  usage?: TokenUsage
  /** Intentos rechazados antes de esta jugada. */
  rejected?: RejectedAttempt[]
}

/** Nota de una jugada hecha por IA, ligada a su posición en la partida. */
export interface MoveReasoning extends AIMoveNote {
  /** Número de jugada individual, desde 1 (moves[ply - 1]). */
  ply?: number
  san: string
  by: 'white' | 'black'
  at: string
}

export interface GameRecord {
  /** UUID v4 — pensado para compartir la partida por link público. */
  id: string
  /** Fecha de creación en ISO 8601. */
  createdAt: string
  /** Historial de jugadas en SAN, en orden. */
  moves: string[]
  /** Desenlace administrativo; undefined mientras se juega. */
  outcome?: GameOutcome
  /** Quien la empezó. Ausente en las de torneo, las que no tienen IA y las anteriores al login. */
  ownerId?: string
  /** Ya contó en el límite diario de su dueño. */
  serverQuota?: boolean
  /** Providers de IA de cada bando. Con uno solo, el otro lo lleva una persona. */
  whiteProviderId?: string
  blackProviderId?: string
  aiMode?: AIMode
  /** Torneo al que pertenece: es él quien la empieza, la pausa y la reanuda. */
  tournamentId?: string
  duel?: Duel
  /** Con él, la partida no tiene `ownerId`: cada bando es de una persona. */
  aiDuel?: AIDuel
  /** Partida IA en pausa, a la espera de reanudarse. */
  pause?: GamePause
  /** Último estado conocido; lo fija gameService al persistir. */
  lastStatus?: GameStatus
  /** Ganador cuando la partida terminó con resultado. */
  winner?: 'white' | 'black' | 'draw'
  finishedAt?: string
  /** Razonamientos de jugadas IA, en orden. */
  moveReasonings?: MoveReasoning[]
  /** Solo lectura: save() la ignora; se escribe con saveAnalysis(). */
  analysis?: GameAnalysis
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
  aiMode?: AIMode
  pause?: GamePause
  outcome?: GameOutcome
  /** Apodos de quienes la juegan con su IA. Falta el de quien borró su cuenta. */
  players?: Partial<Record<Side, string>>
}

export interface ListGamesOptions {
  /** Default 20, máximo 100. */
  limit?: number
  offset?: number
  providerId?: string
  status?: GameStatus
  tournamentId?: string
  /** Solo partidas entre dos personas. */
  duels?: boolean
  /** Solo partidas entre las IAs de dos personas. */
  aiDuels?: boolean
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
  /** Jugadas de IA con telemetría (base de los tres datos siguientes). */
  aiMoves: number
  avgLatencyMs: number
  avgTokens: number
  /** Respuestas rechazadas por ser jugadas ilegales, incluidas las que costaron la partida. */
  illegalAttempts: number
  /** Jugadas analizadas por Stockfish (base de los tres datos siguientes). */
  analyzedMoves: number
  /** De 0 a 100. */
  accuracy: number
  mistakes: number
  blunders: number
}

export interface HeadToHeadStats {
  white: string
  black: string
  whiteWins: number
  blackWins: number
  draws: number
}

/** Resultados de un modelo contra personas, desde el lado del modelo. */
export interface VersusHumans {
  providerId: string
  games: number
  wins: number
  losses: number
  draws: number
}

export interface StatsOptions {
  /** Solo partidas IA de este modo; sin él, todas las partidas. */
  mode?: AIMode
}

/** Todo sobre partidas entre IAs, salvo versusHumans. Sin las que llevan la estrategia de una persona. */
export interface GameStats {
  byProvider: ProviderStats[]
  headToHead: HeadToHeadStats[]
  versusHumans: VersusHumans[]
  totals: {
    games: number
    finished: number
    aborted: number
  }
}

/** ELO de un modelo dentro de un modo. Solo compara a estos modelos entre sí. */
export interface Rating {
  providerId: string
  elo: number
  /** El ELO real está en elo ± margin con un 95 % de confianza. */
  margin: number
  games: number
}

/** Una persona en la clasificación de partidas entre las IAs de dos personas. */
export interface PlayerRating {
  alias: string
  elo: number
  margin: number
  games: number
  wins: number
  draws: number
  losses: number
}

export type TournamentStatus = 'RUNNING' | 'PAUSED' | 'FINISHED' | 'CANCELLED'

export interface TournamentPairing {
  round: number
  white: string
  black: string
  /** Ausente hasta que empieza. */
  gameId?: string
}

/** Liga de todos contra todos. Los resultados están en sus partidas. */
export interface Tournament {
  id: string
  createdAt: string
  finishedAt?: string
  status: TournamentStatus
  mode: AIMode
  /** 1: cada pareja juega una vez. 2: ida y vuelta, una con cada color. */
  rounds: 1 | 2
  providerIds: string[]
  pairings: TournamentPairing[]
}

export interface TournamentStanding {
  providerId: string
  played: number
  wins: number
  draws: number
  losses: number
  points: number
}

/** Lo que devuelve la API: el torneo con el estado de sus partidas y la tabla. */
export interface TournamentView extends Tournament {
  pairings: (TournamentPairing & Partial<Pick<GameSummary, 'status' | 'winner' | 'moveCount' | 'pause'>>)[]
  standings: TournamentStanding[]
  currentGameId?: string
  /** Ningún modelo disponible: cuándo se volverá a intentar. */
  waitingUntil?: string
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
