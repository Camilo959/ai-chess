/** Entrada que recibe un proveedor de IA para elegir una jugada. */
export interface ChessAIMoveInput {
  fen: string
  pgn: string
  /** Jugadas legales en SAN — la respuesta DEBE ser exactamente una de estas. */
  legalMoves: string[]
  color: 'white' | 'black'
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
  getMove(input: ChessAIMoveInput): Promise<ChessAIMoveResult>
}

export type AIErrorCode =
  | 'REQUEST_FAILED'
  | 'TIMEOUT'
  | 'EMPTY_RESPONSE'
  | 'MALFORMED_RESPONSE'
  | 'ILLEGAL_MOVE'

/**
 * Error tipado de proveedor de IA. Ningún fallo de un proveedor (red, timeout,
 * respuesta basura, jugada ilegal) sube como excepción cruda: siempre es esto.
 */
export class AIProviderError extends Error {
  readonly code: AIErrorCode
  readonly providerId: string

  constructor(code: AIErrorCode, providerId: string, message: string) {
    super(message)
    this.name = 'AIProviderError'
    this.code = code
    this.providerId = providerId
  }
}
