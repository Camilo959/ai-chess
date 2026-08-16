"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Chessboard, type PieceDropHandlerArgs } from "react-chessboard";
import { PortalProvider, useChannel } from "@portalsdk/react";
import type { ChannelStatus } from "@portalsdk/core";
import { getGame, sendMove, type GameState, type GameSnapshot } from "@/lib/api";
import { gameChannelId, portalClient, type GameChannelContent } from "@/lib/portal";

const STATUS_LABEL: Record<GameState["status"], string> = {
  ACTIVE: "En juego",
  CHECK: "¡Jaque!",
  CHECKMATE: "Jaque mate",
  STALEMATE: "Ahogado — tablas",
  DRAW: "Tablas",
  FORFEIT: "Derrota por jugada inválida",
  ABORTED: "Partida detenida",
};

const LIVE_LABEL: Record<ChannelStatus, string> = {
  idle: "tiempo real inactivo",
  connecting: "conectando…",
  ready: "en vivo",
  reconnecting: "reconectando…",
  degraded: "tiempo real degradado",
  "degraded-http": "reconectando (publicación por HTTP)",
  blocked: "canal bloqueado",
};

/**
 * Motor de sincronización de una partida, compartido por jugador y espectador.
 *
 * Reglas del canal (entrada NO confiable — el árbitro es el REST):
 * - Versión = moveHistory.length del snapshot.
 * - Evento con versión exactamente known+1 → se pinta directamente.
 * - Versión <= known (eco propio, backfill antiguo) → se ignora.
 * - Salto sospechoso (> known+1, evento falso o fuera de orden) → se ignora
 *   y se pide verificación al árbitro con GET /games/:id.
 */
