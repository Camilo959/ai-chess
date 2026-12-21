/**
 * Integración manual contra la BD real (patrón test-ai-move): round-trip
 * create → save → get → list → stats y limpieza. NO es parte de la suite.
 *
 * Uso:  npx tsx scripts/test-db.ts
 */
import { Chess } from 'chess.js'
import { PostgresGameStore } from '../src/services/postgresGameStore.js'

try {
  process.loadEnvFile()
} catch {
  console.warn('⚠ Sin backend/.env.')
}

const url = process.env.DATABASE_URL?.trim()
if (!url) {
  console.error('❌ Falta DATABASE_URL en backend/.env.')
  process.exit(1)
}

const store = new PostgresGameStore(url)
const created: string[] = []

try {
  // 1) create + jugadas
  const g1 = await store.create()
  created.push(g1.id)
  const game = new Chess()
  const sanMoves = ['e4', 'e5', 'Nf3', 'Nc6']
  for (const san of sanMoves) game.move(san)
  g1.moves.push(...sanMoves)
  g1.whiteProviderId = 'gemini'
  g1.blackProviderId = 'groq'
  g1.lastStatus = 'ACTIVE'
  g1.moveReasonings = [
    { san: 'e4', by: 'white', providerId: 'gemini', reasoning: 'control del centro', at: new Date().toISOString() },
  ]
  await store.save(g1)

  // 2) partida terminada para stats
  const g2 = await store.create()
  created.push(g2.id)
  const mate = new Chess()
  for (const san of ['f3', 'e5', 'g4', 'Qh4']) mate.move(san)
  g2.moves.push('f3', 'e5', 'g4', 'Qh4')
  g2.whiteProviderId = 'gemini'
  g2.blackProviderId = 'groq'
  g2.lastStatus = 'CHECKMATE'
  g2.winner = 'black'
  g2.finishedAt = new Date().toISOString()
  await store.save(g2)

  // 3) upsert de g1 (cambia status)
  g1.lastStatus = 'CHECK'
  await store.save(g1)

  // verificaciones
  const got = await store.get(g1.id)
  const ok = (cond: boolean, msg: string) => {
    console.log(`${cond ? '✅' : '❌'} ${msg}`)
    if (!cond) process.exitCode = 1
  }
  ok(got?.moves.length === 4, `get tras upsert conserva moves (4): ${got?.moves.length}`)
  ok(got?.lastStatus === 'CHECK', `upsert actualizó status: ${got?.lastStatus}`)
  ok(got?.moveReasonings?.length === 1, `razonamientos persistidos: ${got?.moveReasonings?.length}`)

  const list = await store.list({ limit: 10 })
  ok(list.total >= 2, `list total (${list.total})`)
  ok(list.games.some((s) => s.id === g2.id && s.winner === 'black'), 'list expone winner de la partida mateada')

  const stats = await store.stats()
  const gem = stats.byProvider.find((p) => p.providerId === 'gemini')
  ok(gem !== undefined && gem.games >= 2, `stats gemini games: ${gem?.games}`)
  ok(stats.totals.finished >= 1, `stats finished: ${stats.totals.finished}`)
} finally {
  // limpieza SIEMPRE, también si una verificación lanzó (deja la BD como estaba)
  for (const id of created) {
    await store.sql`delete from games where id = ${id}`
  }
  console.log('🧹 Partidas de prueba eliminadas.')
  await store.close()
}
