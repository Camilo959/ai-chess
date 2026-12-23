"use client";

import { useCallback, useEffect, useState } from "react";
import { getTournament, tournamentAction, type Tournament, type TournamentAction } from "./api";

const REFRESH_MS = 5000;

/** Un torneo, al día mientras está en marcha. Las jugadas se siguen en cada partida. */
export function useTournament(id: string) {
  const [tournament, setTournament] = useState<Tournament | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const running = tournament?.status === "RUNNING";
  const loaded = tournament !== null;

  useEffect(() => {
    if (busy || (loaded && !running)) return;
    let stale = false; // una respuesta anterior a una acción no debe pisarla
    const load = () =>
      getTournament(id)
        .then((t) => {
          if (stale) return;
          setTournament(t);
          setError(null);
        })
        .catch((err) => {
          if (!stale) setError(err instanceof Error ? err.message : "Error inesperado");
        });
    if (!loaded) void load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      stale = true;
      clearInterval(timer);
    };
  }, [id, busy, loaded, running]);

  const act = useCallback(
    async (action: TournamentAction) => {
      setBusy(true);
      setError(null);
      try {
        setTournament(await tournamentAction(id, action));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Error inesperado");
      } finally {
        setBusy(false);
      }
    },
    [id],
  );

  return { tournament, error, busy, act };
}
