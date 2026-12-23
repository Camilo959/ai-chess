"use client";

import { useEffect, useRef } from "react";
import type { PositionEval } from "@/lib/api";
import { QUALITY } from "@/lib/labels";

/** Planilla de la partida: una fila por turno. Cada jugada lleva a su posición. */
export default function ScoreSheet({
  moves,
  evals,
  ply,
  onSelect,
}: {
  moves: string[];
  evals?: PositionEval[];
  ply: number;
  onSelect: (ply: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);

  // La jugada que se ve, siempre a la vista, sin mover el resto de la página.
  useEffect(() => {
    const list = box.current;
    if (!list) return;
    const row = list.querySelector("[aria-current]")?.closest("tr");
    if (!row) {
      list.scrollTop = 0;
      return;
    }
    const top = row.offsetTop;
    const bottom = top + row.offsetHeight;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }, [ply, moves.length]);

  if (moves.length === 0) return <p className="sheet-empty">Aún no hay jugadas.</p>;

  const rows = Array.from({ length: Math.ceil(moves.length / 2) }, (_, i) => [moves[i * 2], moves[i * 2 + 1]]);
  const cell = (san: string | undefined, n: number) => {
    const quality = evals?.[n]?.quality;
    return (
      <td>
        {san && (
          <button type="button" aria-current={n === ply ? "step" : undefined} onClick={() => onSelect(n)}>
            {san}
            {quality && (
              <span className="mark" data-quality={quality} title={QUALITY[quality].label}>
                <span aria-hidden="true">{QUALITY[quality].mark}</span>
                <span className="visually-hidden">, {QUALITY[quality].label.toLowerCase()}</span>
              </span>
            )}
          </button>
        )}
      </td>
    );
  };

  return (
    <div className="sheet" ref={box} role="region" aria-label="Jugadas de la partida">
      <table>
        <thead className="visually-hidden">
          <tr>
            <th>Turno</th>
            <th>Blancas</th>
            <th>Negras</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([white, black], i) => (
            <tr key={i}>
              <th scope="row">{i + 1}</th>
              {cell(white, i * 2 + 1)}
              {cell(black, i * 2 + 2)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
