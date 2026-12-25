import type { Accounts } from '../accounts/accounts.js'
import { AIProviderError, type ChessAIProvider, type ChessAIMoveInput } from './provider.js'
import {
  applyMoveToGame,
  clearGamePause,
  aiToMove,
  getGameView,
  humanSide,
  setGameOutcome,
  setGamePause,
} from '../services/gameService.js'
import { IllegalMoveError, replayGame, toState } from '../chess/gameState.js'
import { adjudicate } from '../engine/analysis.js'
import type { Analyst } from '../engine/analyst.js'
import type { GameStore } from '../services/gameStore.js'
import type { AIMode, AIMoveNote, AIWait, GameAnalysis, GameOutcome, GamePause, GameRecord, GameState, RejectedAttempt, Side, TokenUsage } from '../types.js'
import type { GamePublisher } from '../realtime/gameHub.js'

/** Salvaguardas y ritmo del loop. Los defaults son de producto: observable. */
export interface LoopOptions {
  /** Pausa entre jugadas (ms) para que sea observable como espectador. */
  delayMs: number
  /** Tope de jugadas individuales (plies) por partida. */
  maxMoves: number
  /** Tope de duración total del loop (ms). */
  maxDurationMs: number
  /** Intentos por jugada antes de FORFEIT. Solo cuentan los fallos del modelo. */
  maxAttempts: number
  /** Espera máxima (ms) por un límite de cuota; si pide más, la partida se pausa. */
  maxWaitMs: number
  /** Base (ms) de la espera entre reintentos cuando falla el servicio (×4 cada vez). */
  retryBaseMs: number
  /** Loops IA simultáneos en todo el servidor (protege las cuotas de API). */
  maxConcurrent: number
}

export const DEFAULT_LOOP_OPTIONS: LoopOptions = {
  delayMs: 2_500,
  maxMoves: 150,
  maxDurationMs: 30 * 60 * 1000,
  maxAttempts: 3,
  maxWaitMs: 90_000,
  retryBaseMs: 2_000,
  maxConcurrent: 3,
}

/** Reintentos por jugada ante fallos del servicio antes de pausar la partida. */
const MAX_SERVICE_RETRIES = 3
/** Esperas por jugada ante límites por minuto antes de pausar la partida. */
const MAX_QUOTA_WAITS = 5
/** Esperas más cortas que esto no se anuncian a los espectadores. */
const MIN_ANNOUNCED_WAIT_MS = 3_000
/** Espera si el proveedor limita sin decir cuánto. */
const DEFAULT_QUOTA_WAIT_MS = 20_000

function loopOptionsFromEnv(overrides?: Partial<LoopOptions>): LoopOptions {
  const env = (name: string, fallback: number) => {
    const raw = process.env[name]
    if (!raw) return fallback
    const n = Number(raw)
    return Number.isFinite(n) && n >= 0 ? n : fallback
  }
  return {
    delayMs: env('AI_LOOP_DELAY_MS', DEFAULT_LOOP_OPTIONS.delayMs),
    maxMoves: env('AI_LOOP_MAX_MOVES', DEFAULT_LOOP_OPTIONS.maxMoves),
    maxDurationMs: env('AI_LOOP_MAX_DURATION_MS', DEFAULT_LOOP_OPTIONS.maxDurationMs),
    maxAttempts: env('AI_LOOP_MAX_ATTEMPTS', DEFAULT_LOOP_OPTIONS.maxAttempts),
    maxWaitMs: env('AI_LOOP_MAX_WAIT_MS', DEFAULT_LOOP_OPTIONS.maxWaitMs),
    retryBaseMs: DEFAULT_LOOP_OPTIONS.retryBaseMs,
    maxConcurrent: env('AI_LOOP_MAX_CONCURRENT', DEFAULT_LOOP_OPTIONS.maxConcurrent),
    ...overrides,
  }
}

