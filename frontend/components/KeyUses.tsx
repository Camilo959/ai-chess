"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getKeyUses, type KeyUse } from "@/lib/api";
import { formatDate } from "@/lib/labels";
import { useProviders } from "@/lib/useProviders";

const PAGE_SIZE = 10;

/** En qué partidas se han usado las claves propias. */
export default function KeyUses() {
  const { nameOf } = useProviders();
  const [page, setPage] = useState<{ uses: KeyUse[]; total: number } | null>(null);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    getKeyUses(PAGE_SIZE, offset)
      .then((result) => {
        if (stale) return;
        setPage(result);
        setError(null);
      })
      .catch((err) => !stale && setError(err instanceof Error ? err.message : "Error inesperado"));
    return () => {
      stale = true;
    };
  }, [offset]);

  return (
    <section>
      <h2>Uso de tus claves</h2>
      <p>Partidas de los últimos 90 días en las que se usaron, con las peticiones que gastaron.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {page?.total === 0 && <p className="muted">Aún no se han usado en ninguna partida.</p>}
      {page && page.total > 0 && (
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th>Último uso</th>
                <th>Modelo</th>
                <th className="num">Peticiones</th>
                <th><span className="visually-hidden">Abrir</span></th>
              </tr>
            </thead>
            <tbody>
              {page.uses.map((use) => (
                <tr key={use.gameId}>
                  <td className="nowrap">{formatDate(use.at)}</td>
                  <td>{use.providerIds.map((id) => nameOf(id)).join(" y ")}</td>
                  <td className="num">{use.requests}</td>
                  <td><Link href={`/game/${use.gameId}/watch`}>Ver partida</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {page && page.total > PAGE_SIZE && (
        <div className="actions">
          <button type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>Más recientes</button>
          <button type="button" disabled={offset + PAGE_SIZE >= page.total} onClick={() => setOffset(offset + PAGE_SIZE)}>Más antiguas</button>
        </div>
      )}
    </section>
  );
}
