import { createHash, randomBytes } from 'node:crypto'
import type { Duel, DuelClock, DuelState, GameRecord, Side } from '../types.js'

/** Relojes que se pueden elegir al crear la partida. */
export const CLOCKS = {
  '5+0': { initialMs: 5 * 60_000, incrementMs: 0 },
  '10+0': { initialMs: 10 * 60_000, incrementMs: 0 },
  '15+10': { initialMs: 15 * 60_000, incrementMs: 10_000 },
} as const

export type ClockId = keyof typeof CLOCKS

/** Hasta que cada bando no ha movido, el reloj no corre y nadie puede perder. */
export const FREE_PLIES = 2

export const other = (side: Side): Side => (side === 'white' ? 'black' : 'white')
export const sideToMove = (record: GameRecord): Side => (record.moves.length % 2 ? 'black' : 'white')
export const isFinished = (record: GameRecord): boolean => Boolean(record.outcome || record.winner)
export const hasBothPlayers = (duel: Duel): boolean => Boolean(duel.white && duel.black)

/** Clave de un sitio o de una invitación. En la base de datos solo queda su huella. */
export const newKey = (): string => randomBytes(16).toString('base64url')
export const fingerprint = (key: string): string => createHash('sha256').update(key).digest('hex')

/** Con qué demuestra alguien que un sitio es suyo: la clave de su navegador o su cuenta. */
export interface SeatClaim {
  key?: string
  userId?: string
}

export function sideOf(duel: Duel, claim: SeatClaim): Side | undefined {
  const print = claim.key && fingerprint(claim.key)
  return (['white', 'black'] as const).find((side) => {
    const seat = duel[side]
    return seat && ((print && seat.key === print) || (claim.userId && seat.userId === claim.userId))
  })
}

/** Tiempo que le queda a un bando. Solo corre el de quien tiene el turno. */
export function timeLeft(clock: DuelClock, side: Side, turn: Side, now: number): number {
  const spent = side === turn && clock.startedAt !== undefined ? now - clock.startedAt : 0
  return Math.max(0, clock[side] - spent)
}

/** Lo que ve cualquiera: ni claves ni cuentas. */
export function publicDuel(record: GameRecord, now = Date.now()): DuelState | undefined {
  const { duel } = record
  if (!duel) return undefined
  const { clock } = duel
  const over = isFinished(record)
  const left = (side: Side) => (over ? clock![side] : timeLeft(clock!, side, sideToMove(record), now))
  return {
    ready: hasBothPlayers(duel),
    openSide: hasBothPlayers(duel) ? undefined : duel.white ? 'black' : 'white',
    clock: clock && {
      initialMs: clock.initialMs,
      incrementMs: clock.incrementMs,
      white: left('white'),
      black: left('black'),
      running: !over && clock.startedAt !== undefined,
    },
    drawOffer: over ? undefined : duel.drawOffer,
    rematchBy: duel.rematchBy,
    rematchId: duel.rematchId,
  }
}
