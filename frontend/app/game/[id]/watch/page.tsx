"use client";

import { useParams } from "next/navigation";
import GameView from "@/components/GameView";

/**
 * Vista de espectador: mismo tablero y mismo canal `game:{id}`, sin drag&drop.
 * El estado inicial llega por GET /games/:id (árbitro) y las jugadas siguientes
 * por el canal — nunca publica.
 */
export default function WatchGamePage() {
  const { id } = useParams<{ id: string }>();
  return <GameView gameId={id} readOnly />;
}
