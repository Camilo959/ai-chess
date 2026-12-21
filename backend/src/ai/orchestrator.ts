import { AIProviderError, type ChessAIProvider, type ChessAIMoveInput } from './provider.js'
import {
  applyMoveToGame,
  getGameView,
  setGameOutcome,
} from '../services/gameService.js'
import { IllegalMoveError } from '../chess/gameState.js'
import type { GameStore } from '../services/gameStore.js'
import type { GameState, GameOutcome } from '../types.js'
import type { GamePublisher } from '../realtime/gameHub.js'

/** Salvaguardas y ritmo del loop. Los defaults son de producto: observable. */
export interface LoopOptions {
  /** Pausa entre jugadas (ms) para que sea observable como espectador. */
  delayMs: number
  /** Tope de jugadas individuales (plies) por partida. */
  maxMoves: number
  /** Tope de duración total del loop (ms). */
  maxDurationMs: number
  /** Intentos totales por jugada antes de declarar FORFEIT. */
  maxAttempts: number
  /** Loops IA simultáneos en todo el servidor (protege las cuotas de API). */
  maxConcurrent: number
}

export const DEFAULT_LOOP_OPTIONS: LoopOptions = {
  delayMs: 2_500,
  maxMoves: 150,
  maxDurationMs: 30 * 60 * 1000,
  maxAttempts: 3,
  maxConcurrent: 3,
}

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
    maxConcurrent: env('AI_LOOP_MAX_CONCURRENT', DEFAULT_LOOP_OPTIONS.maxConcurrent),
    ...overrides,
  }
}

export interface StartLoopInput {
  whiteProviderId: string
  blackProviderId: string
}

export type StartLoopResult =
  | { ok: true }
  | { ok: false; status: number; code: string; message: string }

interface Logger {
  info: (msg: string) => void
  warn: (msg: string) => void
  error: (msg: string) => void
}

