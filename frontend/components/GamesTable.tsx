import Link from "next/link";
import type { GameSummary, Side } from "@/lib/api";
import { DELETED_LABEL, formatDate, resultLabel } from "@/lib/labels";

/** Lista de partidas. La usan la portada y el historial. */
export default function GamesTable({
  games,
  nameOf,
}: {
  games: GameSummary[];
  nameOf: (id: string | undefined, human?: string) => string;
}) {
  /** "Ana (Gemini)" si la IA juega por una persona. */
  const player = (g: GameSummary, side: Side, id: string | undefined) => (g.players ? `${g.players[side] ?? DELETED_LABEL} (${nameOf(id)})` : nameOf(id));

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
              <td data-won={g.winner === "white" || undefined}>{player(g, "white", g.whiteProviderId)}</td>
              <td data-won={g.winner === "black" || undefined}>{player(g, "black", g.blackProviderId)}</td>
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
