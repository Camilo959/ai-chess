import type { AIMode, GameStatus, GameSummary } from "./api";

export const STATUS_LABEL: Record<GameStatus, string> = {
  ACTIVE: "En juego",
  CHECK: "¡Jaque!",
  CHECKMATE: "Jaque mate",
  STALEMATE: "Ahogado — tablas",
  DRAW: "Tablas",
  FORFEIT: "Derrota por jugada inválida",
  ABORTED: "Partida detenida",
  PAUSED: "En pausa",
};

export const MODE_LABEL: Record<AIMode, string> = {
  guided: "Con lista de jugadas legales",
  unguided: "Sin lista de jugadas legales",
};

/** Texto corto del resultado para la fila del historial. */
export function resultLabel(g: GameSummary): string {
  if (g.winner === "white") return "⚪ ganan blancas";
  if (g.winner === "black") return "⚫ ganan negras";
  if (g.winner === "draw") return "🤝 tablas";
  if (g.status === "ACTIVE" || g.status === "CHECK") return "en curso";
  return STATUS_LABEL[g.status];
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleString("es", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