function useGameEngine(gameId: string) {
  const [game, setGame] = useState<GameSnapshot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const knownRef = useRef<GameSnapshot | null>(null);
  const busyRef = useRef(false);
  const verifyingRef = useRef(false);

  const apply = useCallback((next: GameSnapshot) => {
    knownRef.current = next;
    setGame(next);
  }, []);

  // Estado inicial siempre autoritario: el espectador que entra a mitad de
  // partida pinta desde GET /games/:id, no desde el canal.
  useEffect(() => {
    knownRef.current = null;
    setGame(null);
    setLoadError(null);
    setMoveError(null);
    getGame(gameId)
      .then(apply)
      .catch((err) => setLoadError(err instanceof Error ? err.message : "Error inesperado"));
  }, [gameId, apply]);

  const verifyWithReferee = useCallback(async () => {
    if (verifyingRef.current) return;
    verifyingRef.current = true;
    try {
      apply(await getGame(gameId));
    } catch {
      // El árbitro no respondió: conservamos el último estado conocido;
      // el próximo evento del canal reintentará la verificación.
    } finally {
      verifyingRef.current = false;
    }
  }, [gameId, apply]);

  const onChannelMessage = useCallback(
    (msg: { content?: unknown }) => {
      const content = msg?.content as GameChannelContent | undefined;
      const incoming = content?.kind === "game-state" ? content.state : undefined;
      const known = knownRef.current;
      if (!incoming || !known || !Array.isArray(incoming.moveHistory)) return;

      const version = incoming.moveHistory.length;
      const knownVersion = known.moveHistory.length;
      if (version <= knownVersion) return;
      if (version === knownVersion + 1) apply(incoming);
      else void verifyWithReferee();
    },
    [apply, verifyWithReferee],
  );

  /** Envía la jugada al árbitro; si la acepta, aplica y difunde el snapshot COMPLETO de la respuesta. */
  const makeMove = useCallback(
    (uci: string, publish?: (state: GameSnapshot) => Promise<unknown>) => {
      const known = knownRef.current;
      if (!known || busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      setMoveError(null);

      sendMove(known.id, uci)
        .then(async (next) => {
          apply(next);
          if (publish) {
            try {
              await publish(next);
            } catch {
              // La jugada es válida y ya está aplicada; solo falló la difusión.
              setMoveError("Jugada aplicada, pero no se pudo difundir en tiempo real.");
            }
          }
        })
        .catch((err) => setMoveError(err instanceof Error ? err.message : "Error inesperado"))
        .finally(() => {
          busyRef.current = false;
          setBusy(false);
        });
    },
    [apply],
  );

  return { game, loadError, moveError, busy, makeMove, onChannelMessage };
}

interface BoardPanelProps {
  engine: ReturnType<typeof useGameEngine>;
  gameId: string;
  readOnly: boolean;
  publish?: (state: GameSnapshot) => Promise<unknown>;
  liveStatus?: ChannelStatus;
  realtimeEnabled: boolean;
}

function BoardPanel({ engine, gameId, readOnly, publish, liveStatus, realtimeEnabled }: BoardPanelProps) {
  const { game, loadError, moveError, busy, makeMove } = engine;

  const handleDrop = useCallback(
    ({ piece, sourceSquare, targetSquare }: PieceDropHandlerArgs): boolean => {
      if (!game || busy || !targetSquare) return false;

      const isPawn = piece.pieceType[1] === "P";
      const lastRank = piece.pieceType[0] === "w" ? "8" : "1";
      const promotion = isPawn && targetSquare[1] === lastRank ? "q" : "";
      makeMove(`${sourceSquare}${targetSquare}${promotion}`, publish);
      return true;
    },
    [game, busy, makeMove, publish],
  );

  if (loadError) {
    return (
      <main className="container">
        <h1>AI Chess</h1>
        <p className="error" role="alert">{loadError}</p>
        <Link className="share" href="/">← Volver e iniciar otra partida</Link>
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

  const gameOver = game.isCheckmate || game.isDraw || game.isStalemate || game.status === 'FORFEIT' || game.status === 'ABORTED';

  return (
    <main className="container">
      <h1>AI Chess</h1>

      <div className="meta">
        {readOnly && <span className="badge badge-watch">👁 Modo espectador — solo lectura</span>}
        {realtimeEnabled && liveStatus && (
          <span className={`badge ${liveStatus === "ready" ? "badge-live" : ""}`}>
            ● {LIVE_LABEL[liveStatus]}
          </span>
        )}
        {!realtimeEnabled && <span className="badge badge-off">⚡ tiempo real deshabilitado (falta Portal apiKey)</span>}
      </div>

      <div className="board">
        <Chessboard
          options={{
            id: "board",
            position: game.fen,
            onPieceDrop: readOnly ? undefined : handleDrop,
            allowDragging: !readOnly && !gameOver,
          }}
        />
      </div>

      <p className="status">
        {gameOver ? "🏁 Partida terminada · " : "Turno: "}
        {!gameOver && <strong>{game.turn === "w" ? "Blancas" : "Negras"}</strong>}
        {!gameOver && " · "}
        <strong>{STATUS_LABEL[game.status]}</strong>
      </p>

      {game.outcome && (
        <p className="loading">
          {game.outcome.kind === "FORFEIT" && game.outcome.loser
            ? `${game.outcome.loser === "white" ? "Blancas" : "Negras"} pierden: `
            : ""}
          {game.outcome.reason}
        </p>
      )}

      {moveError && (
        <p className="error" role="alert">{moveError}</p>
      )}

      <h2>PGN de la partida</h2>
      <pre className="pgn">{game.pgn || "(sin jugadas aún)"}</pre>

      {readOnly ? (
        <p>
          <Link className="share" href={`/game/${gameId}`}>▶ Jugar esta partida</Link>
        </p>
      ) : (
        <p>
          <Link className="share" href={`/game/${gameId}/watch`}>👁 Compartir vista de espectador</Link>
        </p>
      )}
    </main>
  );
}

/** Capa de tiempo real: solo se monta si existe el cliente de Portal. */
function RealtimeGame(props: Omit<BoardPanelProps, "realtimeEnabled" | "publish" | "liveStatus">) {
  const { send, status } = useChannel<GameChannelContent>({
    channelId: gameChannelId(props.gameId),
    onMessage: props.engine.onChannelMessage,
    history: 10,
  });

  const publish = useCallback(
    (state: GameSnapshot) => {
      // El snapshot del árbitro tal cual, sin legalMoves (ver lib/portal.ts).
      const { legalMoves: _omit, ...slim } = state as GameState;
      return send({ content: { kind: "game-state", state: slim } });
    },
    [send],
  );

  return (
    <BoardPanel
      {...props}
      publish={publish}
      liveStatus={status}
      realtimeEnabled
    />
  );
}

/**
 * Vista compartida jugador/espectador. readOnly desactiva el drag&drop.
 * Sin NEXT_PUBLIC_PORTAL_API_KEY degrada a REST puro con aviso visible.
 */
export default function GameView({ gameId, readOnly }: { gameId: string; readOnly: boolean }) {
  const engine = useGameEngine(gameId);

  if (!portalClient) {
    return <BoardPanel engine={engine} gameId={gameId} readOnly={readOnly} realtimeEnabled={false} />;
  }

  return (
    <PortalProvider client={portalClient}>
      <RealtimeGame engine={engine} gameId={gameId} readOnly={readOnly} />
    </PortalProvider>
  );
}
