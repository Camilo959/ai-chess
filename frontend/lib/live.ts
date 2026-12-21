"use client";

import { useEffect, useRef, useState } from "react";
import { API_URL, type GameSnapshot } from "./api";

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

/**
 * Suscripción de solo lectura al WebSocket de una partida. Reconecta con
 * backoff exponencial; al reconectar, el backend reenvía el snapshot actual,
 * así que no hace falta resincronizar a mano. Los mensajes son entrada NO
 * confiable: el consumidor decide qué aplicar (ver useGameEngine).
 */
export function useGameLive(gameId: string, onMessage: (msg: LiveMessage) => void): LiveStatus {
  const [status, setStatus] = useState<LiveStatus>("connecting");
  const handlerRef = useRef(onMessage);

  useEffect(() => {
    handlerRef.current = onMessage;
  }, [onMessage]);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let backoff = MIN_BACKOFF_MS;
    let disposed = false;

    const connect = () => {
      ws = new WebSocket(liveUrl(gameId));

      ws.onopen = () => {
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

    return () => {
      disposed = true;
      clearTimeout(retryTimer);
      ws?.close();
    };
  }, [gameId]);

  return status;
}
