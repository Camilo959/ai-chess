"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Chessboard, type PieceDropHandlerArgs } from "react-chessboard";
import { getAIProviders, getGame, resumeAILoop, sendMove, stopAILoop, type GamePause, type GameSnapshot } from "@/lib/api";
import { useGameLive, type LiveMessage, type LiveStatus } from "@/lib/live";
import { formatDate, MODE_LABEL, STATUS_LABEL } from "@/lib/labels";

const LIVE_LABEL: Record<LiveStatus, string> = {
  connecting: "conectando…",
  live: "en vivo",
  reconnecting: "reconectando…",
  offline: "sin tiempo real",
};

function isOver(g: GameSnapshot): boolean {
  return g.isCheckmate || g.isDraw || g.isStalemate || g.status === "FORFEIT" || g.status === "ABORTED";
}

function pauseText(pause: GamePause, model: string): string {
  if (pause.reason === "RESTART") return "El servidor se reinició. La partida está guardada y puedes reanudarla ya.";
  const why =
    pause.reason === "QUOTA"
      ? `${model} se quedó sin cuota.`
      : `El servicio de ${model} no responde.`;
  const when = pause.retryAt ? `Se podrá reanudar a partir del ${formatDate(pause.retryAt)}.` : "Puedes reanudarla más tarde.";
  return `${why} La partida está guardada. ${when}`;
}

/**
 * Motor de sincronización de una partida, compartido por jugador y espectador.
 *
 * Reglas del WebSocket (entrada NO confiable — el árbitro es el REST):
 * - Versión = moveHistory.length del snapshot.
 * - Evento con versión exactamente known+1 → se pinta directamente.
 * - Misma versión con estado distinto → desenlace administrativo (FORFEIT/ABORTED) o pausa.
 * - Versión <= known (eco de la propia jugada, snapshot al reconectar) → se ignora.
 * - Salto sospechoso (> known+1, p. ej. tras una reconexión) → se pide
 *   verificación al árbitro con GET /games/:id.
 */
function useGameEngine(gameId: string) {
  const [game, setGame] = useState<GameSnapshot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loopRunning, setLoopRunning] = useState(false);
  const knownRef = useRef<GameSnapshot | null>(null);
  const busyRef = useRef(false);
  const verifyingRef = useRef(false);

  const apply = useCallback((next: GameSnapshot) => {
    knownRef.current = next;
    setGame(next);
    // aiLoopRunning no viene en las respuestas a jugadas manuales.
    if (next.aiLoopRunning !== undefined) setLoopRunning(next.aiLoopRunning);
    if (isOver(next)) setLoopRunning(false);
  }, []);

  // Estado inicial siempre autoritario desde GET /games/:id (el WS también
  // envía el snapshot al conectar; el que llegue primero gana por versión).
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
      // el próximo mensaje del WS reintentará la verificación.
    } finally {
      verifyingRef.current = false;
    }
  }, [gameId, apply]);

  const onLiveMessage = useCallback(
    (msg: LiveMessage) => {
      const incoming = msg.state;
      if (!incoming || !Array.isArray(incoming.moveHistory)) return;
      if (incoming.aiLoopRunning !== undefined) setLoopRunning(incoming.aiLoopRunning);
      const known = knownRef.current;
      if (!known) return; // el GET inicial manda

      const version = incoming.moveHistory.length;
      const knownVersion = known.moveHistory.length;
      if (version === knownVersion && incoming.status !== known.status) return apply(incoming);
      if (version <= knownVersion) return;
      if (version === knownVersion + 1) apply(incoming);
      else void verifyWithReferee();
    },
    [apply, verifyWithReferee],
  );

  /** Envía la jugada al árbitro; el backend la difunde a los espectadores. */
  const makeMove = useCallback(
    (uci: string) => {
      const known = knownRef.current;
      if (!known || busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      setMoveError(null);

      sendMove(known.id, uci)
        .then(apply)
        .catch((err) => setMoveError(err instanceof Error ? err.message : "Error inesperado"))
        .finally(() => {
          busyRef.current = false;
          setBusy(false);
        });
    },
    [apply],
  );

  /** Corte manual del loop IA; el desenlace ABORTED llega por el WS. */
  const stopLoop = useCallback(async () => {
    setMoveError(null);
    try {
      await stopAILoop(gameId);
      setLoopRunning(false);
    } catch (err) {
      setMoveError(err instanceof Error ? err.message : "Error inesperado");
    }
  }, [gameId]);

  /** Reanuda la partida en pausa; el nuevo estado llega por el WS. */
  const resumeLoop = useCallback(async () => {
    setMoveError(null);
    try {
      await resumeAILoop(gameId);
    } catch (err) {
      setMoveError(err instanceof Error ? err.message : "Error inesperado");
    }
  }, [gameId]);

  return { game, loadError, moveError, busy, loopRunning, makeMove, onLiveMessage, stopLoop, resumeLoop };
}

