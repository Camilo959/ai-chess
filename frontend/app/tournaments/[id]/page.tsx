"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import CrossTable from "@/components/CrossTable";
import Loading from "@/components/Loading";
import { useAccount } from "@/lib/account";
import type { Tournament, TournamentPairing } from "@/lib/api";
import { formatDate, formatWhen, leaders, MODE_LABEL, ROUNDS_LABEL, STATUS_LABEL, TOURNAMENT_LABEL, WINNER_LABEL } from "@/lib/labels";
import { useProviders } from "@/lib/useProviders";
import { useTournament } from "@/lib/useTournament";

function pairingLabel(p: TournamentPairing, playing: boolean): string {
  if (p.winner) return WINNER_LABEL[p.winner];
  if (playing) return "En juego";
  if (!p.status || p.status === "ACTIVE") return "Pendiente";
  if (p.pause?.reason === "QUOTA") return "Espera cuota";
  return STATUS_LABEL[p.status];
}

/** Qué está pasando ahora mismo, en una frase. */
function Now({ tournament, nameOf }: { tournament: Tournament; nameOf: (id: string | undefined) => string }) {
  const { status, currentGameId, waitingUntil, pairings } = tournament;
  const first = leaders(tournament).map(nameOf);
  const current = pairings.find((p) => p.gameId && p.gameId === currentGameId);
  if (current) {
    return (
      <p className="notice">
        {nameOf(current.white)} contra {nameOf(current.black)}. <Link href={`/game/${currentGameId}/watch`}>Ver en directo</Link>
      </p>
    );
  }
  if (waitingUntil) return <p className="notice">Los modelos que faltan por jugar no tienen cuota. Continúa solo {formatWhen(waitingUntil)}.</p>;
  if (status === "PAUSED") return <p className="notice">El torneo está en pausa. Al reanudarlo sigue donde estaba.</p>;
  if (status === "FINISHED" && first.length > 0) {
    return <p className="notice">{first.length > 1 ? `Empate en cabeza: ${new Intl.ListFormat("es").format(first)}.` : `${first[0]} gana el torneo.`}</p>;
  }
  return null;
}

/** Un torneo: situación, tabla cruzada y partidas. */
export default function TournamentPage() {
  const { id } = useParams<{ id: string }>();
  const { nameOf } = useProviders();
  const { tournament, error, busy, act } = useTournament(id);
  const { profile } = useAccount();
  const [cancelling, setCancelling] = useState(false);

  if (!tournament) {
    return (
      <main className="page">
        {error ? <p className="error" role="alert">{error}</p> : <Loading>Cargando torneo…</Loading>}
        {error && <p><Link href="/tournaments">Ver todos los torneos</Link></p>}
      </main>
    );
  }

  const { status, pairings } = tournament;
  const played = pairings.filter((p) => p.winner).length;
  const inCharge = profile?.admin && (status === "RUNNING" || status === "PAUSED");

  return (
    <main className="page">
      <h1>Torneo del {formatDate(tournament.createdAt)}</h1>

      <div className="tournament-head">
        <p className="game-meta">
          <span className="live" data-status={status === "RUNNING" ? "live" : "over"}>{TOURNAMENT_LABEL[status]}</span>
          <span>{played} de {pairings.length} partidas</span>
          <span>{ROUNDS_LABEL[tournament.rounds]}</span>
          <span>{MODE_LABEL[tournament.mode]}</span>
        </p>
        <div aria-live="polite"><Now tournament={tournament} nameOf={nameOf} /></div>
        {error && <p className="error" role="alert">{error}</p>}
        {inCharge && (
          <div className="actions">
            {cancelling ? (
              <>
                <span>¿Cancelar para siempre? Las partidas jugadas se conservan.</span>
                <button type="button" disabled={busy} onClick={() => { setCancelling(false); void act("cancel"); }}>Cancelar torneo</button>
                <button type="button" autoFocus onClick={() => setCancelling(false)}>Volver</button>
              </>
            ) : (
              <>
                {status === "RUNNING" ? (
                  <button type="button" disabled={busy} onClick={() => act("pause")}>Pausar</button>
                ) : (
                  <button type="button" className="primary" disabled={busy} onClick={() => act("resume")}>Reanudar</button>
                )}
                <button type="button" className="plain" disabled={busy} onClick={() => setCancelling(true)}>Cancelar torneo</button>
              </>
            )}
          </div>
        )}
      </div>

      <section className="recent">
        <h2>Clasificación</h2>
        <CrossTable tournament={tournament} nameOf={nameOf} />
      </section>

      <section className="recent">
        <h2>Partidas</h2>
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th>Ronda</th>
                <th>Blancas</th>
                <th>Negras</th>
                <th>Resultado</th>
                <th className="num">Jugadas</th>
                <th><span className="visually-hidden">Abrir</span></th>
              </tr>
            </thead>
            <tbody>
              {pairings.map((p) => (
                <tr key={`${p.round}-${p.white}-${p.black}`}>
                  <td>{p.round}</td>
                  <td data-won={p.winner === "white" || undefined}>{nameOf(p.white)}</td>
                  <td data-won={p.winner === "black" || undefined}>{nameOf(p.black)}</td>
                  <td>{pairingLabel(p, p.gameId !== undefined && p.gameId === tournament.currentGameId)}</td>
                  <td className="num">{p.moveCount ? Math.ceil(p.moveCount / 2) : "—"}</td>
                  <td>{p.gameId && <Link href={`/game/${p.gameId}/watch`}>Ver partida</Link>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
