"use client";

import { useState } from "react";
import { getPgn, pgnUrl } from "@/lib/api";

/** La partida en PGN, para abrirla en otro programa de ajedrez. */
export default function PgnLinks({ gameId }: { gameId: string }) {
  const [message, setMessage] = useState("");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(await getPgn(gameId));
      setMessage("Copiado");
    } catch {
      // Sin HTTPS el navegador no deja copiar.
      setMessage("No se pudo copiar. Descárgalo.");
    }
  };

  return (
    <p className="pgn">
      <span>PGN</span>
      <button type="button" className="plain" onClick={copy}>Copiar</button>
      <a href={pgnUrl(gameId)}>Descargar</a>
      <span role="status">{message}</span>
    </p>
  );
}
