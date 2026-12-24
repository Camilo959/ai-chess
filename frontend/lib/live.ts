"use client";

import { useEffect, useRef, useState } from "react";
import { API_URL, type GameSnapshot } from "./api";
import { sessionToken } from "./auth";
import type { Seat } from "./seatStorage";

/** Mensaje del WebSocket del backend: el snapshot del árbitro sin legalMoves. */
export interface LiveMessage {
  kind: "game-state";
  state: GameSnapshot & { aiLoopRunning?: boolean };
}

export type LiveStatus = "connecting" | "live" | "reconnecting" | "offline";

/** Código de cierre del backend para partida inexistente: no reintentar. */
const WS_GAME_NOT_FOUND = 4404;
const MIN_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 10_000;

/** http(s)://host → ws(s)://host/games/:id/live */
export function liveUrl(gameId: string): string {
  const base = API_URL.replace(/^http/, "ws").replace(/\/$/, "");
  return `${base}/games/${encodeURIComponent(gameId)}/live`;
}

/** Quien juega contra otra persona dice que está: si falta mucho rato, pierde. */
async function sayHello(ws: WebSocket, seat: Seat): Promise<void> {
  const proof = seat.key ? { seat: seat.key } : { session: await sessionToken().catch(() => undefined) };
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ kind: "seat", ...proof }));
}

/**
 * Suscripción de solo lectura al WebSocket de una partida. Reconecta con
 * backoff exponencial; al reconectar, el backend reenvía el snapshot actual,
 * así que no hace falta resincronizar a mano. Los mensajes son entrada NO
 * confiable: el consumidor decide qué aplicar (ver useGame).
 */
export function useGameLive(gameId: string, onMessage: (msg: LiveMessage) => void, seat?: Seat | null): LiveStatus {
  const [status, setStatus] = useState<LiveStatus>("connecting");
  const handlerRef = useRef(onMessage);
  const socketRef = useRef<WebSocket | null>(null);
  const seatRef = useRef(seat);

  useEffect(() => {
    handlerRef.current = onMessage;
  }, [onMessage]);

  // El sitio puede conocerse con el socket ya abierto.
  useEffect(() => {
    seatRef.current = seat;
    if (seat && socketRef.current?.readyState === WebSocket.OPEN) void sayHello(socketRef.current, seat);
  }, [seat]);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let backoff = MIN_BACKOFF_MS;
    let disposed = false;

    const connect = () => {
      const socket = new WebSocket(liveUrl(gameId));
      ws = socket;
      socketRef.current = socket;

      ws.onopen = () => {
        if (seatRef.current) void sayHello(socket, seatRef.current);
        backoff = MIN_BACKOFF_MS;
        setStatus("live");
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as LiveMessage;
          if (msg?.kind === "game-state") handlerRef.current(msg);
        } catch {
          // mensaje malformado: se ignora
        }
      };

      ws.onclose = (event) => {
        if (disposed) return;
        if (event.code === WS_GAME_NOT_FOUND) {
          setStatus("offline");
          return;
        }
        setStatus("reconnecting");
        retryTimer = setTimeout(connect, backoff);
        backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
      };
    };

    setStatus("connecting");
    connect();

    // Al salir, el navegador puede guardar la página entera por si se vuelve atrás: sin
    // esto, su conexión podría seguir contando a quien se fue. Si vuelve, reconecta.
    const leave = () => ws?.close();
    window.addEventListener("pagehide", leave);

    return () => {
      disposed = true;
      window.removeEventListener("pagehide", leave);
      clearTimeout(retryTimer);
      ws?.close();
    };
  }, [gameId]);

  return status;
}
