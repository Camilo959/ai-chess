"use client";

import { STRATEGY_MAX } from "@/lib/api";

/**
 * Lo que una persona prepara para que su IA juegue por ella: la estrategia y, la
 * primera vez, su apodo.
 */
export default function AIPlan({
  strategy,
  onStrategy,
  alias,
  onAlias,
  disabled,
}: {
  strategy: string;
  onStrategy: (text: string) => void;
  /** undefined: ya tiene apodo. */
  alias?: string;
  onAlias: (text: string) => void;
  disabled: boolean;
}) {
  return (
    <div className="plan">
      <label htmlFor="estrategia">Estrategia para tu IA</label>
      <textarea
        id="estrategia"
        rows={4}
        value={strategy}
        maxLength={STRATEGY_MAX}
        disabled={disabled}
        onChange={(e) => onStrategy(e.target.value)}
        placeholder="Ataca pronto por el flanco de rey y evita cambiar las damas."
        aria-describedby="estrategia-ayuda"
      />
      <p id="estrategia-ayuda" className="muted plan-help">
        <span>Se hará pública al terminar la partida.</span>
        <span className="time">{strategy.length} de {STRATEGY_MAX}</span>
      </p>
      {alias !== undefined && (
        <>
          <label htmlFor="apodo">Tu apodo</label>
          <input
            id="apodo"
            value={alias}
            maxLength={20}
            disabled={disabled}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => onAlias(e.target.value)}
            aria-describedby="apodo-ayuda"
          />
          <p id="apodo-ayuda" className="muted plan-help">Entre 3 y 20 letras o números. Es lo único que se verá de ti.</p>
        </>
      )}
    </div>
  );
}
