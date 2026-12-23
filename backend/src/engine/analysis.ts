import type { GameAnalysis, MoveQuality, PositionEval, SideAnalysis } from '../types.js'

/** Ventaja (centipeones) y jugadas seguidas para dar una partida por resuelta. */
const DECIDED_CP = 1000
const DECIDED_PLIES = 6
/** Ventaja que gana la partida al llegar al tope de jugadas. */
const LIMIT_CP = 300

/**
 * Probabilidad (0 a 100) de que ganen las blancas en la posición `ply`. Fórmula
 * de Lichess, ajustada con partidas reales: https://lichess.org/page/accuracy
 */
export function whiteChances(e: PositionEval, ply: number): number {
  if (e.mate === 0) return ply % 2 ? 100 : 0 // acaba de dar mate quien ha movido
  if (e.mate !== undefined) return e.mate > 0 ? 100 : 0
  return 100 / (1 + Math.exp(-0.00368208 * (e.cp ?? 0)))
}

/** Lo que pierde con su jugada quien llega a la posición `ply`, en puntos de probabilidad. */
export function chancesLost(evals: PositionEval[], ply: number): number {
  const before = whiteChances(evals[ply - 1], ply - 1)
  const after = whiteChances(evals[ply], ply)
  return Math.max(0, ply % 2 ? before - after : after - before)
}

/** Umbrales de Lichess. undefined: jugada correcta. */
export function qualityOf(lost: number): MoveQuality | undefined {
  if (lost >= 15) return 'blunder'
  if (lost >= 10) return 'mistake'
  if (lost >= 5) return 'inaccuracy'
  return undefined
}

/** Precisión de una jugada (0 a 100), con la fórmula de Lichess. */
function moveAccuracy(lost: number): number {
  return Math.min(100, Math.max(0, 103.1668 * Math.exp(-0.04354 * lost) - 3.1669))
}

const round1 = (n: number) => Math.round(n * 10) / 10

/** Valora cada jugada y resume cada bando. `evals[n]` es la posición tras n jugadas. */
export function analyse(evals: PositionEval[]): GameAnalysis {
  const side = (first: 1 | 2): SideAnalysis => {
    const losses: number[] = []
    for (let ply = first; ply < evals.length; ply += 2) losses.push(chancesLost(evals, ply))
    const count = (quality: MoveQuality) => losses.filter((lost) => qualityOf(lost) === quality).length
    const sum = losses.reduce((total, lost) => total + moveAccuracy(lost), 0)
    return {
      moves: losses.length,
      accuracy: losses.length ? round1(sum / losses.length) : 0,
      inaccuracies: count('inaccuracy'),
      mistakes: count('mistake'),
      blunders: count('blunder'),
    }
  }
  return {
    evals: evals.map(({ cp, mate, best }, ply) => ({
      cp,
      mate,
      best,
      chances: round1(whiteChances({ cp, mate }, ply)),
      quality: ply ? qualityOf(chancesLost(evals, ply)) : undefined,
    })),
    white: side(1),
    black: side(2),
  }
}

/** Bando con al menos esa ventaja, o undefined. */
function ahead(e: PositionEval, cp: number): 'white' | 'black' | undefined {
  const value = e.mate !== undefined ? e.mate * Infinity : (e.cp ?? 0)
  if (value >= cp) return 'white'
  if (value <= -cp) return 'black'
  return undefined
}

export interface Verdict {
  rule: 'ADVANTAGE' | 'MOVE_LIMIT'
  winner: 'white' | 'black' | 'draw'
}

/**
 * Decide una partida entre IAs para no gastar cuota en lo que ya está resuelto:
 * ventaja aplastante mantenida, o tope de jugadas.
 */
export function adjudicate(evals: PositionEval[], maxMoves: number): Verdict | undefined {
  const last = evals.slice(-DECIDED_PLIES)
  const winner = ahead(last.at(-1) ?? {}, DECIDED_CP)
  if (winner && last.length === DECIDED_PLIES && last.every((e) => ahead(e, DECIDED_CP) === winner)) {
    return { rule: 'ADVANTAGE', winner }
  }
  if (evals.length - 1 >= maxMoves) return { rule: 'MOVE_LIMIT', winner: ahead(evals.at(-1)!, LIMIT_CP) ?? 'draw' }
  return undefined
}
