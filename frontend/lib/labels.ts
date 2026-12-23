import type { AIMode, GameStatus, GameSummary } from "./api";

export const STATUS_LABEL: Record<GameStatus, string> = {
  ACTIVE: "En juego",
  CHECK: "Jaque",
  CHECKMATE: "Jaque mate",
  STALEMATE: "Tablas por ahogado",
  DRAW: "Tablas",
  FORFEIT: "Derrota por jugadas imposibles",
  ABORTED: "Partida detenida",
  PAUSED: "En pausa",
};

export const MODE_LABEL: Record<AIMode, string> = {
  guided: "Con lista de jugadas",
  unguided: "Sin lista de jugadas",
};

export const MODE_HELP: Record<AIMode, string> = {
  guided: "Cada IA recibe las jugadas legales y elige una.",
  unguided: "Solo ven la posición. Si una propone tres jugadas imposibles seguidas, pierde.",
};

/** Texto corto del resultado para la fila del historial. */
export function resultLabel(g: GameSummary): string {
  if (g.winner === "white") return "Ganan blancas";
  if (g.winner === "black") return "Ganan negras";
  if (g.winner === "draw") return "Tablas";
  if (g.status === "ACTIVE" || g.status === "CHECK") return "En curso";
  return STATUS_LABEL[g.status];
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
