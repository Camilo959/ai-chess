import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto'

/**
 * Cifra las claves de API de los usuarios (AES-256-GCM) antes de guardarlas.
 * `context` (de quién y de qué servicio es) va autenticado: un texto cifrado
 * copiado a la fila de otra persona no se puede descifrar.
 */
export interface SecretBox {
  seal(text: string, context: string): string
  open(sealed: string, context: string): string
  /** Huella de un texto. Sin el secreto no se puede averiguar de cuál es, ni probando todos. */
  fingerprint(text: string): string
}

const IV_BYTES = 12
const TAG_BYTES = 16

/** `secret`: 32 bytes en base64. */
export function createSecretBox(secret: string): SecretBox {
  const key = Buffer.from(secret, 'base64')
  if (key.length !== 32) {
    throw new Error(
      'USER_KEYS_SECRET must be 32 bytes in base64. Generate it with: ' +
        `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`,
    )
  }
  return {
    fingerprint: (text) => createHmac('sha256', key).update(text).digest('hex'),
    seal(text, context) {
      const iv = randomBytes(IV_BYTES)
      const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(context))
      const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
      return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64')
    },
    open(sealed, context) {
      const raw = Buffer.from(sealed, 'base64')
      const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, IV_BYTES), { authTagLength: TAG_BYTES })
        .setAAD(Buffer.from(context))
        .setAuthTag(raw.subarray(IV_BYTES, IV_BYTES + TAG_BYTES))
      return Buffer.concat([decipher.update(raw.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]).toString('utf8')
    },
  }
}
