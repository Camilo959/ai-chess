"use client";

import { useState } from "react";

const NONE: string[] = [];

/**
 * Mover en dos toques (pieza y destino) o soltando la pieza en su destino.
 * Lo comparten el tablero 3D y el 2D. Al cambiar la posición se deselecciona.
 */
export function useSelection(
  fen: string,
  targets: Map<string, string[]> | undefined,
  onMove: ((from: string, to: string) => void) | undefined,
) {
  const [selection, setSelection] = useState<{ fen: string; square: string } | null>(null);
  const selected = onMove && selection?.fen === fen ? selection.square : null;
  const options = (selected && targets?.get(selected)) || NONE;

  const tryMove = (to: string | undefined): boolean => {
    if (!selected || !to || !options.includes(to)) return false;
    setSelection(null);
    onMove?.(selected, to);
    return true;
  };

  return {
    selected,
    options,
    /** true si queda elegida una pieza que se puede mover. */
    press(square: string | undefined): boolean {
      if (tryMove(square)) return false;
      const next = square && targets?.has(square) ? { fen, square } : null;
      setSelection(next);
      return next !== null;
    },
    /** Suelta la pieza elegida. Si no puede ir ahí, sigue elegida. */
    drop: tryMove,
  };
}
