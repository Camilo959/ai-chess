import { buildApp } from './app.js'
import { engineFromEnv } from './engine/stockfish.js'

// Claves de proveedores y DATABASE_URL desde backend/.env (ver .env.example).
try {
  process.loadEnvFile()
} catch {
  // sin .env: los errores por proveedor lo dirán con claridad
}

const port = Number(process.env.PORT ?? 3000)
const host = process.env.HOST ?? '0.0.0.0'

const app = buildApp({ logger: true, recoverOrphans: true, engine: engineFromEnv() })

// Apagado ordenado (deploys, Ctrl+C): las partidas IA vivas quedan en pausa en
// la BD, listas para reanudarse. Un segundo aviso fuerza la salida.
let closing = false
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    if (closing) process.exit(1)
    closing = true
    app.log.info(`${signal} received: closing`)
    app.close().then(
      () => process.exit(0),
      (err) => {
        app.log.error(err)
        process.exit(1)
      },
    )
  })
}

try {
  await app.listen({ port, host })
} catch (err) {
  app.log.error(err)
  process.exit(1)
}
