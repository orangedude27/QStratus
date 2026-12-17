import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
} from "node:crypto"

/**
 * AES-256-GCM encryption helpers for secrets stored at rest (e.g. per-user
 * Steam credentials). The key is derived from AUTH_SECRET via scrypt and
 * cached per secret string so repeated encrypt/decrypt calls are cheap.
 */

const SCRYPT_SALT = "qstratus-steam-v1"

let cachedKey: { secret: string; key: Buffer } | null = null

function getDerivedKey(): Buffer {
  const secret = process.env.AUTH_SECRET || "dev-fallback-secret"
  if (!cachedKey || cachedKey.secret !== secret) {
    cachedKey = { secret, key: scryptSync(secret, SCRYPT_SALT, 32) }
  }
  return cachedKey.key
}

/**
 * Encrypt a UTF-8 string. Returns `${ivHex}:${authTagHex}:${ciphertextHex}`.
 */
export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", getDerivedKey(), iv)
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ])
  const authTag = cipher.getAuthTag()
  return `${iv.toString("hex")}:${authTag.toString("hex")}:${ciphertext.toString("hex")}`
}

/**
 * Decrypt a value produced by `encryptSecret`. Throws on tampered input or
 * an invalid format.
 */
export function decryptSecret(encoded: string): string {
  if (typeof encoded !== "string") {
    throw new Error("Invalid encrypted secret format")
  }

  const parts = encoded.split(":")
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted secret format")
  }

  const iv = Buffer.from(parts[0], "hex")
  const authTag = Buffer.from(parts[1], "hex")
  const ciphertext = Buffer.from(parts[2], "hex")

  if (iv.length !== 12 || authTag.length !== 16 || ciphertext.length === 0) {
    throw new Error("Invalid encrypted secret format")
  }

  const decipher = createDecipheriv("aes-256-gcm", getDerivedKey(), iv)
  decipher.setAuthTag(authTag)

  try {
    return Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]).toString("utf8")
  } catch {
    throw new Error("Failed to decrypt secret")
  }
}