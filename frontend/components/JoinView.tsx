"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Board from "./board/Board";
import Loading from "./Loading";
import { getGame, joinDuel, type GameSnapshot } from "@/lib/api";
import { clockLabel, SIDE_LABEL } from "@/lib/labels";
import { readSeat, saveSeat } from "@/lib/seatStorage";
import { isOver } from "@/lib/useGame";

/** Lo que ve quien abre un enlace de invitación. Entrar es siempre un gesto suyo. */
export default function JoinView({ gameId }: { gameId: string }) {
  const router = useRouter();
  const [game, setGame] = useState<GameSnapshot | null>(null);
  const [invite, setInvite] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    // Quien ya tiene sitio (también quien la creó y prueba su enlace) va a su partida.
    if (readSeat(gameId)) {
      router.replace(`/game/${gameId}`);
      return;
    }
    let stale = false;
    setInvite(window.location.hash.slice(1));
    getGame(gameId)
      .then((g) => !stale && setGame(g))
      .catch((err) => !stale && setError(err instanceof Error ? err.message : "Error inesperado"));
    return () => {
      stale = true;
    };
  }, [gameId, router]);

  async function join() {
    setError(null);
    setJoining(true);
    try {
      const { color, seat } = await joinDuel(gameId, invite);
      saveSeat(gameId, { color, key: seat });
      router.replace(`/game/${gameId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error inesperado");
      setJoining(false);
    }
  }

  if (!game) {
    return (
      <main className="page">
        {error ? (
          <>
            <h1>No se pudo abrir la invitación</h1>
            <p className="error" role="alert">{error}</p>
          </>
        ) : (
          <Loading>Cargando invitación…</Loading>
        )}
      </main>
    );
  }

  const side = game.duel?.openSide;
  if (!side || !invite || isOver(game)) {
    return (
      <main className="page">
        <h1>Esta invitación ya no vale</h1>
        <p>
          {!game.duel || (side && !invite && !isOver(game))
            ? "Al enlace le falta una parte. Pide que te lo envíen otra vez, entero."
            : side
              ? "Quien la envió canceló la partida."
              : "Otra persona ya la aceptó."}
        </p>
        <p className="actions">
          {game.duel?.ready && <Link className="button" href={`/game/${gameId}/watch`}>Ver la partida</Link>}
          <Link className="button primary" href="/">Nueva partida</Link>
        </p>
      </main>
    );
  }

  return (
    <main className="page">
      <div className="game">
        <div className="game-board">
          <Board fen={game.fen} controls={false} orientation={side === "black" ? "b" : "w"} label="Tablero en la posición inicial" />
        </div>
        <section className="game-side pairing">
          <h1>Te invitan a una partida</h1>
          <p className="lede">Jugarás contra la persona que te envió el enlace. No necesitas cuenta.</p>
          <dl className="terms">
            <dt>Tu color</dt>
            <dd><span className="swatch" data-color={side[0]} aria-hidden="true" /> {SIDE_LABEL[side]}</dd>
            <dt>Tiempo</dt>
            <dd>{clockLabel(game.duel?.clock)}</dd>
          </dl>
          <p className="muted">Si te desconectas más de 3 minutos, pierdes la partida.</p>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="actions">
            <button type="button" className="primary" onClick={join} disabled={joining}>{joining ? "Entrando…" : "Jugar"}</button>
          </div>
        </section>
      </div>
    </main>
  );
}
