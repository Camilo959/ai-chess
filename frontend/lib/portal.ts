import { Portal } from "@portalsdk/core";
import type { GameSnapshot } from "./api";

const apiKey = process.env.NEXT_PUBLIC_PORTAL_API_KEY;

/**
 * Cliente Portal en modo anónimo (sin token — la autenticación llega en una
 * etapa posterior). Undefined si falta NEXT_PUBLIC_PORTAL_API_KEY: la app
 * degrada a REST puro con un aviso visible.
 *
 * Construir en módulo es intencional y seguro: no abre red hasta que un
 * hook adquiere un canal.
 */
export const portalClient = apiKey ? new Portal({ apiKey }) : undefined;

/** Canal de difusión de una partida. */
export function gameChannelId(gameId: string): string {
  return `game:${gameId}`;
}

/**
 * Contenido que viaja por el canal: el snapshot que devolvió el árbitro en
 * POST /move, sin reconstruir nada en el cliente. Se omite `legalMoves`
 * (el campo más pesado y sin uso en los receptores) para mantener margen
 * frente al límite de 2KB del contenido en Portal.
 */
export interface GameChannelContent {
  kind: "game-state";
  state: GameSnapshot;
}
