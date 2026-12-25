import type { DuelClock, GameRecord, PositionEval, Side } from '../types.js'
import { replayGame } from './gameState.js'

const RESULT = { white: '1-0', black: '0-1', draw: '1/2-1/2' } as const

const MODE = { guided: 'con lista de jugadas', unguided: 'sin lista de jugadas' } as const

/** Valores del estándar PGN para la etiqueta Termination. */
function termination(record: GameRecord): string {
  if (record.outcome?.kind === 'FORFEIT') return 'rules infraction'
  if (record.outcome?.kind === 'ADJUDICATED') return 'adjudication'
  if (record.outcome?.kind === 'TIMEOUT') return 'time forfeit'
  if (record.outcome?.kind === 'ABORTED' || record.outcome?.kind === 'ABANDONED') return 'abandoned'
  return record.winner ? 'normal' : 'unterminated'
}

/** Segundos de cada bando y, si lo hay, lo que se suma por jugada. '-': sin reloj. */
function timeControl(clock: DuelClock | undefined): string {
  if (!clock) return '-'
  return `${clock.initialMs / 1000}${clock.incrementMs ? `+${clock.incrementMs / 1000}` : ''}`
}

/** Las llaves abren y cierran comentarios en PGN: dentro de uno no pueden aparecer. */
function commentText(text: string): string {
  return text.replaceAll('{', '(').replaceAll('}', ')').replace(/\s+/g, ' ').trim()
}

/** Valoración en el formato que leen Lichess y otros programas: [%eval 0.35] o [%eval #-3]. */
function evalTag(e: PositionEval | undefined): string {
  if (!e || e.mate === 0) return ''
  return e.mate !== undefined ? `[%eval #${e.mate}]` : `[%eval ${((e.cp ?? 0) / 100).toFixed(2)}]`
}

/**
 * PGN completo para abrir la partida en otros programas: cabeceras con los
 * modelos y el resultado, y la valoración de Stockfish y el razonamiento de cada
 * IA como comentarios.
 */
export function exportPgn(record: GameRecord, nameOf: (providerId: string | undefined) => string): string {
  /** "Ana (Gemini)" si la IA juega por una persona. */
  const player = (side: Side, providerId: string | undefined) => {
    const seat = record.aiDuel?.[side]
    return seat ? `${seat.alias ?? 'Cuenta borrada'} (${nameOf(providerId)})` : nameOf(providerId)
  }
  const notes = new Map(record.moveReasonings?.map((note) => [note.ply, note]))

  // Los comentarios se asocian a la posición, así que se añaden al ir jugando.
  const game = replayGame([])
  record.moves.forEach((san, i) => {
    game.move(san)
    const comment = `${evalTag(record.analysis?.evals[i + 1])} ${commentText(notes.get(i + 1)?.reasoning ?? '')}`.trim()
    if (comment) game.setComment(comment)
  })

  const [date, time] = record.createdAt.split(/[T.]/)
  const headers = {
    Event: record.aiMode ? `AI Chess, ${MODE[record.aiMode]}` : 'AI Chess',
    Date: date.replaceAll('-', '.'),
    White: player('white', record.whiteProviderId),
    Black: player('black', record.blackProviderId),
    Result: record.winner ? RESULT[record.winner] : '*',
    UTCDate: date.replaceAll('-', '.'),
    UTCTime: time,
    Termination: termination(record),
    ...(record.duel && { TimeControl: timeControl(record.duel.clock) }),
  }
  for (const [key, value] of Object.entries(headers)) game.setHeader(key, value.replaceAll('"', "'"))
  return `${game.pgn()}\n`
}
