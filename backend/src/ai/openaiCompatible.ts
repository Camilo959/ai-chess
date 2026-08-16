import {
  AIProviderError,
  type ChessAIMoveInput,
  type ChessAIMoveResult,
  type ChessAIProvider,
} from './provider.js'

export interface OpenAICompatibleConfig {
  id: string
  displayName: string
  /** Raíz del endpoint OpenAI-compatible; el adaptador añade /chat/completions. */
  baseURL: string
  /** Nombre de la variable de entorno (backend/.env) que guarda la API key. */
  apiKeyEnvVar: string
  model: string
  /** true → function calling con enum; false → JSON estricto por prompt. */
  supportsFunctionCalling: boolean
  /** Por defecto 15s. */
  timeoutMs?: number
}

export interface OpenAICompatibleDeps {
  /** Inyectable para tests: nunca se gasta cuota real en la suite. */
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

type FetchLike = typeof fetch

const DEFAULT_TIMEOUT_MS = 15_000

const SYSTEM_PROMPT = [
  'You are a strong chess engine.',
  'You receive the position (FEN), the game history (PGN), your color, and the EXACT list of legal moves in SAN notation.',
  'Choose the best move. Your answer MUST be exactly one move from that list — anything else will be rejected.',
  'Prefer piece development, king safety, central control and material; avoid unsound sacrifices.',
].join(' ')

const JSON_INSTRUCTION =
  'Respond with ONLY a valid JSON object and nothing else (no markdown, no prose): ' +
  '{"move": "<exactly one move from the legal list>", "reasoning": "<one short sentence>"}'

/** Adaptador ÚNICO para cualquier servicio que hable chat completions
 *  (Groq nativo, Gemini vía su endpoint de compatibilidad, OpenAI, etc.).
 *  Parametrizado 100% por configuración; nunca se escribe código por proveedor. */
export class OpenAICompatibleProvider implements ChessAIProvider {
  readonly id: string
  readonly displayName: string
  private readonly cfg: OpenAICompatibleConfig
  private readonly fetchImpl: FetchLike
  private readonly timeoutMs: number

  constructor(cfg: OpenAICompatibleConfig, deps: OpenAICompatibleDeps = {}) {
    this.id = cfg.id
    this.displayName = cfg.displayName
    this.cfg = cfg
    this.fetchImpl = deps.fetchImpl ?? fetch
    this.timeoutMs = deps.timeoutMs ?? cfg.timeoutMs ?? DEFAULT_TIMEOUT_MS
  }

  async getMove(input: ChessAIMoveInput): Promise<ChessAIMoveResult> {
    const apiKey = process.env[this.cfg.apiKeyEnvVar]?.trim()
    if (!apiKey) {
      throw new AIProviderError(
        'REQUEST_FAILED',
        this.id,
        `Environment variable ${this.cfg.apiKeyEnvVar} is not set — add it to backend/.env to use provider "${this.id}".`,
      )
    }

    const payload = this.cfg.supportsFunctionCalling
      ? this.buildToolCallPayload(input)
      : this.buildJsonPayload(input)

    const response = (await this.request(payload, apiKey)) as ChatCompletionResponse

    const raw =
      this.cfg.supportsFunctionCalling
        ? this.extractToolCallArguments(response)
        : this.extractContent(response)

    const parsed = this.parseMoveJson(raw)
    if (!input.legalMoves.includes(parsed.move)) {
      throw new AIProviderError(
        'ILLEGAL_MOVE',
        this.id,
        `The model returned "${parsed.move}", which is not one of the ${input.legalMoves.length} legal moves in this position.`,
      )
    }
    return { move: parsed.move, reasoning: parsed.reasoning }
  }

  // --- construcción de la petición -----------------------------------------

  private buildMessages(input: ChessAIMoveInput) {
    const system = this.cfg.supportsFunctionCalling
      ? SYSTEM_PROMPT
      : `${SYSTEM_PROMPT} ${JSON_INSTRUCTION}`
    const userLines = [
      `FEN: ${input.fen}`,
      `PGN: ${input.pgn}`,
      `You play the ${input.color} pieces.`,
      `Legal moves (SAN, choose exactly one): ${input.legalMoves.join(', ')}`,
    ]
    if (input.feedback) {
      userLines.push(`IMPORTANT — your previous attempt was rejected: ${input.feedback}. Answer again, strictly from the legal moves list.`)
    }
    return [
      { role: 'system', content: system },
      { role: 'user', content: userLines.join('\n') },
    ]
  }

