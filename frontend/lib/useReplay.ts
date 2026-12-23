"use client";

import { useCallback, useEffect, useState } from "react";
import { getNotes, type MoveNote } from "./api";

const STEP_MS = 1500;

/**
 * Qué jugada se está viendo. `ply` 0 es la posición inicial y `total` la última.
 * Mientras no se retroceda, la vista sigue a la partida.
 */
export function useReplay(total: number) {
  const [chosen, setChosen] = useState<number | null>(null); // null: la última
  const [playing, setPlaying] = useState(false);
  const ply = chosen === null ? total : Math.min(chosen, total);

  const show = useCallback((next: number) => setChosen(next >= total ? null : Math.max(0, next)), [total]);

  const go = useCallback(
    (next: number) => {
      setPlaying(false);
      show(next);
    },
    [show],
  );

  const togglePlay = useCallback(() => {
    if (!playing && ply >= total) show(0);
    setPlaying(!playing);
  }, [playing, ply, total, show]);

  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      if (ply + 1 >= total) setPlaying(false);
      show(ply + 1);
    }, STEP_MS);
    return () => clearTimeout(timer);
  }, [playing, ply, total, show]);

  // Flechas izquierda y derecha, salvo al escribir o al usar un desplegable.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.target instanceof Element && event.target.closest("input, select, textarea")) return;
      if (event.key === "ArrowLeft") go(ply - 1);
      else if (event.key === "ArrowRight") go(ply + 1);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, ply]);

  return { ply, playing, go, togglePlay };
}

/**
 * Notas de las IAs en jugadas anteriores. Se piden al retroceder, y otra vez si
 * la partida ha avanzado más allá de lo que se tenía.
 */
export function usePastNotes(gameId: string, ply: number, total: number) {
  const [loaded, setLoaded] = useState<{ upTo: number; notes: Map<number, MoveNote>; failed?: boolean } | null>(null);
  const missing = ply < total && ply > (loaded?.upTo ?? -1);

  useEffect(() => {
    if (!missing) return;
    let stale = false;
    getNotes(gameId)
      .then(({ notes }) => {
        if (!stale) setLoaded({ upTo: total, notes: new Map(notes.map((n) => [n.ply ?? 0, n])) });
      })
      .catch(() => {
        if (!stale) setLoaded((old) => ({ upTo: total, notes: old?.notes ?? new Map(), failed: true }));
      });
    return () => {
      stale = true;
    };
  }, [gameId, missing, total]);

  return { noteAt: (n: number) => loaded?.notes.get(n), failed: loaded?.failed ?? false };
}
