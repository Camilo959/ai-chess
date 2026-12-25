"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Advantage from "./Advantage";
import Board from "./board/Board";
import Countdown from "./Countdown";
import DuelNotices from "./DuelNotices";
import Invite from "./Invite";
import Loading from "./Loading";
import PgnLinks from "./PgnLinks";
import ReplayControls from "./ReplayControls";
import ScoreSheet from "./ScoreSheet";
import Strategies from "./Strategies";
import { useAccount } from "@/lib/account";
import type { GamePause, GameSnapshot, Side } from "@/lib/api";
import { clockLabel, DELETED_LABEL, formatDate, formatTime, formatWhen, illegalMoves, MODE_LABEL, SIDE_LABEL, STATUS_LABEL } from "@/lib/labels";
import { useGameLive, type LiveStatus } from "@/lib/live";
import { describePosition } from "@/lib/position";
import { readSeat, saveSeat, type Seat } from "@/lib/seatStorage";
import { otherSide, useMyAI, useSeat } from "@/lib/seats";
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

/** Entre las IAs de dos personas, la partida sigue sola: solo se dice qué falta y cuándo. */
function aiDuelPauseText(pause: GamePause, names: Record<Side, string>, model: string): string {
  const who = pause.side ? names[pause.side] : "";
  const causes: Partial<Record<GamePause["reason"], string>> = {
    QUOTA: `La IA de ${who} se quedó sin cuota.`,
    PROVIDER: `El servicio de ${model}, la IA de ${who}, no responde.`,
    LIMIT: `${who} no tiene más partidas hoy.`,
    RESTART: "El servidor se reinició.",
  };
  const later = pause.retryAt && Date.parse(pause.retryAt) > Date.now();
  return `${causes[pause.reason] ?? "Descanso para dejar sitio a otras partidas."} Seguirá sola ${later ? formatWhen(pause.retryAt!) : "en cuanto se pueda"}. Si pasa 7 días sin jugadas, se cierra sin resultado.`;
}

/** Cómo se nombra a un bando en mitad de una frase. */
function mention(name: string): string {
  if (name === "Rival") return "tu rival";
  return Object.values(SIDE_LABEL).includes(name) ? name.toLowerCase() : name;
}

