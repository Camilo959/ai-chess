import type { OpenAICompatibleConfig } from './openaiCompatible.js'

/**
 * Declaración de proveedores por CONFIGURACIÓN.
 *
 * Agregar un proveedor nuevo = agregar una entrada aquí + su API key en
 * backend/.env. El adaptador (openaiCompatible.ts) nunca se toca.
 *
 * baseURL debe apuntar a la raíz del protocolo OpenAI-compatible; el adaptador
 * añade /chat/completions.
 */
export const providerConfigs: OpenAICompatibleConfig[] = [
  {
    id: 'gemini',
    displayName: 'Google Gemini 3.5 Flash Lite',
    baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai',
    apiKeyEnvVar: 'GEMINI_API_KEY',
    model: 'gemini-3.5-flash-lite',
    supportsFunctionCalling: true,
    // Timeout ampliado para dar margen a respuestas con thinking y variaciones
    // de latencia de la API.
    timeoutMs: 45_000,
  },
  {
    id: 'groq',
    displayName: 'Groq · GPT-OSS 120B',
    baseURL: 'https://api.groq.com/openai/v1',
    apiKeyEnvVar: 'GROQ_API_KEY',
    // Groq retiró llama-3.3-70b-versatile (404 model_not_found, dic-2026).
    // gpt-oss-120b: function calling y razonamiento. Ver modelos vivos con
    // GET https://api.groq.com/openai/v1/models.
    model: 'openai/gpt-oss-120b',
    supportsFunctionCalling: true,
    // Timeout ampliado para dar margen a respuestas con thinking y variaciones
    // de latencia de la API.
    timeoutMs: 45_000,
  },
]
