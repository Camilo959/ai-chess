"use client";

import { useState, type PointerEvent } from "react";
import type { GameAnalysis, PositionEval } from "@/lib/api";
import { moveLabel, QUALITY } from "@/lib/labels";

/** En una partida en curso, la gráfica reserva al menos este ancho (jugadas) para crecer. */
const LIVE_SPAN = 40;

function describe(e: PositionEval): string {
  if (e.mate === 0) return "Jaque mate";
  if (e.mate !== undefined) return `${e.mate > 0 ? "Blancas" : "Negras"}, mate en ${Math.abs(e.mate)}`;
  const pawns = Math.abs(e.cp ?? 0) / 100;
  if (pawns < 0.25) return "Igualada";
  return `${(e.cp ?? 0) > 0 ? "Blancas" : "Negras"} +${pawns.toLocaleString("es", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`;
}

/** Qué opina Stockfish de la jugada `ply`. */
function verdict(evals: PositionEval[], moves: string[], ply: number): string {
  if (ply === 0 || !evals[ply]) return "";
  const best = evals[ply - 1].best;
  const quality = evals[ply].quality;
  if (quality) return `${QUALITY[quality].label}.${best ? ` Stockfish prefería ${best}.` : ""}`;
  if (!best || best === moves[ply - 1]) return "La mejor jugada según Stockfish.";
  return `Buena jugada. Stockfish prefería ${best}.`;
}

/**
 * Ventaja a lo largo de la partida: el blanco sube cuanto más probable es que
 * ganen las blancas. Al pulsar se va a esa jugada. Los puntos son errores graves.
 */
export default function Advantage({
  analysis,
  moves,
  ply,
  live,
  onSelect,
}: {
  analysis: GameAnalysis;
  moves: string[];
  ply: number;
  live: boolean;
  onSelect: (ply: number) => void;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  const { evals } = analysis;
  const end = evals.length - 1;
  const span = Math.max(1, live ? Math.max(moves.length, LIVE_SPAN) : moves.length);
  // Stockfish va una jugada por detrás en directo: hasta que acabe, vale la última.
  const shown = hovered ?? ply;

  const plyAt = (event: PointerEvent<HTMLDivElement> | React.MouseEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return Math.min(end, Math.max(0, Math.round(((event.clientX - box.left) / box.width) * span)));
  };
  const left = (n: number) => `${(n / span) * 100}%`;
  const outline = evals.map((e, n) => `L${n} ${100 - e.chances}`).join("");

  return (
    <section className="advantage" aria-label="Análisis de Stockfish">
      <p className="advantage-head">
        <span>Ventaja</span>
        <span>
          {hovered !== null && <span className="muted">{moveLabel(moves, hovered)} </span>}
          <strong>{describe(evals[Math.min(shown, end)])}</strong>
        </span>
      </p>
      <div
        className="advantage-plot"
        role="img"
        aria-label="Gráfica de la ventaja a lo largo de la partida"
        onPointerMove={(e) => e.pointerType === "mouse" && setHovered(plyAt(e))}
        onPointerLeave={() => setHovered(null)}
        onClick={(e) => onSelect(plyAt(e))}
      >
        <svg viewBox={`0 0 ${span} 100`} preserveAspectRatio="none" aria-hidden="true">
          <rect width={end} height="100" className="advantage-black" />
          <path d={`M0 100${outline}L${end} 100Z`} className="advantage-white" />
          <path d={`M0 50H${span}`} className="advantage-middle" />
        </svg>
        {evals.map((e, n) =>
          e.quality === "blunder" ? <span key={n} className="advantage-blunder" style={{ left: left(n), top: `${100 - e.chances}%` }} /> : null,
        )}
        <span className="advantage-cursor" style={{ left: left(Math.min(shown, end)) }} />
      </div>
      <p className="advantage-note">{verdict(evals, moves, shown)}</p>
    </section>
  );
}
