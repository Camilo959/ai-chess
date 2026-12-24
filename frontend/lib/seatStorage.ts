import type { Side } from "./api";

/** El sitio de quien usa este navegador en una partida entre personas. */
export interface Seat {
  color: Side;
  /** Demuestra que el sitio es suyo. Ausente si lo reconoce el servidor por su cuenta. */
  key?: string;
  /** Clave del enlace para invitar. Solo la tiene quien creó la partida. */
  invite?: string;
}

const storageKey = (gameId: string) => `ai-chess:sitio:${gameId}`;
/** Con el almacenamiento bloqueado, el sitio dura hasta cerrar la página. */
const memory = new Map<string, Seat>();

export function readSeat(gameId: string): Seat | undefined {
  const kept = memory.get(gameId);
  if (kept) return kept;
  try {
    const seat = JSON.parse(localStorage.getItem(storageKey(gameId)) ?? "null") as Seat | null;
    if (seat && (seat.color === "white" || seat.color === "black")) return seat;
  } catch {
    // bloqueado o ilegible: como si no hubiera
  }
  return undefined;
}

export function saveSeat(gameId: string, seat: Seat): void {
  memory.set(gameId, seat);
  try {
    localStorage.setItem(storageKey(gameId), JSON.stringify(seat));
  } catch {
    // queda en memoria
  }
}

/** `page`: "join" para jugar en persona, "challenge" para enfrentar a las IAs. */
export function inviteUrl(gameId: string, invite: string, page: "join" | "challenge"): string {
  // Tras la almohadilla: el navegador no la manda a ningún servidor.
  return `${window.location.origin}/game/${gameId}/${page}#${invite}`;
}

/** Guarda la clave del enlace en esta pestaña: entrar con GitHub vuelve a la página sin ella. */
export function keepInvite(gameId: string, fromLink: string): string {
  const name = `ai-chess:invitacion:${gameId}`;
  try {
    if (fromLink) sessionStorage.setItem(name, fromLink);
    return fromLink || (sessionStorage.getItem(name) ?? "");
  } catch {
    return fromLink;
  }
}
