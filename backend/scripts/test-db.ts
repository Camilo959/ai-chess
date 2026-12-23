/**
 * Integración manual contra la BD real (patrón test-ai-move): round-trip
 * create → save → get → list → stats y limpieza. NO es parte de la suite.
 *
 * Uso:  npx tsx scripts/test-db.ts
 */
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { Chess } from 'chess.js'
import { analyse } from '../src/engine/analysis.js'
import { applyMoveToGame, clearGamePause, setGamePause } from '../src/services/gameService.js'
import { PostgresGameStore } from '../src/services/postgresGameStore.js'
import type { Tournament } from '../src/types.js'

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
const tournaments: string[] = []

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
  g1.aiMode = 'unguided'
  await store.save(g1)
  // La nota de la IA viaja en la misma escritura que la jugada.
  await applyMoveToGame(store, g1.id, 'Bb5', {
    providerId: 'gemini',
    reasoning: 'española',
    latencyMs: 1200,
    usage: { promptTokens: 300, completionTokens: 40 },
    rejected: [{ code: 'ILLEGAL_MOVE', answer: 'Ke9' }],
  })
  await setGamePause(store, g1.id, { reason: 'QUOTA', providerId: 'groq', code: 'RATE_LIMITED', at: new Date().toISOString() })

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

  // 3) persona (negras) contra IA: aparte de la clasificación
  const before = await store.stats()
  const g3 = await store.create()
  created.push(g3.id)
  await store.save({ ...g3, whiteProviderId: 'gemini', aiMode: 'guided', lastStatus: 'RESIGNED', winner: 'white' })
  const after = await store.stats()

  // 4) torneo con una partida asignada
  const tournament: Tournament = {
    id: randomUUID(), createdAt: new Date().toISOString(), status: 'PAUSED', mode: 'guided', rounds: 1,
    providerIds: ['gemini', 'groq'], pairings: [{ round: 1, white: 'gemini', black: 'groq' }],
  }
  tournaments.push(tournament.id)
  await store.saveTournament(tournament)
  const g4 = await store.create()
  created.push(g4.id)
  await store.save({ ...g4, tournamentId: tournament.id })
  tournament.pairings[0].gameId = g4.id
  await store.saveTournament(tournament)

  // verificaciones
  const got = await store.get(g1.id)
  const ok = (cond: boolean, msg: string) => {
    console.log(`${cond ? '✅' : '❌'} ${msg}`)
    if (!cond) process.exitCode = 1
  }
  ok(got?.moves.length === 5, `get conserva moves (5): ${got?.moves.length}`)
  ok(got?.moveReasonings?.[0]?.ply === 5 && got.moveReasonings[0].reasoning === 'española', 'razonamiento persistido con su número de jugada')
  ok(got?.pause?.reason === 'QUOTA' && got.lastStatus === 'PAUSED', `pausa persistida: ${got?.lastStatus}`)
  ok(got?.aiMode === 'unguided', `modo persistido: ${got?.aiMode}`)

  // El análisis se escribe aparte: ni pisa la partida ni lo pisa save().
  await store.saveAnalysis(g1.id, analyse([{ cp: 20, best: 'e4' }, { cp: -400 }]))
  await store.save(got!)
  const analyzed = await store.get(g1.id)
  ok(analyzed?.analysis?.evals.length === 2 && analyzed.moves.length === 5, `análisis persistido: ${JSON.stringify(analyzed?.analysis?.white)}`)

  await clearGamePause(store, g1.id)
  const resumed = await store.get(g1.id)
  ok(resumed?.pause === undefined && resumed?.lastStatus === 'ACTIVE', `pausa retirada: ${resumed?.lastStatus}`)

  const list = await store.list({ limit: 10 })
  ok(list.total >= 2, `list total (${list.total})`)
  ok(list.games.some((s) => s.id === g2.id && s.winner === 'black'), 'list expone winner de la partida mateada')

  const stats = await store.stats()
  const gem = stats.byProvider.find((p) => p.providerId === 'gemini')
  ok(gem !== undefined && gem.games >= 2, `stats gemini games: ${gem?.games}`)
  ok(stats.totals.finished >= 1, `stats finished: ${stats.totals.finished}`)
  ok(isDeepStrictEqual(await store.getTournament(tournament.id), tournament), 'torneo persistido')
  ok((await store.listTournaments())[0]?.id === tournament.id, 'torneos, los más recientes primero')
  const own = await store.list({ tournamentId: tournament.id })
  ok(own.total === 1 && own.games[0].id === g4.id && (await store.get(g4.id))?.tournamentId === tournament.id, 'partida ligada a su torneo')
  const [was, now] = [before, after].map((s) => s.versusHumans.find((v) => v.providerId === 'gemini'))
  ok(now?.wins === (was?.wins ?? 0) + 1 && now.games === (was?.games ?? 0) + 1, `contra personas: ${JSON.stringify(now)}`)
  ok(JSON.stringify([after.byProvider, after.totals]) === JSON.stringify([before.byProvider, before.totals]), 'la partida contra una persona no toca la clasificación')
  const free = (await store.stats({ mode: 'unguided' })).byProvider.find((p) => p.providerId === 'gemini')
  ok(free !== undefined && free.analyzedMoves >= 1 && free.accuracy > 0 && free.blunders >= 1, `precisión por modelo: ${free?.accuracy}`)
  ok(list.games.find((s) => s.id === g1.id)?.moveCount === 5, 'list cuenta las jugadas')
  ok(free !== undefined && free.aiMoves >= 1 && free.avgTokens > 0 && free.illegalAttempts >= 1, `telemetría por modo: ${JSON.stringify(free)}`)
} finally {
  // limpieza SIEMPRE, también si una verificación lanzó (deja la BD como estaba)
  for (const id of created) {
    await store.sql`delete from games where id = ${id}`
  }
  for (const id of tournaments) await store.sql`delete from tournaments where id = ${id}`
  console.log('🧹 Partidas de prueba eliminadas.')
  await store.close()
}
