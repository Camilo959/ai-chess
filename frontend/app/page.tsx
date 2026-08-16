"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createGame } from "@/lib/api";

/**
 * Crea una partida nueva y redirige a /game/[id]: el id vive en la URL,
 * así el refresh y los links directos funcionan (y la ruta servirá tal cual
 * para el modo espectador cuando integremos Portal).
 */
export default function HomePage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    createGame()
      .then((game) => router.replace(`/game/${game.id}`))
      .catch((err) => setError(err instanceof Error ? err.message : "Error inesperado"));
  }, [router]);

  return (
    <main className="container">
      <h1>AI Chess</h1>
      {error ? (
        <>
          <p className="error" role="alert">
            {error}
          </p>
          <button onClick={() => window.location.reload()}>Reintentar</button>
        </>
      ) : (
        <p className="loading">Creando partida nueva…</p>
      )}
    </main>
  );
}
