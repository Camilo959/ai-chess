import { randomInt } from 'node:crypto'
import type { Chess } from 'chess.js'
import { replayGame, toState } from '../chess/gameState.js'
import { ApiFailure } from '../failure.js'
import type { GamePublisher } from '../realtime/gameHub.js'
import { applyMoveToGame, setGameOutcome } from '../services/gameService.js'
import type { GameStore } from '../services/gameStore.js'
import type { Duel, GameOutcome, GameRecord, GameState, Side } from '../types.js'
import {
  CLOCKS,
  FREE_PLIES,
  fingerprint,
  hasBothPlayers,
  isFinished,
  newKey,
  other,
  sideOf,
  sideToMove,
  timeLeft,
  type ClockId,
  type SeatClaim,
} from './duel.js'

/** Lo mínimo de un socket para saber si alguien sigue ahí. */
export interface PlayerSocket {
  readonly readyState: number
  on(event: 'close', listener: () => void): unknown
}

type Timer = 'clock' | Side | `${Side}-notice`

/** Quién está conectado a una partida entre personas. Vive en memoria, como el hub. */
interface Room {
  /** Han entrado los dos y no ha terminado: las ausencias cuentan. */
  playing: boolean
  sockets: Record<Side, Set<PlayerSocket>>
  /** Desde cuándo falta cada uno. */
  away: Partial<Record<Side, number>>
  timers: Map<Timer, ReturnType<typeof setTimeout>>
}

const SIDES = ['white', 'black'] as const
const RETRY_MS = 5_000

/**
 * Partidas entre dos personas, sin IA: sitios, reloj, ausencias, tablas y
 * revancha. Los cambios de una misma partida pasan de uno en uno (`locked`): dos
 * peticiones a la vez leerían la misma versión y una pisaría a la otra.
 */
