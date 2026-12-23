import type { GameRecord } from '../types.js'
import { replayGame } from './gameState.js'

const RESULT = { white: '1-0', black: '0-1', draw: '1/2-1/2' } as const

const MODE = { guided: 'con lista de jugadas', unguided: 'sin lista de jugadas' } as const

/** Valores del estándar PGN para la etiqueta Termination. */
function termination(record: GameRecord): string {
  if (record.outcome?.kind === 'FORFEIT') return 'rules infraction'
  if (record.outcome) return 'abandoned'
  return record.winner ? 'normal' : 'unterminated'
}

/** Las llaves abren y cierran comentarios en PGN: dentro de uno no pueden aparecer. */
function commentText(text: string): string {
  return text.replaceAll('{', '(').replaceAll('}', ')').replace(/\s+/g, ' ').trim()
}

/**
 * PGN completo para abrir la partida en otros programas: cabeceras con los
 * modelos y el resultado, y el razonamiento de cada IA como comentario.
 */
export function exportPgn(record: GameRecord, nameOf: (providerId: string | undefined) => string): string {
  const notes = new Map(record.moveReasonings?.map((note) => [note.ply, note]))

  // Los comentarios se asocian a la posición, así que se añaden al ir jugando.
  const game = replayGame([])
  record.moves.forEach((san, i) => {
    game.move(san)
    const note = notes.get(i + 1)
    if (note?.reasoning) game.setComment(commentText(note.reasoning))
  })

  const [date, time] = record.createdAt.split(/[T.]/)
  const headers = {
    Event: record.aiMode ? `AI Chess, ${MODE[record.aiMode]}` : 'AI Chess',
    Date: date.replaceAll('-', '.'),
    White: nameOf(record.whiteProviderId),
    Black: nameOf(record.blackProviderId),
    Result: record.winner ? RESULT[record.winner] : '*',
    UTCDate: date.replaceAll('-', '.'),
    UTCTime: time,
    Termination: termination(record),
  }
  for (const [key, value] of Object.entries(headers)) game.setHeader(key, value.replaceAll('"', "'"))
  return `${game.pgn()}\n`
}
