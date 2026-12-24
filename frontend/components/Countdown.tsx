"use client";

import { useEffect, useState } from "react";

/** "4:07". Redondea hacia arriba: 0:00 es que ya no queda nada. */
export function formatClock(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * Tiempo que queda. El servidor manda cuánto quedaba, no una hora: el reloj de
 * cada equipo puede ir adelantado. `since` es cuándo llegó ese dato.
 */
export default function Countdown({ ms, since, running }: { ms: number; since: number; running: boolean }) {
  const [now, setNow] = useState(since);

  useEffect(() => {
    if (!running) return;
    const tick = () => setNow(Date.now());
    tick();
    const timer = setInterval(tick, 200);
    return () => clearInterval(timer);
  }, [running, since]);

  return <>{formatClock(running ? ms - Math.max(0, now - since) : ms)}</>;
}