/** Cómo terminó, en una frase. `you` es el color de quien mira, si la jugó. */
function resultText(game: GameSnapshot, names: Record<Side, string>, you?: Side): string {
  const wins = (side: Side) => {
    if (side === you) return "Has ganado";
    return `${names[side] === SIDE_LABEL[side] ? "Ganan" : "Gana"} ${mention(names[side])}`;
  };
  if (game.isCheckmate) return `Jaque mate. ${wins(game.turn === "b" ? "white" : "black")}.`;
  const loser = game.outcome?.loser ?? "white";
  const winner = loser === "white" ? "black" : "white";
  if (game.status === "RESIGNED") return loser === you ? `Te has rendido. ${wins(winner)}.` : `${wins(winner)} por abandono.`;
  if (game.status === "TIMEOUT") {
    if (!game.outcome?.loser) return "Tablas: a un bando se le acabó el tiempo y al otro solo le quedaba el rey.";
    return loser === you ? `Se te acabó el tiempo. ${wins(winner)}.` : `${wins(winner)} por tiempo.`;
  }
  if (game.status === "ABANDONED") return loser === you ? `Estuviste demasiado tiempo sin conexión. ${wins(winner)}.` : `${wins(winner)} por desconexión del rival.`;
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
    if (reason === "cancelled by a player") return "Partida cancelada, sin resultado.";
    if (reason === "a player left before moving") return "Cancelada: alguien se fue antes de hacer su primera jugada.";
    if (reason === "no moves for too long") return "Sin resultado: pasó 7 días sin jugadas.";
    if (reason === "both players left") return "Sin resultado: el servidor se reinició y no volvió nadie.";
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

/** La revancha es otra partida, con los colores cambiados. Si se acuerda mientras se mira esta, lleva a ella. */
function useRematch(gameId: string, game: GameSnapshot | null, seat: Seat | null | undefined, follow: boolean) {
  const router = useRouter();
  const waiting = useRef(false);
  const loaded = Boolean(game && seat !== undefined);
  const rematchId = game?.duel?.rematchId;

  useEffect(() => {
    if (!loaded) return;
    if (!rematchId) {
      waiting.current = true;
      return;
    }
    if (seat) saveSeat(rematchId, { color: otherSide(seat.color), key: seat.key });
    if (seat && follow && waiting.current) router.push(`/game/${rematchId}`);
  }, [gameId, loaded, rematchId, seat, follow, router]);
}

/**
 * Vista compartida jugador/espectador. Ambos escuchan el WebSocket del backend;
 * ninguno publica. readOnly desactiva mover piezas.
 */
export default function GameView({ gameId, readOnly }: { gameId: string; readOnly: boolean }) {
  const { game, receivedAt, draw, rematch, moves, sending, loadError, actionError, busy, loopRunning, wait, analyzing, makeMove, onLiveMessage, stop, resign, resume, analyse } = useGame(gameId);
  const { nameOf } = useProviders();
  const { userId, profile } = useAccount();
  const seat = useSeat(gameId, Boolean(game?.duel), userId);
  const myAI = useMyAI(gameId, Boolean(game?.aiDuel), userId);
  const liveStatus = useGameLive(gameId, onLiveMessage, seat);
  useRematch(gameId, game, seat, !readOnly);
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
  if (!game || !moves || !position || userId === undefined || (game.duel && seat === undefined) || (game.aiDuel && myAI === undefined)) {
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
  const inCharge = mine && !game.tournamentId && !game.aiDuel && (isAIGame || versusAI);
  const { duel, aiDuel } = game;
  const openSide = duel?.openSide ?? aiDuel?.openSide;
  const waiting = Boolean(openSide) && !over;
  const watching = readOnly || Boolean(aiDuel) || (versusAI && !mine) || Boolean(duel && !seat);
  const you: Side | undefined = watching ? undefined : duel ? seat?.color : !versusAI ? undefined : game.whiteProviderId ? "black" : "white";
  const human = (side: Side) => (side === you ? "Tú" : versusAI ? "Jugador" : duel && you ? "Rival" : SIDE_LABEL[side]);
  const nameFor = (side: Side, providerId: string | undefined) => {
    if (!aiDuel) return nameOf(providerId, human(side));
    const player = aiDuel[side];
    return player ? player.alias ?? DELETED_LABEL : "Rival";
  };
  const names = { white: nameFor("white", game.whiteProviderId), black: nameFor("black", game.blackProviderId) };
  /** El lado de quien mira, aunque mueva su IA: va abajo. */
  const near = you ?? myAI?.color;
  const invite = seat?.invite ?? (myAI ? readSeat(gameId)?.invite : undefined);
  const reviewing = ply < total;
  const turn = total % 2 ? "b" : "w";
  const participating = !watching && !isAIGame && !over && !game.pause && !waiting;
  const canMove = participating && !busy && !loopRunning && !reviewing && (!you || you[0] === turn);
  // Entre personas, antes de que muevan las dos no hay nada que perder: se cancela.
  const canResign = myAI ? !over && !waiting : Boolean(you) && !over && !game.pause && (!duel || total >= 2);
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
    const onTurn = !over && !game.pause && !waiting && turn === color;
    // Hasta que el árbitro confirma la jugada, sigue corriendo el tiempo de quien la hizo.
    const ticking = Boolean(duel?.clock?.running) && game.turn === color;
    let activity = "";
    if (onTurn && (loopRunning || (sending && versusAI))) {
      activity = wait
        ? `${wait.reason === "QUOTA" ? "Espera cuota" : "Reintenta la conexión"} hasta las ${formatTime(wait.until)}`
        : "Pensando";
    } else if (waiting && openSide === side) activity = "Aún no ha entrado";
    else if (onTurn) activity = side === you ? "Tu turno" : "Le toca mover";
    else if (over && fullyAnalyzed && analysis) {
      const { moves: played, accuracy, blunders } = analysis[side];
      const errors = blunders === 1 ? "1 error grave" : `${blunders || "sin"} errores graves`;
      if (played) activity = `Precisión ${Math.round(accuracy)} %, ${errors}`;
    }
    return (
      <div key={side} className="player" data-turn={onTurn || undefined}>
        <span className="swatch" data-color={color} aria-hidden="true" />
        <span className="player-name">
          {names[side]}
          {aiDuel?.[side] && <span className="player-model">{nameOf(aiDuel[side].providerId)}</span>}
        </span>
        {duel?.clock && (
          <span className="clock time" role="timer" data-running={ticking || undefined}>
            <Countdown ms={duel.clock[side]} since={receivedAt} running={ticking} />
          </span>
        )}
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
          orientation={near === "black" ? "b" : "w"}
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
          <span className="live" data-status={over || game.pause || waiting || reviewing ? "over" : liveStatus}>
            {over ? "Terminada" : waiting ? "Falta el rival" : game.pause ? "En pausa" : reviewing ? "Repasando" : LIVE_LABEL[liveStatus]}
          </span>
          {game.aiMode && <span>{MODE_LABEL[game.aiMode]}</span>}
          {duel && <span>{clockLabel(duel.clock)}</span>}
        </p>

        <div className="players">
          {/* Como en el tablero: quien juega abajo, abajo. */}
          {(near === "black" ? (["white", "black"] as const) : (["black", "white"] as const)).map(player)}
        </div>

        <div aria-live="polite">
          {over && <p className="notice">{resultText(game, names, you)}</p>}
          {!over && !sending && game.status === "CHECK" && <p className="notice notice-check">Jaque</p>}
          {game.pause && !over && <p className="notice">
            {aiDuel
              ? aiDuelPauseText(game.pause, names, nameOf(game.pause.providerId))
              : pauseText(game.pause, nameOf(game.pause.providerId), Boolean(game.tournamentId), inCharge)}
          </p>}
          {duel && !over && <DuelNotices duel={duel} you={you} started={total >= 2} since={receivedAt} onDraw={draw} />}
          {duel && over && you && duel.rematchBy === otherSide(you) && !duel.rematchId && <p className="notice">Tu rival quiere la revancha.</p>}
          {actionError && <p className="error" role="alert">{actionError}</p>}
        </div>

        {waiting && near && invite && <Invite gameId={gameId} invite={invite} ai={Boolean(aiDuel)} />}
        {waiting && near && !invite && <p>Falta tu rival. El enlace para invitar está en el navegador donde creaste la partida.</p>}

        {aiDuel && <Strategies aiDuel={aiDuel} own={myAI?.strategy} />}

        {analysis && total > 0 && <Advantage analysis={analysis} moves={moves} ply={ply} live={!over} onSelect={go} />}
        {!waiting && <ScoreSheet moves={moves} evals={analysis?.evals} ply={ply} onSelect={go} />}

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
          {participating && duel && you && total >= 2 && !duel.drawOffer && !resigning && <button type="button" onClick={() => draw(true)}>Ofrecer tablas</button>}
          {duel && you && !over && total < 2 && <button type="button" onClick={resign}>Cancelar partida</button>}
          {myAI && waiting && <button type="button" onClick={resign}>Cancelar invitación</button>}
          {canResign && !resigning && <button type="button" onClick={() => setResigning(true)}>Rendirse</button>}
          {canResign && resigning && (
            <>
              <span>{myAI ? "Tu IA perderá la partida. ¿Rendirte?" : "¿Rendirte?"}</span>
              <button type="button" onClick={() => { setResigning(false); void resign(); }}>Rendirme</button>
              <button type="button" autoFocus onClick={() => setResigning(false)}>Seguir jugando</button>
            </>
          )}
          {game.tournamentId && <Link className="button" href={`/tournaments/${game.tournamentId}`}>Ver torneo</Link>}
          {over && duel?.ready && you && !duel.rematchId && (
            <button type="button" className="primary" disabled={duel.rematchBy === you} onClick={rematch}>
              {duel.rematchBy === you ? "Revancha pedida" : duel.rematchBy ? "Aceptar revancha" : "Pedir revancha"}
            </button>
          )}
          {duel?.rematchId && <Link className="button primary" href={`/game/${duel.rematchId}${seat ? "" : "/watch"}`}>Ir a la revancha</Link>}
          {over && !game.tournamentId && <Link className={duel?.ready ? "button" : "button primary"} href="/">Nueva partida</Link>}
          {over && total > 0 && !fullyAnalyzed && (
            <button type="button" disabled={analyzing} onClick={analyse}>
              {analyzing ? `Analizando ${Math.max(0, analyzed - 1)} de ${total}` : "Analizar con Stockfish"}
            </button>
          )}
          {!watching && !waiting && !resigning && <Link href={`/game/${gameId}/watch`}>Vista de espectador</Link>}
          {readOnly && !over && (duel ? seat : !isAIGame && (mine || !versusAI)) && <Link href={`/game/${gameId}`}>Jugar esta partida</Link>}
        </div>
        {total > 0 && <PgnLinks gameId={gameId} />}
      </aside>
    </main>
  );
}
