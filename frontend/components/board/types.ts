import type { Color, LastMove } from "@/lib/position";

export interface BoardProps {
  fen: string;
  lastMove?: LastMove;
  /** Casilla del rey en jaque. */
  check?: string;
  /** Jugadas posibles: origen → destinos. Solo se usa con onMove. */
  targets?: Map<string, string[]>;
  /** Color que queda abajo. */
  orientation?: Color;
  /** Sin él, el tablero es de solo lectura. */
  onMove?: (from: string, to: string) => void;
  /** Descripción de la posición para lectores de pantalla. */
  label: string;
}
