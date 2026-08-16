import type { FastifyInstance } from 'fastify'
import { beforeEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.js'
import type { GameState } from '../src/types.js'

let app: FastifyInstance

beforeEach(() => {
  app = buildApp()
})

async function newGame(): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/games' })
  expect(res.statusCode).toBe(201)
  return res.json().id
}

/** Juega la secuencia completa y devuelve el estado tras la última jugada. */
async function playMoves(id: string, moves: string[]): Promise<GameState> {
  let body: GameState | undefined
  for (const move of moves) {
    const res = await app.inject({
      method: 'POST',
      url: `/games/${id}/move`,
      payload: { move },
    })
    expect(res.statusCode, `move "${move}" should be legal`).toBe(200)
    body = res.json()
  }
  if (!body) throw new Error('moves cannot be empty')
  return body
}

/** Mate del pastor: 1. f3 e5 2. g4 Qh4# */
const FOOLS_MATE = ['f3', 'e5', 'g4', 'Qh4']

/** Ahogado más corto conocido (Sam Loyd, 1866): 10 jugadas y negro no puede mover. */
const LOYD_STALEMATE = [
  'e3', 'a5',
  'Qh5', 'Ra6',
  'Qxa5', 'h5',
  'Qxc7', 'Rah6',
  'h4', 'f6',
  'Qxd7+', 'Kf7',
  'Qxb7', 'Qd3',
  'Qxb8', 'Qh7',
  'Qxc8', 'Kg6',
  'Qe6',
]

describe('finales de partida', () => {
  it('detecta jaque mate (mate del pastor) y bloquea jugadas posteriores', async () => {
    const id = await newGame()
    const final = await playMoves(id, FOOLS_MATE)

    expect(final.status).toBe('CHECKMATE')
    expect(final.isCheckmate).toBe(true)
    expect(final.inCheck).toBe(true)
    expect(final.isDraw).toBe(false)
    expect(final.legalMoves).toEqual([])
    expect(final.turn).toBe('w')

    // La partida terminó: cualquier jugada adicional se rechaza.
    const after = await app.inject({
      method: 'POST',
      url: `/games/${id}/move`,
      payload: { move: 'Nf3' },
    })
    expect(after.statusCode).toBe(400)
    expect(after.json().error).toBe('GAME_ALREADY_OVER')

    // GET refleja el mismo estado final.
    const state = await app.inject({ method: 'GET', url: `/games/${id}` })
    expect(state.json().status).toBe('CHECKMATE')
  })

  it('detecta tablas por ahogado (ahogado de Sam Loyd)', async () => {
    const id = await newGame()
    const final = await playMoves(id, LOYD_STALEMATE)

    expect(final.status).toBe('STALEMATE')
    expect(final.isStalemate).toBe(true)
    expect(final.isDraw).toBe(true)
    expect(final.inCheck).toBe(false) // ahogado: sin jaque, pero sin jugadas legales
    expect(final.isCheckmate).toBe(false)
    expect(final.legalMoves).toEqual([])

    const after = await app.inject({
      method: 'POST',
      url: `/games/${id}/move`,
      payload: { move: 'Kf6' },
    })
    expect(after.statusCode).toBe(400)
    expect(after.json().error).toBe('GAME_ALREADY_OVER')
  })
})
