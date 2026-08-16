import { describe, expect, it } from 'vitest'
import { InMemoryGameStore } from '../src/services/gameStore.js'

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

describe('InMemoryGameStore', () => {
  it('create() genera ids UUID v4 únicos con historial vacío', () => {
    const store = new InMemoryGameStore()
    const a = store.create()
    const b = store.create()

    expect(a.id).toMatch(UUID_V4)
    expect(b.id).toMatch(UUID_V4)
    expect(a.id).not.toBe(b.id)
    expect(a.moves).toEqual([])
    expect(a.createdAt).toEqual(expect.any(String))
  })

  it('get() devuelve undefined para ids inexistentes y save() persiste cambios', () => {
    const store = new InMemoryGameStore()
    expect(store.get('no-existe')).toBeUndefined()

    const record = store.create()
    record.moves.push('e4')
    store.save(record)

    expect(store.get(record.id)?.moves).toEqual(['e4'])
  })
})
