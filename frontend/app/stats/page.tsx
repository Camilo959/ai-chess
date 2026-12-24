"use client";

import { useEffect, useState } from "react";
import Loading from "@/components/Loading";
import RankingTabs from "@/components/RankingTabs";
import { getStats, type AIMode, type GameStats, type ProviderStats } from "@/lib/api";
import { MODE_LABEL } from "@/lib/labels";
import { useProviders } from "@/lib/useProviders";

const MODES = Object.keys(MODE_LABEL) as AIMode[];
const decimal = (n: number) => n.toLocaleString("es", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Sobre partidas con resultado: las detenidas o en pausa no cuentan. */
function winRate(p: ProviderStats): string {
  const decided = p.wins + p.losses + p.draws;
  return decided === 0 ? "—" : `${Math.round((p.wins / decided) * 100)} %`;
}

/** Errores graves cada 100 jugadas: así se comparan modelos con distinto número de partidas. */
function blunderRate(p: ProviderStats): string {
  return p.analyzedMoves === 0 ? "—" : decimal((p.blunders / p.analyzedMoves) * 100);
}

/** Resultados, calidad de juego y telemetría por modelo, separables por modo. */
export default function StatsPage() {
  const { nameOf } = useProviders();
  const [stats, setStats] = useState<GameStats | null>(null);
  const [mode, setMode] = useState<AIMode | "">("guided");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stale = false; // al cambiar de modo, ignora la respuesta del anterior
    getStats(mode || undefined)
      .then((s) => {
        if (stale) return;
        setStats(s);
        setError(null);
      })
      .catch((err) => {
        if (!stale) setError(err instanceof Error ? err.message : "Error inesperado");
      });
    return () => {
      stale = true;
    };
  }, [mode]);

  // Por ELO; quien aún no tiene, al final y por número de partidas.
  const place = (id: string) => stats?.ratings.findIndex((r) => r.providerId === id) ?? -1;
  const ranked = [...(stats?.byProvider ?? [])].sort((a, b) => (place(a.providerId) + 1 || Infinity) - (place(b.providerId) + 1 || Infinity) || 0);
  const elo = (id: string) => {
    const rating = stats?.ratings[place(id)];
    return rating ? <><strong>{rating.elo}</strong> ±{rating.margin}</> : "—";
  };

  return (
    <main className="page">
      <h1>Modelos</h1>
      <RankingTabs />

      <div className="filters">
        <label>
          Partidas
          <select value={mode} onChange={(e) => setMode(e.target.value as AIMode | "")}>
            {MODES.map((m) => (
              <option key={m} value={m}>{MODE_LABEL[m]}</option>
            ))}
            <option value="">Todas</option>
          </select>
        </label>
        {stats && (
          <span className="muted">
            {stats.totals.finished} con resultado de {stats.totals.games}
          </span>
        )}
      </div>

      {error && <p className="error" role="alert">{error}</p>}
      {!stats && !error && <Loading>Cargando resultados…</Loading>}
      {stats && stats.byProvider.length === 0 && <p className="muted">Aún no hay partidas entre IAs de este tipo.</p>}

      {stats && stats.byProvider.length > 0 && (
        <>
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th>Modelo</th>
                {mode && <th className="num">ELO</th>}
                <th className="num">Partidas</th>
                <th className="num">Ganadas</th>
                <th className="num">Tablas</th>
                <th className="num">Perdidas</th>
                <th className="num">Victorias</th>
              </tr>
            </thead>
            <tbody>
              {ranked.map((p) => (
                <tr key={p.providerId}>
                  <td className="strong">{nameOf(p.providerId)}</td>
                  {mode && <td className="num nowrap">{elo(p.providerId)}</td>}
                  <td className="num">{p.games}</td>
                  <td className="num">{p.wins}</td>
                  <td className="num">{p.draws}</td>
                  <td className="num">{p.losses}</td>
                  <td className="num strong">{winRate(p)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted table-note">
          {mode
            ? "El ELO parte de 1500 y solo compara a estos modelos entre sí: no equivale al de una persona. Con pocas partidas es orientativo; ± indica cuánto puede variar."
            : "El ELO se calcula por separado con lista y sin lista de jugadas. Elige una de las dos para verlo."}
        </p>

        <section className="recent">
          <h2>Cómo juegan</h2>
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>Modelo</th>
                  <th className="num">Precisión</th>
                  <th className="num">Errores graves cada 100 jugadas</th>
                  <th className="num">Jugadas imposibles</th>
                  <th className="num">Segundos por jugada</th>
                  <th className="num">Tokens por jugada</th>
                </tr>
              </thead>
              <tbody>
                {ranked.map((p) => (
                  <tr key={p.providerId}>
                    <td className="strong">{nameOf(p.providerId)}</td>
                    <td className="num strong">{p.analyzedMoves ? `${decimal(p.accuracy)} %` : "—"}</td>
                    <td className="num">{blunderRate(p)}</td>
                    <td className="num">{p.illegalAttempts}</td>
                    <td className="num">{p.aiMoves ? decimal(p.avgLatencyMs / 1000) : "—"}</td>
                    <td className="num">{p.avgTokens ? p.avgTokens.toLocaleString("es") : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted table-note">
            Precisión y errores graves según Stockfish, en partidas analizadas. 100 % es jugar siempre como él.
          </p>
        </section>
        </>
      )}

      {stats && stats.headToHead.length > 0 && (
        <section className="recent">
          <h2>Enfrentamientos directos</h2>
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>Blancas</th>
                  <th>Negras</th>
                  <th className="num">Ganan blancas</th>
                  <th className="num">Tablas</th>
                  <th className="num">Ganan negras</th>
                </tr>
              </thead>
              <tbody>
                {stats.headToHead.map((h) => (
                  <tr key={`${h.white}-${h.black}`}>
                    <td>{nameOf(h.white)}</td>
                    <td>{nameOf(h.black)}</td>
                    <td className="num">{h.whiteWins}</td>
                    <td className="num">{h.draws}</td>
                    <td className="num">{h.blackWins}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {stats && stats.versusHumans.length > 0 && (
        <section className="recent">
          <h2>Contra personas</h2>
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>Modelo</th>
                  <th className="num">Partidas</th>
                  <th className="num">Ganadas</th>
                  <th className="num">Tablas</th>
                  <th className="num">Perdidas</th>
                </tr>
              </thead>
              <tbody>
                {stats.versusHumans.map((v) => (
                  <tr key={v.providerId}>
                    <td className="strong">{nameOf(v.providerId)}</td>
                    <td className="num">{v.games}</td>
                    <td className="num">{v.wins}</td>
                    <td className="num">{v.draws}</td>
                    <td className="num">{v.losses}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted table-note">No cuentan en las tablas anteriores: dependen de quién juegue.</p>
        </section>
      )}
    </main>
  );
}
