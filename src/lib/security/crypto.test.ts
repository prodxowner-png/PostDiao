import assert from 'node:assert/strict';
import testCase from 'node:test';
import { decryptToken, encryptToken } from '../crypto';

const TEST_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

testCase('AES-256-GCM token encryption round-trips with an explicit 32-byte key', () => {
  const encrypted = encryptToken('provider-access-token', TEST_KEY);
  assert.notEqual(encrypted, 'provider-access-token');
  assert.equal(decryptToken(encrypted, TEST_KEY), 'provider-access-token');
});

testCase('token encryption fails closed when TOKEN_ENCRYPTION_KEY is missing', () => {
  const original = process.env.TOKEN_ENCRYPTION_KEY;
  delete process.env.TOKEN_ENCRYPTION_KEY;
  try {
    assert.throws(() => encryptToken('provider-access-token'), /TOKEN_ENCRYPTION_KEY is required/);
    assert.throws(
      () => decryptToken('0123456789abcdef01234567:0123456789abcdef0123456789abcdef:00'),
      /TOKEN_ENCRYPTION_KEY is required/
    );
  } finally {
    if (original === undefined) delete process.env.TOKEN_ENCRYPTION_KEY;
    else process.env.TOKEN_ENCRYPTION_KEY = original;
  }
});

testCase('invalid configured encryption key is rejected', () => {
  const original = process.env.TOKEN_ENCRYPTION_KEY;
  process.env.TOKEN_ENCRYPTION_KEY = 'not-a-valid-key';
  try {
    assert.throws(() => encryptToken('provider-access-token'), /64-character hex string/);
  } finally {
    if (original === undefined) delete process.env.TOKEN_ENCRYPTION_KEY;
    else process.env.TOKEN_ENCRYPTION_KEY = original;
  }
});

testCase('tampered encrypted token is rejected by AES-GCM authentication', () => {
  const encrypted = encryptToken('provider-access-token', TEST_KEY);
  const [iv, tag, ciphertext] = encrypted.split(':');
  const replacement = ciphertext![0] === '0' ? '1' : '0';
  const tampered = `${iv}:${tag}:${replacement}${ciphertext!.slice(1)}`;
  assert.throws(() => decryptToken(tampered, TEST_KEY));
});

testCase('AES-256-GCM binds ciphertext to the supplied Workspace context', () => {
  const aad = JSON.stringify({
    workspaceId: 'workspace-a',
    provider: 'facebook',
    accountId: 'page-1',
    tokenKind: 'page_access',
  });
  const encrypted = encryptToken('workspace-bound-provider-token', TEST_KEY, aad);
  assert.equal(decryptToken(encrypted, TEST_KEY, aad), 'workspace-bound-provider-token');
  assert.throws(() =>
    decryptToken(
      encrypted,
      TEST_KEY,
      JSON.stringify({
        workspaceId: 'workspace-b',
        provider: 'facebook',
        accountId: 'page-1',
        tokenKind: 'page_access',
      })
    )
  );
});