export function createDuels(deps: {
  store: GameStore
  publisher: GamePublisher
  /** Se llama al terminar una partida con jugadas. */
  onFinished?: (gameId: string) => void
  log?: { info: (msg: string) => void; warn: (msg: string) => void }
  /** Ausencia que cuesta la partida. */
  absenceMs?: number
  /** Ausencia que se avisa: recargar la página no debe alarmar al rival. */
  noticeMs?: number
  clocks?: Record<ClockId, { initialMs: number; incrementMs: number }>
}) {
  const { store, publisher, onFinished } = deps
  const log = deps.log ?? console
  const absenceMs = deps.absenceMs ?? 3 * 60_000
  const noticeMs = deps.noticeMs ?? 5_000
  const clocks = deps.clocks ?? CLOCKS
  const rooms = new Map<string, Room>()
  const queues = new Map<string, Promise<void>>()
  let closed = false

  function locked<T>(gameId: string, task: () => Promise<T>): Promise<T> {
    const run = (queues.get(gameId) ?? Promise.resolve()).then(task)
    const settled = run.then(() => {}, () => {})
    queues.set(gameId, settled)
    void settled.then(() => {
      if (queues.get(gameId) === settled) queues.delete(gameId)
    })
    return run
  }

  // --- presencia y temporizadores ---------------------------------------------

  function roomOf(gameId: string): Room {
    let room = rooms.get(gameId)
    if (!room) {
      room = { playing: false, sockets: { white: new Set(), black: new Set() }, away: {}, timers: new Map() }
      rooms.set(gameId, room)
    }
    return room
  }

  function cancel(room: Room, ...names: Timer[]): void {
    for (const name of names) {
      clearTimeout(room.timers.get(name))
      room.timers.delete(name)
    }
  }

  /** Si la tarea falla (la base de datos no responde) se repite: nadie más la haría. */
  function schedule(gameId: string, room: Room, name: Timer, ms: number, task: () => Promise<void>): void {
    cancel(room, name)
    const timer = setTimeout(() => {
      room.timers.delete(name)
      locked(gameId, task).catch((err) => {
        log.warn(`[duels] ${name} timer failed, retrying game=${gameId}: ${err}`)
        // Solo si nadie lo ha vuelto a programar ni ha cerrado la sala mientras tanto.
        if (rooms.get(gameId) === room && !room.timers.has(name)) schedule(gameId, room, name, RETRY_MS, task)
      })
    }, ms)
    timer.unref?.()
    room.timers.set(name, timer)
  }

  function markAway(gameId: string, room: Room, side: Side, since: number): void {
    room.away[side] = since
    schedule(gameId, room, `${side}-notice`, noticeMs, () => publish(gameId))
    schedule(gameId, room, side, absenceMs, () => expire(gameId, side))
  }

  function armClock(record: GameRecord, room: Room): void {
    cancel(room, 'clock')
    const clock = record.duel?.clock
    if (!clock || clock.startedAt === undefined) return
    const turn = sideToMove(record)
    schedule(record.id, room, 'clock', timeLeft(clock, turn, turn, Date.now()), () => checkClock(record.id))
  }

  /** Los dos tienen sitio: desde ahora faltar cuenta. */
  function begin(record: GameRecord): void {
    if (closed) return
    const room = roomOf(record.id)
    const now = Date.now()
    room.playing = true
    for (const side of SIDES) if (!room.sockets[side].size) markAway(record.id, room, side, now)
    armClock(record, room)
  }

  function forget(gameId: string): void {
    const room = rooms.get(gameId)
    if (!room) return
    cancel(room, ...room.timers.keys())
    rooms.delete(gameId)
  }

  /** Milisegundos que le quedan a cada ausente antes de perder la partida. */
  function absent(gameId: string): Partial<Record<Side, number>> | undefined {
    const away = rooms.get(gameId)?.away ?? {}
    const now = Date.now()
    const missing = SIDES.filter((side) => away[side] !== undefined && now - away[side]! >= noticeMs)
    return missing.length ? Object.fromEntries(missing.map((side) => [side, Math.max(0, away[side]! + absenceMs - now)])) : undefined
  }

  // --- estado -------------------------------------------------------------------

  /** Añade a un estado quién falta: solo se sabe aquí. */
  function withPresence(state: GameState): GameState {
    return state.duel ? { ...state, duel: { ...state.duel, absent: absent(state.id) } } : state
  }

  async function announce(state: GameState): Promise<GameState> {
    const full = withPresence(state)
    await publisher.publish(state.id, full).catch((err) => log.warn(`[duels] publish failed game=${state.id}: ${err}`))
    return full
  }

  const announceRecord = (record: GameRecord) => announce(toState(record, replayGame(record.moves)))

  async function publish(gameId: string): Promise<void> {
    const record = await store.get(gameId)
    if (record) await announceRecord(record)
  }

  async function load(gameId: string): Promise<{ record: GameRecord; duel: Duel }> {
    const record = await store.get(gameId)
    if (!record) throw new ApiFailure(404, 'GAME_NOT_FOUND', `No game found with id "${gameId}".`)
    if (!record.duel) throw new ApiFailure(409, 'NOT_A_DUEL', `Game "${gameId}" is not played between two people.`)
    return { record, duel: record.duel }
  }

  /** Carga la partida y comprueba el sitio de quien pide algo. */
  async function seated(gameId: string, claim: SeatClaim) {
    const { record, duel } = await load(gameId)
    const side = sideOf(duel, claim)
    if (!side) throw new ApiFailure(403, 'NOT_YOUR_SEAT', `You do not play game "${gameId}".`)
    return { record, duel, side }
  }

  const gameOver = () => new ApiFailure(400, 'GAME_ALREADY_OVER', 'Game is already over.')

  function assertPlaying(record: GameRecord, duel: Duel): void {
    if (isFinished(record)) throw gameOver()
    if (!hasBothPlayers(duel)) throw new ApiFailure(409, 'WAITING_FOR_RIVAL', 'The other player has not joined yet.')
  }

  async function finish(gameId: string, outcome: Omit<GameOutcome, 'at'>): Promise<void> {
    const now = Date.now()
    const state = await setGameOutcome(store, gameId, { ...outcome, at: new Date(now).toISOString() }, (record) => {
      const clock = record.duel?.clock
      if (!clock) return
      const turn = sideToMove(record)
      clock[turn] = timeLeft(clock, turn, turn, now)
      clock.startedAt = undefined
    })
    forget(gameId)
    if (!state) return
    await announce(state)
    if (state.moveHistory.length) onFinished?.(gameId)
  }

  // --- finales por tiempo ---------------------------------------------------------

  /** A `side` se le acabó el tiempo. Si al rival solo le queda el rey, no podría ganar: tablas. */
  function flag(gameId: string, side: Side, game: Chess): Promise<void> {
    const rival = other(side)
    const pieces = game.board().flat().filter((piece) => piece?.color === rival[0])
    const result = pieces.length === 1 ? { winner: 'draw' as const } : { loser: side }
    return finish(gameId, { kind: 'TIMEOUT', ...result, reason: `${side} ran out of time` })
  }

  async function checkClock(gameId: string): Promise<void> {
    const record = await store.get(gameId)
    const room = rooms.get(gameId)
    const clock = record?.duel?.clock
    if (!record || !room || !clock || isFinished(record)) return
    const turn = sideToMove(record)
    if (timeLeft(clock, turn, turn, Date.now()) > 0) return armClock(record, room) // movió justo antes
    await flag(gameId, turn, replayGame(record.moves))
  }

  async function expire(gameId: string, side: Side): Promise<void> {
    const away = rooms.get(gameId)?.away
    if (away?.[side] === undefined) return // volvió mientras esto esperaba su turno
    const record = await store.get(gameId)
    if (!record || isFinished(record)) return forget(gameId)
    // Los dos en el mismo instante: se reinició el servidor, no se fueron ellos.
    const together = away[other(side)] === away[side]
    if (record.moves.length < FREE_PLIES || together) {
      await finish(gameId, { kind: 'ABORTED', reason: together ? 'both players left' : 'a player left before moving' })
    } else {
      await finish(gameId, { kind: 'ABANDONED', loser: side, reason: `${side} left the game` })
    }
  }

  // --- acciones --------------------------------------------------------------------

  async function create(input: { color: Side | 'random'; clock?: ClockId; userId?: string }) {
    const color = input.color === 'random' ? SIDES[randomInt(2)] : input.color
    const seat = newKey()
    const invite = newKey()
    const time = input.clock && clocks[input.clock]
    const record = await store.create()
    record.duel = {
      [color]: { key: fingerprint(seat), userId: input.userId },
      invite: fingerprint(invite),
      clock: time && { ...time, white: time.initialMs, black: time.initialMs },
    }
    await store.save(record)
    return { gameId: record.id, color, seat, invite }
  }

  /** Ocupa el sitio libre. La invitación vale una sola vez. */
  function join(gameId: string, input: { invite: string; userId?: string }) {
    return locked(gameId, async () => {
      const { record, duel } = await load(gameId)
      if (hasBothPlayers(duel)) throw new ApiFailure(409, 'INVITE_USED', 'Someone already accepted this invitation.')
      if (isFinished(record)) throw new ApiFailure(409, 'INVITE_CANCELLED', 'This invitation was cancelled.')
      if (duel.invite !== fingerprint(input.invite)) throw new ApiFailure(403, 'INVITE_INVALID', 'The invitation link is not valid.')
      const color: Side = duel.white ? 'black' : 'white'
      if (input.userId && duel[other(color)]?.userId === input.userId) {
        throw new ApiFailure(409, 'OWN_INVITATION', 'This invitation is yours: send it to someone else.')
      }
      const seat = newKey()
      duel[color] = { key: fingerprint(seat), userId: input.userId }
      duel.invite = undefined
      await store.save(record)
      begin(record)
      await announceRecord(record)
      return { gameId, color, seat }
    })
  }

  function move(gameId: string, claim: SeatClaim, text: string): Promise<GameState> {
    const arrived = Date.now() // lo que espere en la cola no se le cobra a quien mueve
    return locked(gameId, async () => {
      const { record, duel, side } = await seated(gameId, claim)
      assertPlaying(record, duel)
      if (sideToMove(record) !== side) throw new ApiFailure(409, 'NOT_YOUR_TURN', 'It is the turn of the other player.')
      if (duel.clock && timeLeft(duel.clock, side, side, arrived) === 0) {
        await flag(gameId, side, replayGame(record.moves))
        throw gameOver()
      }
      const saved: { record?: GameRecord } = {}
      const state = await applyMoveToGame(store, gameId, text, undefined, (next) => {
        saved.record = next
        const { clock, drawOffer } = next.duel!
        if (drawOffer !== side) next.duel!.drawOffer = undefined // mover es decir que no
        if (!clock) return
        if (clock.startedAt !== undefined) clock[side] = timeLeft(clock, side, side, arrived) + clock.incrementMs
        if (next.moves.length >= FREE_PLIES) clock.startedAt = Date.now()
      })
      const over = isFinished(saved.record!)
      const room = rooms.get(gameId)
      if (over) forget(gameId)
      else if (room) armClock(saved.record!, room)
      const full = await announce(state!)
      if (over) onFinished?.(gameId)
      return full
    })
  }

  /** Rendirse. Antes de que muevan los dos, cancela la partida o la invitación sin resultado. */
  function resign(gameId: string, claim: SeatClaim): Promise<void> {
    return locked(gameId, async () => {
      const { record, side } = await seated(gameId, claim)
      if (isFinished(record)) throw gameOver()
      if (record.moves.length < FREE_PLIES) await finish(gameId, { kind: 'ABORTED', reason: 'cancelled by a player' })
      else await finish(gameId, { kind: 'RESIGNED', loser: side, reason: 'resigned' })
    })
  }

  /** `agree`: ofrece tablas o acepta las del rival. Sin él, las rechaza o retira las propias. */
  function draw(gameId: string, claim: SeatClaim, agree: boolean): Promise<void> {
    return locked(gameId, async () => {
      const { record, duel, side } = await seated(gameId, claim)
      assertPlaying(record, duel)
      if (agree && duel.drawOffer === other(side)) return finish(gameId, { kind: 'AGREED', winner: 'draw', reason: 'draw by agreement' })
      if (agree && duel.drawOffer === side) return
      if (agree) {
        const last = duel.lastDrawOffer?.[side]
        if (last !== undefined && record.moves.length < last + 2) {
          throw new ApiFailure(409, 'DRAW_OFFER_TOO_SOON', 'You already offered a draw. Move before offering it again.')
        }
        duel.lastDrawOffer = { ...duel.lastDrawOffer, [side]: record.moves.length }
      }
      duel.drawOffer = agree ? side : undefined
      await store.save(record)
      await announceRecord(record)
    })
  }

  /** Pide la revancha; cuando la piden los dos, empieza otra con los colores cambiados. */
  function rematch(gameId: string, claim: SeatClaim): Promise<void> {
    return locked(gameId, async () => {
      const { record, duel, side } = await seated(gameId, claim)
      if (!isFinished(record) || !hasBothPlayers(duel)) throw new ApiFailure(409, 'GAME_NOT_OVER', `Game "${gameId}" is not finished.`)
      if (duel.rematchId || duel.rematchBy === side) return
      if (duel.rematchBy) {
        const { initialMs = 0, incrementMs = 0 } = duel.clock ?? {}
        const next = await store.create()
        // Los mismos sitios al revés: la clave que ya tiene cada uno sirve en la nueva.
        next.duel = {
          white: duel.black,
          black: duel.white,
          clock: duel.clock && { initialMs, incrementMs, white: initialMs, black: initialMs },
        }
        await store.save(next)
        begin(next)
        duel.rematchId = next.id
      } else duel.rematchBy = side
      await store.save(record)
      await announceRecord(record)
    })
  }

  /** Cuenta a alguien como presente mientras su socket siga abierto. false si no juega aquí. */
  function connect(gameId: string, claim: SeatClaim, socket: PlayerSocket): Promise<boolean> {
    return locked(gameId, async () => {
      const record = await store.get(gameId)
      const side = record?.duel && sideOf(record.duel, claim)
      if (!record || !side) return false
      if (isFinished(record) || socket.readyState !== 1) return true
      const room = roomOf(gameId)
      const noticed = absent(gameId)?.[side] !== undefined
      room.sockets[side].add(socket)
      delete room.away[side]
      cancel(room, side, `${side}-notice`)
      socket.on('close', () => {
        room.sockets[side].delete(socket)
        if (closed || rooms.get(gameId) !== room || room.sockets[side].size) return
        if (room.playing) markAway(gameId, room, side, Date.now())
        else if (!room.sockets[other(side)].size) rooms.delete(gameId)
      })
      if (noticed) await announceRecord(record)
      return true
    })
  }

  /** Al arrancar: los dos tienen el plazo entero para volver y el reloj no cobra el tiempo caído. */
  async function recover(): Promise<number> {
    const ids: string[] = []
    for (const status of ['ACTIVE', 'CHECK'] as const) {
      for (let offset = 0; ; offset += 100) {
        const page = await store.list({ status, duels: true, limit: 100, offset })
        ids.push(...page.games.map((g) => g.id))
        if (offset + 100 >= page.total) break
      }
    }
    for (const id of ids) {
      await locked(id, async () => {
        const record = await store.get(id)
        if (!record?.duel || isFinished(record)) return
        if (record.duel.clock?.startedAt !== undefined) {
          record.duel.clock.startedAt = Date.now()
          await store.save(record)
        }
        begin(record)
      })
    }
    if (ids.length) log.info(`[duels] ${ids.length} game(s) between people waiting for their players after restart`)
    return ids.length
  }

  function close(): void {
    closed = true
    for (const id of [...rooms.keys()]) forget(id)
  }

  const seatOf = async (gameId: string, claim: SeatClaim): Promise<Side> => (await seated(gameId, claim)).side

  /** Difunde el estado guardado, en orden con los demás cambios de la partida. */
  const refresh = (gameId: string): Promise<void> => locked(gameId, () => publish(gameId))

  return { refresh, create, join, move, resign, draw, rematch, connect, recover, close, seatOf, withPresence, locked }
}

export type Duels = ReturnType<typeof createDuels>
