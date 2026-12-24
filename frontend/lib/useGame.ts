"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { answerDraw, askRematch, getGame, requestAnalysis, resignGame, resumeAILoop, sendMove, stopAILoop, type AIWait, type GameSnapshot } from "./api";
import type { LiveMessage } from "./live";
import { toSan } from "./position";

export function isOver(g: GameSnapshot): boolean {
  return g.isCheckmate || g.isDraw || g.isStalemate || Boolean(g.outcome);
}

const analyzedCount = (g: GameSnapshot) => g.analysis?.evals.length ?? 0;
const errorText = (err: unknown) => (err instanceof Error ? err.message : "Error inesperado");

/**
 * Motor de sincronización de una partida, compartido por jugador y espectador.
 *
 * Reglas del WebSocket (entrada NO confiable — el árbitro es el REST):
 * - Versión = moveHistory.length del snapshot.
 * - Evento con versión exactamente known+1 → se pinta directamente.
 * - Misma versión con estado distinto → desenlace administrativo o pausa; con más
 *   posiciones analizadas → Stockfish acaba de valorarla. Entre personas se pinta
 *   siempre: tablas, reloj y ausencias cambian sin que nadie mueva. Y entre sus IAs,
 *   cuando entra el rival.
 * - Versión <= known (eco de la propia jugada, snapshot al reconectar) → se ignora.
 * - Salto sospechoso (> known+1, p. ej. tras una reconexión) → se pide
 *   verificación al árbitro con GET /games/:id.
 */
export function useGame(gameId: string) {
  const [game, setGame] = useState<GameSnapshot | null>(null);
  const [receivedAt, setReceivedAt] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<{ san: string; after: number } | null>(null);
  const [loopRunning, setLoopRunning] = useState(false);
  const [wait, setWait] = useState<AIWait | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const knownRef = useRef<GameSnapshot | null>(null);
  const busyRef = useRef(false);
  const verifyingRef = useRef(false);

  const apply = useCallback((next: GameSnapshot) => {
    knownRef.current = next;
    setGame(next);
    setReceivedAt(Date.now());
    if (next.aiLoopRunning !== undefined) setLoopRunning(next.aiLoopRunning);
    if (isOver(next)) setLoopRunning(false);
    setWait(next.aiWait ?? null);
  }, []);

  // Estado inicial siempre autoritario desde GET /games/:id (el WS también
  // envía el snapshot al conectar; el que llegue primero gana por versión).
  useEffect(() => {
    let stale = false;
    knownRef.current = null;
    setGame(null);
    setLoadError(null);
    setActionError(null);
    getGame(gameId)
      .then((g) => {
        // El WS pudo adelantarse con un estado más nuevo.
        const known = knownRef.current;
        if (!stale && (!known || g.moveHistory.length > known.moveHistory.length)) apply(g);
      })
      .catch((err) => {
        if (!stale && !knownRef.current) setLoadError(errorText(err));
      });
    return () => {
      stale = true;
    };
  }, [gameId, apply]);

  const verifyWithReferee = useCallback(async () => {
    if (verifyingRef.current) return;
    verifyingRef.current = true;
    try {
      apply(await getGame(gameId));
    } catch {
      // El árbitro no respondió: conservamos el último estado conocido;
      // el próximo mensaje del WS reintentará la verificación.
    } finally {
      verifyingRef.current = false;
    }
  }, [gameId, apply]);

  const onLiveMessage = useCallback(
    (msg: LiveMessage) => {
      const incoming = msg.state;
      if (!incoming || !Array.isArray(incoming.moveHistory)) return;
      if (incoming.aiLoopRunning !== undefined) setLoopRunning(incoming.aiLoopRunning);
      const known = knownRef.current;
      if (!known) return apply(incoming); // llegó antes que el GET inicial

      const version = incoming.moveHistory.length;
      const knownVersion = known.moveHistory.length;
      const newEvals = analyzedCount(incoming) > analyzedCount(known);
      if (version === knownVersion && newEvals && isOver(incoming)) setAnalyzing(true);
      const changed =
        incoming.status !== known.status || incoming.pause?.at !== known.pause?.at || incoming.aiDuel?.ready !== known.aiDuel?.ready;
      if (version === knownVersion && (incoming.duel || changed || newEvals)) return apply(incoming);
      if (version === knownVersion) setWait(incoming.aiWait ?? null);
      if (version <= knownVersion) return;
      if (version === knownVersion + 1) apply(incoming);
      else void verifyWithReferee();
    },
    [apply, verifyWithReferee],
  );

  /** Envía la jugada (SAN o UCI) al árbitro; el backend la difunde a los espectadores. */
  const makeMove = useCallback(
    async (move: string): Promise<boolean> => {
      const known = knownRef.current;
      if (!known || busyRef.current) return false;
      busyRef.current = true;
      setBusy(true);
      setActionError(null);
      const san = toSan(known.moveHistory, move);
      if (san) setSent({ san, after: known.moveHistory.length });
      try {
        const next = await sendMove(known.id, move);
        // El WS puede adelantarse, incluso con la respuesta de la IA.
        if (next.moveHistory.length > (knownRef.current?.moveHistory.length ?? 0)) apply(next);
        return true;
      } catch (err) {
        setActionError(errorText(err));
        return false;
      } finally {
        busyRef.current = false;
        setBusy(false);
        setSent(null);
      }
    },
    [apply],
  );

  /** Termina la partida IA; el desenlace ABORTED llega por el WS. */
  const stop = useCallback(async () => {
    setActionError(null);
    try {
      await stopAILoop(gameId);
      setLoopRunning(false);
    } catch (err) {
      setActionError(errorText(err));
    }
  }, [gameId]);

  /** Lo que resulte de estas acciones llega por el WS. */
  const act = useCallback(async (request: () => Promise<unknown>) => {
    setActionError(null);
    try {
      await request();
    } catch (err) {
      setActionError(errorText(err));
    }
  }, []);
  const resign = useCallback(() => act(() => resignGame(gameId)), [act, gameId]);
  const draw = useCallback((agree: boolean) => act(() => answerDraw(gameId, agree)), [act, gameId]);
  const rematch = useCallback(() => act(() => askRematch(gameId)), [act, gameId]);

  /** Reanuda la partida en pausa; el nuevo estado llega por el WS. */
  const resume = useCallback(() => act(() => resumeAILoop(gameId)), [act, gameId]);

  /** Pide el análisis de una partida terminada; las valoraciones llegan por el WS. */
  const analyse = useCallback(async () => {
    setActionError(null);
    setAnalyzing(true);
    try {
      await requestAnalysis(gameId);
    } catch (err) {
      setAnalyzing(false);
      setActionError(errorText(err));
    }
  }, [gameId]);

  // La jugada propia se ve al instante; si el árbitro la rechaza, desaparece.
  const confirmed = game?.moveHistory;
  const sending = sent !== null && sent.after === confirmed?.length;
  const moves = useMemo(
    () => (sending && confirmed && sent ? [...confirmed, sent.san] : confirmed),
    [sending, confirmed, sent],
  );

  return { game, receivedAt, draw, rematch, moves, sending, loadError, actionError, busy, loopRunning, wait, analyzing, makeMove, onLiveMessage, stop, resign, resume, analyse };
}
