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

function initSingleAuth(): Auth {
  try {
    const instance = initializeAuth(app, {
      persistence: [
        indexedDBLocalPersistence,
        browserLocalPersistence,
        browserSessionPersistence,
      ],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
    authDiagnostics.record('AUTH_PERSISTENCE_SET', {
      authenticated: false,
      emailVerified: null,
    });
    return instance;
  } catch (err) {
    const errorCode =
      typeof err === 'object' && err !== null && 'code' in err
        ? (err as { code?: unknown }).code
        : null;
    if (errorCode === 'auth/already-initialized') {
      return getAuth(app);
    }
    throw err;
  }
}

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = initSingleAuth();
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
