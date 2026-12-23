import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createRequire } from 'node:module'
import { createInterface } from 'node:readline'

/** Lo que dice el motor de una posición, desde el lado de quien mueve. */
export interface EngineScore {
  cp?: number
  /** Jugadas hasta el mate; negativo si lo recibe quien mueve. */
  mate?: number
  /** Mejor jugada en UCI. */
  best?: string
}

export interface Engine {
  evaluate(fen: string): Promise<EngineScore>
  close(): void
}

export interface StockfishOptions {
  /** Posiciones que examina por valoración: iguala el esfuerzo en cualquier equipo. */
  nodes: number
  /** Tope de tiempo por valoración, para que un servidor lento no frene las partidas. */
  maxMs?: number
  /** Sin respuesta en este tiempo, se da por colgado y se cierra. */
  timeoutMs?: number
  /** Se cierra tras este tiempo sin uso: ocupa unos 115 MB. */
  idleMs?: number
}

export const DEFAULT_ENGINE_NODES = 250_000

interface Job {
  fen: string
  resolve: (score: EngineScore) => void
  reject: (error: Error) => void
}

/**
 * Stockfish (GPL-3.0) en un proceso aparte, por el protocolo UCI. Se abre con la
 * primera petición y atiende las posiciones de una en una, por orden de llegada.
 */
export function createStockfish(options: StockfishOptions): Engine {
  const { nodes, maxMs = 3_000, timeoutMs = 60_000, idleMs = 5 * 60_000 } = options
  const queue: Job[] = []
  let proc: ChildProcessWithoutNullStreams | undefined
  let current: Job | undefined
  let score: EngineScore = {}
  let timer: ReturnType<typeof setTimeout> | undefined

  function open(): ChildProcessWithoutNullStreams {
    const path = createRequire(import.meta.url).resolve('stockfish/bin/stockfish-19-lite-single.js')
    const child = spawn(process.execPath, [path], { stdio: 'pipe', windowsHide: true })
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (child === proc) onLine(line)
    })
    child.stderr.resume()
    child.stdin.on('error', () => {}) // si el proceso muere, avisa 'exit'
    child.on('error', (err) => onExit(child, err.message))
    child.on('exit', (code) => onExit(child, `exited with code ${code}`))
    child.stdin.write('uci\nsetoption name Hash value 32\n')
    return child
  }

  function onExit(child: ChildProcessWithoutNullStreams, detail: string): void {
    if (child !== proc) return
    proc = undefined
    clearTimeout(timer)
    const failed = current
    current = undefined
    failed?.reject(new Error(`Stockfish ${detail}`))
    next()
  }

  function onLine(line: string): void {
    if (!current) return
    if (line.startsWith('info ') && !/ (lower|upper)bound /.test(line)) {
      const [, kind, value] = / score (cp|mate) (-?\d+)/.exec(line) ?? []
      if (kind) score = { [kind]: Number(value) }
      return
    }
    const best = /^bestmove (\S+)/.exec(line)?.[1]
    if (!best) return
    clearTimeout(timer)
    const done = current
    current = undefined
    done.resolve({ ...score, best })
    next()
  }

  function next(): void {
    if (current) return
    current = queue.shift()
    if (!current) {
      timer = setTimeout(quit, idleMs)
      timer.unref()
      return
    }
    clearTimeout(timer)
    score = {}
    let child: ChildProcessWithoutNullStreams
    try {
      child = proc ??= open()
    } catch (err) {
      current.reject(err instanceof Error ? err : new Error(String(err)))
      current = undefined
      return next()
    }
    timer = setTimeout(() => {
      child.kill()
      onExit(child, `did not answer in ${timeoutMs}ms`)
    }, timeoutMs)
    // Sin ucinewgame, que borraría la memoria: lo visto en la jugada anterior le
    // ayuda a entender sacrificios que con tan pocos nodos juzgaría como errores.
    child.stdin.write(`position fen ${current.fen}\ngo nodes ${nodes} movetime ${maxMs}\n`)
  }

  function quit(): void {
    const child = proc
    proc = undefined
    child?.stdin.end('quit\n')
  }

  return {
    evaluate(fen) {
      return new Promise((resolve, reject) => {
        queue.push({ fen, resolve, reject })
        next()
      })
    },
    close() {
      clearTimeout(timer)
      const pending = [...(current ? [current] : []), ...queue.splice(0)]
      current = undefined
      proc?.kill()
      proc = undefined
      for (const job of pending) job.reject(new Error('Stockfish closed'))
    },
  }
}

/** Motor según ENGINE_NODES; 0 lo desactiva. */
export function engineFromEnv(): Engine | undefined {
  const raw = process.env.ENGINE_NODES?.trim()
  const nodes = raw ? Number(raw) : DEFAULT_ENGINE_NODES
  if (!Number.isInteger(nodes) || nodes < 0) throw new Error(`ENGINE_NODES="${raw}" must be a positive integer, or 0 to disable Stockfish.`)
  return nodes === 0 ? undefined : createStockfish({ nodes })
}
