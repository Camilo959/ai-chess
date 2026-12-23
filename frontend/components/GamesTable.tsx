import Link from "next/link";
import type { GameSummary } from "@/lib/api";
import { formatDate, resultLabel } from "@/lib/labels";

/** Lista de partidas. La usan la portada y el historial. */
export default function GamesTable({
  games,
  nameOf,
}: {
  games: GameSummary[];
  nameOf: (id: string | undefined, human?: string) => string;
}) {
  return (
    <div className="table-scroll">
      <table className="table">
        <thead>
          <tr>
            <th>Blancas</th>
            <th>Negras</th>
            <th>Resultado</th>
            <th className="num">Jugadas</th>
            <th>Fecha</th>
            <th><span className="visually-hidden">Abrir</span></th>
          </tr>
        </thead>
        <tbody>
          {games.map((g) => (
            <tr key={g.id}>
              <td data-won={g.winner === "white" || undefined}>{nameOf(g.whiteProviderId)}</td>
              <td data-won={g.winner === "black" || undefined}>{nameOf(g.blackProviderId)}</td>
              <td>{resultLabel(g)}</td>
              <td className="num">{Math.ceil(g.moveCount / 2)}</td>
              <td className="nowrap">{formatDate(g.createdAt)}</td>
              <td><Link href={`/game/${g.id}/watch`}>Ver partida</Link></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
