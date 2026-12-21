import { buildApp } from './app.js'

// Claves de proveedores y DATABASE_URL desde backend/.env (ver .env.example).
try {
  process.loadEnvFile()
} catch {
  // sin .env: los errores por proveedor lo dirán con claridad
}

const port = Number(process.env.PORT ?? 3000)
const host = process.env.HOST ?? '0.0.0.0'

const app = buildApp({ logger: true })

try {
  await app.listen({ port, host })
} catch (err) {
  app.log.error(err)
  process.exit(1)
}
