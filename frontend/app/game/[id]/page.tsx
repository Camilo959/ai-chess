"use client";

import { useParams } from "next/navigation";
import GameView from "@/components/GameView";

/** Vista de juego: drag&drop contra el árbitro + difusión en tiempo real. */
export default function PlayGamePage() {
  const { id } = useParams<{ id: string }>();
  return <GameView key={id} gameId={id} readOnly={false} />;
}
