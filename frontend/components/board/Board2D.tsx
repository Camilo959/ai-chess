"use client";

import type { CSSProperties } from "react";
import { Chessboard } from "react-chessboard";
import type { BoardProps } from "./types";
import { useSelection } from "./useSelection";

/** Tablero plano: para equipos sin WebGL y para quien lo prefiera. */
export default function Board2D({ fen, lastMove, check, targets, orientation = "w", onMove, label }: BoardProps) {
  const { selected, options, press } = useSelection(fen, targets, onMove);

  const styles: Record<string, CSSProperties> = {};
  const mark = (square: string | undefined | null, backgroundColor: string) => {
    if (square) styles[square] = { backgroundColor };
  };
  mark(lastMove?.from, "rgba(242, 193, 78, 0.35)");
  mark(lastMove?.to, "rgba(242, 193, 78, 0.55)");
  mark(check, "rgba(196, 40, 28, 0.65)");
  mark(selected, "rgba(247, 220, 138, 0.75)");
  for (const square of options) {
    styles[square] = {
      ...styles[square],
      backgroundImage: "radial-gradient(circle, rgba(28, 18, 11, 0.5) 18%, transparent 19%)",
    };
  }

  return (
    <div role="img" aria-label={label}>
      <Chessboard
        options={{
          id: "board",
          position: fen,
          boardOrientation: orientation === "w" ? "white" : "black",
          allowDragging: Boolean(onMove),
          allowDrawingArrows: false,
          animationDurationInMs: 220,
          squareStyles: styles,
          lightSquareStyle: { backgroundColor: "#dcbd8c" },
          darkSquareStyle: { backgroundColor: "#8d5f3f" },
          lightSquareNotationStyle: { color: "#6b452c" },
          darkSquareNotationStyle: { color: "#ecd6b0" },
          onSquareClick: onMove ? ({ square }) => press(square) : undefined,
          onPieceDrop: ({ sourceSquare, targetSquare }) => {
            if (!onMove || !targetSquare || !targets?.get(sourceSquare)?.includes(targetSquare)) return false;
            onMove(sourceSquare, targetSquare);
            return true;
          },
        }}
      />
    </div>
  );
}
