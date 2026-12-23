import { Chess } from 'chess.js'
import type { FastifyInstance } from 'fastify'
import { beforeEach, describe, expect, it } from 'vitest'
import type { ChessAIProvider } from '../src/ai/provider.js'
import { buildApp } from '../src/app.js'
import { analyse } from '../src/engine/analysis.js'
import { applyMoveToGame, setGameOutcome } from '../src/services/gameService.js'
import { InMemoryGameStore } from '../src/services/gameStore.js'
import type { GameRecord } from '../src/types.js'

const provider = (id: string, displayName: string): ChessAIProvider => ({
  id,
  displayName,
  getMove: async () => {
    throw new Error('no se usa')
  },
})

let app: FastifyInstance
let store: InMemoryGameStore

beforeEach(() => {
  store = new InMemoryGameStore()
  app = buildApp({ store, aiRegistry: new Map([['a', provider('a', 'Modelo A')]]), rateLimits: false })
})

/** Partida de IAs: las notas van solo en las jugadas que llevan texto. */
async function seed(moves: [san: string, reasoning?: string][], extra: Partial<GameRecord> = {}): Promise<string> {
  const record = await store.create()
  await store.save({ ...record, whiteProviderId: 'a', blackProviderId: 'retirado', aiMode: 'unguided', ...extra })
  for (const [i, [san, reasoning]] of moves.entries()) {
    await applyMoveToGame(store, record.id, san, reasoning ? { providerId: i % 2 ? 'retirado' : 'a', reasoning } : undefined)
  }
  return record.id
}

const get = (url: string) => app.inject({ method: 'GET', url })

describe('GET /games/:id/notes', () => {
  it('devuelve la nota de cada jugada de IA con su número', async () => {
    const id = await seed([['e4', 'Ocupa el centro.'], ['e5'], ['Nf3', 'Ataca e5.']])
    const { notes } = (await get(`/games/${id}/notes`)).json()
    expect(notes.map((n: { ply: number; san: string; reasoning: string }) => [n.ply, n.san, n.reasoning])).toEqual([
      [1, 'e4', 'Ocupa el centro.'],
      [3, 'Nf3', 'Ataca e5.'],
    ])
  })

  it('devuelve una lista vacía en una partida sin IAs y 404 si no existe', async () => {
    const id = (await app.inject({ method: 'POST', url: '/games' })).json().id
    expect((await get(`/games/${id}/notes`)).json()).toEqual({ notes: [] })
    expect((await get('/games/nada/notes')).statusCode).toBe(404)
  })
})

describe('GET /games/:id/pgn', () => {
  it('exporta cabeceras, jugadas y razonamientos que otro programa puede leer', async () => {
    const id = await seed([['f3', 'Abre {raro}\nel flanco.'], ['e5'], ['g4', 'Sigue.'], ['Qh4#', 'Es mate.']])
    const res = await get(`/games/${id}/pgn`)

    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toBe('application/x-chess-pgn; charset=utf-8')
    expect(res.headers['content-disposition']).toBe(`attachment; filename="ai-chess-${id.slice(0, 8)}.pgn"`)

    const read = new Chess()
    read.loadPgn(res.body)
    expect(read.history()).toEqual(['f3', 'e5', 'g4', 'Qh4#'])
    expect(read.getComments().map((c) => c.comment)).toEqual(['Abre (raro) el flanco.', 'Sigue.', 'Es mate.'])
    expect(read.getHeaders()).toMatchObject({
      Event: 'AI Chess, sin lista de jugadas',
      White: 'Modelo A',
      Black: 'retirado', // un modelo que ya no está configurado conserva su id
      Result: '0-1',
      Termination: 'normal',
    })
    expect(read.getHeaders().Date).toMatch(/^\d{4}\.\d{2}\.\d{2}$/)
    expect(read.getHeaders().UTCTime).toMatch(/^\d{2}:\d{2}:\d{2}$/)
  })

  it('añade la valoración de Stockfish junto al razonamiento', async () => {
    const id = await seed([['f3', 'Raro.'], ['e5'], ['g4'], ['Qh4#']])
    await store.saveAnalysis(id, analyse([{ cp: 30 }, { cp: -64 }, { cp: -70 }, { mate: -1 }, { mate: 0 }]))
    const { body } = await get(`/games/${id}/pgn`)
    expect(body).toContain('1. f3 {[%eval -0.64] Raro.} e5 {[%eval -0.70]} 2. g4 {[%eval #-1]} Qh4# 0-1')
  })

  it('distingue derrota por jugadas inválidas, decidida, detenida y en curso', async () => {
    const tags = async (id: string) => {
      const { body } = await get(`/games/${id}/pgn`)
      return [/\[Result "(.*)"\]/.exec(body)?.[1], /\[Termination "(.*)"\]/.exec(body)?.[1]]
    }
    const at = new Date().toISOString()

    const forfeit = await seed([['e4']])
    await setGameOutcome(store, forfeit, { kind: 'FORFEIT', loser: 'black', reason: 'x', at })
    expect(await tags(forfeit)).toEqual(['1-0', 'rules infraction'])

    const adjudicated = await seed([['e4']])
    await setGameOutcome(store, adjudicated, { kind: 'ADJUDICATED', winner: 'draw', rule: 'MOVE_LIMIT', reason: 'x', at })
    expect(await tags(adjudicated)).toEqual(['1/2-1/2', 'adjudication'])

    const aborted = await seed([['e4']])
    await setGameOutcome(store, aborted, { kind: 'ABORTED', reason: 'x', at })
    expect(await tags(aborted)).toEqual(['*', 'abandoned'])

    expect(await tags(await seed([['e4']]))).toEqual(['*', 'unterminated'])
  })

  it('404 si la partida no existe', async () => {
    expect((await get('/games/nada/pgn')).statusCode).toBe(404)
  })
})
