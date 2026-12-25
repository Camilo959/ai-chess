"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AIPlan from "./AIPlan";
import Board from "./board/Board";
import DailyGames from "./DailyGames";
import Loading from "./Loading";
import { useAccount } from "@/lib/account";
import { getGame, joinAIDuel, type GameSnapshot } from "@/lib/api";
import { loginAvailable } from "@/lib/auth";
import { SIDE_LABEL } from "@/lib/labels";
import { keepInvite, readSeat } from "@/lib/seatStorage";
import { otherSide } from "@/lib/seats";
import { useAIPlan } from "@/lib/useAIPlan";
import { isOver } from "@/lib/useGame";
import { gamesLeft, useProviders } from "@/lib/useProviders";

/** Lo que ve quien abre el enlace de un reto entre IAs: elige modelo y estrategia, y empieza. */
export default function ChallengeView({ gameId }: { gameId: string }) {
  const router = useRouter();
  const { userId, profile, error: accountError, signIn } = useAccount();
  const { providers, error: providersError, nameOf } = useProviders();
  const plan = useAIPlan();
  const [game, setGame] = useState<GameSnapshot | null>(null);
  const [invite, setInvite] = useState("");
  const [picked, setPicked] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    // Quien la creó y prueba su enlace va a su partida.
    if (readSeat(gameId)) {
      router.replace(`/game/${gameId}`);
      return;
    }
    let stale = false;
    setInvite(keepInvite(gameId, window.location.hash.slice(1)));
    getGame(gameId)
      .then((g) => !stale && setGame(g))
      .catch((err) => !stale && setError(err instanceof Error ? err.message : "Error inesperado"));
    return () => {
      stale = true;
    };
  }, [gameId, router]);

  if (!game || userId === undefined) {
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

  const { aiDuel } = game;
  const side = aiDuel?.openSide;
  const rival = side && aiDuel?.[otherSide(side)];
  if (!side || !rival || !invite || isOver(game)) {
    return (
      <main className="page">
        <h1>Esta invitación ya no vale</h1>
        <p>
          {!aiDuel || (side && !invite && !isOver(game))
            ? "Al enlace le falta una parte. Pide que te lo envíen otra vez, entero."
            : side
              ? "Quien la envió la canceló."
              : "La partida ya tiene a sus dos jugadores."}
        </p>
        <p className="actions">
          {aiDuel?.ready && <Link className="button" href={`/game/${gameId}`}>Ver la partida</Link>}
          <Link className="button primary" href="/">Nueva partida</Link>
        </p>
      </main>
    );
  }

  const model = picked || providers[0]?.id || "";
  const left = gamesLeft(profile, providers, [model]);

  async function join() {
    setError(null);
    setJoining(true);
    try {
      await plan.settle();
      await joinAIDuel(gameId, invite, model, plan.strategy);
      router.replace(`/game/${gameId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error inesperado");
      setJoining(false);
    }
  }

  const problem = error ?? providersError ?? (userId && !profile ? accountError : null);
  return (
    <main className="page">
      <div className="game">
        <div className="game-board">
          <Board fen={game.fen} controls={false} orientation={side === "black" ? "b" : "w"} label="Tablero en la posición inicial" />
        </div>
        <section className="game-side pairing">
          <h1>{rival.alias ?? "Alguien"} reta a tu IA</h1>
          <p className="lede">Elige un modelo y dile cómo jugar. Después juegan solas las dos IAs.</p>
          <dl className="terms">
            <dt>IA rival</dt>
            <dd>{nameOf(rival.providerId)}</dd>
            <dt>Tu color</dt>
            <dd><span className="swatch" data-color={side[0]} aria-hidden="true" /> {SIDE_LABEL[side]}</dd>
          </dl>

          {userId ? (
            <>
              <div className="plan">
                <label htmlFor="modelo">Tu modelo</label>
                <select id="modelo" value={model} disabled={joining} onChange={(e) => setPicked(e.target.value)}>
                  {!providers.length && <option value="">Cargando modelos…</option>}
                  {providers.map((p) => (
                    <option key={p.id} value={p.id}>{p.displayName}</option>
                  ))}
                </select>
              </div>
              <AIPlan {...plan.fields} disabled={joining} />
              {problem && <p className="error" role="alert">{problem}</p>}
              <div className="actions">
                <button type="button" className="primary" onClick={join} disabled={joining || !model || !plan.ready || left === 0}>
                  {joining ? "Empezando…" : "Aceptar y empezar"}
                </button>
              </div>
              <DailyGames profile={profile} left={left} />
            </>
          ) : (
            <>
              <div className="actions">
                {loginAvailable && <button type="button" className="primary" onClick={signIn}>Entrar con GitHub</button>}
              </div>
              <p className="muted">
                {loginAvailable
                  ? "Hace falta una cuenta para usar las IAs. Al volver seguirás en esta invitación."
                  : "Este servidor no tiene configurado el inicio de sesión."}
              </p>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
