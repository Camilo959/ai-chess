const PAWN =
  "M32 9a10.5 10.5 0 0 1 5 19.7V29h6v5h-5.5q.5 9 8.5 14h4v8H14v-8h4q8-5 8.5-14H21v-5h6v-.3A10.5 10.5 0 0 1 32 9z";

/** El icono de la web: un peón, mitad de cada bando. Mismo dibujo que `app/icon.svg`. */
export default function Mark() {
  return (
    <svg className="mark" viewBox="0 0 64 64" aria-hidden="true">
      <path className="mark-ink" d="M0 0h64v64H0z" />
      <path className="mark-oak" d={PAWN} />
      <g className="mark-half">
        <path className="mark-oak" d="M0 0h64v64H0z" />
        <path className="mark-ink" d={PAWN} />
      </g>
    </svg>
  );
}
