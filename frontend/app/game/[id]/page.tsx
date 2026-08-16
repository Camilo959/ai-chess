"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Chessboard, type PieceDropHandlerArgs } from "react-chessboard";
import { getGame, sendMove, type GameState } from "@/lib/api";

const STATUS_LABEL: Record<GameState["status"], string> = {
  ACTIVE: "En juego",
  CHECK: "¡Jaque!",
  CHECKMATE: "Jaque mate",
  STALEMATE: "Ahogado — tablas",
  DRAW: "Tablas",
};

/**
 * Tablero controlado: el FEN viene siempre del backend. Aceptamos el drop
 * visualmente (return true) y enviamos la jugada en UCI al árbitro; si la
 * rechaza, el FEN nunca cambia y la pieza vuelve a su casilla de origen.
 */
export default function GamePage() {
  const { id } = useParams<{ id: string }>();
  const [game, setGame] = useState<GameState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getGame(id)
      .then(setGame)
      .catch((err) => setLoadError(err instanceof Error ? err.message : "Error inesperado"));
  }, [id]);

  const handleDrop = useCallback(
    ({ piece, sourceSquare, targetSquare }: PieceDropHandlerArgs): boolean => {
      if (!game || busy || !targetSquare) return false;

      // Promoción: coronamos a dama automáticamente (UCI "e7e8q").
      const isPawn = piece.pieceType[1] === "P";
      const lastRank = piece.pieceType[0] === "w" ? "8" : "1";
      const promotion = isPawn && targetSquare[1] === lastRank ? "q" : "";
      const uci = `${sourceSquare}${targetSquare}${promotion}`;

      setBusy(true);
      setMoveError(null);
      sendMove(game.id, uci)
        .then(setGame)
        .catch((err) => setMoveError(err instanceof Error ? err.message : "Error inesperado"))
        .finally(() => setBusy(false));

      return true;
    },
    [game, busy],
  );

  if (loadError) {
    return (
      <main className="container">
        <h1>AI Chess</h1>
        <p className="error" role="alert">
          {loadError}
        </p>
        <a href="/">← Volver e iniciar otra partida</a>
      </main>
    );
  }

  if (!game) {
    return (
      <main className="container">
        <h1>AI Chess</h1>
        <p className="loading">Cargando partida…</p>
      </main>
    );
  }

  const gameOver = game.isCheckmate || game.isDraw || game.isStalemate;

  return (
    <main className="container">
      <h1>AI Chess</h1>
      <div className="board">
        <Chessboard
          options={{
            id: "board",
            position: game.fen,
            onPieceDrop: handleDrop,
            allowDragging: !gameOver,
          }}
        />
      </div>

      <p className="status">
        {gameOver ? "🏁 Partida terminada · " : "Turno: "}
        {!gameOver && <strong>{game.turn === "w" ? "Blancas" : "Negras"}</strong>}
        {!gameOver && " · "}
        <strong>{STATUS_LABEL[game.status]}</strong>
      </p>

      {moveError && (
        <p className="error" role="alert">
          {moveError}
        </p>
      )}

      <h2>PGN de la partida</h2>
      <pre className="pgn">{game.pgn || "(sin jugadas aún)"}</pre>
    </main>
  );
}
