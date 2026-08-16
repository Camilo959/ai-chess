/**
 * Script MANUAL (fuera de la suite de tests): llama UNA VEZ a cada proveedor
 * configurado con su API key real, para evaluar cómo juegan antes de
 * automatizar el loop (Etapa 4).
 *
 * Uso:  cd backend && npx tsx scripts/test-ai-move.ts
 * Claves en backend/.env (ver .env.example).
 */
import { Chess } from 'chess.js'
import { buildAIRegistry } from '../src/ai/registry.js'
import { providerConfigs } from '../src/ai/providers.config.js'
import { AIProviderError } from '../src/ai/provider.js'

try {
  process.loadEnvFile() // backend/.env — nativo de Node ≥ 20.12
} catch {
  console.warn('⚠ Sin backend/.env: los proveedores sin API key fallarán con REQUEST_FAILED.\n')
}

// Posición de prueba: apertura italiana tras 1.e4 e5 2.Nf3, juegan negras
// (la respuesta canónica es Nc6 — sirve para comparar criterio entre modelos).
const game = new Chess()
for (const san of ['e4', 'e5', 'Nf3']) game.move(san)

const input = {
  fen: game.fen(),
  pgn: game.pgn(),
  legalMoves: game.moves(),
  color: 'black' as const,
}

console.log(`Posición: 1.e4 e5 2.Nf3 — juegan NEGRAS (${input.legalMoves.length} jugadas legales)\n`)

const registry = buildAIRegistry()
let failures = 0

for (const cfg of providerConfigs) {
  const provider = registry.get(cfg.id)
  if (!provider) continue

  const started = performance.now()
  try {
    const { move, reasoning } = await provider.getMove(input)
    const ms = Math.round(performance.now() - started)
    console.log(`✅ ${cfg.displayName} (${cfg.id}) — ${ms} ms`)
    console.log(`   jugada: ${move}`)
    if (reasoning) console.log(`   razonamiento: ${reasoning}`)
    console.log('')
  } catch (err) {
    failures++
    const ms = Math.round(performance.now() - started)
    if (err instanceof AIProviderError) {
      console.log(`❌ ${cfg.displayName} (${cfg.id}) — ${ms} ms [${err.code}]`)
      console.log(`   ${err.message}\n`)
    } else {
      console.log(`❌ ${cfg.displayName} (${cfg.id}) — error inesperado:`, err, '\n')
    }
  }
}

if (failures > 0) process.exitCode = 1
