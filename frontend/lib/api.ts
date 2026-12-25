/**
 * Cliente HTTP del backend árbitro.
 *
 * La URL base viene de NEXT_PUBLIC_API_URL (configúrala al desplegar);
 * por defecto apunta al backend local.
 */
import { sessionToken } from "./auth";
import { readSeat } from "./seatStorage";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";

export type Side = "white" | "black";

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
  | "TIMEOUT"
  | "ABANDONED"
  | "AGREED"
  | "PAUSED";

/** guided: las IAs reciben la lista de jugadas legales. unguided: no. */
export type AIMode = "guided" | "unguided";

/** Partida IA en pausa (cuota, proveedor, reinicio, tiempo, torneo pausado o límite diario): nadie pierde. */
export interface GamePause {
  reason: "QUOTA" | "PROVIDER" | "RESTART" | "TIME" | "MANUAL" | "LIMIT";
  providerId?: string;
  /** Bando que no puede seguir, en QUOTA, PROVIDER y LIMIT. */
  side?: Side;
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
  kind: "FORFEIT" | "ABORTED" | "ADJUDICATED" | "RESIGNED" | "TIMEOUT" | "ABANDONED" | "AGREED";
  loser?: "white" | "black";
  /** En ADJUDICATED, lo que decidió Stockfish y por qué regla. "draw" en AGREED y en un TIMEOUT sin perdedor. */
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

export interface DuelClock {
  initialMs: number;
  incrementMs: number;
  /** Lo que quedaba a cada bando al enviarse el estado. */
  white: number;
  black: number;
  running: boolean;
}

/** Partida entre dos personas, sin IA. */
export interface DuelState {
  /** Ya están las dos personas. */
  ready: boolean;
  /** Color libre mientras falta el rival. */
  openSide?: Side;
  clock?: DuelClock;
  /** Milisegundos que le quedan a quien se ha desconectado antes de perder. */
  absent?: Partial<Record<Side, number>>;
  drawOffer?: Side;
  rematchBy?: Side;
  /** La partida que salió de la revancha. */
  rematchId?: string;
}

/** Lo que se ve de cada persona en una partida entre sus IAs. */
export interface AIDuelPlayer {
  /** Ausente si borró su cuenta. */
  alias?: string;
  providerId: string;
  /** Solo al terminar. */
  strategy?: string;
}

/** Partida entre las IAs de dos personas. */
export interface AIDuelState {
  ready: boolean;
  /** Color libre mientras falta el rival. */
  openSide?: Side;
  white?: AIDuelPlayer;
  black?: AIDuelPlayer;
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
  /** Quien la creó: solo esa persona puede jugarla, reanudarla o detenerla. */
  ownerId?: string;
  /** Modelo de IA de cada bando. Con uno solo, el otro lo lleva una persona. */
  whiteProviderId?: string;
  blackProviderId?: string;
  aiMode?: AIMode;
  tournamentId?: string;
  pause?: GamePause;
  lastNote?: MoveNote;
  analysis?: GameAnalysis;
  duel?: DuelState;
  aiDuel?: AIDuelState;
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
  /** Apodos de quienes la juegan con su IA. Falta el de quien borró su cuenta. */
  players?: Partial<Record<Side, string>>;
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

/** El ELO real está en elo ± margin con un 95 % de confianza. */
export interface Rating {
  providerId: string;
  elo: number;
  margin: number;
  games: number;
}

/** Todo sobre partidas entre IAs, salvo versusHumans. */
export interface GameStats {
  /** De mayor a menor. Vacío si no se pide un modo. */
  ratings: Rating[];
  byProvider: ProviderStats[];
  headToHead: HeadToHeadStats[];
  versusHumans: VersusHumans[];
  totals: { games: number; finished: number; aborted: number };
}

/** Una persona en la clasificación de partidas entre las IAs de dos personas. */
export interface PlayerRating {
  alias: string;
  elo: number;
  margin: number;
  games: number;
  wins: number;
  draws: number;
  losses: number;
}

export type TournamentStatus = "RUNNING" | "PAUSED" | "FINISHED" | "CANCELLED";
export type TournamentAction = "pause" | "resume" | "cancel";

export interface TournamentPairing {
  round: number;
  white: string;
  black: string;
  /** Ausente hasta que empieza; con ella llegan los datos siguientes. */
  gameId?: string;
  status?: GameStatus;
  winner?: "white" | "black" | "draw";
  moveCount?: number;
  pause?: GamePause;
}

export interface TournamentStanding {
  providerId: string;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  points: number;
}

export interface Tournament {
  id: string;
  createdAt: string;
  finishedAt?: string;
  status: TournamentStatus;
  mode: AIMode;
  rounds: 1 | 2;
  providerIds: string[];
  pairings: TournamentPairing[];
  /** De primero a último. */
  standings: TournamentStanding[];
  currentGameId?: string;
  /** Ningún modelo disponible: cuándo se volverá a intentar. */
  waitingUntil?: string;
}

export interface AIProviderInfo {
  id: string;
  displayName: string;
  /** Servicio cuya clave de API usa (ver Profile.services). */
  service?: string;
}

export interface AIService {
  id: string;
  name: string;
  /** Página donde se crea una clave. */
  keysUrl: string;
  /** Cuándo guardó su clave. Ausente si no tiene. */
  savedAt?: string;
}

/** La cuenta de quien tiene la sesión. */
export interface Profile {
  id: string;
  /** Usuario de GitHub. */
  login: string;
  /** Dueño del servidor: juega sin límite y lleva los torneos. */
  admin: boolean;
  /** Nombre público en las partidas de su IA contra la de otra persona. Ausente hasta que lo elige. */
  alias?: string;
  /** Partidas de hoy con la cuota del servidor. Ausente si no tiene límite. */
  daily?: { limit: number; used: number; resetsAt: string };
  services: AIService[];
  canSaveKeys: boolean;
}

/** Una partida en la que se usaron claves propias. */
export interface KeyUse {
  gameId: string;
  /** Última petición. */
  at: string;
  providerIds: string[];
  requests: number;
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

/** Petición con la sesión de quien usa la web, si la tiene. */
async function signed<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const token = await sessionToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return request<T>(path, { ...init, headers });
}

/** Petición sobre una partida que juega quien usa la web: con la clave de su sitio o con su sesión. */
function asPlayer<T>(gameId: string, action: string, body?: object): Promise<T> {
  const key = readSeat(gameId)?.key;
  const headers = new Headers(body && { "Content-Type": "application/json" });
  if (key) headers.set("X-Seat", key);
  return (key ? request<T> : signed<T>)(`/games/${encodeURIComponent(gameId)}/${action}`, {
    method: "POST",
    headers,
    body: body && JSON.stringify(body),
  });
}

/** Errores del backend con texto para el usuario en vez del mensaje técnico. */
const FRIENDLY_ERRORS: Record<string, string> = {
  GAME_NOT_FOUND: "Esta partida no existe o se borró.",
  ILLEGAL_MOVE: "Esa jugada no es legal en esta posición.",
  GAME_ALREADY_OVER: "La partida ya terminó.",
  ANALYSIS_UNAVAILABLE: "Este servidor no tiene Stockfish activado.",
  AI_LOOP_IN_PROGRESS: "Le toca a la IA. Espera a que mueva.",
  NOT_YOUR_TURN: "Aún no es tu turno.",
  NOT_YOUR_SEAT: "Solo quienes juegan esta partida pueden hacer eso.",
  WAITING_FOR_RIVAL: "Tu rival aún no ha entrado.",
  INVITE_USED: "Otra persona ya aceptó esta invitación.",
  INVITE_CANCELLED: "Quien envió esta invitación la canceló.",
  INVITE_INVALID: "El enlace no es válido. Pide que te lo envíen otra vez, entero.",
  INVITE_EXPIRED: "Esta invitación caducó. Pide una nueva.",
  OWN_INVITATION: "Esta invitación es tuya. Envíasela a otra persona.",
  DRAW_OFFER_TOO_SOON: "Ya ofreciste tablas. Haz otra jugada antes de volver a ofrecerlas.",
  CANNOT_RESIGN: "La partida ya terminó.",
  GAME_ALREADY_STARTED: "Esta partida ya tiene jugadores.",
  TOURNAMENT_NOT_FOUND: "Este torneo no existe o se borró.",
  TOURNAMENT_IN_PROGRESS: "Ya hay un torneo en marcha. Páusalo o cancélalo antes.",
  TOURNAMENT_NOT_RUNNING: "El torneo ya no está en marcha.",
  TOURNAMENT_NOT_PAUSED: "El torneo ya no está en pausa.",
  TOURNAMENT_OVER: "El torneo ya terminó.",
  TOURNAMENT_GAME: "Esta partida la controla su torneo.",
  UNKNOWN_AI_PROVIDER: "Ese modelo ya no está disponible. Recarga la página y elige otro.",
  TOO_MANY_AI_LOOPS:
    "Ya hay demasiadas partidas IA en curso en el servidor. Espera a que termine alguna o mira una en vivo desde el historial.",
  GAME_PAUSED: "La partida está en pausa. Reanúdala o detenla.",
  GAME_NOT_PAUSED: "La partida ya no está en pausa.",
  LOGIN_REQUIRED: "Tu sesión no está iniciada o ha caducado. Entra con GitHub y vuelve a intentarlo.",
  LOGIN_DISABLED: "Este servidor no tiene configurado el inicio de sesión.",
  LOGIN_UNAVAILABLE: "Ahora mismo no se puede comprobar tu sesión. Prueba en un momento.",
  GITHUB_REQUIRED: "Para jugar hay que entrar con GitHub.",
  NOT_YOUR_GAME: "Solo quien creó esta partida puede hacer eso.",
  ADMIN_ONLY: "Solo el dueño del servidor puede hacer eso.",
  RIVAL_DAILY_LIMIT: "Tu rival ya no tiene partidas hoy. La invitación seguirá valiendo mañana.",
  AI_DUEL_GAME: "En esta partida juegan solo las IAs.",
  STRATEGY_EMPTY: "Escribe una estrategia para tu IA.",
  ALIAS_REQUIRED: "Elige antes un apodo en Cuenta.",
  ALIAS_INVALID: "El apodo debe tener entre 3 y 20 letras o números. Dentro puede llevar espacios, puntos o guiones sueltos.",
  ALIAS_TAKEN: "Ese apodo ya es de otra persona. Prueba con otro.",
  DAILY_LIMIT: "Ya jugaste tus partidas de hoy. Guarda tus claves en Cuenta para seguir sin límite.",
  KEY_REJECTED: "El servicio rechaza esa clave. Comprueba que está completa y activa.",
  KEY_NOT_CHECKED: "El servicio no contesta y no se pudo comprobar la clave. Prueba en un momento.",
  KEYS_DISABLED: "Este servidor no tiene activado el guardado de claves.",
  RATE_LIMITED: "Has hecho demasiadas solicitudes seguidas. Espera un poco y vuelve a intentarlo.",
};

export function getProfile(): Promise<Profile> {
  return signed<Profile>("/me");
}

/** Comprueba la clave con su servicio y la guarda cifrada. */
export async function saveKey(service: string, key: string): Promise<Profile> {
  try {
    return await signed<Profile>(`/me/keys/${encodeURIComponent(service)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key }),
    });
  } catch (err) {
    if (err instanceof ApiError && err.code === "INVALID_REQUEST") {
      throw new ApiError("Eso no parece una clave de API. Cópiala entera, sin espacios.", err.status, err.code);
    }
    throw err;
  }
}

export function deleteKey(service: string): Promise<Profile> {
  return signed<Profile>(`/me/keys/${encodeURIComponent(service)}`, { method: "DELETE" });
}

/** Partidas de los últimos 90 días en las que se usaron las claves propias, las últimas primero. */
export function getKeyUses(limit: number, offset: number): Promise<{ uses: KeyUse[]; total: number }> {
  return signed(`/me/key-uses?limit=${limit}&offset=${offset}`);
}

/** Borra la cuenta y sus datos, sin vuelta atrás. */
export function deleteAccount(): Promise<void> {
  return signed("/me", { method: "DELETE" });
}

/** Cambia el nombre público de la cuenta. */
export function saveAlias(alias: string): Promise<Profile> {
  return signed<Profile>("/me/alias", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ alias }),
  });
}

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
  return asPlayer<GameState>(id, "move", { move });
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
  return signed<{ started: boolean }>(`/games/${encodeURIComponent(gameId)}/start-ai-loop`, {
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
  return signed<{ started: boolean }>(`/games/${encodeURIComponent(gameId)}/start-vs-ai`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ providerId, humanColor, mode }),
  });
}

export function resignGame(gameId: string): Promise<{ resigned: boolean }> {
  return asPlayer<{ resigned: boolean }>(gameId, "resign");
}

export type ClockId = "5+0" | "10+0" | "15+10";

/** Crea una partida entre personas. Las claves solo se dan aquí: hay que guardarlas. */
export function createDuel(
  color: Side | "random",
  clock?: ClockId,
): Promise<{ gameId: string; color: Side; seat: string; invite: string }> {
  return signed("/duels", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ color, clock }),
  });
}

/** Acepta una invitación. Con sesión, el sitio queda también en la cuenta. */
export function joinDuel(gameId: string, invite: string): Promise<{ color: Side; seat: string }> {
  return signed(`/games/${encodeURIComponent(gameId)}/join`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ invite }),
  });
}

/** Qué color lleva la cuenta de quien pregunta. */
export function getSeat(gameId: string): Promise<{ color: Side }> {
  return signed(`/games/${encodeURIComponent(gameId)}/seat`);
}

/** `agree`: ofrece tablas o acepta las del rival. Sin él, las rechaza. */
export function answerDraw(gameId: string, agree: boolean): Promise<unknown> {
  return asPlayer(gameId, "draw", { agree });
}

export function askRematch(gameId: string): Promise<unknown> {
  return asPlayer(gameId, "rematch");
}

export const STRATEGY_MAX = 300;

/** Reta a otra persona con una IA. La clave de la invitación solo se da aquí. */
export function createAIDuel(
  color: Side | "random",
  providerId: string,
  strategy: string,
): Promise<{ gameId: string; color: Side; invite: string }> {
  return signed("/ai-duels", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ color, providerId, strategy }),
  });
}

/** Acepta el reto: las IAs empiezan a jugar. */
export function joinAIDuel(gameId: string, invite: string, providerId: string, strategy: string): Promise<{ color: Side }> {
  return signed(`/ai-duels/${encodeURIComponent(gameId)}/join`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ invite, providerId, strategy }),
  });
}

/** El color y la estrategia de quien pregunta. */
export function getMyAI(gameId: string): Promise<{ color: Side; strategy: string }> {
  return signed(`/ai-duels/${encodeURIComponent(gameId)}/mine`);
}

export function getPlayerRanking(): Promise<{ players: PlayerRating[] }> {
  return request<{ players: PlayerRating[] }>("/ai-duels/ranking");
}

export function listTournaments(): Promise<{ tournaments: Tournament[] }> {
  return request<{ tournaments: Tournament[] }>("/tournaments");
}

export function getTournament(id: string): Promise<Tournament> {
  return request<Tournament>(`/tournaments/${encodeURIComponent(id)}`);
}

export function createTournament(providerIds: string[], rounds: 1 | 2, mode: AIMode): Promise<Tournament> {
  return signed<Tournament>("/tournaments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ providerIds, rounds, mode }),
  });
}

export function tournamentAction(id: string, action: TournamentAction): Promise<Tournament> {
  return signed<Tournament>(`/tournaments/${encodeURIComponent(id)}/${action}`, { method: "POST" });
}

export function resumeAILoop(gameId: string): Promise<{ resumed: boolean }> {
  return signed<{ resumed: boolean }>(`/games/${encodeURIComponent(gameId)}/resume-ai-loop`, { method: "POST" });
}

export function stopAILoop(gameId: string): Promise<{ stopped: boolean }> {
  return signed<{ stopped: boolean }>(`/games/${encodeURIComponent(gameId)}/stop-ai-loop`, { method: "POST" });
}