  /** Function calling: la lista de legales viaja como enum del parámetro. */
  private buildToolCallPayload(input: ChessAIMoveInput) {
    return {
      model: this.cfg.model,
      messages: this.buildMessages(input),
      tools: [
        {
          type: 'function',
          function: {
            name: 'play_move',
            description: 'Play exactly one move from the legal moves list.',
            parameters: {
              type: 'object',
              properties: {
                move: {
                  type: 'string',
                  enum: input.legalMoves,
                  description: 'The chosen move in SAN; must be one of the enum values.',
                },
                reasoning: { type: 'string', description: 'One short sentence explaining the choice.' },
              },
              required: ['move'],
              additionalProperties: false,
            },
          },
        },
      ],
      tool_choice: { type: 'function', function: { name: 'play_move' } },
    }
  }

  /** Fallback sin function calling: JSON estricto por instrucción. */
  private buildJsonPayload(input: ChessAIMoveInput) {
    return { model: this.cfg.model, messages: this.buildMessages(input) }
  }

  // --- HTTP -----------------------------------------------------------------

  private async request(payload: unknown, apiKey: string): Promise<unknown> {
    const url = `${this.cfg.baseURL.replace(/\/+$/, '')}/chat/completions`
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)

    let res: Response
    try {
      res = await this.fetchImpl(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      })
    } catch (err) {
      if (controller.signal.aborted) {
        throw new AIProviderError('TIMEOUT', this.id, `No response within ${this.timeoutMs}ms.`)
      }
      throw new AIProviderError(
        'REQUEST_FAILED',
        this.id,
        `Request failed: ${err instanceof Error ? err.message : String(err)}`,
      )
    } finally {
      clearTimeout(timer)
    }

    if (!res.ok) {
      const body = await res.text().catch(() => '')
      throw new AIProviderError(
        'REQUEST_FAILED',
        this.id,
        `HTTP ${res.status} from ${url}: ${body.slice(0, 300)}`,
      )
    }

    try {
      return await res.json()
    } catch {
      throw new AIProviderError('MALFORMED_RESPONSE', this.id, 'Response body was not valid JSON.')
    }
  }

  // --- interpretación de la respuesta ---------------------------------------

  private extractToolCallArguments(response: ChatCompletionResponse): string {
    const message = response.choices?.[0]?.message
    const args = message?.tool_calls?.[0]?.function?.arguments
    if (typeof args !== 'string' || args.length === 0) {
      throw new AIProviderError(
        'EMPTY_RESPONSE',
        this.id,
        'The model did not call play_move (no tool_calls in the response).',
      )
    }
    return args
  }

  private extractContent(response: ChatCompletionResponse): string {
    const content = response.choices?.[0]?.message?.content
    if (typeof content !== 'string' || content.trim().length === 0) {
      throw new AIProviderError('EMPTY_RESPONSE', this.id, 'The model returned no content.')
    }
    return content
  }

  /** Parsea {"move","reasoning"}; tolera fences de markdown alrededor. */
  private parseMoveJson(raw: string): { move: string; reasoning?: string } {
    let candidate = raw.trim()
    const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(candidate)
    if (fenced) candidate = fenced[1].trim()

    let parsed: unknown
    try {
      parsed = JSON.parse(candidate)
    } catch {
      const braced = /\{[\s\S]*\}/.exec(candidate)
      if (!braced) {
        throw new AIProviderError(
          'MALFORMED_RESPONSE',
          this.id,
          `Could not parse the model answer as JSON: "${candidate.slice(0, 120)}"`,
        )
      }
      try {
        parsed = JSON.parse(braced[0])
      } catch {
        throw new AIProviderError(
          'MALFORMED_RESPONSE',
          this.id,
          `Could not parse the model answer as JSON: "${candidate.slice(0, 120)}"`,
        )
      }
    }

    const obj = parsed as { move?: unknown; reasoning?: unknown }
    if (typeof obj?.move !== 'string' || obj.move.length === 0) {
      throw new AIProviderError(
        'MALFORMED_RESPONSE',
        this.id,
        `Answer JSON has no "move" string: "${candidate.slice(0, 120)}"`,
      )
    }
    return {
      move: obj.move,
      reasoning: typeof obj.reasoning === 'string' ? obj.reasoning : undefined,
    }
  }
}

interface ChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string
      tool_calls?: Array<{ function?: { name?: string; arguments?: string } }>
    }
  }>
}
