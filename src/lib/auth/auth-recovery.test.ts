import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  AuthDiagnosticTracker,
  classifyPlatform,
  isEmbeddedWebView,
  isMobilePlatform,
  sanitizeErrorCode,
  type AuthLifecycleStage,
} from './diagnostics';
import { mapFirebaseAuthErrorToThai, normalizePhoneNumberToE164 } from './errors';

class MemoryStorage implements Storage {
  private store = new Map<string, string>();
  get length(): number {
    return this.store.size;
  }
  clear(): void {
    this.store.clear();
  }
  getItem(key: string): string | null {
    return this.store.has(key) ? (this.store.get(key) ?? null) : null;
  }
  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }
}

test('1. sanitizeErrorCode normalizes trailing periods and blocks secrets/PII', () => {
  assert.equal(
    sanitizeErrorCode({ code: 'auth/firebase-app-check-token-is-invalid.' }),
    'auth/firebase-app-check-token-is-invalid'
  );
  assert.equal(
    sanitizeErrorCode(new Error('Firebase: Error (auth/missing-initial-state).')),
    'auth/missing-initial-state'
  );
  assert.equal(
    sanitizeErrorCode({ code: 'appCheck/fetch-status-error' }),
    'appCheck/fetch-status-error'
  );
  // Reject PII, API keys, JWTs, query strings
  assert.equal(sanitizeErrorCode('user@example.com'), 'unknown');
  assert.equal(sanitizeErrorCode('AIzaSyDx6lwcmhnJa36gH9t6TUEw1EE3mHW8Yrk'), 'unknown');
  assert.equal(sanitizeErrorCode('eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.abc.def'), 'unknown');
  assert.equal(sanitizeErrorCode('https://postdiao.web.app/?token=secret'), 'unknown');
});

test('2. mapFirebaseAuthErrorToThai never hides App Check or redirect errors as generic message', () => {
  const genericOldMsg = 'ไม่สามารถเข้าสู่ระบบด้วยบัญชี Google ได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง';

  const appCheckDot = mapFirebaseAuthErrorToThai({
    code: 'auth/firebase-app-check-token-is-invalid.',
  });
  assert.notEqual(appCheckDot, genericOldMsg);
  assert.ok(appCheckDot.includes('App Check'));
  assert.ok(appCheckDot.includes('auth/firebase-app-check-token-is-invalid'));

  const appCheckRecaptcha = mapFirebaseAuthErrorToThai({ code: 'appCheck/recaptcha-error' });
  assert.ok(appCheckRecaptcha.includes('appCheck/recaptcha-error'));

  const missingState = mapFirebaseAuthErrorToThai({ code: 'auth/missing-initial-state' });
  assert.ok(missingState.includes('sessionStorage'));
  assert.ok(missingState.includes('auth/missing-initial-state'));

  const lostStorage = mapFirebaseAuthErrorToThai({ code: 'storage/session-storage-lost' });
  assert.ok(lostStorage.includes('storage/session-storage-lost'));

  const webView = mapFirebaseAuthErrorToThai({ code: 'auth/embedded-webview-unsupported' });
  assert.ok(webView.includes('auth/embedded-webview-unsupported'));

  const unmappedCustom = mapFirebaseAuthErrorToThai({ code: 'auth/custom-future-code' });
  assert.ok(unmappedCustom.includes('auth/custom-future-code'));

  assert.equal(normalizePhoneNumberToE164('081-234-5678'), '+66812345678');
});

