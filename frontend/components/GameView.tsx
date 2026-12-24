"use client";

import { useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import Advantage from "./Advantage";
import Board from "./board/Board";
import Loading from "./Loading";
import PgnLinks from "./PgnLinks";
import ReplayControls from "./ReplayControls";
import ScoreSheet from "./ScoreSheet";
import { useAccount } from "@/lib/account";
import type { GamePause, GameSnapshot } from "@/lib/api";
import { formatDate, formatTime, formatWhen, illegalMoves, MODE_LABEL, STATUS_LABEL } from "@/lib/labels";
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

type Side = "white" | "black";

const PROMOTIONS = [
  ["q", "Dama"],
  ["r", "Torre"],
  ["b", "Alfil"],
  ["n", "Caballo"],
] as const;

/** `mine`: quien mira puede reanudarla. */
function pauseText(pause: GamePause, model: string, inTournament: boolean, mine: boolean): string {
  const causes = {
    QUOTA: `${model} se quedó sin cuota.`,
    PROVIDER: `El servicio de ${model} no responde.`,
    RESTART: "El servidor se reinició.",
    TIME: "Llegó al tiempo máximo de una sesión.",
    MANUAL: "El torneo está en pausa.",
    LIMIT: mine ? "Ya jugaste tus partidas de hoy." : "Quien la juega llegó a sus partidas de hoy.",
  };
  const why = causes[pause.reason];
  if (inTournament) return `${why} La partida está guardada y el torneo la reanudará.`;
  if (!mine) return `${why} La partida está guardada.`;
  if (pause.reason === "LIMIT") {
    return `${why} La partida está guardada: reanúdala ${pause.retryAt ? formatWhen(pause.retryAt) : "mañana"}, o ya si guardas tus claves en Cuenta.`;
  }
  if (!pause.providerId) return `${why} La partida está guardada y puedes reanudarla ya.`;
  const when = pause.retryAt
    ? `Podrás reanudarla a partir del ${formatDate(pause.retryAt)}.`
    : "Puedes reanudarla más tarde.";
  return `${why} La partida está guardada. ${when}`;
}

/** Cómo terminó, en una frase. `you` es el color de quien mira, si jugó contra una IA. */
function resultText(game: GameSnapshot, names: Record<Side, string>, you?: Side): string {
  const wins = (side: Side) => (side === you ? "Has ganado" : `Gana ${names[side]}`);
  if (game.isCheckmate) return `Jaque mate. ${wins(game.turn === "b" ? "white" : "black")}.`;
  const loser = game.outcome?.loser ?? "white";
  const winner = loser === "white" ? "black" : "white";
  if (game.status === "RESIGNED") return loser === you ? `Te has rendido. ${wins(winner)}.` : `${wins(winner)} por abandono.`;
  if (game.status === "FORFEIT") {
    const proposed = illegalMoves(game.outcome?.rejected);
    return `${wins(winner)}: ${names[loser]} agotó sus intentos sin dar una jugada válida.${proposed && ` Propuso ${proposed}.`}`;
  }
  if (game.outcome?.kind === "ADJUDICATED") {
    const { winner: decided = "draw", rule } = game.outcome;
    const result = decided === "draw" ? "Tablas" : wins(decided);
    return rule === "ADVANTAGE"
      ? `${result} por decisión de Stockfish: mantuvo una ventaja de 10 peones o más.`
      : `${result} por decisión de Stockfish, al llegar al máximo de jugadas.`;
  }
  if (game.status === "ABORTED") {
    const reason = game.outcome?.reason ?? "";
    if (reason.startsWith("move limit")) return "Terminada sin resultado: llegó al máximo de jugadas.";
    if (reason.startsWith("time limit")) return "Terminada sin resultado: llegó al tiempo máximo."; // hasta la Etapa 12
    return "Partida detenida, sin resultado.";
  }
  return `${STATUS_LABEL[game.status]}.`;
}

/**
 * Entrada por teclado: alternativa accesible a mover piezas en el tablero. Sigue
 * en pantalla en el turno rival para no perder el foco ni mover el panel.
 */
function MoveInput({ waiting, onSubmit }: { waiting: boolean; onSubmit: (move: string) => Promise<boolean> }) {
  const [text, setText] = useState("");
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!waiting && text.trim() && (await onSubmit(text.trim()))) setText("");
  };
  return (
    <form className="move-input" onSubmit={submit}>
      <label htmlFor="jugada">Escribir jugada</label>
      <input id="jugada" value={text} onChange={(e) => setText(e.target.value)} placeholder="Nf3 o g1f3" maxLength={7} autoComplete="off" spellCheck={false} />
      <button type="submit" disabled={waiting || !text.trim()}>Mover</button>
    </form>
  );
}

/**
 * Vista compartida jugador/espectador. Ambos escuchan el WebSocket del backend;
 * ninguno publica. readOnly desactiva mover piezas.
 */
