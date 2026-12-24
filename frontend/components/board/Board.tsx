"use client";

import dynamic from "next/dynamic";
import { Component, useState, useSyncExternalStore, type ReactNode } from "react";
import Loading from "../Loading";
import Board2D from "./Board2D";
import type { BoardProps } from "./types";

// three.js lee `window` al importarse y pesa: solo en el navegador y bajo demanda.
const Board3D = dynamic(() => import("./Board3D"), { ssr: false, loading: () => <Loading>Preparando el tablero…</Loading> });

const VIEWS = { tilted: "3D", high: "3D desde arriba", flat: "2D" } as const;
type View = keyof typeof VIEWS;

const STORAGE_KEY = "ai-chess:tablero";
const listeners = new Set<() => void>();
let webgl: boolean | undefined;
let chosen: View | undefined;

function hasWebGL(): boolean {
  webgl ??= Boolean(document.createElement("canvas").getContext("webgl2"));
  return webgl;
}

function readView(): View {
  if (chosen) return chosen;
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(STORAGE_KEY);
  } catch {
    // almacenamiento bloqueado: se usa la vista por defecto
  }
  return stored && stored in VIEWS ? (stored as View) : "tilted";
}

function useView(): [View | null, (view: View) => void] {
  const view = useSyncExternalStore<View | null>(
    (notify) => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    readView,
    () => null, // en el servidor aún no se sabe
  );
  const save = (next: View) => {
    chosen = next;
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // sin almacenamiento, la elección dura hasta cerrar la página
    }
    listeners.forEach((notify) => notify());
  };
  return [view, save];
}

/** Si el 3D falla en este equipo, la partida sigue en 2D. */
class Fallback extends Component<{ to: ReactNode; children: ReactNode; onError: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? this.props.to : this.props.children;
  }
}

/**
 * Tablero con selector de vista. La elección se recuerda en este navegador.
 * `tools` son controles de la partida que van en la misma barra.
 */
export default function Board({ controls = true, tools, ...props }: BoardProps & { controls?: boolean; tools?: ReactNode }) {
  const [view, setView] = useView();
  const [broken, setBroken] = useState(false);
  const can3D = view !== null && !broken && hasWebGL();
  const shown = can3D ? view : "flat";

  return (
    <div className="board">
      <div className="board-stage" data-view={view === null ? "tilted" : shown}>
        {view !== null &&
          (shown === "flat" ? (
            <Board2D {...props} />
          ) : (
            <Fallback to={<Board2D {...props} />} onError={() => setBroken(true)}>
              <Board3D {...props} high={shown === "high"} />
            </Fallback>
          ))}
      </div>
      {(tools || controls) && (
        <div className="board-bar">
          {tools}
          {controls && can3D && (
            <div className="board-views" role="group" aria-label="Vista del tablero">
              {(Object.keys(VIEWS) as View[]).map((v) => (
                <button key={v} type="button" aria-pressed={v === shown} onClick={() => setView(v)}>
                  {VIEWS[v]}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
