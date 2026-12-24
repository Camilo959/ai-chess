/**
 * Integración manual contra la BD real (patrón test-ai-move): round-trip
 * create → save → get → list → stats y limpieza. NO es parte de la suite.
 *
 * Uso:  npx tsx scripts/test-db.ts
 */
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { Chess } from 'chess.js'
import { PostgresAccountStore } from '../src/accounts/accountStore.js'
import { createDuels } from '../src/duels/duels.js'
import { analyse } from '../src/engine/analysis.js'
import { applyMoveToGame, clearGamePause, setGamePause } from '../src/services/gameService.js'
import { NullPublisher } from '../src/realtime/gameHub.js'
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
const accounts = new PostgresAccountStore(store.sql)
const user = randomUUID()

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
  g1.ownerId = user
  g1.serverQuota = true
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

  await clearGamePause(store, analyzed!)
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

  // 5) dueño, claves y límite diario
  ok(got?.ownerId === user && got.serverQuota === true, 'dueño y cuota persistidos')
  await accounts.saveKey(user, 'groq', 'cifrada-1')
  await accounts.saveKey(user, 'groq', 'cifrada-2')
  const keys = await accounts.keys(user)
  ok(keys.length === 1 && keys[0].secret === 'cifrada-2' && !Number.isNaN(Date.parse(keys[0].savedAt)), 'clave propia guardada y reemplazada')
  await accounts.deleteKey(user, 'groq')
  ok((await accounts.keys(user)).length === 0, 'clave propia borrada')
  const day = '2026-01-01'
  const claims = await Promise.all([1, 2, 3, 4].map(() => accounts.claimGame(user, day, 2)))
  ok(claims.filter(Boolean).length === 2 && (await accounts.gamesOn(user, day)) === 2, `límite diario con lanzamientos simultáneos: ${claims}`)
  await accounts.returnGame(user, day)
  ok((await accounts.gamesOn(user, day)) === 1 && (await accounts.gamesOn(user, '2026-01-02')) === 0, 'la partida devuelta no cuenta')
  ok((await accounts.githubLogin(user)) === undefined, 'quien no entró con GitHub no tiene usuario')

  // 6) partida entre dos personas: sitios, reloj y tablas
  const duels = createDuels({ store, publisher: new NullPublisher() })
  const made = await duels.create({ color: 'white', clock: '15+10', userId: user })
  created.push(made.gameId)
  const listed = async (options = {}) => (await store.list({ limit: 100, ...options })).games.some((g) => g.id === made.gameId)
  ok(!(await listed()), 'una invitación sin aceptar no sale en el historial')
  const rival = await duels.join(made.gameId, { invite: made.invite })
  ok((await listed()) && (await listed({ duels: true })), 'aceptada, sí sale')
  ok(!(await store.list({ duels: true, limit: 100 })).games.some((g) => g.id === g1.id), 'el filtro de partidas entre personas deja fuera las demás')
  await duels.move(made.gameId, { userId: user }, 'e4')
  await duels.move(made.gameId, { key: rival.seat }, 'e5')
  await duels.draw(made.gameId, { key: made.seat }, true)
  const played = (await store.get(made.gameId))?.duel
  ok(played?.drawOffer === 'white' && typeof played.clock?.startedAt === 'number' && played.invite === undefined, 'reloj y oferta de tablas persistidos')
  await duels.draw(made.gameId, { key: rival.seat }, true)
  const agreed = await store.get(made.gameId)
  ok(agreed?.winner === 'draw' && agreed.outcome?.kind === 'AGREED', 'tablas de acuerdo persistidas')
  duels.close()

  // 7) la API pública de Supabase (roles anon y authenticated) no ve ninguna tabla
  for (const role of ['anon', 'authenticated']) {
    for (const table of ['games', 'tournaments', 'user_keys', 'daily_games']) {
      const rows = await store.sql.begin(async (tx) => {
        await tx.unsafe(`set local role ${role}`)
        return tx.unsafe(`select 1 from ${table} limit 1`)
      }).catch((err: { code?: string }) => (err.code === '42501' ? [] : Promise.reject(err))) // sin permiso: también vale
      ok(rows.length === 0, `${role} no puede leer ${table}`)
    }
  }
} finally {
  // limpieza SIEMPRE, también si una verificación lanzó (deja la BD como estaba)
  for (const id of created) {
    await store.sql`delete from games where id = ${id}`
  }
  for (const id of tournaments) await store.sql`delete from tournaments where id = ${id}`
  await store.sql`delete from user_keys where user_id = ${user}`
  await store.sql`delete from daily_games where user_id = ${user}`
  console.log('🧹 Partidas de prueba eliminadas.')
  await store.close()
}
