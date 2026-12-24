"use client";

import { useState } from "react";
import { inviteUrl } from "@/lib/seatStorage";

/** El enlace para invitar, mientras falta el rival. `ai`: jugarán sus IAs, no ellos. */
export default function Invite({ gameId, invite, ai = false }: { gameId: string; invite: string; ai?: boolean }) {
  const [message, setMessage] = useState("");
  const url = inviteUrl(gameId, invite, ai ? "challenge" : "join");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setMessage("Enlace copiado.");
    } catch {
      // Sin HTTPS el navegador no deja copiar.
      setMessage("No se pudo copiar. Selecciona el enlace y cópialo a mano.");
    }
  };
  const share = () => navigator.share({ title: ai ? "Duelo de IAs al ajedrez" : "Partida de ajedrez", url }).catch(() => {}); // cancelar no es un error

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
        {ai
          ? "Vale 7 días y para una persona, que elegirá su modelo y su estrategia. Puedes cerrar esta página: las IAs empezarán cuando acepte."
          : "Solo vale para una persona, y no necesita cuenta. No cierres esta página: la partida empieza cuando entre y, una vez en juego, quien se desconecte más de 3 minutos pierde."}
      </p>
    </section>
  );
}
