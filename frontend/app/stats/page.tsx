"use client";

import { useEffect, useState } from "react";
import { getStats, type AIMode, type GameStats } from "@/lib/api";
import { MODE_LABEL } from "@/lib/labels";

/** Estadísticas agregadas de los modelos (Etapa 5). */
export default function StatsPage() {
  const [stats, setStats] = useState<GameStats | null>(null);
  const [mode, setMode] = useState<AIMode | "">("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stale = false; // al cambiar de modo, ignora la respuesta del anterior
    getStats(mode || undefined)
      .then((s) => { if (!stale) setStats(s); })
      .catch((err) => { if (!stale) setError(err instanceof Error ? err.message : "Error inesperado"); });
    return () => { stale = true; };
  }, [mode]);

  if (error) {
    return (
      <main className="container wide">
        <h1>Estadísticas</h1>
        <p className="error" role="alert">{error}</p>
      </main>
    );
  }

  if (!stats) {
    return (
      <main className="container wide">
        <h1>Estadísticas</h1>
        <p className="loading">Cargando…</p>
      </main>
    );
  }

  // Sobre partidas con resultado: las detenidas o en pausa no cuentan.
  const winRate = (p: GameStats["byProvider"][number]) => {
    const decided = p.wins + p.losses + p.draws;
    return decided === 0 ? "—" : `${Math.round((p.wins / decided) * 100)}%`;
  };

  return (
    <main className="container wide">
      <h1>Estadísticas</h1>
      <div className="filters">
        <label>
          Modo:{" "}
          <select value={mode} onChange={(e) => setMode(e.target.value as AIMode | "")}>
            <option value="">todas las partidas</option>
            {(Object.keys(MODE_LABEL) as AIMode[]).map((m) => (
              <option key={m} value={m}>{MODE_LABEL[m]}</option>
            ))}
          </select>
        </label>
      </div>
      <p className="loading">
        {stats.totals.games} partidas · {stats.totals.finished} terminadas · {stats.totals.aborted} detenidas
      </p>

      <h2>Por modelo</h2>
      <table className="table">
        <thead>
          <tr>
            <th>Modelo</th>
            <th>Partidas</th>
            <th>Victorias</th>
            <th>Derrotas</th>
            <th>Tablas</th>
            <th>Abandonos</th>
            <th>Ilegales</th>
            <th>Segundos por jugada</th>
            <th>Tokens por jugada</th>
            <th>Jugadas media</th>
            <th>Win rate</th>
          </tr>
        </thead>
        <tbody>
          {stats.byProvider.map((p) => (
            <tr key={p.providerId}>
              <td>{p.providerId}</td>
              <td>{p.games}</td>
              <td>{p.wins}</td>
              <td>{p.losses}</td>
              <td>{p.draws}</td>
              <td>{p.forfeits}</td>
              <td>{p.illegalAttempts}</td>
              <td>{p.aiMoves ? (p.avgLatencyMs / 1000).toFixed(1) : "—"}</td>
              <td>{p.avgTokens || "—"}</td>
              <td>{p.avgMoves}</td>
              <td><strong>{winRate(p)}</strong></td>
            </tr>
          ))}
          {stats.byProvider.length === 0 && (
            <tr><td colSpan={11} className="loading">Aún no hay partidas de IA registradas.</td></tr>
          )}
        </tbody>
      </table>

      {stats.headToHead.length > 0 && (
        <>
          <h2>Enfrentamientos directos</h2>
          <table className="table">
            <thead>
              <tr>
                <th>Blancas</th>
                <th>Negras</th>
                <th>Gana blancas</th>
                <th>Gana negras</th>
                <th>Tablas</th>
              </tr>
            </thead>
            <tbody>
              {stats.headToHead.map((h) => (
                <tr key={`${h.white}-vs-${h.black}`}>
                  <td>{h.white}</td>
                  <td>{h.black}</td>
                  <td>{h.whiteWins}</td>
                  <td>{h.blackWins}</td>
                  <td>{h.draws}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </main>
  );
}
