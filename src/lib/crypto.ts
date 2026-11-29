import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;
const HEX_REGEX = /^[0-9a-fA-F]+$/;

let ephemeralFallbackKeyHex: string | null = null;

function resolveEncryptionKeyBuffer(overrideHexKey?: string): Buffer {
  if (overrideHexKey !== undefined) {
    if (!/^[0-9a-fA-F]{64}$/.test(overrideHexKey)) {
      throw new Error('TOKEN_ENCRYPTION_KEY must be a 64-character hex string (32 bytes)');
    }
    return Buffer.from(overrideHexKey, 'hex');
  }

  const envKey = process.env.TOKEN_ENCRYPTION_KEY?.trim();
  if (envKey && /^[0-9a-fA-F]{64}$/.test(envKey)) {
    return Buffer.from(envKey, 'hex');
  }

  if (envKey && !/^[0-9a-fA-F]{64}$/.test(envKey)) {
    throw new Error('TOKEN_ENCRYPTION_KEY must be a 64-character hex string (32 bytes)');
  }

  // Runtime ephemeral in-memory key when TOKEN_ENCRYPTION_KEY is not configured in preview
  if (!ephemeralFallbackKeyHex) {
    ephemeralFallbackKeyHex = randomBytes(32).toString('hex');
  }
  return Buffer.from(ephemeralFallbackKeyHex, 'hex');
}

/**
 * Encrypts a plaintext token using AES-256-GCM with a random 12-byte IV.
 * Output format: `ivHex:authTagHex:cipherHex`
 */
export function encryptToken(plaintext: string, overrideHexKey?: string): string {
  if (!plaintext) {
    throw new Error('Cannot encrypt an empty token');
  }

  const key = resolveEncryptionKeyBuffer(overrideHexKey);
  const iv = randomBytes(IV_LENGTH_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH_BYTES,
  });

  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Decrypts an `ivHex:authTagHex:cipherHex` payload using AES-256-GCM.
 * Throws if format is invalid, key mismatches, or authTag/ciphertext was tampered with.
 */
export function decryptToken(encryptedPayload: string, overrideHexKey?: string): string {
  const parts = encryptedPayload.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted token format');
  }

  const [ivHex, authTagHex, cipherHex] = parts;
  if (
    !ivHex ||
    !authTagHex ||
    !cipherHex ||
    !HEX_REGEX.test(ivHex) ||
    !HEX_REGEX.test(authTagHex) ||
    !HEX_REGEX.test(cipherHex)
  ) {
    throw new Error('Encrypted token contains non-hex segments');
  }

  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');
  const ciphertext = Buffer.from(cipherHex, 'hex');

  if (iv.length !== IV_LENGTH_BYTES || authTag.length !== AUTH_TAG_LENGTH_BYTES) {
    throw new Error('Invalid IV or authentication tag length');
  }

  const key = resolveEncryptionKeyBuffer(overrideHexKey);
  const decipher = createDecipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH_BYTES,
  });
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}
