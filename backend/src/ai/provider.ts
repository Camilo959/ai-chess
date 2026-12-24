import type { AIErrorCode, AIMode, TokenUsage } from '../types.js'

export type { AIErrorCode } from '../types.js'

/** Entrada que recibe un proveedor de IA para elegir una jugada. */
export interface ChessAIMoveInput {
  fen: string
  pgn: string
  /** Jugadas legales en SAN — la respuesta DEBE ser exactamente una de estas. */
  legalMoves: string[]
  color: 'white' | 'black'
  /**
   * 'guided' (por defecto): el modelo recibe la lista de legales.
   * 'unguided': no la recibe; `legalMoves` solo se usa para validar.
   */
  mode?: AIMode
  /** Consejo de una persona sobre cómo jugar. Es texto ajeno: no manda sobre las reglas. */
  strategy?: string
  /** Clave de API de quien juega. Sin ella, la del servidor. */
  apiKey?: string
  /**
   * Motivo del rechazo del intento anterior (reintentos del orquestador):
   * se incluye en el prompt para que el modelo corrija el rumbo.
   */
  feedback?: string
}

export interface ChessAIMoveResult {
  /** SAN, garantizado ∈ legalMoves: el adaptador valida antes de devolver. */
  move: string
  reasoning?: string
  usage?: TokenUsage
}

/**
 * Contrato común de todo proveedor de IA. Los proveedores se declaran por
 * configuración (providers.config.ts) y el loop/endpoint solo conocen esta
 * interfaz.
 */
export interface ChessAIProvider {
  id: string
  /** Nombre legible para la UI (viene de la configuración). */
  displayName?: string
  /** Servicio cuya clave de API usa (ver aiServices en providers.config.ts). */
  service?: string
  getMove(input: ChessAIMoveInput): Promise<ChessAIMoveResult>
}

/** Fallos que son culpa del modelo: gastan intento y pueden costar la partida. */
const MODEL_FAULTS: ReadonlySet<AIErrorCode> = new Set(['ILLEGAL_MOVE', 'MALFORMED_RESPONSE', 'EMPTY_RESPONSE'])

export interface AIErrorDetails {
  /** Respuesta del modelo que se rechazó (jugada o texto), recortada. */
  answer?: string
  usage?: TokenUsage
  /** Solo RATE_LIMITED: espera que pide el proveedor. */
  retryAfterMs?: number
  /** Solo RATE_LIMITED: se agotó la cuota diaria. */
  daily?: boolean
  /** Solo REQUEST_FAILED: false si repetir la petición no puede arreglarlo (clave, modelo...). */
  retriable?: boolean
}

/**
 * Error tipado de proveedor de IA. Ningún fallo de un proveedor (red, timeout,
 * respuesta basura, jugada ilegal) sube como excepción cruda: siempre es esto.
 */
export class AIProviderError extends Error {
  readonly code: AIErrorCode
  readonly providerId: string
  readonly details: AIErrorDetails

  constructor(code: AIErrorCode, providerId: string, message: string, details: AIErrorDetails = {}) {
    super(message)
    this.name = 'AIProviderError'
    this.code = code
    this.providerId = providerId
    this.details = details
  }

  /** true si falló el modelo; false si falló el servicio (cuota, red, timeout). */
  get isModelFault(): boolean {
    return MODEL_FAULTS.has(this.code)
  }
}
