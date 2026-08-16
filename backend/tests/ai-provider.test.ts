import type { FastifyInstance } from 'fastify'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { buildApp } from '../src/app.js'
import { buildAIRegistry } from '../src/ai/registry.js'
import { OpenAICompatibleProvider } from '../src/ai/openaiCompatible.js'
import { providerConfigs } from '../src/ai/providers.config.js'

// ---------------------------------------------------------------------------
// Helpers: respuestas falsas del protocolo chat-completions (cero cuota real)
// ---------------------------------------------------------------------------

function httpResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function toolCallResponse(move: string, reasoning = 'developing the position') {
  return httpResponse({
    choices: [
      {
        message: {
          tool_calls: [
            {
              type: 'function',
              function: { name: 'play_move', arguments: JSON.stringify({ move, reasoning }) },
            },
          ],
        },
      },
    ],
  })
}

function contentResponse(content: string) {
  return httpResponse({ choices: [{ message: { content } }] })
}

/** Fetch que cuelga hasta que el AbortController del proveedor lo cancela. */
const hangingFetch = vi.fn((_url: unknown, init?: RequestInit) =>
  new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () =>
      reject(new DOMException('The operation was aborted', 'AbortError')),
    )
  }),
)

const TEST_CFG = {
  id: 'test-ai',
  displayName: 'Test AI',
  baseURL: 'https://api.test.local/v1',
  apiKeyEnvVar: 'TEST_AI_API_KEY',
  model: 'test-model',
  supportsFunctionCalling: true,
}

const INPUT = {
  fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  pgn: '',
  legalMoves: ['e4', 'd4', 'Nf3', 'c4'],
  color: 'white' as const,
}

beforeEach(() => {
  process.env.TEST_AI_API_KEY = 'test-key-123'
})

// ---------------------------------------------------------------------------
// Adaptador: camino function calling
// ---------------------------------------------------------------------------

describe('OpenAICompatibleProvider — function calling', () => {
  it('envía la lista de legales como enum del tool y devuelve la jugada', async () => {
    const fetchImpl = vi.fn(async () => toolCallResponse('Nf3'))
    const provider = new OpenAICompatibleProvider(TEST_CFG, { fetchImpl })

    const result = await provider.getMove(INPUT)

    expect(result.move).toBe('Nf3')
    expect(result.reasoning).toBe('developing the position')

    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://api.test.local/v1/chat/completions')
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer test-key-123')

    const body = JSON.parse(String(init.body)) as {
      tools: Array<{ function: { parameters: { properties: { move: { enum: string[] } } } } }>
      tool_choice: { function: { name: string } }
    }
    expect(body.tools[0].function.parameters.properties.move.enum).toEqual(INPUT.legalMoves)
    expect(body.tool_choice.function.name).toBe('play_move')
  })

  it('rechaza con ILLEGAL_MOVE una jugada fuera de la lista (aunque venga en tool call)', async () => {
    const provider = new OpenAICompatibleProvider(TEST_CFG, {
      fetchImpl: vi.fn(async () => toolCallResponse('Ke2')),
    })

    await expect(provider.getMove(INPUT)).rejects.toMatchObject({
      name: 'AIProviderError',
      code: 'ILLEGAL_MOVE',
    })
  })

  it('EMPTY_RESPONSE cuando el modelo no llamó al tool', async () => {
    const provider = new OpenAICompatibleProvider(TEST_CFG, {
      fetchImpl: vi.fn(async () => httpResponse({ choices: [{ message: {} }] })),
    })

    await expect(provider.getMove(INPUT)).rejects.toMatchObject({ code: 'EMPTY_RESPONSE' })
  })

  it('MALFORMED_RESPONSE cuando los arguments del tool no son JSON', async () => {
    const provider = new OpenAICompatibleProvider(TEST_CFG, {
      fetchImpl: vi.fn(async () =>
        httpResponse({
          choices: [
            { message: { tool_calls: [{ function: { name: 'play_move', arguments: 'no-json{{' } }] } },
          ],
        }),
      ),
    })

    await expect(provider.getMove(INPUT)).rejects.toMatchObject({ code: 'MALFORMED_RESPONSE' })
  })

  it('TIMEOUT si el proveedor no responde dentro del plazo', async () => {
    const provider = new OpenAICompatibleProvider(TEST_CFG, {
      fetchImpl: hangingFetch,
      timeoutMs: 40,
    })

    await expect(provider.getMove(INPUT)).rejects.toMatchObject({ code: 'TIMEOUT' })
  })

  it('REQUEST_FAILED con el detalle cuando el HTTP responde error', async () => {
    const provider = new OpenAICompatibleProvider(TEST_CFG, {
      fetchImpl: vi.fn(async () => httpResponse({ error: 'boom' }, 500)),
    })

    await expect(provider.getMove(INPUT)).rejects.toMatchObject({
      code: 'REQUEST_FAILED',
      message: expect.stringContaining('HTTP 500'),
    })
  })

  it('REQUEST_FAILED claro cuando falta la API key en el entorno', async () => {
    delete process.env.AI_TEST_MISSING_KEY
    const provider = new OpenAICompatibleProvider(
      { ...TEST_CFG, apiKeyEnvVar: 'AI_TEST_MISSING_KEY' },
      { fetchImpl: vi.fn() },
    )

    await expect(provider.getMove(INPUT)).rejects.toMatchObject({
      code: 'REQUEST_FAILED',
      message: expect.stringContaining('AI_TEST_MISSING_KEY'),
    })
  })
})