test('3. Diagnostic tracker records all 18 lifecycle stages with privacy-safe schema', () => {
  const session = new MemoryStorage();
  const local = new MemoryStorage();
  const tracker = new AuthDiagnosticTracker({
    projectId: 'postdiao',
    authDomain: 'postdiao.web.app',
    appCheckConfigured: true,
    platform: 'android-chrome',
    storage: { session, local },
  });

  const stages: AuthLifecycleStage[] = [
    'AUTH_BUTTON_CLICKED',
    'AUTH_PERSISTENCE_SET',
    'AUTH_REDIRECT_STARTED',
    'GOOGLE_CALLBACK_RETURNED',
    'GET_REDIRECT_RESULT_COMPLETED',
    'GET_REDIRECT_RESULT_EMPTY',
    'GET_REDIRECT_RESULT_FAILED',
    'AUTH_STATE_CHANGED',
    'AUTH_USER_CONFIRMED',
    'AUTH_USER_LOST',
    'FIREBASE_ID_TOKEN_REFRESHED',
    'FIRESTORE_CONNECTION_STARTED',
    'FIRESTORE_WORKSPACE_GET',
    'FIRESTORE_WORKSPACE_QUERY',
    'WORKSPACE_BOOTSTRAP_STARTED',
    'WORKSPACE_BOOTSTRAP_FAILED',
    'WORKSPACE_BOOTSTRAP_COMPLETED',
    'APPLICATION_READY',
  ];

  for (const stage of stages) {
    tracker.record(stage, { authenticated: true, emailVerified: true });
  }

  const report = tracker.buildReport();
  assert.equal(report.projectId, 'postdiao');
  assert.equal(report.authDomain, 'postdiao.web.app');
  assert.equal(report.platform, 'android-chrome');
  assert.equal(report.events.length, stages.length);
  for (const ev of report.events) {
    assert.ok(ev.timestamp);
    assert.equal(ev.projectId, 'postdiao');
    assert.equal(ev.platform, 'android-chrome');
    assert.equal(typeof ev.authenticated, 'boolean');
    assert.equal(ev.emailVerified, true);
    assert.deepEqual(Object.keys(ev).sort(), [
      'authenticated',
      'emailVerified',
      'errorCode',
      'platform',
      'projectId',
      'stage',
      'timestamp',
    ]);
  }
});

test('4. Redirect failure is NOT overwritten by subsequent neutral AUTH_STATE_CHANGED(null)', () => {
  const session = new MemoryStorage();
  const local = new MemoryStorage();
  const tracker = new AuthDiagnosticTracker({
    projectId: 'postdiao',
    authDomain: 'postdiao.web.app',
    appCheckConfigured: true,
    platform: 'android-chrome',
    storage: { session, local },
  });

  tracker.record('GET_REDIRECT_RESULT_FAILED', {
    authenticated: false,
    emailVerified: null,
    errorCode: 'auth/firebase-app-check-token-is-invalid.',
  });
  tracker.record('AUTH_STATE_CHANGED', {
    authenticated: false,
    emailVerified: null,
  });

  const failure = tracker.getLastFailure();
  assert.ok(failure);
  assert.equal(failure.stage, 'GET_REDIRECT_RESULT_FAILED');
  assert.equal(failure.errorCode, 'auth/firebase-app-check-token-is-invalid');

  // Re-hydrating after page reload preserves failure
  const reloadedTracker = new AuthDiagnosticTracker({
    projectId: 'postdiao',
    authDomain: 'postdiao.web.app',
    appCheckConfigured: true,
    platform: 'android-chrome',
    storage: { session, local },
  });
  assert.equal(
    reloadedTracker.getLastFailure()?.errorCode,
    'auth/firebase-app-check-token-is-invalid'
  );

  // Confirming an authenticated user clears failure
  reloadedTracker.record('AUTH_USER_CONFIRMED', {
    authenticated: true,
    emailVerified: true,
  });
  assert.equal(reloadedTracker.getLastFailure(), null);
});

test('5. Redirect pending detection survives sessionStorage eviction via localStorage marker', () => {
  const session = new MemoryStorage();
  const local = new MemoryStorage();
  const tracker = new AuthDiagnosticTracker({
    projectId: 'postdiao',
    authDomain: 'postdiao.web.app',
    appCheckConfigured: true,
    platform: 'android-chrome',
    storage: { session, local },
  });

  const t0 = 1_700_000_000_000;
  tracker.markRedirectPending(t0);
  assert.deepEqual(tracker.inspectRedirectPending(t0 + 1000), {
    pending: true,
    sessionStorageLost: false,
  });

  // Simulate Android Chrome clearing sessionStorage across OAuth redirect
  session.clear();
  assert.deepEqual(tracker.inspectRedirectPending(t0 + 5000), {
    pending: true,
    sessionStorageLost: true,
  });

  // Expired marker (> 5 min) should not trigger false positive
  assert.deepEqual(tracker.inspectRedirectPending(t0 + 6 * 60 * 1000), {
    pending: false,
    sessionStorageLost: false,
  });

  tracker.clearRedirectPending();
  assert.deepEqual(tracker.inspectRedirectPending(t0 + 5000), {
    pending: false,
    sessionStorageLost: false,
  });
});

