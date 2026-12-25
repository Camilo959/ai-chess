"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { deleteAccount } from "@/lib/api";

const WORD = "BORRAR";

/** Borrar la cuenta. Hay que escribir la palabra: no se puede deshacer. */
export default function DeleteAccount({ onDeleted }: { onDeleted: () => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirmed = text.trim().toUpperCase() === WORD;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!confirmed) return;
    setBusy(true);
    setError(null);
    try {
      await deleteAccount();
      onDeleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error inesperado");
      setBusy(false);
    }
  };

  const cancel = () => {
    setOpen(false);
    setText("");
    setError(null);
  };

  return (
    <section>
      <h2>Borrar tu cuenta</h2>
      <p>
        Se eliminan tus datos, tu apodo y tus claves, y sales de la clasificación. Las partidas a medias se cierran, y contra
        otra persona cuentan como derrota. Las ya jugadas se conservan sin tu apodo ni tu estrategia.{" "}
        <Link href="/privacy#borrar">Más detalles</Link>
      </p>
      {open ? (
        <form className="confirm" onSubmit={submit}>
          <label htmlFor="confirmar">No se puede deshacer. Escribe {WORD} para confirmar.</label>
          <input id="confirmar" value={text} onChange={(e) => setText(e.target.value)} disabled={busy} autoComplete="off" autoCapitalize="characters" spellCheck={false} autoFocus />
          <div className="actions">
            <button type="submit" className="danger" disabled={busy || !confirmed}>{busy ? "Borrando…" : "Borrar para siempre"}</button>
            <button type="button" disabled={busy} onClick={cancel}>Cancelar</button>
          </div>
        </form>
      ) : (
        <div className="actions">
          <button type="button" onClick={() => setOpen(true)}>Borrar mi cuenta</button>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
