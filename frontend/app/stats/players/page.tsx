"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Loading from "@/components/Loading";
import RankingTabs from "@/components/RankingTabs";
import { useAccount } from "@/lib/account";
import { getPlayerRanking, type PlayerRating } from "@/lib/api";

/** Clasificación de personas: partidas de su IA, con su estrategia, contra la de otra. */
export default function PlayersPage() {
  const { profile } = useAccount();
  const [players, setPlayers] = useState<PlayerRating[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    getPlayerRanking()
      .then((r) => !stale && setPlayers(r.players))
      .catch((err) => !stale && setError(err instanceof Error ? err.message : "Error inesperado"));
    return () => {
      stale = true;
    };
  }, []);

  return (
    <main className="page">
      <h1>Personas</h1>
      <RankingTabs />

      {error && <p className="error" role="alert">{error}</p>}
      {!players && !error && <Loading>Cargando clasificación…</Loading>}
      {players?.length === 0 && (
        <p className="muted">
          Aún no ha terminado ninguna partida entre las IAs de dos personas. <Link href="/">Reta a alguien</Link>.
        </p>
      )}
      {players && players.length > 0 && (
        <>
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>Puesto</th>
                  <th>Persona</th>
                  <th className="num">ELO</th>
                  <th className="num">Partidas</th>
                  <th className="num">Ganadas</th>
                  <th className="num">Tablas</th>
                  <th className="num">Perdidas</th>
                </tr>
              </thead>
              <tbody>
                {players.map((p, i) => (
                  <tr key={p.alias}>
                    <td>{i + 1}</td>
                    <td className="strong">{p.alias}{p.alias === profile?.alias && " (tú)"}</td>
                    <td className="num nowrap"><strong>{p.elo}</strong> ±{p.margin}</td>
                    <td className="num">{p.games}</td>
                    <td className="num">{p.wins}</td>
                    <td className="num">{p.draws}</td>
                    <td className="num">{p.losses}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted table-note">
            Cuenta el resultado, sea cual sea el modelo elegido. El ELO parte de 1500; con pocas partidas es orientativo,
            y ± indica cuánto puede variar. Estas partidas no cambian la clasificación de los modelos.
          </p>
        </>
      )}
    </main>
  );
}
