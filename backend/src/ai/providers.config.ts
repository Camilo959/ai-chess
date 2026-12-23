import type { OpenAICompatibleConfig } from './openaiCompatible.js'

/** Empresa que sirve modelos: una clave de API vale para todos los suyos. */
export interface AIService {
  name: string
  /** Raíz del protocolo OpenAI-compatible; el adaptador añade /chat/completions. */
  baseURL: string
  /** Variable de backend/.env con la clave del servidor. */
  apiKeyEnvVar: string
  /** Dónde se crea una clave propia. */
  keysUrl: string
}

const GEMINI: AIService = {
  name: 'Google Gemini',
  baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai',
  apiKeyEnvVar: 'GEMINI_API_KEY',
  keysUrl: 'https://aistudio.google.com/apikey',
}

const GROQ: AIService = {
  name: 'Groq',
  baseURL: 'https://api.groq.com/openai/v1',
  apiKeyEnvVar: 'GROQ_API_KEY',
  keysUrl: 'https://console.groq.com/keys',
}

/** Los ids se guardan junto a las claves de cada persona: no cambiarlos. */
export const aiServices: Record<string, AIService> = { gemini: GEMINI, groq: GROQ }

/** Lo común a los modelos de un servicio. El timeout amplio deja pensar a los que razonan. */
const from = (service: string) => ({
  service,
  baseURL: aiServices[service].baseURL,
  apiKeyEnvVar: aiServices[service].apiKeyEnvVar,
  supportsFunctionCalling: true,
  timeoutMs: 45_000,
})

/**
 * Declaración de proveedores por CONFIGURACIÓN.
 *
 * Agregar un modelo = agregar una entrada aquí. Si es de un servicio nuevo,
 * también en aiServices, y su API key en backend/.env. El adaptador
 * (openaiCompatible.ts) nunca se toca.
 */
export const providerConfigs: OpenAICompatibleConfig[] = [
  { ...from('gemini'), id: 'gemini', displayName: 'Gemini 3.5 Flash-Lite', model: 'gemini-3.5-flash-lite' },
  // Groq retiró llama-3.3-70b-versatile (404 model_not_found, dic-2026). Modelos
  // vivos: GET https://api.groq.com/openai/v1/models.
  { ...from('groq'), id: 'groq', displayName: 'GPT-OSS 120B', model: 'openai/gpt-oss-120b' },
  { ...from('groq'), id: 'gpt-oss-20b', displayName: 'GPT-OSS 20B', model: 'openai/gpt-oss-20b' },
  { ...from('groq'), id: 'qwen', displayName: 'Qwen 3.8 27B', model: 'qwen/qwen3.8-27b' },
  { ...from('gemini'), id: 'gemini-3.1', displayName: 'Gemini 3.1 Flash-Lite', model: 'gemini-3.1-flash-lite' },
]
