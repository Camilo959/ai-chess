"use client";

import { useEffect, useState } from "react";
import { ApiError, getSeat, type Side } from "./api";
import { readSeat, type Seat } from "./seatStorage";

/**
 * Qué color lleva quien mira una partida entre personas. null: ninguno.
 * undefined: aún no se sabe. Manda lo guardado en este navegador; sin ello, la
 * cuenta, para seguir en otro dispositivo.
 */
export function useSeat(gameId: string, isDuel: boolean, userId: string | null | undefined): Seat | null | undefined {
  const [seat, setSeat] = useState<Seat | null>();

  useEffect(() => {
    if (!isDuel) return;
    const stored = readSeat(gameId);
    if (stored) return setSeat(stored);
    if (userId === undefined) return;
    if (!userId) return setSeat(null);
    let stale = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const ask = () => {
      getSeat(gameId)
        .then(({ color }) => !stale && setSeat({ color }))
        .catch((err) => {
          if (stale) return;
          setSeat(null);
          // Sin respuesta del servidor no se sabe si juega: se vuelve a preguntar.
          if (!(err instanceof ApiError) || err.status === 0 || err.status >= 500) retry = setTimeout(ask, 5_000);
        });
    };
    ask();
    return () => {
      stale = true;
      clearTimeout(retry);
    };
  }, [gameId, isDuel, userId]);

  return seat;
}

export const otherSide = (side: Side): Side => (side === "white" ? "black" : "white");
