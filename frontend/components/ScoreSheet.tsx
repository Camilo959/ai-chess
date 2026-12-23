"use client";

import { useEffect, useRef } from "react";

/** Planilla de la partida: una fila por turno, con la última jugada marcada. */
export default function ScoreSheet({ moves }: { moves: string[] }) {
  const box = useRef<HTMLDivElement>(null);

  // La última jugada siempre a la vista, sin mover el resto de la página.
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [moves.length]);

  if (moves.length === 0) return <p className="sheet-empty">Aún no hay jugadas.</p>;

  const rows = Array.from({ length: Math.ceil(moves.length / 2) }, (_, i) => [moves[i * 2], moves[i * 2 + 1]]);
  const cell = (san: string | undefined, ply: number) => (
    <td aria-current={ply === moves.length ? "true" : undefined}>{san && <span>{san}</span>}</td>
  );

  return (
    <div className="sheet" ref={box} tabIndex={0} role="region" aria-label="Jugadas de la partida">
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
