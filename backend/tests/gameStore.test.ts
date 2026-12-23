import { describe, expect, it } from 'vitest'
import { InMemoryGameStore } from '../src/services/gameStore.js'
import { applyMoveToGame } from '../src/services/gameService.js'
import type { GameRecord } from '../src/types.js'

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

describe('InMemoryGameStore', () => {
  it('create() genera ids UUID v4 únicos con historial vacío', async () => {
    const store = new InMemoryGameStore()
    const a = await store.create()
    const b = await store.create()

    expect(a.id).toMatch(UUID_V4)
    expect(b.id).toMatch(UUID_V4)
    expect(a.id).not.toBe(b.id)
    expect(a.moves).toEqual([])
    expect(a.createdAt).toEqual(expect.any(String))
  })

  it('get() devuelve undefined para ids inexistentes y save() persiste cambios', async () => {
    const store = new InMemoryGameStore()
    expect(await store.get('no-existe')).toBeUndefined()

    const record = await store.create()
    record.moves.push('e4')
    await store.save(record)

    const got = await store.get(record.id)
    expect(got?.moves).toEqual(['e4'])
  })
})

describe('list(): historial paginado con filtros', () => {
  it('ordena por fecha descendente, pagina y filtra por provider', async () => {
    const store = new InMemoryGameStore()
    const manual = await store.create() // sin providers
    const ai = await seedFinishedGame(store, 'gemini', 'groq', 'black') // mate: gana negras

    const page = await store.list({ limit: 1 })
    expect(page.total).toBe(2)
    expect(page.games).toHaveLength(1)

    const filtered = await store.list({ providerId: 'gemini' })
    expect(filtered.total).toBe(1)
    expect(filtered.games[0].id).toBe(ai.id)
    expect(filtered.games[0].winner).toBe('black')

    const byStatus = await store.list({ status: 'CHECKMATE' })
    expect(byStatus.games.map((g) => g.id)).toEqual([ai.id])

    const manualSummary = (await store.list({ status: 'ACTIVE' })).games[0]
    expect(manualSummary.id).toBe(manual.id)
    expect(manualSummary.moveCount).toBe(0)
  })
})

describe('stats(): agregados por provider', () => {
  it('cuenta wins/losses/draws/forfeits y head-to-head', async () => {
    const store = new InMemoryGameStore()
    await seedFinishedGame(store, 'gemini', 'groq', 'black') // gemini pierde
    await seedFinishedGame(store, 'groq', 'gemini', 'white') // groq pierde
    await seedFinishedGame(store, 'gemini', 'groq', 'draw')
    await seedForfeit(store, 'gemini', 'groq', 'white') // gemini pierde por forfeit
    const live = await store.create() // en curso: no cuenta como terminada
    await store.save({ ...live, whiteProviderId: 'gemini', blackProviderId: 'groq' })
    await store.create() // sin IAs: no cuenta

    const stats = await store.stats()
    const gem = stats.byProvider.find((p) => p.providerId === 'gemini')!
    const grq = stats.byProvider.find((p) => p.providerId === 'groq')!

    expect(gem.games).toBe(5)
    expect(gem.wins).toBe(0)
    expect(gem.draws).toBe(1)
    expect(gem.losses).toBe(3)
    expect(gem.forfeits).toBe(1)

    expect(grq.games).toBe(5)
    expect(grq.wins).toBe(3) // mate como negras + mate como blancas + forfeit del rival
    expect(grq.forfeits).toBe(0) // el que hizo forfeit fue gemini

    expect(stats.totals.games).toBe(5)
    expect(stats.totals.finished).toBe(4)

    const h2h = stats.headToHead.find((h) => h.white === 'gemini' && h.black === 'groq')!
    expect(h2h).toMatchObject({ whiteWins: 0, blackWins: 2, draws: 1 })
  })
})

// --- helpers ----------------------------------------------------------------

/** Partida AI terminada con winner explícito (mate del pastor guionizado). */
async function seedFinishedGame(
  store: InMemoryGameStore,
  white: string,
  black: string,
  winner: 'white' | 'black' | 'draw',
): Promise<GameRecord> {
  const record = await store.create()
  record.whiteProviderId = white
  record.blackProviderId = black

  const moves =
    winner === 'draw'
      ? ['e4'] // tablas sintéticas: al store solo le importan los campos
      : winner === 'black'
        ? ['f3', 'e5', 'g4', 'Qh4'] // mate del pastor: gana negras
        : ['e4', 'f6', 'd4', 'g5', 'Qh5'] // mate real de blancas (verificado con chess.js)
  record.moves.push(...moves)
  record.lastStatus = winner === 'draw' ? 'DRAW' : 'CHECKMATE'
  record.winner = winner
  record.finishedAt = new Date().toISOString()
  await store.save(record)
  return record
}

/** FORFEIT de `loser` en una partida gemini-vs-groq. */
async function seedForfeit(
  store: InMemoryGameStore,
  white: string,
  black: string,
  loser: 'white' | 'black',
): Promise<GameRecord> {
  const record = await store.create()
  record.whiteProviderId = white
  record.blackProviderId = black
  record.outcome = { kind: 'FORFEIT', loser, reason: 'test forfeit', at: new Date().toISOString() }
  record.lastStatus = 'FORFEIT'
  record.winner = loser === 'white' ? 'black' : 'white'
  record.finishedAt = record.outcome.at
  await store.save(record)
  return record
}

// Referencia cruzada: el winner de un mate real también lo fija gameService.
describe('integración con gameService', () => {
  it('un mate aplicado por el servicio deja winner y finishedAt', async () => {
    const store = new InMemoryGameStore()
    const record = await store.create()
    for (const move of ['f3', 'e5', 'g4', 'Qh4']) {
      await applyMoveToGame(store, record.id, move)
    }
    const saved = await store.get(record.id)
    expect(saved?.winner).toBe('black')
    expect(saved?.lastStatus).toBe('CHECKMATE')
    expect(saved?.finishedAt).toEqual(expect.any(String))
  })
})
