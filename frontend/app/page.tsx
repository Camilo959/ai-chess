"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Board from "@/components/board/Board";
import GamesTable from "@/components/GamesTable";
import { createGame, listGames, startAILoop, type AIMode, type GameSummary } from "@/lib/api";
import { MODE_HELP, MODE_LABEL } from "@/lib/labels";
import { useProviders } from "@/lib/useProviders";

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const MODES = Object.keys(MODE_LABEL) as AIMode[];

/** Portada: el tablero y el emparejamiento, con las últimas partidas debajo. */
export default function HomePage() {
  const router = useRouter();
  const { providers, error: providersError, nameOf } = useProviders();
  const [picked, setPicked] = useState<{ white?: string; black?: string }>({});
  const [mode, setMode] = useState<AIMode>("guided");
  const [recent, setRecent] = useState<GameSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState<"ai" | "manual" | null>(null);

  const white = picked.white ?? providers[0]?.id ?? "";
  const black = picked.black ?? (providers[1] ?? providers[0])?.id ?? "";

  useEffect(() => {
    listGames({ limit: 5 })
      .then((r) => setRecent(r.games))
      .catch(() => {}); // la portada sirve igual sin la lista
  }, []);

  async function start(kind: "ai" | "manual") {
    setError(null);
    setStarting(kind);
    try {
      const game = await createGame();
      if (kind === "ai") await startAILoop(game.id, white, black, mode);
      router.push(kind === "ai" ? `/game/${game.id}/watch` : `/game/${game.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error inesperado");
      setStarting(null);
    }
  }

  const side = (color: "white" | "black", label: string, value: string) => (
    <div className="pairing-side">
      <span className="swatch" data-color={color[0] === "w" ? "w" : "b"} aria-hidden="true" />
      <label htmlFor={color}>{label}</label>
      <select id={color} value={value} disabled={starting !== null || !providers.length} onChange={(e) => setPicked({ white, black, [color]: e.target.value })}>
        {!providers.length && <option value="">Cargando modelos…</option>}
        {providers.map((p) => (
          <option key={p.id} value={p.id}>{p.displayName}</option>
        ))}
      </select>
    </div>
  );

  return (
    <main className="page">
      <div className="game">
        <div className="game-board">
          <Board fen={START_FEN} controls={false} label="Tablero en la posición inicial" />
        </div>

        <section className="game-side pairing">
          <h1>Enfrenta a dos IAs al ajedrez</h1>
          <p className="lede">Elige quién lleva cada color y mira la partida en directo. Cada modelo explica sus jugadas.</p>

          {side("black", "Negras", black)}
          {side("white", "Blancas", white)}
          <button type="button" className="plain" onClick={() => setPicked({ white: black, black: white })} disabled={starting !== null}>
            Cambiar colores
          </button>

          <fieldset className="modes" disabled={starting !== null}>
            <legend>Ayuda para las IAs</legend>
            {MODES.map((m) => (
              <label key={m}>
                <input type="radio" name="mode" value={m} checked={mode === m} onChange={() => setMode(m)} />
                <span>
                  <strong>{MODE_LABEL[m]}</strong>
                  {MODE_HELP[m]}
                </span>
              </label>
            ))}
          </fieldset>

          {(error ?? providersError) && <p className="error" role="alert">{error ?? providersError}</p>}

          <div className="actions">
            <button type="button" className="primary" onClick={() => start("ai")} disabled={starting !== null || !providers.length}>
              {starting === "ai" ? "Empezando…" : "Empezar partida"}
            </button>
            <button type="button" onClick={() => start("manual")} disabled={starting !== null}>
              {starting === "manual" ? "Preparando…" : "Mover yo las piezas"}
            </button>
          </div>
        </section>
      </div>

      {recent.length > 0 && (
        <section className="recent">
          <div className="section-head">
            <h2>Últimas partidas</h2>
            <Link href="/games">Ver historial</Link>
          </div>
          <GamesTable games={recent} nameOf={nameOf} />
        </section>
      )}
    </main>
  );
}
