/**
 * Aplica sql/schema.sql contra la BD de DATABASE_URL (Supabase).
 *
 * Uso:  npx tsx scripts/migrate-db.ts
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import postgres from 'postgres'

try {
  process.loadEnvFile()
} catch {
  console.warn('⚠ Sin backend/.env.')
}

const url = process.env.DATABASE_URL?.trim()
if (!url) {
  console.error('❌ Falta DATABASE_URL en backend/.env (connection string de Supabase: Project Settings → Database → Connection string).')
  process.exit(1)
}

const sql = postgres(url, { max: 1, onnotice: () => {} }) // sin los avisos de "ya existe"
try {
  const schema = await readFile(join(import.meta.dirname, '..', 'sql', 'schema.sql'), 'utf8')
  await sql.unsafe(schema)
  const count = await sql`select count(*)::int as n from games`
  console.log(`✅ Esquema aplicado. Tabla games lista (filas actuales: ${count[0].n}).`)
} catch (err) {
  console.error('❌ Migración falló:', err instanceof Error ? err.message : err)
  process.exitCode = 1
} finally {
  await sql.end({ timeout: 5 })
}
