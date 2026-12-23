"use client";

import { useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import Advantage from "./Advantage";
import Board from "./board/Board";
import PgnLinks from "./PgnLinks";
import ReplayControls from "./ReplayControls";
import ScoreSheet from "./ScoreSheet";
import type { GamePause, GameSnapshot } from "@/lib/api";
import { formatDate, formatTime, illegalMoves, MODE_LABEL, STATUS_LABEL } from "@/lib/labels";
import { useGameLive, type LiveStatus } from "@/lib/live";
import { describePosition } from "@/lib/position";
import { isOver, useGame } from "@/lib/useGame";
import { useProviders } from "@/lib/useProviders";
import { usePastNotes, useReplay } from "@/lib/useReplay";

const LIVE_LABEL: Record<LiveStatus, string> = {
  connecting: "Conectando",
  live: "En directo",
  reconnecting: "Reconectando",
  offline: "Sin conexión en directo",
};

const PROMOTIONS = [
  ["q", "Dama"],
  ["r", "Torre"],
  ["b", "Alfil"],
  ["n", "Caballo"],
] as const;

function pauseText(pause: GamePause, model: string): string {
  if (pause.reason === "RESTART") return "El servidor se reinició. La partida está guardada y puedes reanudarla ya.";
  const why = pause.reason === "QUOTA" ? `${model} se quedó sin cuota.` : `El servicio de ${model} no responde.`;
  const when = pause.retryAt
    ? `Podrás reanudarla a partir del ${formatDate(pause.retryAt)}.`
    : "Puedes reanudarla más tarde.";
  return `${why} La partida está guardada. ${when}`;
}

/** Cómo terminó, en una frase. */
function resultText(game: GameSnapshot, nameOf: (id: string | undefined, human?: string) => string): string {
  const white = nameOf(game.whiteProviderId, "Blancas");
  const black = nameOf(game.blackProviderId, "Negras");
  if (game.isCheckmate) return `Jaque mate. Gana ${game.turn === "b" ? white : black}.`;
  if (game.status === "FORFEIT") {
    const [winner, loser] = game.outcome?.loser === "white" ? [black, white] : [white, black];
    const proposed = illegalMoves(game.outcome?.rejected);
    return `Gana ${winner}: ${loser} agotó sus intentos sin dar una jugada válida.${proposed && ` Propuso ${proposed}.`}`;
  }
  if (game.outcome?.kind === "ADJUDICATED") {
    const { winner, rule } = game.outcome;
    const result = winner === "draw" ? "Tablas" : `Gana ${winner === "white" ? white : black}`;
    return rule === "ADVANTAGE"
      ? `${result} por decisión de Stockfish: mantuvo una ventaja de 10 peones o más.`
      : `${result} por decisión de Stockfish, al llegar al máximo de jugadas.`;
  }
  if (game.status === "ABORTED") {
    const reason = game.outcome?.reason ?? "";
    if (reason.startsWith("move limit")) return "Terminada sin resultado: llegó al máximo de jugadas.";
    if (reason.startsWith("time limit")) return "Terminada sin resultado: llegó al tiempo máximo.";
    return "Partida detenida, sin resultado.";
  }
  return `${STATUS_LABEL[game.status]}.`;
}

/** Entrada por teclado: alternativa accesible a mover piezas en el tablero. */
function MoveInput({ busy, onSubmit }: { busy: boolean; onSubmit: (move: string) => Promise<boolean> }) {
  const [text, setText] = useState("");
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (text.trim() && (await onSubmit(text.trim()))) setText("");
  };
  return (
    <form className="move-input" onSubmit={submit}>
      <label htmlFor="jugada">Escribir jugada</label>
      <input id="jugada" value={text} onChange={(e) => setText(e.target.value)} placeholder="Nf3 o g1f3" maxLength={7} autoComplete="off" spellCheck={false} />
      <button type="submit" disabled={busy || !text.trim()}>Mover</button>
    </form>
  );
}

/**
 * Vista compartida jugador/espectador. Ambos escuchan el WebSocket del backend;
 * ninguno publica. readOnly desactiva mover piezas.
 */