test('6. Platform classifier distinguishes Android Chrome, in-app WebViews, iOS Safari, and Desktop', () => {
  const androidChrome = classifyPlatform(
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
  );
  assert.equal(androidChrome, 'android-chrome');
  assert.equal(isMobilePlatform(androidChrome), true);
  assert.equal(isEmbeddedWebView(androidChrome), false);

  const lineAndroid = classifyPlatform(
    'Mozilla/5.0 (Linux; Android 14; SM-S918B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Mobile Safari/537.36 Line/14.2.0'
  );
  assert.equal(lineAndroid, 'android-webview');
  assert.equal(isEmbeddedWebView(lineAndroid), true);

  const iosSafari = classifyPlatform(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
  );
  assert.equal(iosSafari, 'ios-safari');
  assert.equal(isMobilePlatform(iosSafari), true);

  const desktopChrome = classifyPlatform(
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  );
  assert.equal(desktopChrome, 'desktop-chrome');
  assert.equal(isMobilePlatform(desktopChrome), false);
});

test('7. Firebase config and Hosting headers enforce same-origin authDomain and no-cache HTML on SPA routes', () => {
  const root = process.cwd();
  const appletConfig = JSON.parse(
    fs.readFileSync(path.join(root, 'firebase-applet-config.json'), 'utf8')
  ) as Record<string, unknown>;
  assert.equal(appletConfig.projectId, 'postdiao');
  assert.equal(appletConfig.authDomain, 'postdiao.web.app');
  assert.equal(appletConfig.appId, '1:87949494202:web:b6d6320fb8553e0f20bf83');
  assert.equal(appletConfig.recaptchaEnterprise, true);
  assert.equal(typeof appletConfig.recaptchaSiteKey, 'string');
  assert.ok((appletConfig.recaptchaSiteKey as string).length > 10);

  const firebaseJson = JSON.parse(
    fs.readFileSync(path.join(root, 'firebase.json'), 'utf8')
  ) as {
    hosting?: {
      headers?: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    };
  };
  const headers = firebaseJson.hosting?.headers ?? [];
  const wildcard = headers.find((h) => h.source === '**');
  const assets = headers.find((h) => h.source === '/assets/**');
  assert.ok(wildcard, 'firebase.json must define wildcard no-cache header for all SPA routes');
  assert.ok(
    wildcard.headers.some((h) => h.key === 'Cache-Control' && h.value.includes('no-store')),
    'SPA routes (including / and /login) must disable HTML caching'
  );
  assert.ok(
    assets?.headers.some((h) => h.key === 'Cache-Control' && h.value.includes('immutable')),
    'Hashed Vite /assets/** must keep immutable caching'
  );
});


test('8. Redirect timeout is independent from Firebase promise settlement and ignores late results', () => {
  const source = fs.readFileSync(
    path.join(process.cwd(), 'src/context/WorkspaceContext.tsx'),
    'utf8'
  );
  assert.match(source, /let redirectTimedOut = false/);
  assert.match(source, /if \(cancelled \|\| redirectTimedOut\) return;/);
  assert.match(source, /redirectTimedOut = true;[\s\S]*?redirectSettled = true;[\s\S]*?finalizeIfReady\(\);/);
  assert.doesNotMatch(source, /Promise\.race\(\[\s*getRedirectResult\(auth\)/);
  assert.match(source, /\.finally\(\(\) => \{[\s\S]*?clearTimeout\(redirectTimer\)/);
});

test('9. Firebase Auth initialization only falls back for an already-initialized instance', () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'src/lib/firebase.ts'), 'utf8');
  assert.match(source, /errorCode === 'auth\/already-initialized'/);
  assert.match(source, /if \(errorCode === 'auth\/already-initialized'\) \{\s*return getAuth\(app\);\s*\}\s*throw err;/);
});
