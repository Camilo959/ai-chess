"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Loading from "@/components/Loading";
import { useAccount } from "@/lib/account";
import { createTournament, listTournaments, type AIMode, type Tournament } from "@/lib/api";
import { formatDate, leaders, MODE_HELP, MODE_LABEL, ROUNDS_HELP, ROUNDS_LABEL, TOURNAMENT_LABEL } from "@/lib/labels";
import { useProviders } from "@/lib/useProviders";

const MODES = Object.keys(MODE_LABEL) as AIMode[];
const ROUNDS = [2, 1] as const;

/** Modelos, vueltas y modo. Por defecto, todos los modelos a ida y vuelta. */
function NewTournament() {
  const router = useRouter();
  const { providers, error: providersError } = useProviders();
  const [excluded, setExcluded] = useState<string[]>([]);
  const [rounds, setRounds] = useState<1 | 2>(2);
  const [mode, setMode] = useState<AIMode>("guided");
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const chosen = providers.map((p) => p.id).filter((id) => !excluded.includes(id));
  const each = (chosen.length - 1) * rounds;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setStarting(true);
    try {
      const { id } = await createTournament(chosen, rounds, mode);
      router.push(`/tournaments/${id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error inesperado");
      setStarting(false);
    }
  };

  return (
    <form onSubmit={submit}>
      <h2>Nuevo torneo</h2>
      <div className="options">
        <fieldset className="modes" disabled={starting}>
          <legend>Modelos</legend>
          {!providers.length && <p className="muted">{providersError ? "No disponibles." : "Cargando modelos…"}</p>}
          {providers.map((p) => (
            <label key={p.id}>
              <input
                type="checkbox"
                checked={!excluded.includes(p.id)}
                onChange={(e) => setExcluded(e.target.checked ? excluded.filter((id) => id !== p.id) : [...excluded, p.id])}
              />
              <strong>{p.displayName}</strong>
            </label>
          ))}
        </fieldset>
        <fieldset className="modes" disabled={starting}>
          <legend>Vueltas</legend>
          {ROUNDS.map((r) => (
            <label key={r}>
              <input type="radio" name="rounds" checked={rounds === r} onChange={() => setRounds(r)} />
              <span>
                <strong>{ROUNDS_LABEL[r]}</strong>
                {ROUNDS_HELP[r]}
              </span>
            </label>
          ))}
        </fieldset>
        <fieldset className="modes" disabled={starting}>
          <legend>Ayuda para cada IA</legend>
          {MODES.map((m) => (
            <label key={m}>
              <input type="radio" name="mode" checked={mode === m} onChange={() => setMode(m)} />
              <span>
                <strong>{MODE_LABEL[m]}</strong>
                {MODE_HELP[m]}
              </span>
            </label>
          ))}
        </fieldset>
      </div>

      {(error ?? providersError) && <p className="error" role="alert">{error ?? providersError}</p>}
      <div className="actions">
        <button type="submit" className="primary" disabled={starting || chosen.length < 2}>
          {starting ? "Empezando…" : "Empezar torneo"}
        </button>
        <span className="muted" aria-live="polite">
          {chosen.length < 2
            ? "Elige al menos dos modelos."
            : `${(chosen.length * each) / 2} partidas, ${each} por modelo. Avanza solo, al ritmo de la cuota: puede tardar varios días.`}
        </span>
      </div>
    </form>
  );
}

/** Torneos jugados y en marcha, y el formulario para empezar otro. */
export default function TournamentsPage() {
  const { nameOf } = useProviders();
  const { profile } = useAccount();
  const [tournaments, setTournaments] = useState<Tournament[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listTournaments()
      .then((r) => setTournaments(r.tournaments))
      .catch((err) => setError(err instanceof Error ? err.message : "Error inesperado"));
  }, []);

  const running = tournaments?.find((t) => t.status === "RUNNING");

  return (
    <main className="page">
      <h1>Torneos</h1>
      {error && <p className="error" role="alert">{error}</p>}
      {!tournaments && !error && <Loading>Cargando torneos…</Loading>}
      {running && profile?.admin && (
        <p>
          Hay un torneo en marcha. Para empezar otro, <Link href={`/tournaments/${running.id}`}>páusalo o cancélalo</Link>.
        </p>
      )}
      {tournaments && !running && profile?.admin && <NewTournament />}
      {tournaments && !tournaments.length && !profile?.admin && <p className="muted">Aún no se ha jugado ningún torneo.</p>}

      {tournaments && tournaments.length > 0 && (
        <section className="recent">
          <h2>Todos los torneos</h2>
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>Empezó</th>
                  <th>Estado</th>
                  <th>Primero</th>
                  <th className="num">Modelos</th>
                  <th className="num">Partidas</th>
                  <th>Ayuda</th>
                  <th><span className="visually-hidden">Abrir</span></th>
                </tr>
              </thead>
              <tbody>
                {tournaments.map((t) => (
                  <tr key={t.id}>
                    <td className="nowrap">{formatDate(t.createdAt)}</td>
                    <td>{TOURNAMENT_LABEL[t.status]}</td>
                    <td className="strong">{leaders(t).length > 1 ? "Empate" : leaders(t).length ? nameOf(leaders(t)[0]) : "—"}</td>
                    <td className="num">{t.providerIds.length}</td>
                    <td className="num nowrap">{t.pairings.filter((p) => p.winner).length} de {t.pairings.length}</td>
                    <td>{MODE_LABEL[t.mode]}</td>
                    <td><Link href={`/tournaments/${t.id}`}>Ver torneo</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </main>
  );
}
