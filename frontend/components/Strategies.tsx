import type { AIDuelState } from "@/lib/api";

/** Qué pidió cada persona a su IA. Durante la partida, solo la propia; al terminar, las dos. */
export default function Strategies({ aiDuel, own }: { aiDuel: AIDuelState; own?: string }) {
  const shown = (["black", "white"] as const).flatMap((side) => {
    const player = aiDuel[side];
    return player?.strategy ? [[player.alias, player.strategy]] : [];
  });
  if (!shown.length && !own) return null;
  return (
    <section className="strategies" aria-label="Estrategias">
      <dl>
        {(shown.length ? shown : [["Tu estrategia", own!]]).map(([name, text]) => (
          <div key={name}>
            <dt>{shown.length ? `Estrategia de ${name}` : name}</dt>
            <dd>{text}</dd>
          </div>
        ))}
      </dl>
      {!shown.length && <p className="muted">Tu rival la verá al terminar.</p>}
    </section>
  );
}
