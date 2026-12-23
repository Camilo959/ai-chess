import { createRemoteJWKSet, errors, jwtVerify } from 'jose'
import { ApiFailure } from '../failure.js'

/** Comprueba un token de sesión y devuelve el id de su usuario. Lanza ApiFailure. */
export type VerifySession = (token: string) => Promise<string>

/** Fallos al descargar las claves públicas: la sesión puede ser buena. */
const OUR_FAULT = new Set(['ERR_JOSE_GENERIC', 'ERR_JWKS_TIMEOUT', 'ERR_JWKS_INVALID'])

/**
 * Sesiones de Supabase Auth: tokens firmados que se comprueban aquí mismo con
 * las claves públicas del proyecto, sin preguntar a Supabase en cada petición.
 */
export function supabaseSessions(projectUrl: string): VerifySession {
  const issuer = `${projectUrl.replace(/\/+$/, '')}/auth/v1`
  const publicKeys = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`))
  return async (token) => {
    try {
      const { payload } = await jwtVerify(token, publicKeys, {
        issuer,
        audience: 'authenticated',
        algorithms: ['ES256', 'RS256'],
        requiredClaims: ['sub', 'exp'],
      })
      return payload.sub!
    } catch (err) {
      if (err instanceof errors.JOSEError && !OUR_FAULT.has(err.code)) {
        throw new ApiFailure(401, 'LOGIN_REQUIRED', 'The session is not valid or has expired. Sign in again.')
      }
      throw new ApiFailure(503, 'LOGIN_UNAVAILABLE', 'Sessions cannot be checked right now. Try again in a moment.')
    }
  }
}
