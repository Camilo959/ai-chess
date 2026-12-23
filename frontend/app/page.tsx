"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Board from "@/components/board/Board";
import GamesTable from "@/components/GamesTable";
import { createGame, listGames, startAILoop, startVersusAI, type AIMode, type GameSummary } from "@/lib/api";
import { MODE_HELP, MODE_LABEL } from "@/lib/labels";
import { useProviders } from "@/lib/useProviders";

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const MODES = Object.keys(MODE_LABEL) as AIMode[];
/** Valor del selector cuando ese color lo lleva quien está usando la web. */
const YOU = "you";

/** Portada: el tablero y el emparejamiento, con las últimas partidas debajo. */
export default function HomePage() {
  const router = useRouter();
  const { providers, error: providersError, nameOf } = useProviders();
  const [picked, setPicked] = useState<{ white?: string; black?: string }>({});
  const [mode, setMode] = useState<AIMode>("guided");
  const [recent, setRecent] = useState<GameSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const white = picked.white ?? providers[0]?.id ?? "";
  const black = picked.black ?? (providers[1] ?? providers[0])?.id ?? "";

  useEffect(() => {
    listGames({ limit: 5 })
      .then((r) => setRecent(r.games))
      .catch(() => {}); // la portada sirve igual sin la lista
  }, []);

  const youPlay = white === YOU || black === YOU;
  const noAI = white === YOU && black === YOU;

  async function start() {
    setError(null);
    setStarting(true);
    try {
      const { id } = await createGame();
      if (!youPlay) await startAILoop(id, white, black, mode);
      else if (white !== YOU) await startVersusAI(id, white, "black", mode);
      else if (black !== YOU) await startVersusAI(id, black, "white", mode);
      router.push(youPlay ? `/game/${id}` : `/game/${id}/watch`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error inesperado");
      setStarting(false);
    }
  }

  const side = (color: "white" | "black", label: string, value: string) => (
    <div className="pairing-side">
      <span className="swatch" data-color={color[0] === "w" ? "w" : "b"} aria-hidden="true" />
      <label htmlFor={color}>{label}</label>
      <select id={color} value={value} disabled={starting || !providers.length} onChange={(e) => setPicked({ white, black, [color]: e.target.value })}>
        {!providers.length && <option value="">Cargando modelos…</option>}
        {providers.map((p) => (
          <option key={p.id} value={p.id}>{p.displayName}</option>
        ))}
        {providers.length > 0 && <option value={YOU}>Tú</option>}
      </select>
    </div>
  );

  return (
    <main className="page">
      <div className="game">
        <div className="game-board">
          <Board fen={START_FEN} controls={false} orientation={black === YOU && !noAI ? "b" : "w"} label="Tablero en la posición inicial" />
        </div>

        <section className="game-side pairing">
          <h1>Enfrenta a dos IAs o juega contra una</h1>
          <p className="lede">Elige quién lleva cada color. Cada modelo explica sus jugadas mientras avanza la partida.</p>

          {side("black", "Negras", black)}
          {side("white", "Blancas", white)}
          <button type="button" className="plain" onClick={() => setPicked({ white: black, black: white })} disabled={starting}>
            Cambiar colores
          </button>

          {!noAI && <fieldset className="modes" disabled={starting}>
            <legend>Ayuda para {youPlay ? "la IA" : "cada IA"}</legend>
            {MODES.map((m) => (
              <label key={m}>
                <input type="radio" name="mode" value={m} checked={mode === m} onChange={() => setMode(m)} />
                <span>
                  <strong>{MODE_LABEL[m]}</strong>
                  {MODE_HELP[m]}
                </span>
              </label>
            ))}
          </fieldset>}

          {(error ?? providersError) && <p className="error" role="alert">{error ?? providersError}</p>}

          <div className="actions">
            <button type="button" className="primary" onClick={start} disabled={starting || !providers.length}>
              {starting ? "Empezando…" : "Empezar partida"}
            </button>
            {noAI && <span className="muted">Moverás las piezas de los dos colores.</span>}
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