// ---------------------------------------------------------------------------
// Adaptador: fallback a JSON estricto por prompt
// ---------------------------------------------------------------------------

describe('OpenAICompatibleProvider — fallback JSON', () => {
  const JSON_CFG = { ...TEST_CFG, id: 'test-json-ai', supportsFunctionCalling: false }

  it('parsea el JSON aunque venga rodeado de markdown', async () => {
    const provider = new OpenAICompatibleProvider(JSON_CFG, {
      fetchImpl: vi.fn(async () =>
        contentResponse('```json\n{"move": "e4", "reasoning": "control del centro"}\n```'),
      ),
    })

    await expect(provider.getMove(INPUT)).resolves.toMatchObject({
      move: 'e4',
      reasoning: 'control del centro',
    })
  })

  it('el system prompt exige JSON estricto cuando no hay function calling', async () => {
    const fetchImpl = vi.fn(async () => contentResponse('{"move": "d4"}'))
    const provider = new OpenAICompatibleProvider(JSON_CFG, { fetchImpl })
    await provider.getMove(INPUT)

    const [, init] = fetchImpl.mock.calls[0] as [string, RequestInit]
    const body = JSON.parse(String(init.body)) as { messages: Array<{ role: string; content: string }> }
    expect(body.messages[0].role).toBe('system')
    expect(body.messages[0].content).toContain('ONLY a valid JSON object')
  })
})

// ---------------------------------------------------------------------------
// Genericidad: una tercera entrada de configuración ficticia
// ---------------------------------------------------------------------------

describe('registro por configuración', () => {
  it('una tercera entrada ficticia funciona sin tocar el adaptador', async () => {
    const fictional = {
      id: 'fictional',
      displayName: 'Fictional Free AI',
      baseURL: 'https://api.fictional.test/v1',
      apiKeyEnvVar: 'TEST_AI_API_KEY',
      model: 'fictional-1',
      supportsFunctionCalling: false,
    }

    const fetchImpl = vi.fn(async () => contentResponse('{"move":"d4","reasoning":"centro"}'))
    const registry = buildAIRegistry([...providerConfigs, fictional], { fetchImpl })

    const provider = registry.get('fictional')
    expect(provider).toBeDefined()

    const result = await provider!.getMove(INPUT)
    expect(result.move).toBe('d4')
    // La petición fue al baseURL de la entrada ficticia, con su modelo:
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://api.fictional.test/v1/chat/completions')
    expect(String(init.body)).toContain('"fictional-1"')
  })
})

// ---------------------------------------------------------------------------
// Endpoint POST /games/:id/ai-move (con fetch mockeado vía registro inyectado)
// ---------------------------------------------------------------------------

describe('POST /games/:id/ai-move', () => {
  function appWithFetch(fetchImpl: typeof fetch, timeoutMs?: number): FastifyInstance {
    return buildApp({
      aiRegistry: buildAIRegistry([TEST_CFG], { fetchImpl, timeoutMs }),
    })
  }

  async function createGame(app: FastifyInstance): Promise<string> {
    const res = await app.inject({ method: 'POST', url: '/games' })
    return res.json().id
  }

  it('aplica la jugada válida de la IA y devuelve el snapshot', async () => {
    const app = appWithFetch(vi.fn(async () => toolCallResponse('e4')) as unknown as typeof fetch)
    const id = await createGame(app)

    const res = await app.inject({
      method: 'POST',
      url: `/games/${id}/ai-move`,
      payload: { providerId: 'test-ai' },
    })

    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body.moveHistory).toEqual(['e4'])
    expect(body.turn).toBe('b')
  })

  it('rechaza con 502 AI_ILLEGAL_MOVE y deja el tablero intacto', async () => {
    const app = appWithFetch(vi.fn(async () => toolCallResponse('Ke2')) as unknown as typeof fetch)
    const id = await createGame(app)

    const res = await app.inject({
      method: 'POST',
      url: `/games/${id}/ai-move`,
      payload: { providerId: 'test-ai' },
    })

    expect(res.statusCode).toBe(502)
    expect(res.json().error).toBe('AI_ILLEGAL_MOVE')

    const state = await app.inject({ method: 'GET', url: `/games/${id}` })
    expect(state.json().moveHistory).toEqual([])
    expect(state.json().fen).toBe('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')
  })

  it('devuelve 504 AI_TIMEOUT cuando el proveedor no responde', async () => {
    const app = appWithFetch(hangingFetch as unknown as typeof fetch, 40)
    const id = await createGame(app)

    const res = await app.inject({
      method: 'POST',
      url: `/games/${id}/ai-move`,
      payload: { providerId: 'test-ai' },
    })

    expect(res.statusCode).toBe(504)
    expect(res.json().error).toBe('AI_TIMEOUT')
  })

  it('404 UNKNOWN_AI_PROVIDER con la lista de configurados', async () => {
    const app = appWithFetch(vi.fn() as unknown as typeof fetch)
    const id = await createGame(app)

    const res = await app.inject({
      method: 'POST',
      url: `/games/${id}/ai-move`,
      payload: { providerId: 'no-existe' },
    })

    expect(res.statusCode).toBe(404)
    expect(res.json().error).toBe('UNKNOWN_AI_PROVIDER')
    expect(res.json().message).toContain('test-ai')
  })
})
