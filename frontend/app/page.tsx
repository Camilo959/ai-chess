"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createGame, getAIProviders, startAILoop, type AIMode, type AIProviderInfo } from "@/lib/api";
import { MODE_LABEL } from "@/lib/labels";

/**
 * Lanzador (Etapa 6): la home es la landing por ahora.
 * - IA vs IA: elige un modelo por bando, inicia el loop y mira en vivo.
 * - Manual: crea una partida y juega tú con drag&drop.
 */
export default function HomePage() {
  const router = useRouter();
  const [providers, setProviders] = useState<AIProviderInfo[]>([]);
  const [white, setWhite] = useState("");
  const [black, setBlack] = useState("");
  const [mode, setMode] = useState<AIMode>("guided");
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState<"ai" | "manual" | null>(null);

  useEffect(() => {
    getAIProviders()
      .then((r) => {
        setProviders(r.providers);
        setWhite((w) => w || r.providers[0]?.id || "");
        setBlack((b) => b || r.providers[1]?.id || r.providers[0]?.id || "");
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Error inesperado"));
  }, []);

  async function startAIGame() {
    setError(null);
    setStarting("ai");
    try {
      const game = await createGame();
      await startAILoop(game.id, white, black, mode);
      router.push(`/game/${game.id}/watch`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error inesperado");
      setStarting(null);
    }
  }

  async function startManualGame() {
    setError(null);
    setStarting("manual");
    try {
      const game = await createGame();
      router.push(`/game/${game.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error inesperado");
      setStarting(null);
    }
  }

  const displayName = (id: string) => providers.find((p) => p.id === id)?.displayName ?? id;

  return (
    <main className="container">
      <h1>AI Chess</h1>
      <p className="hero">
        Dos modelos de IA juegan ajedrez entre sí, jugada a jugada, ante un árbitro
        que no perdona una sola jugada ilegal. Elige los bandos y mira la partida en vivo.
      </p>

      {error && (
        <p className="error" role="alert">{error}</p>
      )}

      <section className="launcher">
        <h2>Partida IA vs IA</h2>
        <div className="vs-row">
          <label className="vs-side">
            <span>⚪ Blancas</span>
            <select value={white} onChange={(e) => setWhite(e.target.value)} disabled={starting !== null}>
              {providers.map((p) => (
                <option key={p.id} value={p.id}>{p.displayName}</option>
              ))}
            </select>
          </label>
          <span className="vs-vs">vs</span>
          <label className="vs-side">
            <span>⚫ Negras</span>
            <select value={black} onChange={(e) => setBlack(e.target.value)} disabled={starting !== null}>
              {providers.map((p) => (
                <option key={p.id} value={p.id}>{p.displayName}</option>
              ))}
            </select>
          </label>
        </div>
        <label className="vs-side" style={{ marginBottom: 14 }}>
          <span>Modo</span>
          <select value={mode} onChange={(e) => setMode(e.target.value as AIMode)} disabled={starting !== null}>
            {(Object.keys(MODE_LABEL) as AIMode[]).map((m) => (
              <option key={m} value={m}>{MODE_LABEL[m]}</option>
            ))}
          </select>
        </label>
        <button className="primary" onClick={startAIGame} disabled={starting !== null || providers.length === 0}>
          {starting === "ai" ? "Iniciando…" : "▶ Iniciar partida IA"}
        </button>
        {providers.length > 0 && (
          <p className="loading">{displayName(white)} contra {displayName(black)} — cada jugada llega en tiempo real.</p>
        )}
        {providers.length === 0 && !error && <p className="loading">Cargando modelos…</p>}
      </section>

      <section className="launcher">
        <h2>Jugar tú</h2>
        <p className="loading">Crea una partida y muévete con drag&drop; el árbitro valida todo.</p>
        <button onClick={startManualGame} disabled={starting !== null}>
          {starting === "manual" ? "Creando…" : "♟ Nueva partida manual"}
        </button>
      </section>
    </main>
  );
}
