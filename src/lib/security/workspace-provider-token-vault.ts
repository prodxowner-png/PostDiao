import { decryptToken, encryptToken } from '../crypto';

export type ProviderTokenProvider = 'facebook' | 'instagram' | 'line' | 'meta';
export type ProviderTokenKind = 'page_access' | 'channel_access' | 'user_access';

export interface WorkspaceProviderTokenInput {
  workspaceId: string;
  provider: ProviderTokenProvider;
  accountId: string;
  tokenKind: ProviderTokenKind;
  token: string;
  actorUid: string;
  expiresAt?: string | null;
}

interface WorkspaceProviderTokenRow {
  workspace_id: string;
  provider: ProviderTokenProvider;
  account_id: string;
  token_kind: ProviderTokenKind;
  encrypted_token: string;
  token_expires_at: string | null;
}

interface WorkspaceProviderTokenVaultOptions {
  supabaseUrl?: string;
  secretKey?: string;
  fetcher?: typeof fetch;
}

const TABLE = 'workspace_provider_tokens';
const SELECT_COLUMNS =
  'workspace_id,provider,account_id,token_kind,encrypted_token,token_expires_at';

function assertNonEmpty(value: string, name: string, maxLength = 255): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > maxLength) {
    throw new Error(`invalid_provider_token_${name}`);
  }
  return normalized;
}

export function buildWorkspaceProviderTokenAad(input: {
  workspaceId: string;
  provider: ProviderTokenProvider;
  accountId: string;
  tokenKind: ProviderTokenKind;
}): string {
  return JSON.stringify({
    purpose: 'postdiao-workspace-provider-token',
    version: 1,
    workspaceId: input.workspaceId,
    provider: input.provider,
    accountId: input.accountId,
    tokenKind: input.tokenKind,
  });
}

function tokenMapKey(row: WorkspaceProviderTokenRow): string | null {
  if (
    (row.provider === 'facebook' || row.provider === 'instagram') &&
    row.token_kind === 'page_access'
  ) {
    return `${row.provider}:${row.account_id}`;
  }
  if (row.provider === 'line' && row.token_kind === 'channel_access') {
    return `line:${row.account_id}`;
  }
  if (row.provider === 'meta' && row.token_kind === 'user_access') {
    return `ad:${row.account_id}`;
  }
  return null;
}

function isExpired(expiresAt: string | null): boolean {
  if (!expiresAt) return false;
  const timestamp = Date.parse(expiresAt);
  return !Number.isFinite(timestamp) || timestamp <= Date.now();
}

/**
 * Server-only encrypted provider-token persistence over Supabase Data REST API.
 * Never instantiate this class in browser code. The secret/service-role key bypasses RLS.
 */
export class WorkspaceProviderTokenVault {
  private readonly supabaseUrl: string;
  private readonly secretKey: string;
  private readonly fetcher: typeof fetch;

  constructor(options: WorkspaceProviderTokenVaultOptions = {}) {
    this.supabaseUrl = (
      options.supabaseUrl ??
      process.env.SUPABASE_URL ??
      process.env.NEXT_PUBLIC_SUPABASE_URL ??
      ''
    ).trim().replace(/\/$/, '');
    this.secretKey = (
      options.secretKey ??
      process.env.SUPABASE_SECRET_KEY ??
      process.env.SUPABASE_SERVICE_ROLE_KEY ??
      ''
    ).trim();
    this.fetcher = options.fetcher ?? fetch;
  }

  private assertConfigured(): void {
    if (!this.supabaseUrl || !/^https:\/\//i.test(this.supabaseUrl) || !this.secretKey) {
      throw new Error('supabase_provider_token_store_not_configured');
    }
  }

  private async request(path: string, init: RequestInit = {}): Promise<Response> {
    this.assertConfigured();
    const response = await this.fetcher(`${this.supabaseUrl}/rest/v1/${path}`, {
      ...init,
      headers: {
        apikey: this.secretKey,
        Authorization: `Bearer ${this.secretKey}`,
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...init.headers,
      },
    });
    if (!response.ok) {
      // Do not include the response body: Postgres errors may contain row values.
      throw new Error(`supabase_provider_token_store_failed:${response.status}`);
    }
    return response;
  }