/** Con un solo provider, el otro bando lo lleva una persona. */
export interface StartLoopInput {
  /** Quien la empieza: la partida es suya y se juega con sus claves o con su límite diario. */
  ownerId?: string
  whiteProviderId?: string
  blackProviderId?: string
  /** Por defecto 'guided'. */
  mode?: AIMode
}

export type StartLoopResult =
  | { ok: true }
  /** `side`: a quién no le quedan partidas, en DAILY_LIMIT. */
  | { ok: false; status: number; code: string; message: string; retryAt?: string; side?: Side }

interface Logger {
  info: (msg: string) => void
  warn: (msg: string) => void
  error: (msg: string) => void
}

type StoppedBy = 'manual' | 'shutdown' | 'hold' | 'resign'

interface Player {
  provider: ChessAIProvider
  /** Clave de quien lleva este bando; sin ella se usa la del servidor. */
  apiKey?: string
  /** De quién es esa clave. */
  keyOwner?: string
  strategy?: string
}

/** Con qué claves juega cada bando. */
type GameAccess =
  | { ok: true; keys: Record<Side, ReadonlyMap<string, string>>; undo?: () => Promise<void> }
  | { ok: false; retryAt: string; side?: Side }

interface RunningLoop {
  abort: AbortController
  /** Quién lo cortó: 'manual' termina la partida, 'shutdown' y 'hold' la dejan en pausa y 'resign' lo resuelve resign(). */
  stoppedBy?: StoppedBy
  startedAt: number
  /** Contra una persona dura un turno: no ocupa cupo, ni hace pausas, ni valora. */
  vsHuman: boolean
  /** Espera en curso por cuota o caída del proveedor. */
  wait?: AIWait
  /** Promesa del loop en curso (para esperar su cierre en el apagado). */
  done?: Promise<void>
}

const consoleLogger: Logger = console

/**
 * Loop autónomo IA-vs-IA: alterna turnos pidiendo jugadas a los proveedores,
 * aplica TODO por el árbitro (gameService) y publica el resultado a los
 * espectadores (WebSocket) como best-effort — un fallo de publish nunca detiene la partida.
 */
