import { randomUUID } from 'node:crypto';
import { maskSecret } from '../security/crypto';

export interface AdminAuditLogEntry {
  id: string;
  admin_id: string;
  admin_email: string;
  action: string;
  target_table: string;
  target_id: string | null;
  before_data: Record<string, unknown> | null;
  after_data: Record<string, unknown> | null;
  metadata: Record<string, unknown>;
  details: Record<string, unknown>;
  created_at: string;
}

const SENSITIVE_FIELD_PATTERNS = [
  /secret/i,
  /token/i,
  /password/i,
  /api_key/i,
  /apikey/i,
  /encrypted_value/i,
  /plaintext/i,
  /raw_value/i,
  /private_key/i,
  /^value$/i,
];

function isSensitiveKey(key: string): boolean {
  return SENSITIVE_FIELD_PATTERNS.some((rx) => rx.test(key));
}

/**
 * Recursively redacts any secret/token/key fields so plaintext credentials
 * can NEVER enter `admin_audit_logs`.
 */
export function redactSensitiveData(
  input: Record<string, unknown> | null | undefined
): Record<string, unknown> | null {
  if (!input || typeof input !== 'object') return null;

  const redacted: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(input)) {
    if (val === undefined) continue;
    if (isSensitiveKey(key) && typeof val === 'string' && val.trim().length > 0) {
      redacted[key] = '[REDACTED]';
    } else if (Array.isArray(val)) {
      redacted[key] = val.map((item) =>
        item && typeof item === 'object' && !Array.isArray(item)
          ? redactSensitiveData(item as Record<string, unknown>)
          : item
      );
    } else if (val && typeof val === 'object') {
      redacted[key] = redactSensitiveData(val as Record<string, unknown>);
    } else {
      redacted[key] = val;
    }
  }
  return redacted;
}

const auditLogsStore: AdminAuditLogEntry[] = [
  {
    id: 'audit_seed_01',
    admin_id: 'prof_owner_admin',
    admin_email: 'b.b.thodsawat@gmail.com',
    action: 'BOOTSTRAP_OWNER',
    target_table: 'profiles',
    target_id: 'prof_owner_admin',
    before_data: { role: 'user' },
    after_data: { role: 'owner_admin', status: 'active' },
    metadata: { source: 'initial_system_seed' },
    details: {
      before: { role: 'user' },
      after: { role: 'owner_admin', status: 'active' },
      source: 'initial_system_seed',
    },
    created_at: new Date(Date.now() - 3 * 3600_000).toISOString(),
  },
  {
    id: 'audit_seed_02',
    admin_id: 'prof_owner_admin',
    admin_email: 'b.b.thodsawat@gmail.com',
    action: 'UPDATE_SETTING',
    target_table: 'system_settings',
    target_id: 'feature_flags',
    before_data: { enable_auto_schedule: false },
    after_data: {
      enable_signup: true,
      enable_founder_pass: true,
      enable_ai_caption: true,
      enable_auto_schedule: true,
    },
    metadata: { note: 'เปิดระบบตั้งเวลาโพสต์ล่วงหน้าอัตโนมัติ' },
    details: {
      before: { enable_auto_schedule: false },
      after: {
        enable_signup: true,
        enable_founder_pass: true,
        enable_ai_caption: true,
        enable_auto_schedule: true,
      },
      note: 'เปิดระบบตั้งเวลาโพสต์ล่วงหน้าอัตโนมัติ',
    },
    created_at: new Date(Date.now() - 90 * 60_000).toISOString(),
  },
];

export function logAdminAction(params: {
  adminId?: string;
  adminEmail?: string | null;
  action: string;
  targetTable: string;
  targetId?: string | null;
  beforeData?: Record<string, unknown> | null;
  afterData?: Record<string, unknown> | null;
  metadata?: Record<string, unknown>;
  details?: Record<string, unknown>;
}): AdminAuditLogEntry {
  const beforeRedacted = redactSensitiveData(params.beforeData ?? null);
  const afterRedacted = redactSensitiveData(params.afterData ?? null);
  const metaRedacted = redactSensitiveData(params.metadata ?? {}) ?? {};
  const detailsRedacted =
    redactSensitiveData(
      params.details ?? {
        ...(beforeRedacted ? { before: beforeRedacted } : {}),
        ...(afterRedacted ? { after: afterRedacted } : {}),
        ...metaRedacted,
      }
    ) ?? {};

  const entry: AdminAuditLogEntry = {
    id: `audit_${randomUUID().slice(0, 12)}`,
    admin_id: params.adminId || 'prof_owner_admin',
    admin_email: params.adminEmail || 'b.b.thodsawat@gmail.com',
    action: params.action,
    target_table: params.targetTable,
    target_id: params.targetId ?? null,
    before_data: beforeRedacted,
    after_data: afterRedacted,
    metadata: metaRedacted,
    details: detailsRedacted,
    created_at: new Date().toISOString(),
  };

  auditLogsStore.unshift(entry);
  if (auditLogsStore.length > 250) {
    auditLogsStore.length = 250;
  }
  return entry;
}

export function listAdminAuditLogs(limit = 100): AdminAuditLogEntry[] {
  return auditLogsStore.slice(0, limit);
}

// Keep unused import referenced if needed
void maskSecret;
