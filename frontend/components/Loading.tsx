import type { ReactNode } from "react";
import Mark from "./Mark";

/** Espera con el icono y su texto. Tarda un instante en verse: si la carga es rápida, no parpadea. */
export default function Loading({ children }: { children: ReactNode }) {
  return (
    <p className="loading" role="status">
      <Mark />
      {children}
    </p>
  );
}