interface RunningLoop {
  abort: AbortController
  /** Motivo del corte (manual, apagado...). undefined si nadie lo detuvo. */
  stopReason?: string
  startedAt: number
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
  options?: Partial<LoopOptions>
  log?: Logger
}) {
  const { store, registry, publisher } = deps
  const log = deps.log ?? consoleLogger
  const options = loopOptionsFromEnv(deps.options)
  const running = new Map<string, RunningLoop>()

  function isRunning(gameId: string): boolean {
    return running.has(gameId)
  }

  /** Validación + arranque asíncrono (no bloquea al llamador más allá de la validación). */
  async function start(gameId: string, input: StartLoopInput): Promise<StartLoopResult> {
    const record = await store.get(gameId)
    if (!record) {
      return { ok: false, status: 404, code: 'GAME_NOT_FOUND', message: `No game found with id "${gameId}".` }
    }

    const white = registry.get(input.whiteProviderId)
    if (!white) {
      return providerNotFound(input.whiteProviderId, 'white')
    }
    const black = registry.get(input.blackProviderId)
    if (!black) {
      return providerNotFound(input.blackProviderId, 'black')
    }

    const view = await getGameView(store, gameId)
    if (record.outcome || view?.game.isGameOver()) {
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

    if (running.size >= options.maxConcurrent) {
      return {
        ok: false,
        status: 429,
        code: 'TOO_MANY_AI_LOOPS',
        message: `The server is already running ${running.size} AI games (max ${options.maxConcurrent}). Try again when one finishes.`,
      }
    }

    // Reserva el cupo ANTES de cualquier await: dos starts simultáneos no
    // pueden superar maxConcurrent ni arrancar dos loops sobre la misma partida.
    const loop: RunningLoop = { abort: new AbortController(), startedAt: Date.now() }
    running.set(gameId, loop)

    try {
      // La partida queda etiquetada con sus providers (para historial/stats).
      record.whiteProviderId = white.id
      record.blackProviderId = black.id
      await store.save(record)
    } catch (err) {
      running.delete(gameId)
      throw err
    }

    log.info(`[ai-loop] start game=${gameId} white=${white.id} black=${black.id}`)

    // Fire-and-forget: el loop nunca lanza hacia afuera.
    loop.done = runLoop(gameId, white, black, loop).catch((err) => {
      log.error(`[ai-loop] unexpected error game=${gameId}: ${err instanceof Error ? err.stack : String(err)}`)
    })

    return { ok: true }
  }

  /** Corte de un loop en curso (ABORTED con `reason`). true si había uno. */
  function stop(gameId: string, reason = 'stopped manually'): boolean {
    const loop = running.get(gameId)
    if (!loop) return false
    loop.stopReason = reason
    loop.abort.abort()
    return true
  }

  /** Apagado ordenado: corta todos los loops y espera a que registren su ABORTED. */
  async function stopAll(reason = 'server shutting down'): Promise<void> {
    const pending = [...running.entries()].map(([gameId, loop]) => {
      stop(gameId, reason)
      return loop.done
    })
    await Promise.allSettled(pending)
  }

  /**
   * Al arrancar el servidor ningún loop está vivo: toda partida IA que quedó
   * en curso (ACTIVE/CHECK con providers) es huérfana de un proceso anterior
   * → ABORTED. Devuelve cuántas cerró.
   */
  async function recoverOrphans(): Promise<number> {
    const orphans: string[] = []
    for (const status of ['ACTIVE', 'CHECK'] as const) {
      for (let offset = 0; ; offset += 100) {
        const page = await store.list({ status, limit: 100, offset })
        for (const g of page.games) {
          if (g.whiteProviderId && g.blackProviderId && !running.has(g.id)) orphans.push(g.id)
        }
        if (offset + 100 >= page.total) break
      }
    }
    for (const id of orphans) {
      await setGameOutcome(store, id, { kind: 'ABORTED', reason: 'server restarted', at: new Date().toISOString() })
    }
    if (orphans.length) log.warn(`[ai-loop] ${orphans.length} orphan AI game(s) marked ABORTED after restart`)
    return orphans.length
  }

  async function runLoop(gameId: string, white: ChessAIProvider, black: ChessAIProvider, loop: RunningLoop): Promise<void> {
    try {
      while (!loop.abort.signal.aborted) {
        const view = await getGameView(store, gameId)
        if (!view) break
        if (view.record.outcome || view.game.isGameOver()) break // el estado final ya se publicó al aplicarlo

        if (view.record.moves.length >= options.maxMoves) {
          await finishWith(gameId, { kind: 'ABORTED', reason: `move limit reached (${options.maxMoves} moves)` })
          break
        }
        if (Date.now() - loop.startedAt >= options.maxDurationMs) {
          await finishWith(gameId, { kind: 'ABORTED', reason: `time limit reached (${Math.round(options.maxDurationMs / 1000)}s)` })
          break
        }

        const isWhite = view.game.turn() === 'w'
        const color: 'white' | 'black' = isWhite ? 'white' : 'black'
        const provider = isWhite ? white : black

        const asked = await askWithRetries(provider, view.game.fen(), view.game.pgn(), view.game.moves(), color, loop.abort.signal)
        if (asked.aborted) break
        if ('forfeit' in asked) {
          await finishWith(gameId, { kind: 'FORFEIT', loser: color, reason: asked.forfeit })
          break
        }

        // El razonamiento se persiste junto con la jugada (para replay/análisis).
        const reasonings = (view.record.moveReasonings ??= [])
        const reasoningEntry = {
          san: asked.move,
          by: color,
          providerId: provider.id,
          reasoning: asked.reasoning,
          at: new Date().toISOString(),
        }
        reasonings.push(reasoningEntry)

        let state: GameState | undefined
        try {
          state = await applyMoveToGame(store, gameId, asked.move)
        } catch (err) {
          reasonings.pop() // la jugada no se aplicó: tampoco su razonamiento
          // El adaptador ya validó contra legalMoves: si el árbitro rechaza
          // igual, es una condición de carrera terminal — FORFEIT defensivo.
          if (err instanceof IllegalMoveError) {
            await finishWith(gameId, { kind: 'FORFEIT', loser: color, reason: `referee rejected "${asked.move}": ${err.message}` })
            break
          }
          throw err
        }
        if (!state) break

        await publishBestEffort(gameId, state)
        await sleep(options.delayMs, loop.abort.signal)
      }

      // Corte (manual o apagado) con la partida aún activa → desenlace administrativo visible.
      if (loop.stopReason) {
        const view = await getGameView(store, gameId)
        if (view && !view.record.outcome && !view.game.isGameOver()) {
          await finishWith(gameId, { kind: 'ABORTED', reason: loop.stopReason })
        }
      }
    } finally {
      running.delete(gameId)
      log.info(`[ai-loop] end game=${gameId}`)
    }
  }

  type Asked =
    | { aborted: true }
    | { aborted: false; move: string; reasoning?: string }
    | { aborted: false; forfeit: string }

  /** Hasta maxAttempts intentos; cada rechazo vuelve al modelo como feedback. */
  async function askWithRetries(
    provider: ChessAIProvider,
    fen: string,
    pgn: string,
    legalMoves: string[],
    color: 'white' | 'black',
    signal: AbortSignal,
  ): Promise<Asked> {
    let feedback: string | undefined
    let lastError: AIProviderError | undefined

    for (let attempt = 1; attempt <= options.maxAttempts; attempt++) {
      if (signal.aborted) return { aborted: true }

      const input: ChessAIMoveInput = { fen, pgn, legalMoves, color, feedback }
      try {
        const raced = await Promise.race([
          provider.getMove(input),
          abortSignal(signal),
        ])
        if (raced === ABORTED) return { aborted: true }
        return { aborted: false, ...raced }
      } catch (err) {
        if (err instanceof AIProviderError) {
          lastError = err
          feedback = `[${err.code}] ${err.message}`
          continue
        }
        lastError = new AIProviderError('REQUEST_FAILED', provider.id, err instanceof Error ? err.message : String(err))
        feedback = `[REQUEST_FAILED] ${lastError.message}`
      }
    }

    return {
      aborted: false,
      forfeit: `provider "${provider.id}" failed ${options.maxAttempts} attempts for ${color}; last error: [${lastError?.code ?? 'UNKNOWN'}] ${lastError?.message ?? 'unknown'}`,
    }
  }

  async function finishWith(gameId: string, outcome: Omit<GameOutcome, 'at'>): Promise<void> {
    const state = await setGameOutcome(store, gameId, { ...outcome, at: new Date().toISOString() })
    if (state) {
      log.warn(`[ai-loop] game=${gameId} ${outcome.kind}: ${outcome.reason}`)
      await publishBestEffort(gameId, state)
    }
  }

  /** Best-effort: un fallo de publicación jamás detiene la partida. */
  async function publishBestEffort(gameId: string, state: GameState): Promise<void> {
    try {
      await publisher.publish(gameId, state)
    } catch (err) {
      log.warn(`[ai-loop] publish failed (game continues) game=${gameId}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  function providerNotFound(providerId: string, side: 'white' | 'black'): StartLoopResult {
    return {
      ok: false,
      status: 404,
      code: 'UNKNOWN_AI_PROVIDER',
      message: `No AI provider with id "${providerId}" for ${side}. Configured: ${[...registry.keys()].join(', ')}.`,
    }
  }

  return { start, stop, stopAll, recoverOrphans, isRunning, options }
}

export type Orchestrator = ReturnType<typeof createOrchestrator>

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
