import { OpenAICompatibleProvider, type OpenAICompatibleConfig } from './openaiCompatible.js'
import type { ChessAIProvider } from './provider.js'
import { providerConfigs } from './providers.config.js'

export interface RegistryDeps {
  /** Inyectable para tests. */
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

/**
 * Registro de proveedores construido desde la configuración: map id → provider.
 * Los tests inyectan su propia config/fetch; la app usa providers.config.ts.
 */
export function buildAIRegistry(
  configs: readonly OpenAICompatibleConfig[] = providerConfigs,
  deps: RegistryDeps = {},
): Map<string, ChessAIProvider> {
  return new Map(configs.map((cfg) => [cfg.id, new OpenAICompatibleProvider(cfg, deps)]))
}
