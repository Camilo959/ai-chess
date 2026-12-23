/** Lo que un 429 dice sobre cuándo se puede volver a pedir. */
export interface RateLimitInfo {
  /** Espera indicada por el proveedor; undefined si no la dice o no es fiable. */
  retryAfterMs?: number
  /** true si el límite agotado es el diario (no el de por minuto). */
  daily: boolean
}

const DURATION = /^(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m(?!s))?(?:(\d+(?:\.\d+)?)s)?(?:(\d+(?:\.\d+)?)ms)?$/

/** "14m24s", "2.79s", "1h2m", "577ms" → milisegundos. undefined si no es una duración. */
export function parseDurationMs(text: string): number | undefined {
  const m = DURATION.exec(text.trim())
  if (!m || !m.slice(1).some(Boolean)) return undefined
  const [h, min, s, ms] = m.slice(1).map((v) => Number(v ?? 0))
  return Math.ceil(h * 3_600_000 + min * 60_000 + s * 1_000 + ms)
}

/**
 * Interpreta un 429 de cualquier proveedor OpenAI-compatible:
 * - Groq: cabecera `retry-after` (segundos) y "Please try again in 14m24s".
 * - Gemini: `"retryDelay": "34s"` y, si es la cuota diaria, un quotaId "...PerDay...".
 *   En ese caso su retryDelay no sirve (la cuota vuelve al día siguiente).
 */
export function readRateLimit(headers: Headers, body: string): RateLimitInfo {
  const daily = /per\s*day|\b(?:RPD|TPD)\b/i.test(body)
  if (/"quotaId"\s*:\s*"[^"]*PerDay/i.test(body)) return { daily: true }

  const seconds = Number(headers.get('retry-after') ?? NaN)
  if (Number.isFinite(seconds) && seconds >= 0) return { daily, retryAfterMs: Math.ceil(seconds * 1000) }

  const hint = /try again in\s+([\d.hms]+)/i.exec(body)?.[1] ?? /"retryDelay"\s*:\s*"([^"]+)"/i.exec(body)?.[1]
  const retryAfterMs = hint ? parseDurationMs(hint.replace(/\.+$/, '')) : undefined
  return { daily, retryAfterMs }
}
