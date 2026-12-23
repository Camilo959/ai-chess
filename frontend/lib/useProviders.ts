"use client";

import { useCallback, useEffect, useState } from "react";
import { getAIProviders, type AIProviderInfo } from "./api";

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
