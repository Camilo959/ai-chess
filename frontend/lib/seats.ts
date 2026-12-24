"use client";

import { useEffect, useState } from "react";
import { ApiError, getMyAI, getSeat, type Side } from "./api";
import { readSeat, type Seat } from "./seatStorage";

/**
 * Pregunta al servidor qué lleva quien mira. null: nada; undefined: aún no se sabe.
 * Sin respuesta no se puede descartar que juegue: se vuelve a preguntar.
 */
function askUntilKnown<T>(ask: () => Promise<T>, onAnswer: (answer: T | null) => void): () => void {
  let stale = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const run = () => {
    ask()
      .then((answer) => !stale && onAnswer(answer))
      .catch((err) => {
        if (stale) return;
        onAnswer(null);
        if (!(err instanceof ApiError) || err.status === 0 || err.status >= 500) retry = setTimeout(run, 5_000);
      });
  };
  run();
  return () => {
    stale = true;
    clearTimeout(retry);
  };
}

/** El color y la estrategia de quien mira, si una de las dos IAs es la suya. */
export function useMyAI(gameId: string, isAIDuel: boolean, userId: string | null | undefined) {
  const [mine, setMine] = useState<{ color: Side; strategy: string } | null>();

  useEffect(() => {
    if (!isAIDuel || userId === undefined) return;
    if (!userId) return setMine(null);
    return askUntilKnown(() => getMyAI(gameId), setMine);
  }, [gameId, isAIDuel, userId]);

  return mine;
}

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
    return askUntilKnown(() => getSeat(gameId), setSeat);
  }, [gameId, isDuel, userId]);

  return seat;
}

export const otherSide = (side: Side): Side => (side === "white" ? "black" : "white");
