import { Chess } from "chess.js";

export type Color = "w" | "b";
export type PieceType = "p" | "n" | "b" | "r" | "q" | "k";

/** Pieza con identidad estable entre posiciones: permite animar su recorrido. */
export interface PieceState {
  id: number;
  color: Color;
  type: PieceType;
  square: string;
}

export interface LastMove {
  from: string;
  to: string;
}

/** Lo que el tablero necesita saber de una posición. */
export interface PositionInfo {
  fen: string;
  lastMove?: LastMove;
  /** Casilla del rey en jaque. */
  check?: string;
  /** Jugadas legales: origen → destinos. */
  targets: Map<string, string[]>;
  /** Jugadas "origen+destino" que son una promoción. */
  promotions: Set<string>;
}

/** Reconstruye la partida en el navegador. El árbitro sigue siendo el backend. */
export function describePosition(moves: readonly string[]): PositionInfo {
  const chess = new Chess();
  let lastMove: LastMove | undefined;
  for (const san of moves) {
    const move = chess.move(san);
    lastMove = { from: move.from, to: move.to };
  }

  const targets = new Map<string, string[]>();
  const promotions = new Set<string>();
  for (const move of chess.moves({ verbose: true })) {
    const list = targets.get(move.from) ?? [];
    if (!list.includes(move.to)) list.push(move.to);
    targets.set(move.from, list);
    if (move.promotion) promotions.add(move.from + move.to);
  }

  const check = chess.inCheck() ? chess.findPiece({ type: "k", color: chess.turn() })[0] : undefined;
  return { fen: chess.fen(), lastMove, check, targets, promotions };
}

/** Jugada en notación SAN a partir de "Nf3" o "g1f3". undefined si no es legal. */
export function toSan(moves: readonly string[], input: string): string | undefined {
  const chess = new Chess();
  for (const san of moves) chess.move(san);
  try {
    return chess.move(input).san;
  } catch {
    return undefined;
  }
}

/** Casilla → coordenadas del tablero: x crece hacia la h, z hacia las blancas. */
export function squareToXZ(square: string): [number, number] {
  return [square.charCodeAt(0) - 97 - 3.5, 3.5 - (Number(square[1]) - 1)];
}

export function xzToSquare(x: number, z: number): string | undefined {
  const file = Math.floor(x + 4);
  const rank = Math.floor(4 - z);
  if (file < 0 || file > 7 || rank < 0 || rank > 7) return undefined;
  return String.fromCharCode(97 + file) + (rank + 1);
}

function readFen(fen: string): Map<string, { color: Color; type: PieceType }> {
  const board = new Map<string, { color: Color; type: PieceType }>();
  fen.split(" ")[0].split("/").forEach((row, i) => {
    let file = 0;
    for (const char of row) {
      const empty = Number(char);
      if (empty) {
        file += empty;
        continue;
      }
      const type = char.toLowerCase() as PieceType;
      board.set(String.fromCharCode(97 + file) + (8 - i), { color: char === type ? "b" : "w", type });
      file++;
    }
  });
  return board;
}

let nextId = 1;

function distance(a: string, b: string): number {
  const [ax, az] = squareToXZ(a);
  const [bx, bz] = squareToXZ(b);
  return Math.hypot(ax - bx, az - bz);
}

/**
 * Lleva las piezas anteriores a la nueva posición conservando su identidad.
 * Vale para una jugada, un enroque, una promoción o un salto de varias jugadas.
 */
export function reconcile(previous: readonly PieceState[], fen: string): { pieces: PieceState[]; captured: PieceState[] } {
  const wanted = readFen(fen);
  const free = new Set(previous);
  const pieces: PieceState[] = [];

  for (const piece of previous) {
    const target = wanted.get(piece.square);
    if (target && target.color === piece.color && target.type === piece.type) {
      pieces.push(piece);
      free.delete(piece);
      wanted.delete(piece.square);
    }
  }

  const take = (square: string, color: Color, type: PieceType): PieceState | undefined => {
    let best: PieceState | undefined;
    for (const piece of free) {
      if (piece.color !== color || piece.type !== type) continue;
      if (!best || distance(piece.square, square) < distance(best.square, square)) best = piece;
    }
    if (best) free.delete(best);
    return best;
  };

  const missing: [string, { color: Color; type: PieceType }][] = [];
  for (const [square, { color, type }] of wanted) {
    const moved = take(square, color, type);
    if (moved) pieces.push({ ...moved, square });
    else missing.push([square, { color, type }]);
  }
  // Sin una pieza igual de la que venir: es un peón coronado o una pieza nueva.
  for (const [square, { color, type }] of missing) {
    const pawn = type !== "p" && previous.length ? take(square, color, "p") : undefined;
    pieces.push({ id: pawn?.id ?? nextId++, color, type, square });
  }

  return { pieces, captured: [...free] };
}
