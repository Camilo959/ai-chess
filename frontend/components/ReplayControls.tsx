"use client";

const ICONS = {
  first: "M4.5 4h1.8v12H4.5zM14.5 4l1.4 1.4-4.6 4.6 4.6 4.6-1.4 1.4-6-6z",
  back: "M12.5 4l1.4 1.4L9.3 10l4.6 4.6-1.4 1.4-6-6z",
  play: "M6 4v12l9-6z",
  pause: "M6 4h3v12H6zM11 4h3v12h-3z",
  next: "M7.5 4L6.1 5.4l4.6 4.6-4.6 4.6L7.5 16l6-6z",
  last: "M13.7 4h1.8v12h-1.8zM5.5 4L4.1 5.4l4.6 4.6-4.6 4.6L5.5 16l6-6z",
};

function moveLabel(moves: string[], ply: number): string {
  if (ply === 0) return "Inicio";
  return `${Math.ceil(ply / 2)}${ply % 2 ? "." : "…"} ${moves[ply - 1]}`;
}

/** Botones para repasar la partida. También funcionan las flechas del teclado. */
export default function ReplayControls({
  moves,
  ply,
  playing,
  onGo,
  onTogglePlay,
}: {
  moves: string[];
  ply: number;
  playing: boolean;
  onGo: (ply: number) => void;
  onTogglePlay: () => void;
}) {
  // aria-disabled y no disabled: al llegar a un extremo no se pierde el foco.
  const button = (icon: keyof typeof ICONS, label: string, off: boolean, action: () => void) => (
    <button type="button" aria-label={label} title={label} aria-disabled={off || undefined} onClick={off ? undefined : action}>
      <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
        <path d={ICONS[icon]} fill="currentColor" />
      </svg>
    </button>
  );
  const atStart = ply === 0;
  const atEnd = ply === moves.length;
  return (
    <div className="replay" role="group" aria-label="Repasar la partida">
      {button("first", "Ir al inicio", atStart, () => onGo(0))}
      {button("back", "Jugada anterior", atStart, () => onGo(ply - 1))}
      {button(playing ? "pause" : "play", playing ? "Pausar" : "Reproducir", false, onTogglePlay)}
      {button("next", "Jugada siguiente", atEnd, () => onGo(ply + 1))}
      {button("last", "Ir a la última jugada", atEnd, () => onGo(moves.length))}
      <span className="replay-move" aria-live="polite">{moveLabel(moves, ply)}</span>
    </div>
  );
}
