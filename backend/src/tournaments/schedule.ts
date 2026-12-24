import type { GamePause, GameSummary, Tournament, TournamentPairing, TournamentStanding } from '../types.js'

/**
 * Todos contra todos con el sistema Berger, el de los torneos cerrados: reparte
 * los colores por igual (una partida de diferencia como mucho). Con dos vueltas,
 * la segunda repite los emparejamientos con los colores cambiados.
 */
export function roundRobin(providerIds: string[], rounds: 1 | 2): TournamentPairing[] {
  // Con un número impar se añade un hueco: quien se empareja con él, descansa.
  const seats: (string | undefined)[] = providerIds.length % 2 ? [...providerIds, undefined] : [...providerIds]
  const last = seats.length - 1
  const firstLeg: TournamentPairing[] = []
  const pair = (round: number, white: string | undefined, black: string | undefined) => {
    if (white && black) firstLeg.push({ round, white, black })
  }

  for (let r = 0; r < last; r++) {
    if (r % 2) pair(r + 1, seats[last], seats[r])
    else pair(r + 1, seats[r], seats[last])
    for (let i = 1; i < seats.length / 2; i++) {
      const a = seats[(r + i) % last]
      const b = seats[(r - i + last) % last]
      if (i % 2) pair(r + 1, a, b)
      else pair(r + 1, b, a)
    }
  }
  if (rounds === 1) return firstLeg
  return [...firstLeg, ...firstLeg.map((p) => ({ round: p.round + last, white: p.black, black: p.white }))]
}

export interface RetryDelays {
  /** Cuota agotada sin que el proveedor diga cuándo vuelve. */
  quotaMs: number
  /** El servicio del modelo no responde. */
  providerMs: number
  /** Espera mínima, aunque el proveedor pida menos. */
  minMs: number
}

export const DEFAULT_DELAYS: RetryDelays = { quotaMs: 60 * 60_000, providerMs: 15 * 60_000, minMs: 60_000 }

/** Cuándo volver a intentar una partida en pausa. Si nadie falló, ya. */
export function retryTime(pause: GamePause, delays: RetryDelays): number {
  const since = Date.parse(pause.at)
  if (pause.retryAt) return Math.max(Date.parse(pause.retryAt), since + delays.minMs)
  if (pause.reason === 'QUOTA') return since + delays.quotaMs
  return pause.reason === 'PROVIDER' ? since + delays.providerMs : since
}

export type NextStep = { kind: 'play'; pairing: TournamentPairing } | { kind: 'wait'; until: number } | { kind: 'done' }

/**
 * Qué toca ahora: la primera partida sin terminar cuyos dos modelos estén
 * disponibles. Un modelo sin cuota aparta sus partidas, no las de los demás.
 */
export function nextStep(tournament: Tournament, games: Map<string, GameSummary>, now: number, delays: RetryDelays): NextStep {
  const gameOf = (p: TournamentPairing) => (p.gameId ? games.get(p.gameId) : undefined)
  const open = tournament.pairings.filter((p) => !gameOf(p)?.finishedAt)
  if (open.length === 0) return { kind: 'done' }

  const availableAt = new Map<string, number>()
  for (const p of open) {
    const pause = gameOf(p)?.pause
    if (!pause?.providerId) continue
    availableAt.set(pause.providerId, Math.max(retryTime(pause, delays), availableAt.get(pause.providerId) ?? 0))
  }

  let until = Infinity
  for (const p of open) {
    const ready = Math.max(availableAt.get(p.white) ?? 0, availableAt.get(p.black) ?? 0)
    if (ready <= now) return { kind: 'play', pairing: p }
    until = Math.min(until, ready)
  }
  return { kind: 'wait', until }
}

/** 1 punto por victoria y medio por tablas. A igualdad de puntos, más victorias. */
export function standings(tournament: Tournament, games: Map<string, GameSummary>): TournamentStanding[] {
  const rows = new Map(
    tournament.providerIds.map((providerId) => [providerId, { providerId, played: 0, wins: 0, draws: 0, losses: 0, points: 0 }]),
  )
  for (const p of tournament.pairings) {
    const winner = p.gameId && games.get(p.gameId)?.winner
    if (!winner) continue
    for (const side of ['white', 'black'] as const) {
      const row = rows.get(p[side])!
      row.played++
      if (winner === 'draw') row.draws++
      else if (winner === side) row.wins++
      else row.losses++
      row.points = row.wins + row.draws / 2
    }
  }
  return [...rows.values()].sort((a, b) => b.points - a.points || b.wins - a.wins)
}