export function createOrchestrator(deps: {
  store: GameStore
  registry: Map<string, ChessAIProvider>
  publisher: GamePublisher
  /** Valora cada jugada y decide las partidas resueltas. Sin él, se juega hasta el final. */
  analyst?: Analyst
  /** Claves y límite diario de los dueños de las partidas. Sin él, todas usan las del servidor. */
  accounts?: Pick<Accounts, 'access' | 'recordUse'>
  options?: Partial<LoopOptions>
  log?: Logger
}) {
  const { store, registry, publisher, analyst, accounts } = deps
  const log = deps.log ?? consoleLogger
  const options = loopOptionsFromEnv(deps.options)
  const running = new Map<string, RunningLoop>()

  function isRunning(gameId: string): boolean {
    return running.has(gameId)
  }

  /** Espera en curso de una partida, para que el espectador sepa por qué no se mueve. */
  function waitOf(gameId: string): AIWait | undefined {
    return running.get(gameId)?.wait
  }

  /** Validación + arranque asíncrono (no bloquea al llamador más allá de la validación). */
  async function start(gameId: string, input: StartLoopInput): Promise<StartLoopResult> {
    const record = await store.get(gameId)
    if (!record) return gameNotFound(gameId)
    if (record.pause) {
      return {
        ok: false,
        status: 409,
        code: 'GAME_PAUSED',
        message: `Game "${gameId}" is paused. Resume it with POST /games/${gameId}/resume-ai-loop.`,
      }
    }
    // Con jugadas y sin IA, la están jugando a mano: quien llegue no se la puede quedar.
    const taken = record.duel || record.aiDuel || record.whiteProviderId || record.blackProviderId || (input.ownerId && record.moves.length > 0)
    if (!running.has(gameId) && !isOver(record) && taken) {
      return { ok: false, status: 409, code: 'GAME_ALREADY_STARTED', message: `Game "${gameId}" already has its players.` }
    }
    record.ownerId = input.ownerId
    record.whiteProviderId = input.whiteProviderId
    record.blackProviderId = input.blackProviderId
    record.aiMode = input.mode ?? 'guided'
    return launch(record, () => store.save(record))
  }

  /** Guarda y empieza una partida que ya trae sus modelos puestos. Si no puede, no la guarda. */
  function startPrepared(record: GameRecord): Promise<StartLoopResult> {
    return launch(record, async () => {
      await store.save(record)
      await publishCurrent(record.id)
    })
  }

  /** Reanuda una partida en pausa con los mismos modelos y modo. */
  async function resume(gameId: string): Promise<StartLoopResult> {
    const record = await store.get(gameId)
    if (!record) return gameNotFound(gameId)
    if (!record.pause) {
      return { ok: false, status: 409, code: 'GAME_NOT_PAUSED', message: `Game "${gameId}" is not paused.` }
    }
    return launch(record, async () => publishBestEffort(gameId, await clearGamePause(store, record)))
  }

  /**
   * La persona ya movió: contesta la IA. Sin efecto en partidas sin IA o terminadas.
   * Devuelve la partida en pausa si su dueño borró su clave y ya no le quedan partidas hoy.
   */
  async function reply(gameId: string): Promise<GameState | undefined> {
    const record = await store.get(gameId)
    if (!record || !humanSide(record)) return undefined
    const result = await launch(record)
    if (result.ok || result.code !== 'DAILY_LIMIT') return undefined
    return setGamePause(store, gameId, { reason: 'LIMIT', at: new Date().toISOString(), retryAt: result.retryAt })
  }

  /**
   * Se rinde una persona: la que juega contra una IA o, con `side`, la que lleva la IA de
   * ese bando. false si no es una partida así o ya terminó.
   */
  async function resign(gameId: string, side?: Side): Promise<boolean> {
    const record = await store.get(gameId)
    const loser = side ?? (record && humanSide(record))
    if (!record || !loser || isOver(record)) return false
    const loop = running.get(gameId)
    if (loop) {
      cut(gameId, 'resign')
      await loop.done
      // La IA pudo terminar la partida justo antes del corte.
      const after = await store.get(gameId)
      if (!after || isOver(after)) return false
    }
    await finishWith(gameId, { kind: 'RESIGNED', loser, reason: 'resigned' })
    return true
  }

  /** Claves y cuota: las del dueño de la partida o, si cada bando es de una persona, las de cada una en su lado. */
  async function accessOf(record: GameRecord, white: ChessAIProvider | undefined, black: ChessAIProvider | undefined): Promise<GameAccess> {
    const none = new Map<string, string>()
    if (!accounts) return { ok: true, keys: { white: none, black: none } }
    const { aiDuel } = record
    if (!aiDuel) {
      const services = [white, black].flatMap((provider) => (provider ? [provider.service] : []))
      const access = await accounts.access(record, services)
      if (!access.ok) return access
      if (access.undo) record.serverQuota = true
      return { ok: true, keys: { white: access.keys, black: access.keys }, undo: access.undo }
    }

    const keys: Record<Side, ReadonlyMap<string, string>> = { white: none, black: none }
    const claimed: (() => Promise<void>)[] = []
    const undo = async () => {
      await Promise.all(claimed.map((back) => back()))
    }
    try {
      for (const [side, provider] of [['white', white], ['black', black]] as const) {
        const seat = aiDuel[side]!
        const access = await accounts.access({ ownerId: seat.userId, serverQuota: seat.serverQuota }, [provider?.service])
        if (!access.ok) {
          await undo()
          return { ...access, side }
        }
        keys[side] = access.keys
        if (access.undo) {
          seat.serverQuota = true
          claimed.push(access.undo)
        }
      }
    } catch (err) {
      await undo().catch(() => {})
      throw err
    }
    return { ok: true, keys, undo: claimed.length ? undo : undefined }
  }

  /** Comprobaciones y arranque comunes a start, resume y reply. `persist` guarda los cambios hechos en `record`. */
  async function launch(record: GameRecord, persist?: () => Promise<void>): Promise<StartLoopResult> {
    const gameId = record.id
    const white = record.whiteProviderId ? registry.get(record.whiteProviderId) : undefined
    if (record.whiteProviderId && !white) return providerNotFound(record.whiteProviderId, 'white')
    const black = record.blackProviderId ? registry.get(record.blackProviderId) : undefined
    if (record.blackProviderId && !black) return providerNotFound(record.blackProviderId, 'black')

    if (isOver(record)) {
      return {
        ok: false,
        status: 400,
        code: 'GAME_ALREADY_OVER',
        message: `Game "${gameId}" is already over (${record.outcome?.kind ?? 'terminal position'}); a loop cannot start.`,
      }
    }

    if (running.has(gameId)) {
      return {
        ok: false,
        status: 409,
        code: 'LOOP_ALREADY_RUNNING',
        message: `An AI loop is already running for game "${gameId}". Stop it first with POST /games/${gameId}/stop-ai-loop.`,
      }
    }

    const vsHuman = !white || !black
    const aiGames = [...running.values()].filter((loop) => !loop.vsHuman).length
    if (!vsHuman && aiGames >= options.maxConcurrent) {
      return {
        ok: false,
        status: 429,
        code: 'TOO_MANY_AI_LOOPS',
        message: `The server is already running ${aiGames} AI games (max ${options.maxConcurrent}). Try again when one finishes.`,
      }
    }

    // Reserva el cupo ANTES de cualquier await: dos starts simultáneos no
    // pueden superar maxConcurrent ni arrancar dos loops sobre la misma partida.
    const loop: RunningLoop = { abort: new AbortController(), startedAt: Date.now(), vsHuman }
    running.set(gameId, loop)

    let access: GameAccess | undefined
    try {
      access = await accessOf(record, white, black)
      if (access.ok) {
        if (persist) await persist()
        else if (access.undo) await store.save(record)
      }
    } catch (err) {
      running.delete(gameId)
      if (access?.ok) await access.undo?.().catch(() => {})
      throw err
    }
    if (!access.ok) {
      running.delete(gameId)
      return {
        ok: false,
        status: 429,
        code: 'DAILY_LIMIT',
        message: `No games left today with the server's quota. Save your own API keys or come back at ${access.retryAt}.`,
        retryAt: access.retryAt,
        side: access.side,
      }
    }
    if (!aiToMove(record, record.moves.length)) {
      running.delete(gameId) // empieza la persona: reply() lanzará el turno de la IA
      return { ok: true }
    }

    log.info(`[ai-loop] start game=${gameId} white=${white?.id ?? 'human'} black=${black?.id ?? 'human'}`)

    const { keys } = access
    const player = (side: Side, provider: ChessAIProvider | undefined): Player | undefined => {
      const apiKey = provider?.service && keys[side].get(provider.service)
      const seat = record.aiDuel?.[side]
      return provider && { provider, apiKey, keyOwner: apiKey ? seat?.userId ?? record.ownerId : undefined, strategy: seat?.strategy }
    }

    // Fire-and-forget: el loop nunca lanza hacia afuera.
    loop.done = runLoop(gameId, player('white', white), player('black', black), loop).catch((err) => {
      log.error(`[ai-loop] unexpected error game=${gameId}: ${err instanceof Error ? err.stack : String(err)}`)
    })

    return { ok: true }
  }

  /** Corte manual de un loop en curso (ABORTED). true si había uno. */
  function stop(gameId: string): boolean {
    return cut(gameId, 'manual')
  }

  function cut(gameId: string, by: StoppedBy): boolean {
    const loop = running.get(gameId)
    if (!loop) return false
    loop.stoppedBy ??= by
    loop.abort.abort()
    return true
  }

  /** Pone en pausa una partida en curso y espera a que quede guardada. */
  async function hold(gameId: string): Promise<void> {
    const loop = running.get(gameId)
    if (!loop) return
    cut(gameId, 'hold')
    await loop.done
  }

  /** Se resuelve cuando la partida deja de jugarse: por terminar o por quedar en pausa. */
  async function finished(gameId: string): Promise<void> {
    await running.get(gameId)?.done
  }

  /** Da por terminada (ABORTED) una partida en pausa. true si lo estaba. */
  async function abandonPaused(gameId: string, reason = 'stopped manually'): Promise<boolean> {
    const record = await store.get(gameId)
    if (!record?.pause || running.has(gameId)) return false
    await finishWith(gameId, { kind: 'ABORTED', reason })
    return true
  }

  /** Termina sin resultado (ABORTED) una partida, esté jugándose, en pausa o esperando a una persona. */
  async function abort(gameId: string, reason: string): Promise<void> {
    const loop = running.get(gameId)
    if (loop) {
      cut(gameId, 'manual')
      await loop.done
    }
    const record = await store.get(gameId)
    if (record && !isOver(record)) await finishWith(gameId, { kind: 'ABORTED', reason })
  }

  /** Apagado ordenado: corta todos los loops y espera a que su partida quede en pausa. */
  async function stopAll(): Promise<void> {
    const pending = [...running.entries()].map(([gameId, loop]) => {
      cut(gameId, 'shutdown')
      return loop.done
    })
    await Promise.allSettled(pending)
  }

  /**
   * Al arrancar el servidor ningún loop está vivo: toda partida en curso
   * (ACTIVE/CHECK) en la que le toca a una IA es huérfana de un proceso anterior
   * que murió sin avisar → en pausa. Si le toca a una persona, puede seguir.
   */
  async function recoverOrphans(): Promise<number> {
    const orphans: string[] = []
    for (const status of ['ACTIVE', 'CHECK'] as const) {
      for (let offset = 0; ; offset += 100) {
        const page = await store.list({ status, limit: 100, offset })
        for (const g of page.games) {
          if (aiToMove(g, g.moveCount) && !running.has(g.id)) orphans.push(g.id)
        }
        if (offset + 100 >= page.total) break
      }
    }
    for (const id of orphans) {
      await setGamePause(store, id, { reason: 'RESTART', at: new Date().toISOString() })
    }
    if (orphans.length) log.warn(`[ai-loop] ${orphans.length} orphan AI game(s) paused after restart`)
    return orphans.length
  }

  async function runLoop(gameId: string, white: Player | undefined, black: Player | undefined, loop: RunningLoop): Promise<void> {
    try {
      while (!loop.abort.signal.aborted) {
        const view = await getGameView(store, gameId)
        if (!view) break
        if (view.record.outcome || view.game.isGameOver()) break // el estado final ya se publicó al aplicarlo

        // Solo se llega aquí sin Stockfish: con él, el tope ya se decidió tras la última jugada.
        if (!loop.vsHuman && view.record.moves.length >= options.maxMoves) {
          await finishWith(gameId, { kind: 'ABORTED', reason: `move limit reached (${options.maxMoves} moves)` })
          break
        }
        if (Date.now() - loop.startedAt >= options.maxDurationMs) {
          const paused = await setGamePause(store, gameId, { reason: 'TIME', at: new Date().toISOString() })
          if (paused) await publishBestEffort(gameId, paused)
          break
        }

        const isWhite = view.game.turn() === 'w'
        const color: 'white' | 'black' = isWhite ? 'white' : 'black'
        const player = isWhite ? white : black
        if (!player) break

        const input: ChessAIMoveInput = {
          fen: view.game.fen(),
          pgn: view.game.pgn(),
          legalMoves: view.game.moves(),
          color,
          mode: view.record.aiMode ?? 'guided',
          strategy: player.strategy,
          apiKey: player.apiKey,
        }
        const asked = await askWithRetries(gameId, player, input, loop.abort.signal)
        if (asked.kind === 'aborted') break
        if (asked.kind === 'forfeit') {
          await finishWith(gameId, { kind: 'FORFEIT', loser: color, reason: asked.reason, rejected: asked.rejected })
          break
        }
        if (asked.kind === 'pause') {
          const paused = await setGamePause(store, gameId, asked.pause)
          log.warn(`[ai-loop] game=${gameId} PAUSED (${asked.pause.reason}): ${asked.detail}`)
          if (paused) await publishBestEffort(gameId, paused)
          break
        }

        let state: GameState | undefined
        try {
          state = await applyMoveToGame(store, gameId, asked.move, asked.note)
        } catch (err) {
          // El adaptador ya validó contra legalMoves: si el árbitro rechaza
          // igual, es una condición de carrera terminal — FORFEIT defensivo.
          if (err instanceof IllegalMoveError) {
            await finishWith(gameId, { kind: 'FORFEIT', loser: color, reason: `referee rejected "${asked.move}": ${err.message}` })
            break
          }
          throw err
        }
        if (!state) break

        // Contra una persona no se valora (sería una pista) y el turno acaba aquí. Se libera
        // antes de difundir: puede contestar en cuanto vea la jugada.
        if (loop.vsHuman) running.delete(gameId)
        await publishBestEffort(gameId, state)
        const over = state.isCheckmate || state.isStalemate || state.isDraw
        if (loop.vsHuman) {
          if (over) analyseInBackground(gameId)
          break
        }
        // La valoración aprovecha la pausa entre jugadas.
        const [analysis] = await Promise.all([analyse(gameId, loop.abort.signal), sleep(options.delayMs, loop.abort.signal)])
        const verdict = analysis && !over && !loop.abort.signal.aborted && adjudicate(analysis.evals, options.maxMoves)
        if (verdict) {
          const reason = verdict.rule === 'ADVANTAGE' ? 'decisive advantage' : `move limit reached (${options.maxMoves} moves)`
          await finishWith(gameId, { kind: 'ADJUDICATED', ...verdict, reason })
          break
        }
      }

      // Corte con la partida aún activa: el manual la termina; los demás la guardan en pausa.
      if (loop.stoppedBy) {
        const view = await getGameView(store, gameId)
        if (view && !view.record.outcome && !view.game.isGameOver()) {
          if (loop.stoppedBy === 'manual') {
            await finishWith(gameId, { kind: 'ABORTED', reason: 'stopped manually' })
          } else if (loop.stoppedBy !== 'resign' && aiToMove(view.record, view.record.moves.length)) {
            const reason = loop.stoppedBy === 'hold' ? 'MANUAL' : 'RESTART'
            const paused = await setGamePause(store, gameId, { reason, at: new Date().toISOString() })
            if (paused) await publishBestEffort(gameId, paused)
          }
        }
      }
    } finally {
      if (running.get(gameId) === loop) running.delete(gameId)
      log.info(`[ai-loop] end game=${gameId}`)
    }
  }

  /** Analiza una partida terminada sin hacer esperar a nadie, y va difundiendo el avance. */
  function analyseInBackground(gameId: string, publish: (gameId: string) => Promise<void> = publishCurrent): void {
    const report = () => void publish(gameId).catch((err) => log.warn(`[analysis] announce failed game=${gameId}: ${err}`))
    void analyst?.update(gameId, report).then(report)
  }

  /** Pone al día la valoración y la difunde. undefined sin motor, si falla o si se corta el loop. */
  async function analyse(gameId: string, signal: AbortSignal): Promise<GameAnalysis | undefined> {
    if (!analyst) return undefined
    const analysis = await Promise.race([analyst.update(gameId), abortSignal(signal)])
    if (!analysis || analysis === ABORTED) return undefined
    await publishCurrent(gameId)
    return analysis
  }

  type Asked =
    | { kind: 'aborted' }
    | { kind: 'move'; move: string; note: AIMoveNote }
    | { kind: 'forfeit'; reason: string; rejected: RejectedAttempt[] }
    | { kind: 'pause'; pause: GamePause; detail: string }

  /**
   * Pide una jugada distinguiendo quién falla:
   * - El modelo (ilegal, vacío, ilegible): gasta uno de los maxAttempts, con el
   *   motivo como feedback. Agotados → FORFEIT.
   * - El servicio (cuota, red, timeout): espera y repite; si no se recupera →
   *   pausa. Nunca cuesta la partida.
   */
  async function askWithRetries(
    gameId: string,
    player: Player,
    input: ChessAIMoveInput,
    signal: AbortSignal,
  ): Promise<Asked> {
    const { provider, keyOwner } = player
    let requests = 0
    const count = () => void requests++
    try {
      return await ask(gameId, provider, input, signal, count)
    } finally {
      // Se espera: al borrar una cuenta, nada puede quedar apuntándose después.
      if (keyOwner && requests) {
        await accounts?.recordUse(keyOwner, gameId, provider.id, requests).catch((err) => log.warn(`[ai-loop] key use not recorded game=${gameId}: ${err}`))
      }
    }
  }

  /** `count` se llama con cada petición enviada. */
  async function ask(
    gameId: string,
    provider: ChessAIProvider,
    input: ChessAIMoveInput,
    signal: AbortSignal,
    count: () => void,
  ): Promise<Asked> {
    const rejected: RejectedAttempt[] = []
    let usage: TokenUsage | undefined
    let feedback: string | undefined
    let serviceFailures = 0
    let quotaWaits = 0

    while (!signal.aborted) {
      const startedAt = performance.now()
      count()
      try {
        const raced = await Promise.race([provider.getMove({ ...input, feedback }), abortSignal(signal)])
        if (raced === ABORTED) break
        return {
          kind: 'move',
          move: raced.move,
          note: {
            providerId: provider.id,
            reasoning: raced.reasoning,
            latencyMs: Math.round(performance.now() - startedAt),
            usage: addUsage(usage, raced.usage),
            rejected: rejected.length ? rejected : undefined,
          },
        }
      } catch (raw) {
        const err =
          raw instanceof AIProviderError
            ? raw
            : new AIProviderError('REQUEST_FAILED', provider.id, raw instanceof Error ? raw.message : String(raw), { retriable: false })

        if (err.isModelFault) {
          rejected.push({ code: err.code, answer: err.details.answer })
          usage = addUsage(usage, err.details.usage)
          feedback = `[${err.code}] ${err.message}`
          if (rejected.length >= options.maxAttempts) {
            return {
              kind: 'forfeit',
              rejected,
              reason: `provider "${provider.id}" failed ${rejected.length} attempts for ${input.color}; last error: [${err.code}] ${err.message}`,
            }
          }
          continue
        }

        const waitMs = err.code === 'RATE_LIMITED' ? quotaWait(err, quotaWaits++) : serviceWait(err, serviceFailures++)
        if (waitMs === undefined) return pauseFor(provider, input.color, err)
        log.info(`[ai-loop] game=${gameId} ${provider.id} ${err.code}: retrying in ${waitMs}ms`)
        await waitFor(gameId, provider.id, err, waitMs, signal)
      }
    }
    return { kind: 'aborted' }
  }

  async function waitFor(gameId: string, providerId: string, err: AIProviderError, ms: number, signal: AbortSignal) {
    const loop = running.get(gameId)
    if (loop && ms >= MIN_ANNOUNCED_WAIT_MS) {
      loop.wait = {
        providerId,
        reason: err.code === 'RATE_LIMITED' ? 'QUOTA' : 'PROVIDER',
        until: new Date(Date.now() + ms).toISOString(),
      }
      await publishCurrent(gameId)
    }
    await sleep(ms, signal)
    if (loop) loop.wait = undefined
  }

  async function publishCurrent(gameId: string): Promise<void> {
    const view = await getGameView(store, gameId)
    if (view) await publishBestEffort(gameId, toState(view.record, view.game))
  }

  /** ms a esperar por un límite de cuota; undefined si hay que pausar. */
  function quotaWait(err: AIProviderError, waitsSoFar: number): number | undefined {
    const { retryAfterMs, daily } = err.details
    if (waitsSoFar >= MAX_QUOTA_WAITS || (daily && retryAfterMs === undefined)) return undefined
    const wait = retryAfterMs ?? DEFAULT_QUOTA_WAIT_MS
    return wait <= options.maxWaitMs ? wait : undefined
  }

  /** ms a esperar tras un fallo del servicio; undefined si hay que pausar. */
  function serviceWait(err: AIProviderError, failuresSoFar: number): number | undefined {
    if (err.details.retriable === false || failuresSoFar >= MAX_SERVICE_RETRIES) return undefined
    return options.retryBaseMs * 4 ** failuresSoFar
  }

  function pauseFor(provider: ChessAIProvider, side: Side, err: AIProviderError): Asked {
    const { retryAfterMs } = err.details
    return {
      kind: 'pause',
      detail: `[${err.code}] ${err.message}`, // solo al log: puede traer datos de la cuenta
      pause: {
        reason: err.code === 'RATE_LIMITED' ? 'QUOTA' : 'PROVIDER',
        providerId: provider.id,
        side,
        code: err.code,
        at: new Date().toISOString(),
        retryAt: retryAfterMs === undefined ? undefined : new Date(Date.now() + retryAfterMs).toISOString(),
      },
    }
  }

  async function finishWith(gameId: string, outcome: Omit<GameOutcome, 'at'>): Promise<void> {
    const state = await setGameOutcome(store, gameId, { ...outcome, at: new Date().toISOString() })
    if (state) {
      log.warn(`[ai-loop] game=${gameId} ${outcome.kind}: ${outcome.reason}`)
      await publishBestEffort(gameId, state)
      analyseInBackground(gameId) // completa lo que quedara sin valorar
    }
  }

  /** Best-effort: un fallo de publicación jamás detiene la partida. */
  async function publishBestEffort(gameId: string, state: GameState): Promise<void> {
    try {
      const over = Boolean(state.outcome) || state.isCheckmate || state.isStalemate || state.isDraw
      const aiThinks = !over && !state.pause && Boolean(state.turn === 'w' ? state.whiteProviderId : state.blackProviderId)
      await publisher.publish(gameId, { ...state, aiLoopRunning: aiThinks, aiWait: waitOf(gameId) })
    } catch (err) {
      log.warn(`[ai-loop] publish failed (game continues) game=${gameId}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  function gameNotFound(gameId: string): StartLoopResult {
    return { ok: false, status: 404, code: 'GAME_NOT_FOUND', message: `No game found with id "${gameId}".` }
  }

  function providerNotFound(providerId: string, side: 'white' | 'black'): StartLoopResult {
    return {
      ok: false,
      status: 404,
      code: 'UNKNOWN_AI_PROVIDER',
      message: `No AI provider with id "${providerId}" for ${side}. Configured: ${[...registry.keys()].join(', ')}.`,
    }
  }

  return { start, startPrepared, resume, reply, resign, stop, abort, hold, finished, abandonPaused, analyseInBackground, stopAll, recoverOrphans, isRunning, waitOf, options }
}

export type Orchestrator = ReturnType<typeof createOrchestrator>

function addUsage(a: TokenUsage | undefined, b: TokenUsage | undefined): TokenUsage | undefined {
  if (!a || !b) return a ?? b
  return { promptTokens: a.promptTokens + b.promptTokens, completionTokens: a.completionTokens + b.completionTokens }
}

function isOver(record: GameRecord): boolean {
  return Boolean(record.outcome) || replayGame(record.moves).isGameOver()
}

const ABORTED = Symbol('aborted')

function abortSignal(signal: AbortSignal): Promise<typeof ABORTED> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve(ABORTED)
    signal.addEventListener('abort', () => resolve(ABORTED), { once: true })
  })
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve()
    const t = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => {
      clearTimeout(t)
      resolve()
    }, { once: true })
  })
}
