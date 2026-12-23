/**
 * Cliente HTTP del backend árbitro.
 *
 * La URL base viene de NEXT_PUBLIC_API_URL (configúrala al desplegar);
 * por defecto apunta al backend local.
 */
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";

export type GameStatus =
  | "ACTIVE"
  | "CHECK"
  | "CHECKMATE"
  | "STALEMATE"
  | "DRAW"
  | "FORFEIT"
  | "ABORTED"
  | "ADJUDICATED"
  | "RESIGNED"
  | "PAUSED";

/** guided: las IAs reciben la lista de jugadas legales. unguided: no. */
export type AIMode = "guided" | "unguided";

/** Partida IA en pausa (cuota, proveedor o reinicio del servidor): nadie pierde. */
export interface GamePause {
  reason: "QUOTA" | "PROVIDER" | "RESTART";
  providerId?: string;
  at: string;
  retryAt?: string;
}

/** La IA aún no ha contestado porque su servicio pide esperar. */
export interface AIWait {
  providerId: string;
  reason: "QUOTA" | "PROVIDER";
  until: string;
}

/** Respuesta de una IA que no se pudo jugar. */
export interface RejectedAttempt {
  code: string;
  answer?: string;
}

/** Lo que dejó la IA junto a su jugada. */
export interface MoveNote {
  ply?: number;
  san: string;
  by: "white" | "black";
  providerId: string;
  reasoning?: string;
  latencyMs?: number;
  rejected?: RejectedAttempt[];
}

/** Desenlace que no se decide sobre el tablero. */
export interface GameOutcome {
  kind: "FORFEIT" | "ABORTED" | "ADJUDICATED" | "RESIGNED";
  loser?: "white" | "black";
  /** En ADJUDICATED: lo que decidió Stockfish y por qué regla. */
  winner?: "white" | "black" | "draw";
  rule?: "ADVANTAGE" | "MOVE_LIMIT";
  reason: string;
  at: string;
  /** En FORFEIT: los intentos rechazados que costaron la partida. */
  rejected?: RejectedAttempt[];
}

export type MoveQuality = "inaccuracy" | "mistake" | "blunder";

/** Valoración de Stockfish, siempre desde el lado de las blancas. */
export interface PositionEval {
  /** Centipeones. Ausente si hay mate forzado. */
  cp?: number;
  /** Jugadas hasta el mate: positivo si lo dan las blancas. 0: ya es mate. */
  mate?: number;
  best?: string;
  /** Probabilidad (0 a 100) de que ganen las blancas. */
  chances: number;
  /** Solo si la jugada que llevó a esta posición fue un error. */
  quality?: MoveQuality;
}

export interface SideAnalysis {
  moves: number;
  accuracy: number;
  inaccuracies: number;
  mistakes: number;
  blunders: number;
}

export interface GameAnalysis {
  /** evals[n] es la posición tras n jugadas. Puede ir por detrás de la partida. */
  evals: PositionEval[];
  white: SideAnalysis;
  black: SideAnalysis;
}

/** Estado de la partida que devuelve el backend (subconjunto que usa la UI). */
export interface GameState {
  id: string;
  fen: string;
  pgn: string;
  turn: "w" | "b";
  status: GameStatus;
  outcome?: GameOutcome;
  inCheck: boolean;
  isCheckmate: boolean;
  isDraw: boolean;
  isStalemate: boolean;
  legalMoves: string[];
  moveHistory: string[];
  /** Modelo de IA de cada bando. Con uno solo, el otro lo lleva una persona. */
  whiteProviderId?: string;
  blackProviderId?: string;
  aiMode?: AIMode;
  pause?: GamePause;
  lastNote?: MoveNote;
  analysis?: GameAnalysis;
  /** Hay una IA pensando su jugada. */
  aiLoopRunning?: boolean;
  aiWait?: AIWait;
}

/**
 * Estado que necesita la vista. El REST devuelve también `legalMoves`;
 * el WebSocket no lo difunde (sin uso en la UI).
 */
export type GameSnapshot = Omit<GameState, "legalMoves">;

/** Fila del historial (GET /games). */
export interface GameSummary {
  id: string;
  createdAt: string;
  finishedAt?: string;
  status: GameStatus;
  winner?: "white" | "black" | "draw";
  moveCount: number;
  whiteProviderId?: string;
  blackProviderId?: string;
  aiMode?: AIMode;
  outcome?: GameOutcome;
}

export interface ProviderStats {
  providerId: string;
  games: number;
  wins: number;
  losses: number;
  draws: number;
  forfeits: number;
  avgMoves: number;
  aiMoves: number;
  avgLatencyMs: number;
  avgTokens: number;
  illegalAttempts: number;
  /** Jugadas analizadas por Stockfish; base de los tres datos siguientes. */
  analyzedMoves: number;
  accuracy: number;
  mistakes: number;
  blunders: number;
}

export interface HeadToHeadStats {
  white: string;
  black: string;
  whiteWins: number;
  blackWins: number;
  draws: number;
}

/** Resultados de un modelo contra personas, desde el lado del modelo. */
export interface VersusHumans {
  providerId: string;
  games: number;
  wins: number;
  losses: number;
  draws: number;
}

/** Todo sobre partidas entre IAs, salvo versusHumans. */
export interface GameStats {
  byProvider: ProviderStats[];
  headToHead: HeadToHeadStats[];
  versusHumans: VersusHumans[];
  totals: { games: number; finished: number; aborted: number };
}

