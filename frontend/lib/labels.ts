import type { AIMode, ClockId, DuelClock, GameStatus, GameSummary, MoveQuality, RejectedAttempt, Side, Tournament, TournamentStatus } from "./api";

export const STATUS_LABEL: Record<GameStatus, string> = {
  ACTIVE: "En juego",
  CHECK: "Jaque",
  CHECKMATE: "Jaque mate",
  STALEMATE: "Tablas por ahogado",
  DRAW: "Tablas",
  FORFEIT: "Derrota por jugadas imposibles",
  ADJUDICATED: "Decidida por Stockfish",
  RESIGNED: "Abandono",
  TIMEOUT: "Tiempo agotado",
  ABANDONED: "Desconexión",
  AGREED: "Tablas de acuerdo",
  ABORTED: "Partida detenida",
  PAUSED: "En pausa",
};

export const MODE_LABEL: Record<AIMode, string> = {
  guided: "Con lista de jugadas",
  unguided: "Sin lista de jugadas",
};

export const MODE_HELP: Record<AIMode, string> = {
  guided: "Recibe las jugadas legales y elige una.",
  unguided: "Solo ve la posición. Si propone tres jugadas imposibles seguidas, pierde.",
};

/** En lugar del apodo de quien ya no tiene cuenta. */
export const DELETED_LABEL = "Cuenta borrada";

export const SIDE_LABEL: Record<Side, string> = { white: "Blancas", black: "Negras" };

export const CLOCK_LABEL: Record<ClockId, string> = {
  "5+0": "5 minutos",
  "10+0": "10 minutos",
  "15+10": "15 minutos y 10 segundos por jugada",
};

export function clockLabel(clock: DuelClock | undefined): string {
  if (!clock) return "Sin reloj";
  const minutes = `${clock.initialMs / 60_000} minutos`;
  return clock.incrementMs ? `${minutes} y ${clock.incrementMs / 1000} segundos por jugada` : minutes;
}

export const TOURNAMENT_LABEL: Record<TournamentStatus, string> = {
  RUNNING: "En marcha",
  PAUSED: "En pausa",
  FINISHED: "Terminado",
  CANCELLED: "Cancelado",
};

/** Quien va primero; varios si empatan. Vacío si aún nadie ha puntuado. */
export function leaders({ standings }: Tournament): string[] {
  const [top] = standings;
  if (!top?.points) return [];
  return standings.filter((s) => s.points === top.points && s.wins === top.wins).map((s) => s.providerId);
}

export const ROUNDS_LABEL: Record<1 | 2, string> = { 1: "A una vuelta", 2: "Ida y vuelta" };

export const ROUNDS_HELP: Record<1 | 2, string> = {
  1: "Cada pareja juega una vez. Tarda la mitad, pero el color influye.",
  2: "Cada pareja juega dos veces, una con cada color.",
};

export const WINNER_LABEL = { white: "Ganan blancas", black: "Ganan negras", draw: "Tablas" } as const;

/** Signos habituales en las planillas de ajedrez. */
export const QUALITY: Record<MoveQuality, { label: string; mark: string }> = {
  inaccuracy: { label: "Imprecisión", mark: "?!" },
  mistake: { label: "Error", mark: "?" },
  blunder: { label: "Error grave", mark: "??" },
};

/** "5. Qxf3" o "5… dxe5". `ply` 0 es la posición inicial. */
export function moveLabel(moves: string[], ply: number): string {
  if (ply === 0) return "Inicio";
  return `${Math.ceil(ply / 2)}${ply % 2 ? "." : "…"} ${moves[ply - 1]}`;
}

/** Texto corto del resultado para la fila del historial. */
export function resultLabel(g: GameSummary): string {
  if (g.winner) return WINNER_LABEL[g.winner];
  if (g.status === "ACTIVE" || g.status === "CHECK") return "En curso";
  return STATUS_LABEL[g.status];
}

const listFormat = new Intl.ListFormat("es", { type: "conjunction" });

/** Jugadas ilegales que propuso una IA: "Ke4 y Qh9". Vacío si no dio ninguna. */
export function illegalMoves(rejected: RejectedAttempt[] | undefined): string {
  const moves = (rejected ?? []).filter((r) => r.code === "ILLEGAL_MOVE" && r.answer).map((r) => r.answer!.slice(0, 12));
  return listFormat.format(new Set(moves));
}

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" });
}

/** "a las 14:30", o con el día si no es hoy: "el 23 dic, 14:30". */
export function formatWhen(iso: string): string {
  const today = new Date(iso).toDateString() === new Date().toDateString();
  return today ? `a las ${formatTime(iso)}` : `el ${formatDate(iso)}`;
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleString("es", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