export default function GameView({ gameId, readOnly }: { gameId: string; readOnly: boolean }) {
  const { game, loadError, actionError, busy, loopRunning, wait, analyzing, makeMove, onLiveMessage, stop, resume, analyse } = useGame(gameId);
  const liveStatus = useGameLive(gameId, onLiveMessage);
  const { nameOf } = useProviders();
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  const moves = game?.moveHistory;
  const total = moves?.length ?? 0;
  const { ply, playing, go, togglePlay } = useReplay(total);
  const past = usePastNotes(gameId, ply, total);
  const position = useMemo(() => (moves ? describePosition(moves.slice(0, ply)) : null), [moves, ply]);

  if (loadError) {
    return (
      <main className="page">
        <h1>No se pudo abrir la partida</h1>
        <p className="error" role="alert">{loadError}</p>
        <p><Link href="/">Empezar otra partida</Link></p>
      </main>
    );
  }

  if (!game || !position) {
    return (
      <main className="page">
        <p className="muted">Cargando partida…</p>
      </main>
    );
  }

  const over = isOver(game);
  const isAIGame = Boolean(game.whiteProviderId && game.blackProviderId);
  const reviewing = ply < total;
  const canMove = !readOnly && !over && !loopRunning && !game.pause && !isAIGame && !reviewing;
  const last = game.moveHistory[ply - 1];
  const toMove = ply % 2 ? "negras" : "blancas";

  const play = (from: string, to: string) => {
    if (position.promotions.has(from + to)) setPromotion({ from, to });
    else void makeMove(from + to);
  };

  const analysis = game.analysis;
  const analyzed = analysis?.evals.length ?? 0;
  const fullyAnalyzed = analyzed === total + 1;

  const player = (color: "w" | "b", id: string | undefined) => {
    const onTurn = !over && !game.pause && game.turn === color;
    let activity = "";
    if (onTurn && loopRunning) {
      activity = wait
        ? `${wait.reason === "QUOTA" ? "Espera cuota" : "Reintenta la conexión"} hasta las ${formatTime(wait.until)}`
        : "Pensando";
    } else if (onTurn) activity = "Le toca mover";
    else if (over && fullyAnalyzed && analysis) {
      const { moves: played, accuracy, blunders } = color === "w" ? analysis.white : analysis.black;
      const errors = blunders === 1 ? "1 error grave" : `${blunders || "sin"} errores graves`;
      if (played) activity = `Precisión ${Math.round(accuracy)} %, ${errors}`;
    }
    return (
      <div className="player" data-turn={onTurn || undefined}>
        <span className="swatch" data-color={color} aria-hidden="true" />
        <span className="player-name">{nameOf(id, color === "w" ? "Blancas" : "Negras")}</span>
        {(activity || (!over && !game.pause)) && <span className="player-activity">{activity}</span>}
      </div>
    );
  };

  const note = reviewing ? past.noteAt(ply) : game.lastNote;
  const attempts = note?.rejected?.length ?? 0;
  const proposed = illegalMoves(note?.rejected);

  return (
    <main className="page game">
      <h1 className="visually-hidden">
        {nameOf(game.whiteProviderId, "Blancas")} contra {nameOf(game.blackProviderId, "Negras")}
      </h1>

      <div className="game-board">
        <Board
          fen={position.fen}
          lastMove={position.lastMove}
          check={position.check}
          targets={position.targets}
          onMove={canMove && !busy ? play : undefined}
          label={`Tablero. ${last ? `Última jugada: ${last}. ` : ""}${over && !reviewing ? resultText(game, nameOf) : `Mueven ${toMove}.`}`}
          tools={total > 0 && <ReplayControls moves={game.moveHistory} ply={ply} playing={playing} onGo={go} onTogglePlay={togglePlay} />}
        />
        {promotion && canMove && (
          <div className="promotion" role="group" aria-label="Elegir pieza de promoción">
            <span>Coronar en</span>
            {PROMOTIONS.map(([code, name]) => (
              <button
                key={code}
                type="button"
                onClick={() => {
                  void makeMove(promotion.from + promotion.to + code);
                  setPromotion(null);
                }}
              >
                {name}
              </button>
            ))}
            <button type="button" className="plain" onClick={() => setPromotion(null)}>Cancelar</button>
          </div>
        )}
      </div>

      <aside className="game-side">
        <p className="game-meta">
          <span className="live" data-status={over || game.pause || reviewing ? "over" : liveStatus}>
            {over ? "Terminada" : game.pause ? "En pausa" : reviewing ? "Repasando" : LIVE_LABEL[liveStatus]}
          </span>
          {game.aiMode && <span>{MODE_LABEL[game.aiMode]}</span>}
        </p>

        <div className="players">
          {player("b", game.blackProviderId)}
          {player("w", game.whiteProviderId)}
        </div>

        <div aria-live="polite">
          {over && <p className="notice">{resultText(game, nameOf)}</p>}
          {!over && game.status === "CHECK" && <p className="notice notice-check">Jaque</p>}
          {game.pause && !over && <p className="notice">{pauseText(game.pause, nameOf(game.pause.providerId))}</p>}
          {actionError && <p className="error" role="alert">{actionError}</p>}
        </div>

        {analysis && total > 0 && <Advantage analysis={analysis} moves={game.moveHistory} ply={ply} live={!over} onSelect={go} />}
        <ScoreSheet moves={game.moveHistory} evals={analysis?.evals} ply={ply} onSelect={go} />

        {reviewing && past.failed && <p className="muted">No se pudieron cargar los razonamientos.</p>}
        {note && (note.reasoning || attempts > 0) && (
          <figure className="reasoning">
            <blockquote lang="es">{note.reasoning ?? "Sin explicación."}</blockquote>
            <figcaption>
              {nameOf(note.providerId)} sobre {note.san}
              {note.latencyMs !== undefined && `, ${(note.latencyMs / 1000).toLocaleString("es", { maximumFractionDigits: 1 })} s`}
              {attempts > 0 && `, tras ${attempts} ${attempts === 1 ? "intento rechazado" : "intentos rechazados"}`}
              {proposed && `: propuso ${proposed}`}
            </figcaption>
          </figure>
        )}

        {canMove && <MoveInput busy={busy} onSubmit={makeMove} />}

        <div className="actions">
          {game.pause && !over && <button type="button" className="primary" onClick={resume}>Reanudar</button>}
          {(loopRunning || game.pause) && !over && <button type="button" onClick={stop}>Detener partida</button>}
          {over && <Link className="button primary" href="/">Nueva partida</Link>}
          {over && total > 0 && !fullyAnalyzed && (
            <button type="button" disabled={analyzing} onClick={analyse}>
              {analyzing ? `Analizando ${Math.max(0, analyzed - 1)} de ${total}` : "Analizar con Stockfish"}
            </button>
          )}
          {!readOnly && <Link href={`/game/${gameId}/watch`}>Vista de espectador</Link>}
          {readOnly && !isAIGame && !over && <Link href={`/game/${gameId}`}>Jugar esta partida</Link>}
        </div>
        {total > 0 && <PgnLinks gameId={gameId} />}
      </aside>
    </main>
  );
}
