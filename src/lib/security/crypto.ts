import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface EncryptedSecretPayload {
  encryptedValue: string;
  iv: string;
  authTag: string;
  maskedValue: string;
}

let cachedEnvLocalKey: string | null = null;

function readMasterKeyFromEnvLocal(): string {
  if (cachedEnvLocalKey !== null) return cachedEnvLocalKey;
  try {
    const envPath = path.resolve(process.cwd(), '.env.local');
    if (fs.existsSync(envPath)) {
      const content = fs.readFileSync(envPath, 'utf8');
      const match = content.match(/^APP_MASTER_ENCRYPTION_KEY=(.+)$/m);
      if (match?.[1]) {
        cachedEnvLocalKey = match[1].trim().replace(/^["']|["']$/g, '');
        return cachedEnvLocalKey;
      }
    }
  } catch {
    // Ignore filesystem errors
  }
  cachedEnvLocalKey = '';
  return '';
}

function getMasterKeyBuffer(): Buffer {
  const raw =
    process.env.APP_MASTER_ENCRYPTION_KEY?.trim() ||
    readMasterKeyFromEnvLocal() ||
    process.env.TOKEN_ENCRYPTION_KEY?.trim() ||
    'postdiao-default-master-encryption-key-v1';

  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }
  return createHash('sha256').update(raw, 'utf8').digest();
}

/**
 * Produces a safe masked display string (e.g., `sk-••••9f2a` or `AIza••••7b1c`)
 * so plaintext secrets are never exposed in list payloads or audit logs.
 */
export function maskSecret(value: string): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return '';
  if (trimmed.length <= 6) {
    return `${trimmed[0] ?? '•'}••••`;
  }
  const prefixLen = trimmed.startsWith('sk-') ? 3 : Math.min(4, Math.floor(trimmed.length / 4));
  const suffixLen = Math.min(4, Math.floor(trimmed.length / 3));
  const prefix = trimmed.slice(0, prefixLen);
  const suffix = trimmed.slice(-suffixLen);
  return `${prefix}••••${suffix}`;
}

/**
 * Encrypts a plaintext secret using AES-256-GCM with a unique 12-byte IV.
 */
export function encryptSecret(plaintext: string): EncryptedSecretPayload {
  const key = getMasterKeyBuffer();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    encryptedValue: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    maskedValue: maskSecret(plaintext),
  };
}

/**
 * Decrypts an AES-256-GCM encrypted secret record and verifies its 16-byte authentication tag.
 */
export function decryptSecret(params: {
  encryptedValue: string;
  iv: string;
  authTag: string;
}): string {
  const key = getMasterKeyBuffer();
  const iv = Buffer.from(params.iv, 'base64');
  const authTag = Buffer.from(params.authTag, 'base64');
  const ciphertext = Buffer.from(params.encryptedValue, 'base64');

  if (iv.length !== 12 || authTag.length !== 16) {
    throw new Error('รูปแบบข้อมูลเข้ารหัสของ Secret ไม่ถูกต้อง');
  }

  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}
