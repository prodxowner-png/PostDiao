import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { deleteApp, initializeApp } from 'firebase/app';
import {
  connectAuthEmulator,
  FactorId,
  getMultiFactorResolver,
  initializeAuth,
  inMemoryPersistence,
  onAuthStateChanged,
  signInWithCredential,
  GoogleAuthProvider,
  TotpMultiFactorGenerator,
} from 'firebase/auth';

function makeFakeJwt(expSecondsFromNow = 3600) {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(
    JSON.stringify({
      iss: 'https://securetoken.google.com/postdiao-test',
      aud: 'postdiao-test',
      sub: 'synthetic-uid-1',
      user_id: 'synthetic-uid-1',
      iat: now,
      exp: now + expSecondsFromNow,
    })
  ).toString('base64url');
  return `${header}.${payload}.synthetic-sig`;
}

function createLoopbackAuthServer(handlers) {
  let activeHandlers = handlers;
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const rawBody = Buffer.concat(chunks).toString('utf8');
    let body = {};
    try {
      body = rawBody ? JSON.parse(rawBody) : {};
    } catch {
      body = {};
    }
    const url = req.url || '/';
    for (const [pattern, fn] of Object.entries(activeHandlers)) {
      if (url.includes(pattern)) {
        const result = await fn({ url, method: req.method, headers: req.headers, body });
        res.writeHead(result.status ?? 200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(result.json ?? {}));
        return;
      }
    }
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { code: 404, message: `UNHANDLED:${url}` } }));
  });

  return {
    async start() {
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      const { port } = server.address();
      return `http://127.0.0.1:${port}`;
    },
    setHandlers(next) {
      activeHandlers = next;
    },
    async stop() {
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

function createTestAuth(name, baseUrl) {
  const app = initializeApp(
    { apiKey: 'synthetic-api-key', authDomain: 'postdiao.web.app', projectId: 'postdiao-test' },
    `${name}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  );
  const auth = initializeAuth(app, { persistence: inMemoryPersistence });
  connectAuthEmulator(auth, baseUrl, { disableWarnings: true });
  return { app, auth };
}

test('SDK Contract: Google OAuth (including Google 2SV only) without Firebase MFA never throws MFA error', async () => {
  const server = createLoopbackAuthServer({
    'accounts:signInWithIdp': () => ({
      status: 200,
      json: {
        localId: 'synthetic-uid-1',
        idToken: makeFakeJwt(3600),
        refreshToken: 'synthetic-refresh-token',
        expiresIn: '3600',
        emailVerified: true,
        providerId: 'google.com',
      },
    }),
    'accounts:lookup': () => ({
      status: 200,
      json: {
        users: [
          {
            localId: 'synthetic-uid-1',
            emailVerified: true,
            providerUserInfo: [{ providerId: 'google.com', rawId: 'g-1' }],
          },
        ],
      },
    }),
  });
  const baseUrl = await server.start();
  const { app, auth } = createTestAuth('sdk-no-mfa', baseUrl);
  try {
    const cred = await signInWithCredential(
      auth,
      GoogleAuthProvider.credential('synthetic-google-id-token')
    );
    assert.equal(cred.user.uid, 'synthetic-uid-1');
    assert.equal(auth.currentUser?.uid, 'synthetic-uid-1');
  } finally {
    await deleteApp(app);
    await server.stop();
  }
});

test('SDK Contract: Firebase Phone MFA yields factorId="phone" via getMultiFactorResolver', async () => {
  const server = createLoopbackAuthServer({
    'accounts:signInWithIdp': () => ({
      status: 200,
      json: {
        mfaPendingCredential: 'synthetic-mfa-pending-cred',
        mfaInfo: [
          {
            mfaEnrollmentId: 'enroll-phone-1',
            displayName: 'Phone MFA',
            phoneInfo: '+66******78',
            enrolledAt: '2026-01-01T00:00:00Z',
          },
        ],
      },
    }),
  });
  const baseUrl = await server.start();
  const { app, auth } = createTestAuth('sdk-phone-mfa', baseUrl);
  try {
    await assert.rejects(
      () => signInWithCredential(auth, GoogleAuthProvider.credential('synthetic-google-id-token')),
      (err) => {
        assert.equal(err.code, 'auth/multi-factor-auth-required');
        const resolver = getMultiFactorResolver(auth, err);
        assert.equal(resolver.hints.length, 1);
        assert.equal(resolver.hints[0].factorId, FactorId.PHONE);
        assert.equal(resolver.hints[0].factorId, 'phone');
        return true;
      }
    );
  } finally {
    await deleteApp(app);
    await server.stop();
  }
});

test('SDK Contract: Firebase TOTP MFA resolves cleanly via TotpMultiFactorGenerator.assertionForSignIn', async () => {
  let finalizedPayload = null;
  const server = createLoopbackAuthServer({
    'accounts:signInWithIdp': () => ({
      status: 200,
      json: {
        mfaPendingCredential: 'synthetic-mfa-pending-totp',
        mfaInfo: [
          {
            mfaEnrollmentId: 'enroll-totp-1',
            displayName: 'PostDiao TOTP',
            totpInfo: {},
            enrolledAt: '2026-01-01T00:00:00Z',
          },
        ],
      },
    }),
    'mfaSignIn:finalize': ({ body }) => {
      finalizedPayload = body;
      return {
        status: 200,
        json: {
          idToken: makeFakeJwt(3600),
          refreshToken: 'synthetic-refresh-totp',
        },
      };
    },
    'accounts:lookup': () => ({
      status: 200,
      json: {
        users: [
          {
            localId: 'synthetic-uid-1',
            emailVerified: true,
            providerUserInfo: [{ providerId: 'google.com', rawId: 'g-1' }],
          },
        ],
      },
    }),
  });
  const baseUrl = await server.start();
  const { app, auth } = createTestAuth('sdk-totp-mfa', baseUrl);
  try {
    let capturedErr = null;
    try {
      await signInWithCredential(auth, GoogleAuthProvider.credential('synthetic-google-id-token'));
    } catch (err) {
      capturedErr = err;
    }
    assert.ok(capturedErr);
    assert.equal(capturedErr.code, 'auth/multi-factor-auth-required');
    const resolver = getMultiFactorResolver(auth, capturedErr);
    assert.equal(resolver.hints[0].factorId, TotpMultiFactorGenerator.FACTOR_ID);
    const assertion = TotpMultiFactorGenerator.assertionForSignIn(resolver.hints[0].uid, '123456');
    const resolved = await resolver.resolveSignIn(assertion);
    assert.equal(resolved.user.uid, 'synthetic-uid-1');
    assert.equal(finalizedPayload?.mfaEnrollmentId, 'enroll-totp-1');
    assert.equal(finalizedPayload?.totpVerificationInfo?.verificationCode, '123456');
  } finally {
    await deleteApp(app);
    await server.stop();
  }
});

test('SDK Contract: Unsupported server factor (emailInfo) causes getMultiFactorResolver to throw auth/internal-error', async () => {
  const server = createLoopbackAuthServer({
    'accounts:signInWithIdp': () => ({
      status: 200,
      json: {
        mfaPendingCredential: 'synthetic-mfa-pending-email',
        mfaInfo: [
          {
            mfaEnrollmentId: 'enroll-email-1',
            emailInfo: { emailAddress: 'redacted@example.com' },
          },
        ],
      },
    }),
  });
  const baseUrl = await server.start();
  const { app, auth } = createTestAuth('sdk-unsupported-mfa', baseUrl);
  try {
    await assert.rejects(
      () => signInWithCredential(auth, GoogleAuthProvider.credential('synthetic-google-id-token')),
      (err) => {
        assert.equal(err.code, 'auth/multi-factor-auth-required');
        assert.throws(
          () => getMultiFactorResolver(auth, err),
          (resolverErr) => resolverErr.code === 'auth/internal-error'
        );
        return true;
      }
    );
  } finally {
    await deleteApp(app);
    await server.stop();
  }
});

test('SDK Contract: TOKEN_EXPIRED on /v1/token triggers auto signOut, whereas App Check invalid does NOT sign user out', async () => {
  const server = createLoopbackAuthServer({
    'accounts:signInWithIdp': () => ({
      status: 200,
      json: {
        localId: 'synthetic-uid-1',
        idToken: makeFakeJwt(3600),
        refreshToken: 'synthetic-refresh-token',
        expiresIn: '3600',
        emailVerified: true,
      },
    }),
    'accounts:lookup': () => ({
      status: 200,
      json: {
        users: [
          {
            localId: 'synthetic-uid-1',
            emailVerified: true,
            providerUserInfo: [{ providerId: 'google.com', rawId: 'g-1' }],
          },
        ],
      },
    }),
    '/v1/token': () => ({
      status: 400,
      json: { error: { code: 400, message: 'FIREBASE_APP_CHECK_TOKEN_IS_INVALID.' } },
    }),
  });
  const baseUrl = await server.start();
  const { app, auth } = createTestAuth('sdk-token-refresh', baseUrl);
  try {
    const states = [];
    const unsub = onAuthStateChanged(auth, (u) => states.push(Boolean(u)));
    const cred = await signInWithCredential(
      auth,
      GoogleAuthProvider.credential('synthetic-google-id-token')
    );

    // 1. App Check invalid must NOT sign the user out
    await assert.rejects(
      () => cred.user.getIdToken(true),
      (err) => err.code === 'auth/firebase-app-check-token-is-invalid.'
    );
    assert.equal(auth.currentUser?.uid, 'synthetic-uid-1');

    // 2. TOKEN_EXPIRED MUST trigger SDK automatic signOut (true -> false)
    server.setHandlers({
      '/v1/token': () => ({
        status: 400,
        json: { error: { code: 400, message: 'TOKEN_EXPIRED' } },
      }),
    });
    await assert.rejects(
      () => cred.user.getIdToken(true),
      (err) => err.code === 'auth/user-token-expired'
    );
    assert.equal(auth.currentUser, null);
    assert.ok(states.includes(true));
    assert.equal(states[states.length - 1], false);
    unsub();
  } finally {
    await deleteApp(app);
    await server.stop();
  }
});
