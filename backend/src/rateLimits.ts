/**
 * Límites por IP de las rutas que crean estado o gastan cuota de IA (Etapa 7).
 * Configurables por entorno; los defaults bastan para jugar con normalidad y
 * cortan el abuso de un único cliente.
 */
export interface RouteLimit {
  max: number
  timeWindow: string
}

function envInt(name: string, fallback: number): number {
  const n = Number(process.env[name])
  return Number.isInteger(n) && n > 0 ? n : fallback
}

export function routeLimits() {
  return {
    /** Lanzar partidas IA: lo más caro (decenas de llamadas a la API por partida). */
    startAILoop: { max: envInt('RATE_AI_LOOPS_PER_HOUR', 10), timeWindow: '1 hour' },
    /** Analizar una partida terminada: hasta un par de minutos de CPU. */
    analysis: { max: envInt('RATE_ANALYSES_PER_HOUR', 20), timeWindow: '1 hour' },
    /** Un torneo son decenas de partidas, aunque solo puede haber uno en marcha. */
    createTournament: { max: envInt('RATE_TOURNAMENTS_PER_HOUR', 5), timeWindow: '1 hour' },
    /** Guardar una clave propia: cada intento pregunta a su servicio si vale. */
    saveKey: { max: envInt('RATE_KEYS_PER_HOUR', 20), timeWindow: '1 hour' },
    createGame: { max: envInt('RATE_GAMES_PER_MINUTE', 30), timeWindow: '1 minute' },
    move: { max: envInt('RATE_MOVES_PER_MINUTE', 120), timeWindow: '1 minute' },
  } satisfies Record<string, RouteLimit>
}

export type RouteLimits = ReturnType<typeof routeLimits>
