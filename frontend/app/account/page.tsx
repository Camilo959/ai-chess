"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import DeleteAccount from "@/components/DeleteAccount";
import KeyUses from "@/components/KeyUses";
import Loading from "@/components/Loading";
import { useAccount } from "@/lib/account";
import { deleteKey, saveAlias, saveKey, type AIService, type Profile } from "@/lib/api";
import { loginAvailable } from "@/lib/auth";
import { formatDate, formatWhen } from "@/lib/labels";

/** La clave propia de un servicio: guardarla o quitarla. Nunca se muestra. */
function ServiceKey({ service, onChange }: { service: AIService; onChange: (profile: Profile) => void }) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = `clave-${service.id}`;

  const run = async (change: () => Promise<Profile>) => {
    setBusy(true);
    setError(null);
    try {
      onChange(await change());
      setKey("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error inesperado");
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(() => saveKey(service.id, key.trim()));
  };

  return (
    <div className="service">
      <h3>{service.name}</h3>
      {service.savedAt ? (
        <div className="actions">
          <span>Guardada el {formatDate(service.savedAt)}</span>
          <button type="button" disabled={busy} onClick={() => run(() => deleteKey(service.id))}>
            {busy ? "Quitando…" : "Quitar clave"}
          </button>
        </div>
      ) : (
        <form className="move-input" onSubmit={submit}>
          <label htmlFor={field}>Clave de API</label>
          <input id={field} type="password" value={key} onChange={(e) => setKey(e.target.value)} maxLength={300} autoComplete="off" spellCheck={false} />
          <button type="submit" disabled={busy || !key.trim()}>{busy ? "Comprobando…" : "Guardar"}</button>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <p>
        <a href={service.keysUrl} target="_blank" rel="noreferrer">
          {service.savedAt ? `Ver o anular tus claves en ${service.name}` : `Crear una clave en ${service.name}`}
        </a>
      </p>
    </div>
  );
}

/** El nombre público. Lo demás de la cuenta no se enseña a nadie. */
function Alias({ alias, onChange }: { alias?: string; onChange: (profile: Profile) => void }) {
  const [text, setText] = useState(alias ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setMessage("");
    try {
      const profile = await saveAlias(text);
      onChange(profile);
      setText(profile.alias ?? "");
      setMessage("Guardado.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error inesperado");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <h2>Tu apodo</h2>
      <p>
        Es lo que ven los demás cuando tu IA juega contra la de otra persona, y en su clasificación. Si lo cambias, las
        partidas que ya jugaste conservan el anterior.
      </p>
      <form className="move-input" onSubmit={submit}>
        <label htmlFor="apodo">Entre 3 y 20 letras o números</label>
        <input id="apodo" value={text} onChange={(e) => { setText(e.target.value); setMessage(""); }} maxLength={20} autoComplete="off" spellCheck={false} />
        <button type="submit" disabled={busy || !text.trim() || text.trim() === alias}>{busy ? "Guardando…" : "Guardar"}</button>
      </form>
      <p role="status" className="muted">{message}</p>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

/** La cuenta: apodo, partidas de hoy, claves propias y su uso, cerrar sesión y borrarla. */
export default function AccountPage() {
  const { userId, profile, error, signIn, signOut, refresh, setProfile } = useAccount();
  const [deleted, setDeleted] = useState(false);

  if (userId === undefined || (userId && !profile && !error)) {
    return (
      <main className="page">
        <h1>Tu cuenta</h1>
        <Loading>Cargando cuenta…</Loading>
      </main>
    );
  }

  if (!userId) {
    return (
      <main className="page">
        <h1>Tu cuenta</h1>
        <div className="account">
          {deleted && <p className="notice" role="status">Tu cuenta y sus datos se han borrado.</p>}
          {loginAvailable ? (
            <>
              <p>
                Entra para jugar contra las IAs o enfrentarlas. GitHub comparte tu usuario, correo y foto para crear la
                cuenta; no se muestran a nadie. <Link href="/privacy">Qué se guarda y cómo borrarlo</Link>
              </p>
              <div className="actions">
                <button type="button" className="primary" onClick={signIn}>Entrar con GitHub</button>
              </div>
            </>
          ) : (
            <p>Este servidor no tiene configurado el inicio de sesión.</p>
          )}
        </div>
      </main>
    );
  }

  const daily = profile?.daily;
  return (
    <main className="page">
      <h1>{profile?.login ?? "Tu cuenta"}</h1>
      <div className="account">
        {profile && (
          <>
            <section>
              <h2>Partidas de hoy</h2>
              {daily ? (
                <p>
                  Has usado {daily.used} de {daily.limit}. El contador vuelve a cero {formatWhen(daily.resetsAt)}. Las partidas
                  que juegues con tus claves no cuentan.
                </p>
              ) : (
                <p>Administras este servidor: juegas sin límite y organizas los torneos.</p>
              )}
            </section>

            <Alias alias={profile.alias} onChange={setProfile} />

            <section>
              <h2>Tus claves</h2>
              {profile.canSaveKeys ? (
                <>
                  <p>
                    Con ellas juegas sin límite. Si enfrentas modelos de los dos servicios, necesitas las dos.
                  </p>
                  <dl className="facts">
                    <dt>Para qué se usan</dt>
                    <dd>Solo para pedir las jugadas de la IA en tus partidas.</dd>
                    <dt>Qué gastan</dt>
                    <dd>
                      La cuota o el saldo de tu cuenta en ese servicio, en cada jugada de la IA. Crea una clave solo para esta
                      web y, si el servicio lo permite, ponle un límite de gasto.
                    </dd>
                    <dt>Cómo se guardan</dt>
                    <dd>
                      Cifradas, y no se vuelven a mostrar. El servidor las descifra para usarlas, así que quien lo administra
                      podría llegar a leerlas.
                    </dd>
                    <dt>Cómo quitarlas</dt>
                    <dd>
                      Con «Quitar clave» se borran de aquí. Si hay una partida en marcha, la usa hasta que se pausa o termina.
                      Para que deje de servir del todo, anúlala también en su servicio.
                    </dd>
                  </dl>
                  {profile.services.map((s) => (
                    <ServiceKey key={s.id} service={s} onChange={setProfile} />
                  ))}
                </>
              ) : (
                <p>Este servidor no tiene activado el guardado de claves.</p>
              )}
            </section>

            {profile.canSaveKeys && <KeyUses />}
          </>
        )}
        <div className="actions">
          {!profile && <button type="button" className="primary" onClick={refresh}>Reintentar</button>}
          <button type="button" onClick={signOut}>Cerrar sesión</button>
        </div>

        {profile && (
          <DeleteAccount
            onDeleted={() => {
              setDeleted(true);
              signOut();
            }}
          />
        )}
      </div>
    </main>
  );
}
