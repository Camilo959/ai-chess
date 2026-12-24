"use client";

import { useEffect, useState } from "react";
import GamesTable from "@/components/GamesTable";
import Loading from "@/components/Loading";
import { listGames, type GameStatus, type GameSummary } from "@/lib/api";
import { STATUS_LABEL } from "@/lib/labels";
import { useProviders } from "@/lib/useProviders";

const PAGE_SIZE = 20;
const STATUS_OPTIONS = Object.keys(STATUS_LABEL) as GameStatus[];

/** Historial de partidas con filtros y paginación. */
export default function GamesHistoryPage() {
  const { providers, nameOf } = useProviders();
  const [page, setPage] = useState<{ games: GameSummary[]; total: number } | null>(null);
  const [offset, setOffset] = useState(0);
  const [providerId, setProviderId] = useState("");
  const [status, setStatus] = useState<GameStatus | "">("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stale = false; // al cambiar de filtro, ignora la respuesta del anterior
    listGames({ limit: PAGE_SIZE, offset, providerId: providerId || undefined, status: status || undefined })
      .then((result) => {
        if (stale) return;
        setPage(result);
        setError(null);
      })
      .catch((err) => {
        if (!stale) setError(err instanceof Error ? err.message : "Error inesperado");
      });
    return () => {
      stale = true;
    };
  }, [offset, providerId, status]);

  const total = page?.total ?? 0;
  const filtered = Boolean(providerId || status);

  return (
    <main className="page">
      <h1>Historial</h1>

      <div className="filters">
        <label>
          Modelo
          <select value={providerId} onChange={(e) => { setProviderId(e.target.value); setOffset(0); }}>
            <option value="">Todos</option>
            {providers.map((p) => (
              <option key={p.id} value={p.id}>{p.displayName}</option>
            ))}
          </select>
        </label>
        <label>
          Estado
          <select value={status} onChange={(e) => { setStatus(e.target.value as GameStatus | ""); setOffset(0); }}>
            <option value="">Todos</option>
            {STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>{STATUS_LABEL[s]}</option>
            ))}
          </select>
        </label>
        {page && <span className="muted">{total === 1 ? "1 partida" : `${total} partidas`}</span>}
      </div>

      {error && <p className="error" role="alert">{error}</p>}
      {!page && !error && <Loading>Cargando partidas…</Loading>}
      {page && page.games.length === 0 && (
        <p className="muted">
          {filtered ? "Ninguna partida coincide con estos filtros." : "Aún no hay partidas. Empieza una desde la portada."}
        </p>
      )}
      {page && page.games.length > 0 && <GamesTable games={page.games} nameOf={nameOf} />}

      {total > PAGE_SIZE && (
        <div className="actions">
          <button type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>Más recientes</button>
          <button type="button" disabled={offset + PAGE_SIZE >= total} onClick={() => setOffset(offset + PAGE_SIZE)}>Más antiguas</button>
        </div>
      )}
    </main>
  );
}
