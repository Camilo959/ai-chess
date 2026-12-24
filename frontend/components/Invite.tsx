"use client";

import { useState } from "react";
import { inviteUrl } from "@/lib/seatStorage";

/** El enlace para invitar, mientras falta el rival. */
export default function Invite({ gameId, invite }: { gameId: string; invite: string }) {
  const [message, setMessage] = useState("");
  const url = inviteUrl(gameId, invite);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setMessage("Enlace copiado.");
    } catch {
      // Sin HTTPS el navegador no deja copiar.
      setMessage("No se pudo copiar. Selecciona el enlace y cópialo a mano.");
    }
  };
  const share = () => navigator.share({ title: "Partida de ajedrez", url }).catch(() => {}); // cancelar no es un error

  return (
    <section className="invite">
      <label htmlFor="invitacion">Envía este enlace a tu rival</label>
      <input id="invitacion" readOnly value={url} onFocus={(e) => e.target.select()} />
      <div className="actions">
        <button type="button" className="primary" onClick={copy}>Copiar enlace</button>
        {typeof navigator.share === "function" && <button type="button" onClick={share}>Compartir</button>}
        <span role="status">{message}</span>
      </div>
      <p className="muted">
        Solo vale para una persona, y no necesita cuenta. No cierres esta página: la partida empieza cuando entre y,
        una vez en juego, quien se desconecte más de 3 minutos pierde.
      </p>
    </section>
  );
}