  async upsertToken(input: WorkspaceProviderTokenInput): Promise<void> {
    const workspaceId = assertNonEmpty(input.workspaceId, 'workspace_id', 128);
    const accountId = assertNonEmpty(input.accountId, 'account_id');
    const actorUid = assertNonEmpty(input.actorUid, 'actor_uid', 128);
    const token = input.token.trim();
    if (token.length < 16 || token.length > 8192) {
      throw new Error('invalid_provider_token_value');
    }
    if (input.expiresAt && !Number.isFinite(Date.parse(input.expiresAt))) {
      throw new Error('invalid_provider_token_expiry');
    }

    const aad = buildWorkspaceProviderTokenAad({
      workspaceId,
      provider: input.provider,
      accountId,
      tokenKind: input.tokenKind,
    });
    const encryptedToken = encryptToken(token, undefined, aad);
    const query = new URLSearchParams({
      on_conflict: 'workspace_id,provider,account_id,token_kind',
    });

    await this.request(`${TABLE}?${query.toString()}`, {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({
        workspace_id: workspaceId,
        provider: input.provider,
        account_id: accountId,
        token_kind: input.tokenKind,
        encrypted_token: encryptedToken,
        token_expires_at: input.expiresAt ?? null,
        created_by_uid: actorUid,
        updated_by_uid: actorUid,
        updated_at: new Date().toISOString(),
      }),
    });
  }

  async getToken(input: {
    workspaceId: string;
    provider: ProviderTokenProvider;
    accountId: string;
    tokenKind: ProviderTokenKind;
  }): Promise<string | null> {
    const workspaceId = assertNonEmpty(input.workspaceId, 'workspace_id', 128);
    const accountId = assertNonEmpty(input.accountId, 'account_id');
    const query = new URLSearchParams({
      select: SELECT_COLUMNS,
      workspace_id: `eq.${workspaceId}`,
      provider: `eq.${input.provider}`,
      account_id: `eq.${accountId}`,
      token_kind: `eq.${input.tokenKind}`,
      limit: '1',
    });
    const response = await this.request(`${TABLE}?${query.toString()}`);
    const rows = (await response.json()) as WorkspaceProviderTokenRow[];
    const row = rows[0];
    if (!row || isExpired(row.token_expires_at)) return null;

    const aad = buildWorkspaceProviderTokenAad({
      workspaceId,
      provider: row.provider,
      accountId: row.account_id,
      tokenKind: row.token_kind,
    });
    return decryptToken(row.encrypted_token, undefined, aad);
  }

  async getWorkspaceTokenMap(workspaceIdInput: string): Promise<Map<string, string>> {
    const workspaceId = assertNonEmpty(workspaceIdInput, 'workspace_id', 128);
    const query = new URLSearchParams({
      select: SELECT_COLUMNS,
      workspace_id: `eq.${workspaceId}`,
    });
    const response = await this.request(`${TABLE}?${query.toString()}`);
    const rows = (await response.json()) as WorkspaceProviderTokenRow[];
    const tokenMap = new Map<string, string>();

    for (const row of rows) {
      if (row.workspace_id !== workspaceId || isExpired(row.token_expires_at)) continue;
      const key = tokenMapKey(row);
      if (key) tokenMap.set(key, row.encrypted_token);
    }
    return tokenMap;
  }

  async deleteToken(input: {
    workspaceId: string;
    provider: ProviderTokenProvider;
    accountId: string;
    tokenKind: ProviderTokenKind;
  }): Promise<void> {
    const workspaceId = assertNonEmpty(input.workspaceId, 'workspace_id', 128);
    const accountId = assertNonEmpty(input.accountId, 'account_id');
    const query = new URLSearchParams({
      workspace_id: `eq.${workspaceId}`,
      provider: `eq.${input.provider}`,
      account_id: `eq.${accountId}`,
      token_kind: `eq.${input.tokenKind}`,
    });
    await this.request(`${TABLE}?${query.toString()}`, {
      method: 'DELETE',
      headers: { Prefer: 'return=minimal' },
    });
  }
}
