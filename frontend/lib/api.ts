/**
 * Cliente HTTP del backend árbitro.
 *
 * La URL base viene de NEXT_PUBLIC_API_URL (configúrala al desplegar);
 * por defecto apunta al backend local.
 */
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";

export type GameStatus =
  | "ACTIVE"
  | "CHECK"
  | "CHECKMATE"
  | "STALEMATE"
  | "DRAW"
  | "FORFEIT"
  | "ABORTED";

/** Desenlace administrativo fijado por el backend (loop IA). */
export interface GameOutcome {
  kind: "FORFEIT" | "ABORTED";
  loser?: "white" | "black";
  reason: string;
  at: string;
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
}

/**
 * Estado que necesita la vista. El REST devuelve también `legalMoves`;
 * el canal de tiempo real no lo difunde (limite de 2KB y sin uso en UI).
 */
export type GameSnapshot = Omit<GameState, "legalMoves">;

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

async function request(path: string, init?: RequestInit): Promise<GameState> {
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
    throw new ApiError(body?.message ?? `Error HTTP ${res.status}`, res.status, body?.error);
  }
  return body as GameState;
}

export function createGame(): Promise<GameState> {
  return request("/games", { method: "POST" });
}

export function getGame(id: string): Promise<GameState> {
  return request(`/games/${encodeURIComponent(id)}`);
}

export function sendMove(id: string, move: string): Promise<GameState> {
  return request(`/games/${encodeURIComponent(id)}/move`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ move }),
  });
}
