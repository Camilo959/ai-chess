"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Board from "@/components/board/Board";
import GamesTable from "@/components/GamesTable";
import { useAccount } from "@/lib/account";
import { loginAvailable } from "@/lib/auth";
import { createDuel, createGame, listGames, startAILoop, startVersusAI, type AIMode, type ClockId, type GameSummary, type Side } from "@/lib/api";
import { CLOCK_LABEL, formatWhen, MODE_HELP, MODE_LABEL } from "@/lib/labels";
import { saveSeat } from "@/lib/seatStorage";
import { useProviders } from "@/lib/useProviders";

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const MODES = Object.keys(MODE_LABEL) as AIMode[];
/** Valor del selector cuando ese color lo lleva quien está usando la web. */
const YOU = "you";
/** Ese color lo llevará quien abra el enlace de invitación. */
const FRIEND = "friend";
const CLOCKS = Object.keys(CLOCK_LABEL) as ClockId[];

/** Portada: el tablero y el emparejamiento, con las últimas partidas debajo. */
export default function HomePage() {
  const router = useRouter();
  const { providers, error: providersError, nameOf } = useProviders();
  const { userId, profile, signIn } = useAccount();
  const [picked, setPicked] = useState<{ white?: string; black?: string }>({});
  const [mode, setMode] = useState<AIMode>("guided");
  const [clock, setClock] = useState<ClockId>();
  const [random, setRandom] = useState(false);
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
  const friend = white === FRIEND || black === FRIEND;
  const noAI = friend || (white === YOU && black === YOU);
  const needsLogin = !noAI && userId === null;

  // Con clave propia para todos sus modelos, la partida no cuenta en el límite diario.
  const services = providers.filter((p) => p.id === white || p.id === black).map((p) => p.service);
  const ownKeys = services.every((id) => profile?.services.some((s) => s.id === id && s.savedAt));
  const daily = noAI || ownKeys ? undefined : profile?.daily;
  const left = daily && Math.max(0, daily.limit - daily.used);

  /** Contra otra persona, el otro color es siempre tuyo. */
  function pick(color: Side, value: string) {
    const rest = color === "white" ? black : white;
    const other = value === FRIEND ? YOU : rest === FRIEND && value !== YOU ? YOU : rest;
    setPicked(color === "white" ? { white: value, black: other } : { white: other, black: value });
  }

  async function start() {
    setError(null);
    setStarting(true);
    try {
      if (friend) {
        const { gameId, color, seat, invite } = await createDuel(random ? "random" : white === YOU ? "white" : "black", clock);
        saveSeat(gameId, { color, key: seat, invite });
        router.push(`/game/${gameId}`);
        return;
      }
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
      <select id={color} value={value} disabled={starting} onChange={(e) => pick(color, e.target.value)}>
        {!providers.length && <option value="">Cargando modelos…</option>}
        {providers.map((p) => (
          <option key={p.id} value={p.id}>{p.displayName}</option>
        ))}
        <option value={YOU}>Tú</option>
        <option value={FRIEND}>Otra persona</option>
      </select>
    </div>
  );

  return (
    <main className="page">
      <div className="game">
        <div className="game-board">
          <Board fen={START_FEN} controls={false} orientation={black === YOU && white !== YOU ? "b" : "w"} label="Tablero en la posición inicial" />
        </div>

        <section className="game-side pairing">
          <h1>Enfrenta a dos IAs, o juega tú</h1>
          <p className="lede">Elige quién lleva cada color: un modelo, tú u otra persona. Los modelos explican cada jugada.</p>

          {side("black", "Negras", black)}
          {side("white", "Blancas", white)}
          <div className="pairing-links">
            <button type="button" className="plain" onClick={() => setPicked({ white: black, black: white })} disabled={starting}>
              Cambiar colores
            </button>
            {!friend && (
              <button type="button" className="plain" onClick={() => setPicked({ white: YOU, black: FRIEND })} disabled={starting}>
                Invitar a otra persona
              </button>
            )}
          </div>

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

          {friend && (
            <fieldset className="modes" disabled={starting}>
              <legend>Tiempo de cada uno</legend>
              {[undefined, ...CLOCKS].map((id) => (
                <label key={id ?? "none"}>
                  <input type="radio" name="clock" checked={clock === id} onChange={() => setClock(id)} />
                  <span>{id ? CLOCK_LABEL[id] : "Sin reloj"}</span>
                </label>
              ))}
              <label className="modes-extra">
                <input type="checkbox" checked={random} onChange={(e) => setRandom(e.target.checked)} />
                <span>Sortear los colores</span>
              </label>
            </fieldset>
          )}

          {(error ?? providersError) && <p className="error" role="alert">{error ?? providersError}</p>}

          <div className="actions">
            {needsLogin && loginAvailable ? (
              <button type="button" className="primary" onClick={signIn}>Entrar con GitHub</button>
            ) : (
              <button type="button" className="primary" onClick={start} disabled={starting || (!noAI && !providers.length) || left === 0 || needsLogin}>
                {starting ? "Empezando…" : friend ? "Crear invitación" : "Empezar partida"}
              </button>
            )}
            {noAI && <span className="muted">{friend ? "Te daremos un enlace. Nadie necesita cuenta." : "Moverás las piezas de los dos colores."}</span>}
          </div>
          {needsLogin && (
            <p className="muted">
              {loginAvailable
                ? "Hace falta una cuenta para usar las IAs. Ver partidas o jugar contra otra persona es libre."
                : "Este servidor no tiene configurado el inicio de sesión. Puedes jugar contra otra persona o mover los dos colores."}
            </p>
          )}
          {daily && left !== undefined && (
            <p className="muted">
              {left === 0
                ? `Ya jugaste tus partidas de hoy. Tendrás más ${formatWhen(daily.resetsAt)}, o sigue sin límite `
                : `${left === 1 ? "Te queda 1 partida" : `Te quedan ${left} partidas`} hoy. Sin límite `}
              <Link href="/account">con tus claves</Link>.
            </p>
          )}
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
