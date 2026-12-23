import type { Tournament } from "@/lib/api";

const points = (n: number) => (n % 1 ? `${n >= 1 ? Math.floor(n) : ""}½` : String(n));

/**
 * Tabla cruzada, como en los torneos cerrados: cada fila lee sus resultados
 * contra el rival de cada columna, que lleva el número de su puesto.
 */
export default function CrossTable({ tournament, nameOf }: { tournament: Tournament; nameOf: (id: string | undefined) => string }) {
  const { standings, pairings } = tournament;

  /** Resultados de `own` contra `rival`, en orden: "1 ½". */
  const results = (own: string, rival: string) =>
    pairings
      .filter((p) => p.winner && ((p.white === own && p.black === rival) || (p.white === rival && p.black === own)))
      .map((p) => (p.winner === "draw" ? "½" : (p.winner === "white") === (p.white === own) ? "1" : "0"))
      .join(" ");

  return (
    <div className="table-scroll">
      <table className="table cross">
        <thead>
          <tr>
            <th><span className="visually-hidden">Puesto</span></th>
            <th>Modelo</th>
            <th className="num">Puntos</th>
            {standings.map((s, i) => (
              <th key={s.providerId} className="cross-cell">
                <span aria-hidden="true">{i + 1}</span>
                <span className="visually-hidden">Contra {nameOf(s.providerId)}</span>
              </th>
            ))}
            <th className="num">Partidas</th>
          </tr>
        </thead>
        <tbody>
          {standings.map((row, i) => (
            <tr key={row.providerId}>
              <td>{i + 1}</td>
              <td className="strong">{nameOf(row.providerId)}</td>
              <td className="num strong">{points(row.points)}</td>
              {standings.map((rival) => (
                <td key={rival.providerId} className="cross-cell" data-self={rival === row || undefined}>
                  {rival !== row && results(row.providerId, rival.providerId)}
                </td>
              ))}
              <td className="num">{row.played}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
