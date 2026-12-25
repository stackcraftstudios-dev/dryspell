import crypto from "crypto";

const VERSION = "v1";
const IV_BYTES = 12;
const KEY_BYTES = 32;

function resolveKey(overrideKey?: string): Buffer {
  const raw = overrideKey ?? process.env.TOKEN_ENCRYPTION_KEY;
  if (!raw || raw.trim().length === 0) {
    throw new Error("TOKEN_ENCRYPTION_KEY is not configured");
  }

  const trimmed = raw.trim();
  // Accept either 64-char hex or base64 encoding of 32 bytes
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, "hex");
  }

  const decoded = Buffer.from(trimmed, "base64");
  if (decoded.length !== KEY_BYTES) {
    throw new Error(`TOKEN_ENCRYPTION_KEY must decode to exactly ${KEY_BYTES} bytes`);
  }
  return decoded;
}

/**
 * Encrypts a plaintext token with AES-256-GCM.
 * Format: v1:<base64-iv>:<base64-auth-tag>:<base64-ciphertext>
 */
export function encryptToken(plaintext: string, overrideKey?: string): string {
  if (!plaintext) {
    throw new Error("Cannot encrypt empty token");
  }
  const key = resolveKey(overrideKey);
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  return [
    VERSION,
    iv.toString("base64url"),
    tag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(":");
}

/**
 * Decrypts a token encrypted by encryptToken().
 * Throws if the format is invalid, the key is wrong, or the payload was tampered with.
 */
export function decryptToken(payload: string, overrideKey?: string): string {
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== VERSION) {
    throw new Error("Invalid encrypted token format");
  }

  const [, ivB64, tagB64, cipherB64] = parts;
  if (!ivB64 || !tagB64 || !cipherB64) {
    throw new Error("Malformed encrypted token payload");
  }

  const key = resolveKey(overrideKey);
  const iv = Buffer.from(ivB64, "base64url");
  const tag = Buffer.from(tagB64, "base64url");
  const ciphertext = Buffer.from(cipherB64, "base64url");

  if (iv.length !== IV_BYTES) {
    throw new Error("Invalid IV length in encrypted token");
  }

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString("utf8");
}

/**
 * Helper to generate a fresh 32-byte base64 key (for tests / setup scripts).
 */
export function generateEncryptionKey(): string {
  return crypto.randomBytes(KEY_BYTES).toString("base64");
}
