import type { AIMode, GameStatus, GameSummary, MoveQuality, RejectedAttempt } from "./api";

export const STATUS_LABEL: Record<GameStatus, string> = {
  ACTIVE: "En juego",
  CHECK: "Jaque",
  CHECKMATE: "Jaque mate",
  STALEMATE: "Tablas por ahogado",
  DRAW: "Tablas",
  FORFEIT: "Derrota por jugadas imposibles",
  ADJUDICATED: "Decidida por Stockfish",
  RESIGNED: "Abandono",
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
  if (g.winner === "white") return "Ganan blancas";
  if (g.winner === "black") return "Ganan negras";
  if (g.winner === "draw") return "Tablas";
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

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleString("es", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
