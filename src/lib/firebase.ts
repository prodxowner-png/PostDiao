import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getToken as getAppCheckToken,
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
  ReCaptchaV3Provider,
  type AppCheck,
} from 'firebase/app-check';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  type Auth,
} from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { AuthDiagnosticTracker, sanitizeErrorCode } from './auth/diagnostics';

export { mapFirebaseAuthErrorToThai, normalizePhoneNumberToE164 } from './auth/errors';

const FIRST_PARTY_AUTH_DOMAINS = new Set(['postdiao.web.app', 'postdiao.firebaseapp.com']);

function resolveAuthDomain(): string {
  if (typeof window !== 'undefined' && FIRST_PARTY_AUTH_DOMAINS.has(window.location.hostname)) {
    return window.location.hostname;
  }
  return firebaseConfig.authDomain;
}

export const resolvedAuthDomain = resolveAuthDomain();

const resolvedFirebaseConfig = {
  ...firebaseConfig,
  authDomain: resolvedAuthDomain,
};

// Single Firebase App instance across HMR/module reloads
export const app = getApps().length > 0 ? getApp() : initializeApp(resolvedFirebaseConfig);

// Automatically initialize Firebase App Check if a reCAPTCHA site key is configured
const recaptchaSiteKey = (
  import.meta.env.VITE_FIREBASE_RECAPTCHA_SITE_KEY ||
  firebaseConfig.recaptchaSiteKey ||
  ''
).trim();

const useEnterpriseAppCheck =
  import.meta.env.VITE_FIREBASE_RECAPTCHA_ENTERPRISE !== undefined
    ? import.meta.env.VITE_FIREBASE_RECAPTCHA_ENTERPRISE === 'true'
    : Boolean(firebaseConfig.recaptchaEnterprise);

let appCheckInstance: AppCheck | null = null;

if (typeof window !== 'undefined' && recaptchaSiteKey) {
  if (import.meta.env.DEV) {
    (
      self as typeof self & { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean }
    ).FIREBASE_APPCHECK_DEBUG_TOKEN =
      import.meta.env.VITE_APPCHECK_DEBUG_TOKEN || true;
  }
  try {
    appCheckInstance = initializeAppCheck(app, {
      provider: useEnterpriseAppCheck
        ? new ReCaptchaEnterpriseProvider(recaptchaSiteKey)
        : new ReCaptchaV3Provider(recaptchaSiteKey),
      isTokenAutoRefreshEnabled: true,
    });
  } catch (err) {
    console.warn('[PostDiao AppCheck] Initialization skipped:', sanitizeErrorCode(err));
  }
}

export const isAppCheckConfigured = Boolean(appCheckInstance);

/**
 * Verifies whether App Check can mint a token without ever returning or logging the token.
 */
export async function preflightAppCheckToken(
  timeoutMs = 6000
): Promise<{ ok: boolean; errorCode: string | null }> {
  if (!appCheckInstance) {
    return { ok: false, errorCode: 'appCheck/not-initialized' };
  }
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const tokenResult = await Promise.race([
      getAppCheckToken(appCheckInstance, false),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const timeoutErr = new Error('App Check token request timed out') as Error & {
            code?: string;
          };
          timeoutErr.code = 'appCheck/timeout';
          reject(timeoutErr);
        }, timeoutMs);
      }),
    ]);
    return {
      ok: Boolean(tokenResult?.token),
      errorCode: tokenResult?.token ? null : 'appCheck/empty-token',
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: sanitizeErrorCode(err) ?? 'appCheck/token-error',
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export const authDiagnostics = new AuthDiagnosticTracker({
  projectId: firebaseConfig.projectId,
  authDomain: resolvedAuthDomain,
  appCheckConfigured: isAppCheckConfigured,
});

const AUTH_INSTANCE_REGISTRY_KEY = Symbol.for('postdiao.firebase.auth.registry');

interface AuthInstanceRegistry {
  initCount: number;
  instanceIds: string[];
}

function registerAuthInstance(instanceId: string): number {
  const host = globalThis as Record<PropertyKey, unknown>;
  const existing = host[AUTH_INSTANCE_REGISTRY_KEY] as AuthInstanceRegistry | undefined;
  if (existing) {
    existing.initCount += 1;
    existing.instanceIds.push(instanceId);
    return existing.initCount;
  }
  host[AUTH_INSTANCE_REGISTRY_KEY] = {
    initCount: 1,
    instanceIds: [instanceId],
  } satisfies AuthInstanceRegistry;
  return 1;
}

export function getAuthInstanceRegistryCount(): number {
  const host = globalThis as Record<PropertyKey, unknown>;
  const existing = host[AUTH_INSTANCE_REGISTRY_KEY] as AuthInstanceRegistry | undefined;
  return existing?.initCount ?? 0;
}

let resolvedPersistenceMode: 'indexeddb-local-session-chain' | 'getAuth-fallback' =
  'indexeddb-local-session-chain';
const currentAuthInstanceId = authDiagnostics.getAuthInstanceConsistency().authInstanceId;

function initSingleAuth(): Auth {
  const initCount = registerAuthInstance(currentAuthInstanceId);
  try {
    const instance = initializeAuth(app, {
      persistence: [
        indexedDBLocalPersistence,
        browserLocalPersistence,
        browserSessionPersistence,
      ],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
    resolvedPersistenceMode = 'indexeddb-local-session-chain';
    authDiagnostics.setAuthRuntimeInfo({
      authInstanceId: currentAuthInstanceId,
      initCount,
      persistenceMode: resolvedPersistenceMode,
    });
    authDiagnostics.record('AUTH_PERSISTENCE_SET', {
      operation: 'initAuth',
      persistenceMode: resolvedPersistenceMode,
      authenticated: false,
      emailVerified: null,
    });
    return instance;
  } catch {
    resolvedPersistenceMode = 'getAuth-fallback';
    authDiagnostics.setAuthRuntimeInfo({
      authInstanceId: currentAuthInstanceId,
      initCount,
      persistenceMode: resolvedPersistenceMode,
    });
    authDiagnostics.record('AUTH_PERSISTENCE_SET', {
      operation: 'initAuth',
      persistenceMode: resolvedPersistenceMode,
      authenticated: false,
      emailVerified: null,
    });
    return getAuth(app);
  }
}

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = initSingleAuth();
export const authPersistenceMode = resolvedPersistenceMode;
export const authInstanceId = currentAuthInstanceId;
auth.languageCode = 'th';

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  errorCode: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    authenticated: boolean;
    emailVerified: boolean | null;
    isAnonymous: boolean | null;
    providerIds: string[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const safeCode = sanitizeErrorCode(error) ?? 'firestore/unknown';
  const errInfo: FirestoreErrorInfo = {
    errorCode: safeCode,
    authInfo: {
      authenticated: Boolean(auth.currentUser),
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      providerIds:
        auth.currentUser?.providerData?.map((provider) => provider.providerId) || [],
    },
    operationType,
    path,
  };
  console.error('[PostDiao Firestore Error]', errInfo);
  const safeError = new Error(`Firestore ${operationType} failed (${safeCode})`) as Error & {
    code?: string;
  };
  safeError.code = safeCode;
  throw safeError;
}
