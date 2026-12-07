import assert from 'node:assert/strict';
import testCase from 'node:test';
import { resolveVerifiedWorkspaceOwner } from './workspace-authorization';

const base = {
  authorizationHeader: 'Bearer a-valid-looking-firebase-id-token',
  workspaceId: 'ws_customer_123',
  firebaseApiKey: 'test-api-key',
  projectId: 'postdiao-test',
  databaseId: '(default)',
};

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

testCase('missing bearer token cannot use demo header for a protected workspace route', async () => {
  const result = await resolveVerifiedWorkspaceOwner({
    ...base,
    authorizationHeader: undefined,
    demoHeader: '1',
    allowDemo: false,
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, 'auth_required');
});

testCase('invalid Firebase ID token is rejected before Firestore access', async () => {
  let calls = 0;
  const result = await resolveVerifiedWorkspaceOwner({
    ...base,
    fetchImpl: async () => {
      calls += 1;
      return jsonResponse({ error: 'invalid token' }, 400);
    },
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.status, 401);
  assert.equal(calls, 1);
});

testCase('verified user cannot access a workspace owned by another UID', async () => {
  const result = await resolveVerifiedWorkspaceOwner({
    ...base,
    fetchImpl: async (input) => {
      const url = String(input);
      if (url.includes('identitytoolkit.googleapis.com')) {
        return jsonResponse({ users: [{ localId: 'user_a', email: 'a@example.com' }] });
      }
      return jsonResponse({ fields: { ownerId: { stringValue: 'user_b' } } });
    },
  });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.status, 403);
    assert.equal(result.code, 'workspace_access_denied');
  }
});

testCase('Firestore permission failure denies workspace access', async () => {
  const result = await resolveVerifiedWorkspaceOwner({
    ...base,
    fetchImpl: async (input) =>
      String(input).includes('identitytoolkit.googleapis.com')
        ? jsonResponse({ users: [{ localId: 'user_a' }] })
        : jsonResponse({ error: 'permission denied' }, 403),
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, 'workspace_access_denied');
});

testCase('verified workspace owner is accepted and identity comes from Firebase/Firestore', async () => {
  const result = await resolveVerifiedWorkspaceOwner({
    ...base,
    fetchImpl: async (input) =>
      String(input).includes('identitytoolkit.googleapis.com')
        ? jsonResponse({ users: [{ localId: 'user_a', email: 'owner@example.com' }] })
        : jsonResponse({
            fields: {
              ownerId: { stringValue: 'user_a' },
              name: { stringValue: 'Verified Workspace' },
            },
          }),
  });
  assert.deepEqual(result, {
    ok: true,
    uid: 'user_a',
    demo: false,
    email: 'owner@example.com',
    workspaceName: 'Verified Workspace',
  });
});

testCase('demo access is available only when explicitly enabled for the fixed demo workspaces', async () => {
  const allowed = await resolveVerifiedWorkspaceOwner({
    ...base,
    authorizationHeader: undefined,
    demoHeader: '1',
    workspaceId: 'ws_demo_postdiao',
    allowDemo: true,
  });
  assert.deepEqual(allowed, { ok: true, uid: 'demo', demo: true });

  const denied = await resolveVerifiedWorkspaceOwner({
    ...base,
    authorizationHeader: undefined,
    demoHeader: '1',
    workspaceId: 'ws_customer_123',
    allowDemo: true,
  });
  assert.equal(denied.ok, false);
});
