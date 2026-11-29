import { decryptSecret, type EncryptedSecretPayload } from './crypto';
import { getInternalSecretByKeyName } from '../admin/store';

interface CachedSecret {
  value: string | undefined;
  expiresAt: number;
}

const CACHE_TTL_MS = 60_000;
const secretCache = new Map<string, CachedSecret>();

function decodeRecordPlaintext(record: {
  encrypted_value: string | null;
  iv?: string | null;
  auth_tag?: string | null;
}): string {
  if (!record.encrypted_value) return '';
  if (record.iv && record.auth_tag) {
    const payload: EncryptedSecretPayload = {
      encryptedValue: record.encrypted_value,
      iv: record.iv,
      authTag: record.auth_tag,
      maskedValue: '',
    };
    return decryptSecret(payload).trim();
  }
  // Support compact colon-delimited format if ever stored
  const parts = record.encrypted_value.split(':');
  if (parts.length === 3) {
    return decryptSecret({
      iv: parts[0],
      authTag: parts[1],
      encryptedValue: parts[2],
    }).trim();
  }
  return '';
}

/**
 * Resolves a secret at runtime with a 60-second memory cache:
 * 1. Checks active & configured encrypted secret in `system_secrets` table (`src/lib/admin/store.ts`).
 * 2. Decrypts using AES-256-GCM (`APP_MASTER_ENCRYPTION_KEY`).
 * 3. Falls back cleanly to `process.env[keyName]`.
 */
export async function getRuntimeSecret(keyName: string): Promise<string | undefined> {
  return getRuntimeSecretSync(keyName);
}

/**
 * Synchronous helper for callers that cannot await, while keeping identical resolution order.
 */
export function getRuntimeSecretSync(keyName: string): string | undefined {
  const normalizedKey = keyName.trim();
  const now = Date.now();
  const cached = secretCache.get(normalizedKey);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  try {
    const record = getInternalSecretByKeyName(normalizedKey);
    if (record && record.is_active && record.is_configured && record.encrypted_value) {
      const decrypted = decodeRecordPlaintext(record);
      if (decrypted) {
        secretCache.set(normalizedKey, {
          value: decrypted,
          expiresAt: now + CACHE_TTL_MS,
        });
        return decrypted;
      }
    }
  } catch (err) {
    console.warn(`[RuntimeSecrets] Failed to decrypt DB secret for ${normalizedKey}, falling back to process.env:`, err);
  }

  const envVal = process.env[normalizedKey]?.trim() || undefined;
  secretCache.set(normalizedKey, {
    value: envVal,
    expiresAt: now + CACHE_TTL_MS,
  });
  return envVal;
}

/**
 * Immediately clears the runtime cache when an admin creates, updates, toggles, or clears a secret.
 */
export function invalidateSecretCache(keyName?: string): void {
  if (keyName) {
    secretCache.delete(keyName.trim());
  } else {
    secretCache.clear();
  }
}
