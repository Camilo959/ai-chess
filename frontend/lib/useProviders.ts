"use client";

import { useCallback, useEffect, useState } from "react";
import { getAIProviders, type AIProviderInfo, type Profile } from "./api";

/**
 * Partidas que quedan hoy para jugar con estos modelos. undefined: sin límite. Con clave
 * propia para todos, la partida no cuenta.
 */
export function gamesLeft(profile: Profile | null, providers: AIProviderInfo[], ids: string[]): number | undefined {
  const used = providers.filter((p) => ids.includes(p.id));
  if (used.every((p) => profile?.services.some((s) => s.id === p.service && s.savedAt))) return undefined;
  return profile?.daily && Math.max(0, profile.daily.limit - profile.daily.used);
}

/** Modelos configurados y su nombre visible. Un id retirado se muestra tal cual. */
export function useProviders() {
  const [providers, setProviders] = useState<AIProviderInfo[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    getAIProviders()
      .then((r) => {
        if (!stale) setProviders(r.providers);
      })
      .catch((err) => {
        if (!stale) setError(err instanceof Error ? err.message : "Error inesperado");
      });
    return () => {
      stale = true;
    };
  }, []);

  const nameOf = useCallback(
    (id: string | undefined, human = "Jugador") => (id ? providers.find((p) => p.id === id)?.displayName ?? id : human),
    [providers],
  );
  return { providers, error, nameOf };
}
