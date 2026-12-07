import assert from 'node:assert/strict';
import testCase from 'node:test';
import {
  buildWorkspaceProviderTokenAad,
  WorkspaceProviderTokenVault,
} from './workspace-provider-token-vault';

const SECRET_KEY = 'sb_secret_test_only_not_a_real_key';
const BASE_URL = 'https://postdiao-test.supabase.co';
const TEST_TOKEN_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

testCase.beforeEach(() => {
  process.env.TOKEN_ENCRYPTION_KEY = TEST_TOKEN_KEY;
});

testCase('token vault fails closed when Supabase server credentials are missing', async () => {
  const vault = new WorkspaceProviderTokenVault({
    supabaseUrl: BASE_URL,
    secretKey: '',
    fetcher: async () => {
      throw new Error('network must not be called');
    },
  });
  await assert.rejects(
    () =>
      vault.upsertToken({
        workspaceId: 'ws-a',
        provider: 'line',
        accountId: 'line-account-1',
        tokenKind: 'channel_access',
        token: 'line-channel-access-token-123',
        actorUid: 'firebase-user-a',
      }),
    /supabase_provider_token_store_not_configured/
  );
});

testCase('token vault upserts ciphertext with server-only credentials and workspace-bound AAD', async () => {
  let requestUrl = '';
  let requestInit: RequestInit | undefined;
  const vault = new WorkspaceProviderTokenVault({
    supabaseUrl: BASE_URL,
    secretKey: SECRET_KEY,
    fetcher: async (input, init) => {
      requestUrl = String(input);
      requestInit = init;
      return new Response(null, { status: 204 });
    },
  });

  await vault.upsertToken({
    workspaceId: 'ws-a',
    provider: 'line',
    accountId: 'line-account-1',
    tokenKind: 'channel_access',
    token: 'line-channel-access-token-123',
    actorUid: 'firebase-user-a',
  });

  const body = JSON.parse(String(requestInit?.body)) as {
    encrypted_token: string;
    workspace_id: string;
    provider: string;
  };
  assert.match(requestUrl, /workspace_provider_tokens\?on_conflict=/);
  assert.equal(body.workspace_id, 'ws-a');
  assert.equal(body.provider, 'line');
  assert.notEqual(body.encrypted_token, 'line-channel-access-token-123');
  assert.equal(
    requestInit?.headers && (requestInit.headers as Record<string, string>).Authorization,
    `Bearer ${SECRET_KEY}`
  );
  assert.equal(
    requestInit?.headers && (requestInit.headers as Record<string, string>).apikey,
    SECRET_KEY
  );
  assert.match(
    (requestInit?.headers as Record<string, string>).Prefer,
    /resolution=merge-duplicates/
  );

  const aad = buildWorkspaceProviderTokenAad({
    workspaceId: 'ws-a',
    provider: 'line',
    accountId: 'line-account-1',
    tokenKind: 'channel_access',
  });
  const { decryptToken } = await import('../crypto');
  assert.equal(decryptToken(body.encrypted_token, undefined, aad), 'line-channel-access-token-123');
  assert.throws(
    () =>
      decryptToken(
        body.encrypted_token,
        undefined,
        buildWorkspaceProviderTokenAad({
          workspaceId: 'ws-b',
          provider: 'line',
          accountId: 'line-account-1',
          tokenKind: 'channel_access',
        })
      )
  );
});

testCase('token vault returns decrypted credentials only for the exact workspace and token context', async () => {
  const { encryptToken } = await import('../crypto');
  const aad = buildWorkspaceProviderTokenAad({
    workspaceId: 'ws-a',
    provider: 'meta',
    accountId: 'act_123',
    tokenKind: 'user_access',
  });
  const encrypted = encryptToken('meta-user-access-token-123', undefined, aad);
  const vault = new WorkspaceProviderTokenVault({
    supabaseUrl: BASE_URL,
    secretKey: SECRET_KEY,
    fetcher: async () =>
      Response.json([{
        workspace_id: 'ws-a',
        provider: 'meta',
        account_id: 'act_123',
        token_kind: 'user_access',
        encrypted_token: encrypted,
        token_expires_at: null,
      }]),
  });

  assert.equal(
    await vault.getToken({
      workspaceId: 'ws-a',
      provider: 'meta',
      accountId: 'act_123',
      tokenKind: 'user_access',
    }),
    'meta-user-access-token-123'
  );
});

testCase('token vault ignores expired rows and creates only platform-compatible map keys', async () => {
  const { encryptToken } = await import('../crypto');
  const rows = [
    {
      workspace_id: 'ws-a',
      provider: 'facebook' as const,
      account_id: 'page-1',
      token_kind: 'page_access' as const,
      encrypted_token: encryptToken('facebook-page-access-token', undefined, buildWorkspaceProviderTokenAad({
        workspaceId: 'ws-a', provider: 'facebook', accountId: 'page-1', tokenKind: 'page_access',
      })),
      token_expires_at: null,
    },
    {
      workspace_id: 'ws-a',
      provider: 'line' as const,
      account_id: 'line-1',
      token_kind: 'channel_access' as const,
      encrypted_token: encryptToken('line-channel-access-token', undefined, buildWorkspaceProviderTokenAad({
        workspaceId: 'ws-a', provider: 'line', accountId: 'line-1', tokenKind: 'channel_access',
      })),
      token_expires_at: new Date(Date.now() - 60_000).toISOString(),
    },
    {
      workspace_id: 'ws-b',
      provider: 'facebook' as const,
      account_id: 'page-other',
      token_kind: 'page_access' as const,
      encrypted_token: 'must-not-be-loaded',
      token_expires_at: null,
    },
  ];
  const vault = new WorkspaceProviderTokenVault({
    supabaseUrl: BASE_URL,
    secretKey: SECRET_KEY,
    fetcher: async () => Response.json(rows),
  });

  const tokens = await vault.getWorkspaceTokenMap('ws-a');
  assert.deepEqual([...tokens.keys()], ['facebook:page-1']);
});

testCase('token vault treats invalid expiry timestamps as expired', async () => {
  const vault = new WorkspaceProviderTokenVault({
    supabaseUrl: BASE_URL,
    secretKey: SECRET_KEY,
    fetcher: async () =>
      Response.json([{
        workspace_id: 'ws-a',
        provider: 'line',
        account_id: 'line-1',
        token_kind: 'channel_access',
        encrypted_token: 'unused',
        token_expires_at: 'not-a-date',
      }]),
  });
  assert.equal(
    await vault.getToken({
      workspaceId: 'ws-a',
      provider: 'line',
      accountId: 'line-1',
      tokenKind: 'channel_access',
    }),
    null
  );
});
