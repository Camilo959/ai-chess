import type { HeadToHeadStats, Rating } from '../types.js'

const START = 1500
const SCALE = Math.LN10 / 400
/** Un intervalo del 95 % son 1,96 desviaciones típicas. */
const Z95 = 1.96

/** Puntuación esperada (0 a 1) de `a` contra `b`. */
const expected = (a: number, b: number) => 1 / (1 + 10 ** ((b - a) / 400))

/**
 * ELO por máxima verosimilitud, como las listas de motores: busca las
 * puntuaciones que mejor explican todos los resultados a la vez, así que no
 * depende del orden de las partidas (los modelos no mejoran entre una y otra).
 *
 * Cada modelo parte de unas tablas imaginarias contra un rival de 1500. Evita
 * que quien lo ha ganado todo tenga un ELO infinito y pesa menos con cada partida.
 */
export function ratings(results: HeadToHeadStats[]): Rating[] {
  const opponents = new Map<string, { rival: string; games: number; score: number }[]>()
  const add = (id: string, rival: string, games: number, score: number) => {
    opponents.set(id, [...(opponents.get(id) ?? []), { rival, games, score }])
  }
  for (const r of results) {
    const games = r.whiteWins + r.blackWins + r.draws
    if (r.white === r.black || games === 0) continue // contra sí mismo no dice nada
    add(r.white, r.black, games, r.whiteWins + r.draws / 2)
    add(r.black, r.white, games, r.blackWins + r.draws / 2)
  }

  const elo = new Map([...opponents.keys()].map((id) => [id, START]))
  /** Desajuste entre lo puntuado y lo esperado, e información que aportan las partidas. */
  const fit = (id: string) => {
    const own = elo.get(id)!
    let surplus = 0.5 - expected(own, START)
    let information = expected(own, START) * (1 - expected(own, START))
    for (const { rival, games, score } of opponents.get(id)!) {
      const e = expected(own, elo.get(rival)!)
      surplus += score - games * e
      information += games * e * (1 - e)
    }
    return { surplus, information }
  }

  for (let round = 0; round < 500; round++) {
    let largest = 0
    for (const id of elo.keys()) {
      const { surplus, information } = fit(id)
      const step = Math.max(-200, Math.min(200, surplus / (information * SCALE)))
      elo.set(id, elo.get(id)! + step)
      largest = Math.max(largest, Math.abs(step))
    }
    if (largest < 1e-6) break
  }

  return [...elo]
    .map(([providerId, value]) => ({
      providerId,
      elo: Math.round(value),
      margin: Math.round(Z95 / (SCALE * Math.sqrt(fit(providerId).information))),
      games: opponents.get(providerId)!.reduce((sum, o) => sum + o.games, 0),
    }))
    .sort((a, b) => b.elo - a.elo)
}
