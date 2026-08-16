import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import {
  IllegalMoveError,
  applyMove,
  deriveStatus,
  replayGame,
  toState,
} from '../src/chess/gameState.js'

describe('applyMove', () => {
  it('acepta SAN y devuelve la notación normalizada', () => {
    const game = new Chess()
    expect(applyMove(game, 'Nf3')).toBe('Nf3')
    expect(game.turn()).toBe('b')
  })

  it('acepta UCI, incluida la promoción', () => {
    const game = new Chess()
    expect(applyMove(game, 'g1f3')).toBe('Nf3')

    // Peón blanco a punto de coronar.
    const promo = new Chess('4k3/P7/8/8/8/8/8/4K3 w - - 0 1')
    expect(applyMove(promo, 'a7a8q')).toMatch(/^a8=Q\+?$/)
    expect(promo.fen().startsWith('Q3k3')).toBe(true)
  })

  it('lanza IllegalMoveError con mensaje claro para jugadas ilegales', () => {
    const game = new Chess()
    expect(() => applyMove(game, 'e5')).toThrow(IllegalMoveError)
    expect(() => applyMove(game, 'e2e5')).toThrow(/not a legal move in the current position/)
    expect(() => applyMove(game, 'xyz')).toThrow(/SAN/)
    expect(() => applyMove(game, '   ')).toThrow(/empty/i)
  })

  it('no modifica la posición cuando la jugada es ilegal', () => {
    const game = new Chess()
    const fenBefore = game.fen()

    expect(() => applyMove(game, 'Ke2')).toThrow(IllegalMoveError) // e2 ocupado por el propio peón
    expect(game.fen()).toBe(fenBefore)
    expect(applyMove(game, 'e4')).toBe('e4') // la instancia sigue funcional
  })
})

describe('replayGame + toState', () => {
  it('reconstruye la partida desde el historial SAN', () => {
    const game = replayGame(['e4', 'c5'])
    expect(game.turn()).toBe('w')
    expect(game.fen()).toBe('rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2')
  })

  it('produce un snapshot completo del estado', () => {
    const game = replayGame(['e4', 'e5'])
    const state = toState(
      { id: 'id-de-prueba', createdAt: '2026-08-15T00:00:00.000Z', moves: ['e4', 'e5'] },
      game,
    )

    expect(state.id).toBe('id-de-prueba')
    expect(state.status).toBe('ACTIVE')
    expect(state.legalMoves).toContain('Nf3')
    expect(state.moveHistory).toEqual(['e4', 'e5'])
    expect(state.pgn).toContain('1. e4 e5')
  })
})

describe('deriveStatus', () => {
  it('devuelve CHECK cuando hay jaque sin mate', () => {
    const game = replayGame(['e4', 'e5', 'Qh5', 'Nc6', 'Qxf7+'])
    expect(game.isCheck()).toBe(true)
    expect(deriveStatus(game)).toBe('CHECK')
  })
})
