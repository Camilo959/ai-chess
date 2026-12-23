"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  getAIProviders,
  listGames,
  type AIProviderInfo,
  type GameStatus,
  type GameSummary,
} from "@/lib/api";
import { formatDate, resultLabel, STATUS_LABEL } from "@/lib/labels";

const PAGE_SIZE = 20;
const STATUS_OPTIONS: GameStatus[] = ["ACTIVE", "CHECK", "CHECKMATE", "STALEMATE", "DRAW", "FORFEIT", "ABORTED", "PAUSED"];

/** Historial de partidas con filtros y paginación (Etapa 5). */
export default function GamesHistoryPage() {
  const [games, setGames] = useState<GameSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [providerId, setProviderId] = useState("");
  const [status, setStatus] = useState("");
  const [providers, setProviders] = useState<AIProviderInfo[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getAIProviders()
      .then((r) => setProviders(r.providers))
      .catch(() => setProviders([]));
  }, []);

  const load = useCallback(async () => {
    setError(null);
    try {
      const result = await listGames({
        limit: PAGE_SIZE,
        offset,
        providerId: providerId || undefined,
        status: (status || undefined) as GameStatus | undefined,
      });
      setGames(result.games);
      setTotal(result.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error inesperado");
    }
  }, [offset, providerId, status]);

  useEffect(() => {
    void load();
  }, [load]);

  const player = (id?: string) => (id ? id : "humano");

  return (
    <main className="container wide">
      <h1>Historial de partidas</h1>

      <div className="filters">
        <label>
          Modelo:{" "}
          <select value={providerId} onChange={(e) => { setProviderId(e.target.value); setOffset(0); }}>
            <option value="">todos</option>
            {providers.map((p) => (
              <option key={p.id} value={p.id}>{p.displayName}</option>
            ))}
          </select>
        </label>
        <label>
          Estado:{" "}
          <select value={status} onChange={(e) => { setStatus(e.target.value); setOffset(0); }}>
            <option value="">todos</option>
            {STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>{STATUS_LABEL[s]}</option>
            ))}
          </select>
        </label>
        <span className="loading">{total} partidas</span>
      </div>

      {error && <p className="error" role="alert">{error}</p>}

      <table className="table">
        <thead>
          <tr>
            <th>Fecha</th>
            <th>Blancas</th>
            <th>Negras</th>
            <th>Resultado</th>
            <th>Jugadas</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {games.map((g) => (
            <tr key={g.id}>
              <td>{formatDate(g.createdAt)}</td>
              <td>{player(g.whiteProviderId)}</td>
              <td>{player(g.blackProviderId)}</td>
              <td>{resultLabel(g)}</td>
              <td>{g.moveCount}</td>
              <td>
                <Link className="share" href={`/game/${g.id}/watch`}>ver →</Link>
              </td>
            </tr>
          ))}
          {games.length === 0 && !error && (
            <tr>
              <td colSpan={6} className="loading">Sin partidas todavía. Juega una o inicia un loop de IA.</td>
            </tr>
          )}
        </tbody>
      </table>

      <div className="pager">
        <button disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>
          ← anteriores
        </button>
        <button disabled={offset + PAGE_SIZE >= total} onClick={() => setOffset(offset + PAGE_SIZE)}>
          siguientes →
        </button>
      </div>
    </main>
  );
}