/** id → nombre visible del modelo. */
function useProviderNames(): Record<string, string> {
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    getAIProviders()
      .then((r) => setNames(Object.fromEntries(r.providers.map((p) => [p.id, p.displayName]))))
      .catch(() => {});
  }, []);
  return names;
}

interface BoardPanelProps {
  engine: ReturnType<typeof useGameEngine>;
  gameId: string;
  readOnly: boolean;
  liveStatus: LiveStatus;
}

function BoardPanel({ engine, gameId, readOnly, liveStatus }: BoardPanelProps) {
  const { game, loadError, moveError, busy, loopRunning, makeMove, stopLoop, resumeLoop } = engine;
  const names = useProviderNames();

  const handleDrop = useCallback(
    ({ piece, sourceSquare, targetSquare }: PieceDropHandlerArgs): boolean => {
      if (!game || busy || !targetSquare) return false;

      const isPawn = piece.pieceType[1] === "P";
      const lastRank = piece.pieceType[0] === "w" ? "8" : "1";
      const promotion = isPawn && targetSquare[1] === lastRank ? "q" : "";
      makeMove(`${sourceSquare}${targetSquare}${promotion}`);
      return true;
    },
    [game, busy, makeMove],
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

  const gameOver = isOver(game);
  const isAIGame = Boolean(game.whiteProviderId && game.blackProviderId);
  const nameOf = (id?: string) => (id ? names[id] ?? id : "");

  return (
    <main className="container">
      <h1>AI Chess</h1>

      <div className="meta">
        {readOnly && <span className="badge badge-watch">👁 Modo espectador — solo lectura</span>}
        <span className={`badge ${liveStatus === "live" ? "badge-live" : liveStatus === "offline" ? "badge-off" : ""}`}>
          ● {LIVE_LABEL[liveStatus]}
        </span>
      </div>

      {isAIGame && (
        <p className="players">
          ⚪ <strong>{nameOf(game.whiteProviderId)}</strong> vs ⚫ <strong>{nameOf(game.blackProviderId)}</strong>
          {(loopRunning || game.pause) && !gameOver && (
            <button className="stop" onClick={stopLoop}>⏹ Detener partida IA</button>
          )}
        </p>
      )}

      {game.aiMode && <p className="loading">{MODE_LABEL[game.aiMode]}</p>}

      {game.pause && (
        <p className="status" role="status">
          {pauseText(game.pause, nameOf(game.pause.providerId))}{" "}
          <button onClick={resumeLoop}>▶ Reanudar</button>
        </p>
      )}

      <div className="board">
        <Chessboard
          options={{
            id: "board",
            position: game.fen,
            onPieceDrop: readOnly ? undefined : handleDrop,
            allowDragging: !readOnly && !gameOver && !loopRunning && !game.pause,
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
        !isAIGame && (
          <p>
            <Link className="share" href={`/game/${gameId}`}>▶ Jugar esta partida</Link>
          </p>
        )
      ) : (
        <p>
          <Link className="share" href={`/game/${gameId}/watch`}>👁 Compartir vista de espectador</Link>
        </p>
      )}
    </main>
  );
}

/**
 * Vista compartida jugador/espectador. readOnly desactiva el drag&drop.
 * Ambos escuchan el WebSocket del backend; ninguno publica.
 */
export default function GameView({ gameId, readOnly }: { gameId: string; readOnly: boolean }) {
  const engine = useGameEngine(gameId);
  const liveStatus = useGameLive(gameId, engine.onLiveMessage);
  return <BoardPanel engine={engine} gameId={gameId} readOnly={readOnly} liveStatus={liveStatus} />;
}
