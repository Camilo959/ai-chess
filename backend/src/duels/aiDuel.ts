import type { AIDuel, AIDuelState, GameRecord, Side } from '../types.js'
import { isFinished } from './duel.js'

/** Caracteres de una estrategia: dos o tres ideas claras, y poco gasto en cada jugada. */
export const STRATEGY_MAX = 300
/** Vida de una invitación sin aceptar y de una partida en la que nadie mueve. */
export const EXPIRE_MS = 7 * 24 * 60 * 60_000

export const isReady = (duel: AIDuel): boolean => Boolean(duel.white && duel.black)

/** En una línea y sin caracteres invisibles, que podrían esconder texto a quien la lea. */
export const cleanStrategy = (text: string): string => text.normalize('NFC').replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim()

export function sideOfUser(duel: AIDuel, userId: string): Side | undefined {
  return (['white', 'black'] as const).find((side) => duel[side]?.userId === userId)
}

/** Última vez que la partida avanzó. */
export function lastProgress(record: GameRecord): number {
  return Date.parse(record.moveReasonings?.at(-1)?.at ?? record.aiDuel?.startedAt ?? record.createdAt)
}

/** Lo que ve cualquiera: sin cuentas y, hasta que termina, sin estrategias. */
export function publicAIDuel(record: GameRecord): AIDuelState | undefined {
  const { aiDuel } = record
  if (!aiDuel) return undefined
  const ready = isReady(aiDuel)
  const reveal = ready && isFinished(record)
  const seat = (side: Side) => {
    const it = aiDuel[side]
    return it && { alias: it.alias, providerId: it.providerId, strategy: reveal ? it.strategy : undefined }
  }
  return {
    ready,
    openSide: ready ? undefined : aiDuel.white ? 'black' : 'white',
    white: seat('white'),
    black: seat('black'),
  }
}