export interface AIProviderInfo {
  id: string;
  displayName: string;
}

/** Error de la API: usa el `message` del backend cuando viene en la respuesta. */
export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, init);
  } catch {
    throw new ApiError(
      `No se pudo conectar con el backend (${API_URL}). ¿Está corriendo?`,
      0,
    );
  }

  const body = await res.json().catch(() => undefined);
  if (!res.ok) {
    const friendly = body?.error ? FRIENDLY_ERRORS[body.error as string] : undefined;
    throw new ApiError(friendly ?? body?.message ?? `Error HTTP ${res.status}`, res.status, body?.error);
  }
  return body as T;
}

/** Errores del backend con texto para el usuario en vez del mensaje técnico. */
const FRIENDLY_ERRORS: Record<string, string> = {
  GAME_NOT_FOUND: "Esta partida no existe o se borró.",
  ILLEGAL_MOVE: "Esa jugada no es legal en esta posición.",
  GAME_ALREADY_OVER: "La partida ya terminó.",
  ANALYSIS_UNAVAILABLE: "Este servidor no tiene Stockfish activado.",
  AI_LOOP_IN_PROGRESS: "Le toca a la IA. Espera a que mueva.",
  NOT_YOUR_TURN: "Le toca a la IA. Espera a que mueva.",
  CANNOT_RESIGN: "La partida ya terminó.",
  GAME_ALREADY_STARTED: "Esta partida ya tiene jugadores.",
  UNKNOWN_AI_PROVIDER: "Ese modelo ya no está disponible. Recarga la página y elige otro.",
  TOO_MANY_AI_LOOPS:
    "Ya hay demasiadas partidas IA en curso en el servidor. Espera a que termine alguna o mira una en vivo desde el historial.",
  GAME_PAUSED: "La partida está en pausa. Reanúdala o detenla.",
  GAME_NOT_PAUSED: "La partida ya no está en pausa.",
  RATE_LIMITED: "Has hecho demasiadas solicitudes seguidas. Espera un poco y vuelve a intentarlo.",
};

export function createGame(): Promise<GameState> {
  return request<GameState>("/games", { method: "POST" });
}

export function getGame(id: string): Promise<GameState> {
  return request<GameState>(`/games/${encodeURIComponent(id)}`);
}

export function getNotes(id: string): Promise<{ notes: MoveNote[] }> {
  return request<{ notes: MoveNote[] }>(`/games/${encodeURIComponent(id)}/notes`);
}

/** Pide analizar una partida terminada; el avance llega por el WebSocket. */
export function requestAnalysis(id: string): Promise<{ analyzing: boolean }> {
  return request<{ analyzing: boolean }>(`/games/${encodeURIComponent(id)}/analysis`, { method: "POST" });
}

export function pgnUrl(id: string): string {
  return `${API_URL}/games/${encodeURIComponent(id)}/pgn`;
}

export async function getPgn(id: string): Promise<string> {
  const res = await fetch(pgnUrl(id));
  if (!res.ok) throw new ApiError(`Error HTTP ${res.status}`, res.status);
  return res.text();
}

export function sendMove(id: string, move: string): Promise<GameState> {
  return request<GameState>(`/games/${encodeURIComponent(id)}/move`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ move }),
  });
}

export function listGames(
  params: { limit?: number; offset?: number; providerId?: string; status?: GameStatus } = {},
): Promise<{ games: GameSummary[]; total: number }> {
  const qs = new URLSearchParams();
  if (params.limit) qs.set("limit", String(params.limit));
  if (params.offset) qs.set("offset", String(params.offset));
  if (params.providerId) qs.set("providerId", params.providerId);
  if (params.status) qs.set("status", params.status);
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return request<{ games: GameSummary[]; total: number }>(`/games${suffix}`);
}

export function getStats(mode?: AIMode): Promise<GameStats> {
  return request<GameStats>(mode ? `/stats?mode=${mode}` : "/stats");
}

export function getAIProviders(): Promise<{ providers: AIProviderInfo[] }> {
  return request<{ providers: AIProviderInfo[] }>("/ai-providers");
}

export function startAILoop(
  gameId: string,
  whiteProviderId: string,
  blackProviderId: string,
  mode: AIMode,
): Promise<{ started: boolean }> {
  return request<{ started: boolean }>(`/games/${encodeURIComponent(gameId)}/start-ai-loop`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ whiteProviderId, blackProviderId, mode }),
  });
}

/** Una persona contra una IA. Si la IA lleva blancas, empieza a pensar ya. */
export function startVersusAI(
  gameId: string,
  providerId: string,
  humanColor: "white" | "black",
  mode: AIMode,
): Promise<{ started: boolean }> {
  return request<{ started: boolean }>(`/games/${encodeURIComponent(gameId)}/start-vs-ai`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ providerId, humanColor, mode }),
  });
}

export function resignGame(gameId: string): Promise<{ resigned: boolean }> {
  return request<{ resigned: boolean }>(`/games/${encodeURIComponent(gameId)}/resign`, { method: "POST" });
}

export function resumeAILoop(gameId: string): Promise<{ resumed: boolean }> {
  return request<{ resumed: boolean }>(`/games/${encodeURIComponent(gameId)}/resume-ai-loop`, { method: "POST" });
}

export function stopAILoop(gameId: string): Promise<{ stopped: boolean }> {
  return request<{ stopped: boolean }>(`/games/${encodeURIComponent(gameId)}/stop-ai-loop`, { method: "POST" });
}
