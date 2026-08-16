import type { FastifyInstance } from 'fastify'
import { beforeEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.js'

const INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

let app: FastifyInstance

beforeEach(() => {
  app = buildApp()
})

async function createGame(): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/games' })
  expect(res.statusCode).toBe(201)
  return res.json().id
}

async function play(id: string, move: string) {
  return app.inject({
    method: 'POST',
    url: `/games/${id}/move`,
    payload: { move },
  })
}

describe('CORS', () => {
  it('incluye la cabecera access-control-allow-origin para el origen del frontend', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { origin: 'http://localhost:3001' },
    })

    expect(res.statusCode).toBe(200)
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3001')
  })
})

describe('POST /games', () => {
  it('crea una partida con id UUID v4 y posición inicial', async () => {
    const res = await app.inject({ method: 'POST', url: '/games' })
    expect(res.statusCode).toBe(201)

    const body = res.json()
    expect(body.id).toMatch(UUID_V4)
    expect(body.fen).toBe(INITIAL_FEN)
    // chess.js añade cabeceras PGN por defecto; aún no hay jugadas.
    expect(body.pgn).toBeTypeOf('string')
    expect(body.pgn).not.toContain('1. ')
    expect(body.turn).toBe('w')
    expect(body.status).toBe('ACTIVE')
    expect(body.inCheck).toBe(false)
    expect(body.isCheckmate).toBe(false)
    expect(body.isDraw).toBe(false)
    expect(body.isStalemate).toBe(false)
    expect(body.legalMoves).toHaveLength(20)
    expect(body.moveHistory).toEqual([])
  })

  it('crea ids distintos para cada partida', async () => {
    const [a, b] = [await createGame(), await createGame()]
    expect(a).not.toBe(b)
  })
})

describe('POST /games/:id/move', () => {
  it('aplica una jugada legal en SAN y devuelve el nuevo estado', async () => {
    const id = await createGame()
    const res = await play(id, 'e4')

    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body.moveHistory).toEqual(['e4'])
    expect(body.turn).toBe('b')
    // Sin captura en-passant posible, chess.js emite "-" en ese campo del FEN.
    expect(body.fen).toBe('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1')
    expect(body.legalMoves).toContain('e5')
    expect(body.status).toBe('ACTIVE')
  })

  it('aplica una jugada legal en UCI', async () => {
    const id = await createGame()
    const res = await play(id, 'e2e4')

    expect(res.statusCode).toBe(200)
    expect(res.json().moveHistory).toEqual(['e4'])
  })

  it('rechaza una jugada ilegal con 400 y un mensaje claro', async () => {
    const id = await createGame()
    // "e5" es SAN bien formado pero ilegal: el peón blanco está en e2.
    const res = await play(id, 'e5')

    expect(res.statusCode).toBe(400)
    const body = res.json()
    expect(body.error).toBe('ILLEGAL_MOVE')
    expect(body.message).toContain('e5')
  })

  it('rechaza una jugada UCI bien formada pero ilegal', async () => {
    const id = await createGame()
    const res = await play(id, 'e2e5')

    expect(res.statusCode).toBe(400)
    const body = res.json()
    expect(body.error).toBe('ILLEGAL_MOVE')
    expect(body.message).toContain('e2e5')
  })

  it('rechaza texto que no es ni SAN ni UCI', async () => {
    const id = await createGame()
    const res = await play(id, 'zz9')

    expect(res.statusCode).toBe(400)
    const body = res.json()
    expect(body.error).toBe('ILLEGAL_MOVE')
    expect(body.message).toContain('SAN')
  })

  it('devuelve 404 GAME_NOT_FOUND para un id inexistente', async () => {
    const res = await play('00000000-0000-4000-8000-000000000000', 'e4')

    expect(res.statusCode).toBe(404)
    expect(res.json().error).toBe('GAME_NOT_FOUND')
  })

  it('devuelve 400 INVALID_REQUEST si falta el campo move', async () => {
    const id = await createGame()
    const res = await app.inject({
      method: 'POST',
      url: `/games/${id}/move`,
      payload: {},
    })

    expect(res.statusCode).toBe(400)
    expect(res.json().error).toBe('INVALID_REQUEST')
  })
})

describe('GET /games/:id', () => {
  it('devuelve el estado completo tras varias jugadas', async () => {
    const id = await createGame()
    await play(id, 'e4')
    await play(id, 'e5')
    await play(id, 'Nf3')

    const res = await app.inject({ method: 'GET', url: `/games/${id}` })
    expect(res.statusCode).toBe(200)

    const body = res.json()
    expect(body.id).toBe(id)
    expect(body.moveHistory).toEqual(['e4', 'e5', 'Nf3'])
    expect(body.turn).toBe('b')
    expect(body.pgn).toContain('1. e4 e5 2. Nf3')
    expect(body.legalMoves).toContain('Nc6')
    expect(body.legalMoves.length).toBeGreaterThan(0)
  })

  it('mantiene el estado entre peticiones (el historial persiste en el store)', async () => {
    const id = await createGame()
    await play(id, 'd4')

    const res = await app.inject({ method: 'GET', url: `/games/${id}` })
    expect(res.json().moveHistory).toEqual(['d4'])
  })

  it('devuelve 404 para un id inexistente', async () => {
    const res = await app.inject({ method: 'GET', url: '/games/no-existe' })

    expect(res.statusCode).toBe(404)
    expect(res.json().error).toBe('GAME_NOT_FOUND')
  })
})
