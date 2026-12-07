import assert from 'node:assert/strict';
import testCase from 'node:test';
import {
  hasVerifiedAdminAccess,
  resolveVerifiedAdminFromHeaders,
} from '../admin/authorization';

const API_KEY = 'test-firebase-api-key';
const ADMIN_EMAIL = 'owner@example.com';
const isAdminEmail = (email: string) => email.toLowerCase() === ADMIN_EMAIL;

testCase('demo header without bearer token never grants admin access', async () => {
  const result = await resolveVerifiedAdminFromHeaders(
    { 'x-demo-mode': '1' },
    API_KEY,
    async () => ({ email: ADMIN_EMAIL, emailVerified: true }),
    isAdminEmail
  );

  assert.deepEqual(result, { isAdmin: false, email: null, isDemoAdmin: false });
});

testCase('demo header with invalid bearer token never grants admin access', async () => {
  const result = await resolveVerifiedAdminFromHeaders(
    { authorization: 'Bearer this-is-a-long-invalid-token', 'x-demo-mode': '1' },
    API_KEY,
    async () => null,
    isAdminEmail
  );

  assert.deepEqual(result, { isAdmin: false, email: null, isDemoAdmin: false });
});

testCase('verified non-admin identity is denied', async () => {
  const result = await resolveVerifiedAdminFromHeaders(
    { authorization: 'Bearer this-is-a-long-valid-token' },
    API_KEY,
    async () => ({ email: 'member@example.com', emailVerified: true }),
    isAdminEmail
  );

  assert.deepEqual(result, {
    isAdmin: false,
    email: 'member@example.com',
    isDemoAdmin: false,
  });
});

testCase('verified allowlisted admin identity is accepted', async () => {
  const result = await resolveVerifiedAdminFromHeaders(
    { authorization: 'Bearer this-is-a-long-valid-token', 'x-demo-mode': '1' },
    API_KEY,
    async () => ({ email: ADMIN_EMAIL, emailVerified: true }),
    isAdminEmail
  );

  assert.deepEqual(result, {
    isAdmin: true,
    email: ADMIN_EMAIL,
    isDemoAdmin: false,
  });
});

testCase('missing Firebase API key fails closed without token verification', async () => {
  let verificationCalled = false;
  const result = await resolveVerifiedAdminFromHeaders(
    { authorization: 'Bearer this-is-a-long-valid-token' },
    '',
    async () => {
      verificationCalled = true;
      return { email: ADMIN_EMAIL, emailVerified: true };
    },
    isAdminEmail
  );

  assert.equal(verificationCalled, false);
  assert.deepEqual(result, { isAdmin: false, email: null, isDemoAdmin: false });
});


testCase('route guard rejects demo-admin identities even when isAdmin is true', () => {
  assert.equal(hasVerifiedAdminAccess({ isAdmin: true, isDemoAdmin: true }), false);
});

testCase('route guard accepts only non-demo admin identities', () => {
  assert.equal(hasVerifiedAdminAccess({ isAdmin: true, isDemoAdmin: false }), true);
  assert.equal(hasVerifiedAdminAccess({ isAdmin: false, isDemoAdmin: false }), false);
  assert.equal(hasVerifiedAdminAccess({ isAdmin: true, isDemoAdmin: undefined as unknown as boolean }), false);
});
