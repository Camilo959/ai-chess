import { randomUUID } from 'node:crypto'
import type { GameRecord } from '../types.js'

/**
 * Abstracción de persistencia de partidas.
 *
 * Contrato:
 * - create(): registra y devuelve una partida nueva con id UUID v4.
 * - get(id): devuelve el registro actual, o undefined si no existe.
 * - save(record): persiste un registro obtenido con create()/get() tras
 *   modificarlo (p. ej. al añadir una jugada a `moves`).
 *
 * La Etapa 1 usa InMemoryGameStore. Cuando llegue la persistencia real
 * (Redis, SQLite, ...) basta con otra implementación de esta interfaz:
 * las rutas no cambian.
 */
export interface GameStore {
  create(): GameRecord
  get(id: string): GameRecord | undefined
  save(record: GameRecord): void
}

/**
 * Implementación en memoria: las partidas se pierden al reiniciar el proceso.
 * Aceptable para la Etapa 1; el resto del código solo conoce la interfaz.
 */
export class InMemoryGameStore implements GameStore {
  private readonly games = new Map<string, GameRecord>()

  create(): GameRecord {
    const record: GameRecord = {
      // UUID v4 nativo de Node (crypto.randomUUID), sin dependencias extra.
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      moves: [],
    }
    this.games.set(record.id, record)
    return record
  }

  get(id: string): GameRecord | undefined {
    return this.games.get(id)
  }

  save(record: GameRecord): void {
    this.games.set(record.id, record)
  }
}
