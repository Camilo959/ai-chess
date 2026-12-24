"use client";

import { useParams } from "next/navigation";
import GameView from "@/components/GameView";

/**
 * Vista de espectador: mismo tablero, sin drag&drop. El estado inicial llega
 * por GET /games/:id (árbitro) y las jugadas siguientes por el WebSocket
 * /games/:id/live del backend.
 */
export default function WatchGamePage() {
  const { id } = useParams<{ id: string }>();
  return <GameView key={id} gameId={id} readOnly />;
}
