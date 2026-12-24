"use client";

import type { DuelState, Side } from "@/lib/api";
import { otherSide } from "@/lib/seats";
import Countdown from "./Countdown";

const PLURAL: Record<Side, string> = { white: "Las blancas", black: "Las negras" };

/** Avisos de una partida entre personas en juego: quién se ha desconectado y quién ofrece tablas. */
export default function DuelNotices({
  duel,
  you,
  started,
  since,
  onDraw,
}: {
  duel: DuelState;
  you?: Side;
  /** Ya han movido los dos: irse cuesta la partida. */
  started: boolean;
  /** Cuándo llegó este estado. */
  since: number;
  onDraw: (agree: boolean) => void;
}) {
  const rival = you && otherSide(you);
  const missing = (["white", "black"] as const).filter((side) => side !== you && duel.absent?.[side] !== undefined);

  return (
    <>
      {missing.map((side) => (
        <p key={side} className="notice">
          {side === rival ? "Tu rival se ha desconectado." : `${PLURAL[side]} se han desconectado.`}{" "}
          {started ? (side === rival ? "Si no vuelve, ganas en " : "Si no vuelven, pierden en ") : "Si no hay noticias, la partida se cancela en "}
          <span className="time" role="timer"><Countdown ms={duel.absent![side]!} since={since} running /></span>.
        </p>
      ))}
      {duel.drawOffer &&
        (you && duel.drawOffer === rival ? (
          <div className="actions">
            <span className="notice">Tu rival ofrece tablas.</span>
            <button type="button" onClick={() => onDraw(true)}>Aceptar tablas</button>
            <button type="button" onClick={() => onDraw(false)}>Rechazar</button>
          </div>
        ) : (
          <p className="muted">{you ? "Has ofrecido tablas. Si tu rival mueve, las rechaza." : `${PLURAL[duel.drawOffer]} ofrecen tablas.`}</p>
        ))}
    </>
  );
}