export default function GameView({ gameId, readOnly }: { gameId: string; readOnly: boolean }) {
  const { game, moves, sending, loadError, actionError, busy, loopRunning, wait, analyzing, makeMove, onLiveMessage, stop, resign, resume, analyse } = useGame(gameId);
  const liveStatus = useGameLive(gameId, onLiveMessage);
  const { nameOf } = useProviders();
  const { userId, profile } = useAccount();
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  const [resigning, setResigning] = useState(false);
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

  // Hasta saber de quién es la sesión no se sabe si la partida es suya ni cómo girar el tablero.
  if (!game || !moves || !position || userId === undefined) {
    return (
      <main className="page">
        <Loading>Cargando partida…</Loading>
      </main>
    );
  }

  const over = isOver(game);
  const isAIGame = Boolean(game.whiteProviderId && game.blackProviderId);
  const versusAI = !isAIGame && Boolean(game.whiteProviderId || game.blackProviderId);
  // Las partidas con IA son de quien las creó; las que no tienen dueño, del administrador.
  const mine = game.ownerId ? game.ownerId === userId : Boolean(profile?.admin);
  const inCharge = mine && !game.tournamentId && (isAIGame || versusAI);
  const watching = readOnly || (versusAI && !mine);
  const you: Side | undefined = watching || !versusAI ? undefined : game.whiteProviderId ? "black" : "white";
  const human = (side: Side) => (side === you ? "Tú" : versusAI ? "Jugador" : side === "white" ? "Blancas" : "Negras");
  const names = { white: nameOf(game.whiteProviderId, human("white")), black: nameOf(game.blackProviderId, human("black")) };
  const reviewing = ply < total;
  const turn = total % 2 ? "b" : "w";
  const participating = !watching && !isAIGame && !over && !game.pause;
  const canMove = participating && !busy && !loopRunning && !reviewing && (!you || you[0] === turn);
  const last = moves[ply - 1];
  const toMove = ply % 2 ? "negras" : "blancas";

  const play = (from: string, to: string) => {
    if (position.promotions.has(from + to)) setPromotion({ from, to });
    else void makeMove(from + to);
  };

  const analysis = game.analysis;
  const analyzed = analysis?.evals.length ?? 0;
  const fullyAnalyzed = analyzed === total + 1;

  const player = (side: Side) => {
    const color = side === "white" ? "w" : "b";
    const onTurn = !over && !game.pause && turn === color;
    let activity = "";
    if (onTurn && (loopRunning || (sending && versusAI))) {
      activity = wait
        ? `${wait.reason === "QUOTA" ? "Espera cuota" : "Reintenta la conexión"} hasta las ${formatTime(wait.until)}`
        : "Pensando";
    } else if (onTurn) activity = side === you ? "Tu turno" : "Le toca mover";
    else if (over && fullyAnalyzed && analysis) {
      const { moves: played, accuracy, blunders } = analysis[side];
      const errors = blunders === 1 ? "1 error grave" : `${blunders || "sin"} errores graves`;
      if (played) activity = `Precisión ${Math.round(accuracy)} %, ${errors}`;
    }
    return (
      <div key={side} className="player" data-turn={onTurn || undefined}>
        <span className="swatch" data-color={color} aria-hidden="true" />
        <span className="player-name">{names[side]}</span>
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
        {names.white} contra {names.black}
      </h1>

      <div className="game-board">
        <Board
          fen={position.fen}
          lastMove={position.lastMove}
          check={position.check}
          targets={position.targets}
          orientation={you === "black" ? "b" : "w"}
          onMove={canMove ? play : undefined}
          label={`Tablero. ${last ? `Última jugada: ${last}. ` : ""}${over && !reviewing ? resultText(game, names, you) : `Mueven ${toMove}.`}`}
          tools={total > 0 && <ReplayControls moves={moves} ply={ply} playing={playing} onGo={go} onTogglePlay={togglePlay} />}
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
          {/* Como en el tablero: quien juega abajo, abajo. */}
          {(you === "black" ? (["white", "black"] as const) : (["black", "white"] as const)).map(player)}
        </div>

        <div aria-live="polite">
          {over && <p className="notice">{resultText(game, names, you)}</p>}
          {!over && !sending && game.status === "CHECK" && <p className="notice notice-check">Jaque</p>}
          {game.pause && !over && <p className="notice">{pauseText(game.pause, nameOf(game.pause.providerId), Boolean(game.tournamentId), inCharge)}</p>}
          {actionError && <p className="error" role="alert">{actionError}</p>}
        </div>

        {analysis && total > 0 && <Advantage analysis={analysis} moves={moves} ply={ply} live={!over} onSelect={go} />}
        <ScoreSheet moves={moves} evals={analysis?.evals} ply={ply} onSelect={go} />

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

        {participating && <MoveInput waiting={!canMove} onSubmit={makeMove} />}

        <div className="actions">
          {game.pause && !over && inCharge && <button type="button" className="primary" onClick={resume}>Reanudar</button>}
          {((loopRunning && isAIGame) || game.pause) && !over && inCharge && <button type="button" onClick={stop}>Detener partida</button>}
          {you && !over && !game.pause && !resigning && <button type="button" onClick={() => setResigning(true)}>Rendirse</button>}
          {you && !over && !game.pause && resigning && (
            <>
              <span>¿Rendirte?</span>
              <button type="button" onClick={() => { setResigning(false); void resign(); }}>Rendirme</button>
              <button type="button" autoFocus onClick={() => setResigning(false)}>Seguir jugando</button>
            </>
          )}
          {game.tournamentId && <Link className="button" href={`/tournaments/${game.tournamentId}`}>Ver torneo</Link>}
          {over && !game.tournamentId && <Link className="button primary" href="/">Nueva partida</Link>}
          {over && total > 0 && !fullyAnalyzed && (
            <button type="button" disabled={analyzing} onClick={analyse}>
              {analyzing ? `Analizando ${Math.max(0, analyzed - 1)} de ${total}` : "Analizar con Stockfish"}
            </button>
          )}
          {!watching && !resigning && <Link href={`/game/${gameId}/watch`}>Vista de espectador</Link>}
          {readOnly && !isAIGame && (mine || !versusAI) && !over && <Link href={`/game/${gameId}`}>Jugar esta partida</Link>}
        </div>
        {total > 0 && <PgnLinks gameId={gameId} />}
      </aside>
    </main>
  );
}
