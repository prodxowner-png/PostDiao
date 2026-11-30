export type AuthLifecycleStage =
  | 'AUTH_BUTTON_CLICKED'
  | 'AUTH_PERSISTENCE_SET'
  | 'AUTH_REDIRECT_STARTED'
  | 'AUTH_REDIRECT_FAILED'
  | 'AUTH_POPUP_STARTED'
  | 'AUTH_POPUP_FAILED'
  | 'GOOGLE_CALLBACK_RETURNED'
  | 'GET_REDIRECT_RESULT_COMPLETED'
  | 'GET_REDIRECT_RESULT_EMPTY'
  | 'GET_REDIRECT_RESULT_FAILED'
  | 'MFA_CHALLENGE_RECEIVED'
  | 'MFA_RESOLVER_CREATED'
  | 'MFA_RESOLVER_FAILED'
  | 'MFA_UNSUPPORTED_FACTOR'
  | 'MFA_VERIFY_SUCCEEDED'
  | 'MFA_VERIFY_FAILED'
  | 'APP_CHECK_PREFLIGHT'
  | 'AUTH_STATE_CHANGED'
  | 'AUTH_USER_CONFIRMED'
  | 'AUTH_USER_LOST'
  | 'FIREBASE_ID_TOKEN_REFRESHED'
  | 'FIRESTORE_CONNECTION_STARTED'
  | 'FIRESTORE_WORKSPACE_GET'
  | 'FIRESTORE_WORKSPACE_QUERY'
  | 'WORKSPACE_BOOTSTRAP_STARTED'
  | 'WORKSPACE_BOOTSTRAP_FAILED'
  | 'WORKSPACE_BOOTSTRAP_COMPLETED'
  | 'APPLICATION_READY';

export type AuthOperationName =
  | 'initAuth'
  | 'signInWithPopup'
  | 'signInWithRedirect'
  | 'getRedirectResult'
  | 'signInWithEmailAndPassword'
  | 'getMultiFactorResolver'
  | 'verifyPhoneMfa'
  | 'resolveMfaSignIn'
  | 'onAuthStateChanged'
  | 'onIdTokenChanged'
  | 'signOut'
  | 'preflightAppCheck';

export type AuthPersistenceMode =
  | 'indexeddb-local-session-chain'
  | 'getAuth-fallback'
  | 'unknown';

export type SafeMfaFactorId = 'totp' | 'phone' | 'unknown';

export interface MfaDiagnosticSnapshot {
  resolverAvailable: boolean;
  hintCount: number;
  factorIds: SafeMfaFactorId[];
}

export interface AuthCurrentUserSnapshot {
  hasCurrentUser: boolean;
  emailVerified: boolean | null;
  isAnonymous: boolean | null;
  providerIds: string[];
}

export interface RedirectPendingSnapshot {
  pending: boolean;
  sessionStorageLost: boolean;
}

export interface AppCheckPreflightSnapshot {
  ok: boolean;
  errorCode: string | null;
}

export interface AuthInstanceConsistencySnapshot {
  authInstanceId: string;
  initCount: number;
  duplicateDetected: boolean;
}

export type PlatformClassification =
  | 'android-chrome'
  | 'android-webview'
  | 'android-other'
  | 'ios-safari'
  | 'ios-chrome'
  | 'ios-webview'
  | 'ios-other'
  | 'desktop-chrome'
  | 'desktop-safari'
  | 'desktop-firefox'
  | 'desktop-other'
  | 'server';

export interface AuthDiagnosticEvent {
  timestamp: string;
  stage: AuthLifecycleStage;
  errorCode: string | null;
  platform: PlatformClassification;
  projectId: string;
  authenticated: boolean;
  emailVerified: boolean | null;
  operation?: AuthOperationName;
  persistenceMode?: AuthPersistenceMode;
  authInstanceId?: string;
  currentUserState?: AuthCurrentUserSnapshot;
  mfa?: MfaDiagnosticSnapshot;
  redirectPending?: RedirectPendingSnapshot;
  appCheckPreflight?: AppCheckPreflightSnapshot;
}

export interface AuthFailureSnapshot {
  stage: AuthLifecycleStage;
  errorCode: string;
  timestamp: string;
  operation?: AuthOperationName;
}

export interface PrivacySafeDiagnosticReport {
  schemaVersion: '1.1';
  projectId: string;
  authDomain: string;
  platform: PlatformClassification;
  appCheckConfigured: boolean;
  authInstanceId: string;
  authInstanceConsistency: AuthInstanceConsistencySnapshot;
  persistenceMode: AuthPersistenceMode;
  redirectPending: RedirectPendingSnapshot;
  lastFailure: AuthFailureSnapshot | null;
  events: AuthDiagnosticEvent[];
}

const TRACE_SESSION_KEY = 'postdiao.auth.diag.trace.v1';
const TRACE_LOCAL_KEY = 'postdiao.auth.diag.last_trace.v1';
const FAILURE_STORAGE_KEY = 'postdiao.auth.diag.last_failure.v1';
const REDIRECT_SESSION_KEY = 'postdiao.auth.redirect.pending';
const REDIRECT_LOCAL_TS_KEY = 'postdiao.auth.redirect.pending_ts';
const REDIRECT_PENDING_TTL_MS = 5 * 60 * 1000;
const MAX_EVENTS = 40;

const SAFE_ERROR_CODE_PATTERN = /^[a-zA-Z0-9_./:-]{1,80}$/;

const SAFE_PROVIDER_IDS = new Set([
  'google.com',
  'password',
  'phone',
  'apple.com',
  'facebook.com',
  'twitter.com',
  'github.com',
  'microsoft.com',
  'firebase',
]);

const FAILURE_STAGES = new Set<AuthLifecycleStage>([
  'AUTH_POPUP_FAILED',
  'AUTH_REDIRECT_FAILED',
  'GET_REDIRECT_RESULT_FAILED',
  'GET_REDIRECT_RESULT_EMPTY',
  'MFA_RESOLVER_FAILED',
  'MFA_UNSUPPORTED_FACTOR',
  'MFA_VERIFY_FAILED',
  'AUTH_USER_LOST',
  'WORKSPACE_BOOTSTRAP_FAILED',
]);

export function classifyPlatform(userAgent?: string): PlatformClassification {
  const ua =
    typeof userAgent === 'string'
      ? userAgent
      : typeof navigator !== 'undefined'
        ? navigator.userAgent
        : '';

  if (!ua) return 'server';

  const isInAppWebView =
    /\b(FBAN|FBAV|Instagram|Line\/|MicroMessenger|wv)\b/i.test(ua) ||
    (/Android/i.test(ua) && /Version\/\d+\.\d+/i.test(ua) && !/Chrome\/\d+/i.test(ua));

  if (/Android/i.test(ua)) {
    if (isInAppWebView) return 'android-webview';
    if (/Chrome\/\d+/i.test(ua) && !/EdgA|OPR|SamsungBrowser/i.test(ua)) {
      return 'android-chrome';
    }
    return 'android-other';
  }

  if (/iPhone|iPad|iPod/i.test(ua)) {
    if (isInAppWebView) return 'ios-webview';
    if (/CriOS\/\d+/i.test(ua)) return 'ios-chrome';
    if (/Safari\/\d+/i.test(ua) && !/FxiOS|EdgiOS/i.test(ua)) return 'ios-safari';
    return 'ios-other';
  }

  if (/Chrome\/\d+/i.test(ua) && !/Edg\/|OPR\//i.test(ua)) return 'desktop-chrome';
  if (/Firefox\/\d+/i.test(ua)) return 'desktop-firefox';
  if (/Safari\/\d+/i.test(ua) && !/Chrome\//i.test(ua)) return 'desktop-safari';
  return 'desktop-other';
}

export function isMobilePlatform(platform: PlatformClassification): boolean {
  return platform.startsWith('android-') || platform.startsWith('ios-');
}

export function isEmbeddedWebView(platform: PlatformClassification): boolean {
  return platform === 'android-webview' || platform === 'ios-webview';
}

/**
 * Extract a strictly privacy-safe error code (e.g. `auth/firebase-app-check-token-is-invalid`,
 * `appCheck/recaptcha-error`, `permission-denied`). Never returns tokens, emails, UIDs, or API keys.
 */
export function sanitizeErrorCode(err: unknown): string | null {
  if (err === null || err === undefined) return null;

  let candidate = '';
  if (typeof err === 'string') {
    candidate = err.trim();
  } else if (typeof err === 'object' && 'code' in err) {
    candidate = String((err as { code?: unknown }).code ?? '').trim();
  }

  if (!candidate && err instanceof Error) {
    const firebaseCodeMatch = err.message.match(
      /\(((?:auth|appCheck|firestore|storage)\/[a-zA-Z0-9_.-]+)\)/
    );
    if (firebaseCodeMatch?.[1]) {
      candidate = firebaseCodeMatch[1];
    } else if (/app.?check/i.test(err.message)) {
      candidate = 'appCheck/token-error';
    } else if (/permission-denied|missing or insufficient permissions/i.test(err.message)) {
      candidate = 'firestore/permission-denied';
    } else if (/network|failed to fetch|offline/i.test(err.message)) {
      candidate = 'auth/network-request-failed';
    }
  }

  if (!candidate) return 'unknown';

  // Normalize trailing periods (e.g. Firebase Auth SDK maps "Firebase App Check token is invalid."
  // to "auth/firebase-app-check-token-is-invalid.")
  const normalized = candidate.replace(/\.+$/, '');

  // Reject anything that looks like an email, JWT, API key, URL, or overly long/unsafe string
  if (
    normalized.includes('@') ||
    normalized.includes('AIza') ||
    normalized.includes('eyJ') ||
    normalized.includes('://') ||
    normalized.includes('?') ||
    normalized.includes('=') ||
    !SAFE_ERROR_CODE_PATTERN.test(normalized)
  ) {
    return 'unknown';
  }

  return normalized;
}

/**
 * Allowlist-only sanitizer for Firebase provider IDs. Never emits email, phone, or UID.
 */
export function sanitizeProviderIds(
  providerData?: ReadonlyArray<{ providerId?: unknown }> | null
): string[] {
  if (!Array.isArray(providerData)) return [];
  const seen = new Set<string>();
  for (const item of providerData) {
    const raw = typeof item?.providerId === 'string' ? item.providerId.trim().toLowerCase() : '';
    if (!raw) continue;
    seen.add(SAFE_PROVIDER_IDS.has(raw) ? raw : 'unknown');
  }
  return Array.from(seen);
}

/**
 * Allowlist-only sanitizer for Firebase MultiFactorInfo hints.
 * Never returns phoneNumber, uid, displayName, enrollmentTime, or MFA secrets.
 */
export function sanitizeMfaFactorIds(
  hints?: ReadonlyArray<{ factorId?: unknown }> | null
): SafeMfaFactorId[] {
  if (!Array.isArray(hints)) return [];
  return hints.map((hint) => {
    const raw = typeof hint?.factorId === 'string' ? hint.factorId.trim().toLowerCase() : '';
    if (raw === 'totp') return 'totp';
    if (raw === 'phone') return 'phone';
    return 'unknown';
  });
}

/**
 * Builds a strictly privacy-safe snapshot of Firebase Auth currentUser state.
 */
export function buildSafeCurrentUserSnapshot(
  user?: {
    emailVerified?: boolean;
    isAnonymous?: boolean;
    providerData?: ReadonlyArray<{ providerId?: unknown }>;
  } | null
): AuthCurrentUserSnapshot {
  if (!user) {
    return {
      hasCurrentUser: false,
      emailVerified: null,
      isAnonymous: null,
      providerIds: [],
    };
  }
  return {
    hasCurrentUser: true,
    emailVerified: typeof user.emailVerified === 'boolean' ? user.emailVerified : null,
    isAnonymous: typeof user.isAnonymous === 'boolean' ? user.isAnonymous : null,
    providerIds: sanitizeProviderIds(user.providerData),
  };
}

function generateNonSecretInstanceId(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `auth_${rand}`;
}

function safeReadStorage(storage: Storage | null, key: string): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeWriteStorage(storage: Storage | null, key: string, value: string): void {
  if (!storage) return;
  try {
    storage.setItem(key, value);
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

function safeRemoveStorage(storage: Storage | null, key: string): void {
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // Ignore storage access errors
  }
}

function getSessionStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function getLocalStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export interface DiagnosticStorageAdapter {
  session: Storage | null;
  local: Storage | null;
}

export class AuthDiagnosticTracker {
  private events: AuthDiagnosticEvent[] = [];
  private lastFailure: AuthFailureSnapshot | null = null;
  private listeners = new Set<() => void>();
  private readonly projectId: string;
  private readonly authDomain: string;
  private readonly appCheckConfigured: boolean;
  private readonly platformOverride?: PlatformClassification;
  private readonly storageOverride?: DiagnosticStorageAdapter;
  private authInstanceId: string;
  private authInitCount: number;
  private persistenceMode: AuthPersistenceMode;

  constructor(options: {
    projectId: string;
    authDomain: string;
    appCheckConfigured: boolean;
    authInstanceId?: string;
    authInitCount?: number;
    persistenceMode?: AuthPersistenceMode;
    platform?: PlatformClassification;
    storage?: DiagnosticStorageAdapter;
  }) {
    this.projectId = options.projectId;
    this.authDomain = options.authDomain;
    this.appCheckConfigured = options.appCheckConfigured;
    this.authInstanceId = options.authInstanceId ?? generateNonSecretInstanceId();
    this.authInitCount = options.authInitCount ?? 1;
    this.persistenceMode = options.persistenceMode ?? 'unknown';
    this.platformOverride = options.platform;
    this.storageOverride = options.storage;
    this.hydrate();
  }

  setAuthRuntimeInfo(info: {
    authInstanceId?: string;
    initCount?: number;
    persistenceMode?: AuthPersistenceMode;
  }): void {
    if (info.authInstanceId) this.authInstanceId = info.authInstanceId;
    if (typeof info.initCount === 'number' && info.initCount > 0) {
      this.authInitCount = info.initCount;
    }
    if (info.persistenceMode) this.persistenceMode = info.persistenceMode;
  }

  getAuthInstanceConsistency(): AuthInstanceConsistencySnapshot {
    return {
      authInstanceId: this.authInstanceId,
      initCount: this.authInitCount,
      duplicateDetected: this.authInitCount > 1,
    };
  }

  private getSession(): Storage | null {
    return this.storageOverride ? this.storageOverride.session : getSessionStorage();
  }

  private getLocal(): Storage | null {
    return this.storageOverride ? this.storageOverride.local : getLocalStorage();
  }

  private getPlatform(): PlatformClassification {
    return this.platformOverride ?? classifyPlatform();
  }

  private hydrate(): void {
    const rawTrace =
      safeReadStorage(this.getSession(), TRACE_SESSION_KEY) ??
      safeReadStorage(this.getLocal(), TRACE_LOCAL_KEY);
    if (rawTrace) {
      try {
        const parsed = JSON.parse(rawTrace) as unknown;
        if (Array.isArray(parsed)) {
          this.events = parsed
            .filter(
              (item): item is AuthDiagnosticEvent =>
                typeof item === 'object' &&
                item !== null &&
                typeof (item as AuthDiagnosticEvent).timestamp === 'string' &&
                typeof (item as AuthDiagnosticEvent).stage === 'string'
            )
            .slice(-MAX_EVENTS);
        }
      } catch {
        this.events = [];
      }
    }

    const rawFailure =
      safeReadStorage(this.getSession(), FAILURE_STORAGE_KEY) ??
      safeReadStorage(this.getLocal(), FAILURE_STORAGE_KEY);
    if (rawFailure) {
      try {
        const parsed = JSON.parse(rawFailure) as Partial<AuthFailureSnapshot>;
        if (parsed.stage && parsed.errorCode && parsed.timestamp) {
          this.lastFailure = {
            stage: parsed.stage,
            errorCode: sanitizeErrorCode(parsed.errorCode) ?? 'unknown',
            timestamp: parsed.timestamp,
            ...(parsed.operation ? { operation: parsed.operation } : {}),
          };
        }
      } catch {
        this.lastFailure = null;
      }
    }
  }

  private persist(): void {
    const serialized = JSON.stringify(this.events.slice(-MAX_EVENTS));
    safeWriteStorage(this.getSession(), TRACE_SESSION_KEY, serialized);
    safeWriteStorage(this.getLocal(), TRACE_LOCAL_KEY, serialized);
    if (this.lastFailure) {
      const failureJson = JSON.stringify(this.lastFailure);
      safeWriteStorage(this.getSession(), FAILURE_STORAGE_KEY, failureJson);
      safeWriteStorage(this.getLocal(), FAILURE_STORAGE_KEY, failureJson);
    } else {
      safeRemoveStorage(this.getSession(), FAILURE_STORAGE_KEY);
      safeRemoveStorage(this.getLocal(), FAILURE_STORAGE_KEY);
    }
  }

  private notify(): void {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // Ignore subscriber error
      }
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  record(
    stage: AuthLifecycleStage,
    details?: {
      error?: unknown;
      errorCode?: string | null;
      authenticated?: boolean;
      emailVerified?: boolean | null;
      operation?: AuthOperationName;
      persistenceMode?: AuthPersistenceMode;
      currentUserState?: AuthCurrentUserSnapshot;
      mfa?: MfaDiagnosticSnapshot;
      redirectPending?: RedirectPendingSnapshot;
      appCheckPreflight?: AppCheckPreflightSnapshot;
    }
  ): AuthDiagnosticEvent {
    const safeCode =
      details?.errorCode !== undefined
        ? sanitizeErrorCode(details.errorCode)
        : details?.error !== undefined
          ? sanitizeErrorCode(details.error)
          : null;

    const event: AuthDiagnosticEvent = {
      timestamp: new Date().toISOString(),
      stage,
      errorCode: safeCode,
      platform: this.getPlatform(),
      projectId: this.projectId,
      authenticated: Boolean(details?.authenticated),
      emailVerified: details?.emailVerified ?? null,
    };

    if (details?.operation) {
      event.operation = details.operation;
    }
    if (details?.persistenceMode) {
      event.persistenceMode = details.persistenceMode;
    }
    if (this.authInstanceId) {
      event.authInstanceId = this.authInstanceId;
    }
    if (details?.currentUserState) {
      event.currentUserState = {
        hasCurrentUser: Boolean(details.currentUserState.hasCurrentUser),
        emailVerified: details.currentUserState.emailVerified ?? null,
        isAnonymous: details.currentUserState.isAnonymous ?? null,
        providerIds: details.currentUserState.providerIds.map((p) =>
          SAFE_PROVIDER_IDS.has(p) ? p : 'unknown'
        ),
      };
    }
    if (details?.mfa) {
      event.mfa = {
        resolverAvailable: Boolean(details.mfa.resolverAvailable),
        hintCount: Math.max(0, Math.floor(details.mfa.hintCount)),
        factorIds: details.mfa.factorIds.map((f) =>
          f === 'totp' || f === 'phone' ? f : 'unknown'
        ),
      };
    }
    if (details?.redirectPending) {
      event.redirectPending = {
        pending: Boolean(details.redirectPending.pending),
        sessionStorageLost: Boolean(details.redirectPending.sessionStorageLost),
      };
    }
    if (details?.appCheckPreflight) {
      event.appCheckPreflight = {
        ok: Boolean(details.appCheckPreflight.ok),
        errorCode: sanitizeErrorCode(details.appCheckPreflight.errorCode),
      };
    }

    this.events = [...this.events.slice(-(MAX_EVENTS - 1)), event];

    // Preserve causal failure state; never let neutral states overwrite an error.
    // Normal MFA challenge prompt stages (MFA_CHALLENGE_RECEIVED / MFA_RESOLVER_CREATED)
    // are expected multi-step sign-in transitions and must not be flagged as failures.
    if (
      stage === 'AUTH_USER_CONFIRMED' ||
      stage === 'WORKSPACE_BOOTSTRAP_COMPLETED' ||
      stage === 'APPLICATION_READY' ||
      stage === 'MFA_VERIFY_SUCCEEDED'
    ) {
      this.lastFailure = null;
    } else if (
      stage !== 'MFA_CHALLENGE_RECEIVED' &&
      stage !== 'MFA_RESOLVER_CREATED' &&
      (safeCode || FAILURE_STAGES.has(stage))
    ) {
      this.lastFailure = {
        stage,
        errorCode: safeCode ?? stage.toLowerCase(),
        timestamp: event.timestamp,
        ...(event.operation ? { operation: event.operation } : {}),
      };
    }

    this.persist();
    this.notify();

    if (typeof console !== 'undefined') {
      const logPayload = {
        stage: event.stage,
        operation: event.operation ?? null,
        errorCode: event.errorCode,
        platform: event.platform,
        projectId: event.projectId,
        authenticated: event.authenticated,
        emailVerified: event.emailVerified,
        ...(event.persistenceMode ? { persistenceMode: event.persistenceMode } : {}),
        ...(event.mfa ? { mfa: event.mfa } : {}),
        ...(event.redirectPending ? { redirectPending: event.redirectPending } : {}),
        ...(event.appCheckPreflight ? { appCheckPreflight: event.appCheckPreflight } : {}),
      };
      if (
        (event.errorCode &&
          stage !== 'MFA_CHALLENGE_RECEIVED' &&
          stage !== 'MFA_RESOLVER_CREATED') ||
        FAILURE_STAGES.has(stage)
      ) {
        console.warn('[PostDiao Auth]', logPayload);
      } else {
        console.info('[PostDiao Auth]', logPayload);
      }
    }

    return event;
  }

  clearFailure(): void {
    this.lastFailure = null;
    this.persist();
    this.notify();
  }

  markRedirectPending(nowMs = Date.now()): void {
    safeWriteStorage(this.getSession(), REDIRECT_SESSION_KEY, '1');
    safeWriteStorage(this.getLocal(), REDIRECT_LOCAL_TS_KEY, String(nowMs));
  }

  /**
   * Checks whether a Google redirect was initiated prior to this page load.
   * Distinguishes between normal sessionStorage presence and sessionStorage loss
   * (detected via a short-lived localStorage timestamp marker).
   */
  inspectRedirectPending(nowMs = Date.now()): RedirectPendingSnapshot {
    const inSession = safeReadStorage(this.getSession(), REDIRECT_SESSION_KEY) === '1';
    const localTsRaw = safeReadStorage(this.getLocal(), REDIRECT_LOCAL_TS_KEY);
    const localTs = localTsRaw ? Number(localTsRaw) : 0;
    const inLocalRecent =
      Number.isFinite(localTs) && localTs > 0 && nowMs - localTs <= REDIRECT_PENDING_TTL_MS;

    if (inSession) {
      return { pending: true, sessionStorageLost: false };
    }
    if (inLocalRecent) {
      return { pending: true, sessionStorageLost: true };
    }
    return { pending: false, sessionStorageLost: false };
  }

  clearRedirectPending(): void {
    safeRemoveStorage(this.getSession(), REDIRECT_SESSION_KEY);
    safeRemoveStorage(this.getLocal(), REDIRECT_LOCAL_TS_KEY);
  }

  getEvents(): AuthDiagnosticEvent[] {
    return [...this.events];
  }

  getLastFailure(): AuthFailureSnapshot | null {
    return this.lastFailure ? { ...this.lastFailure } : null;
  }

  buildReport(): PrivacySafeDiagnosticReport {
    return {
      schemaVersion: '1.1',
      projectId: this.projectId,
      authDomain: this.authDomain,
      platform: this.getPlatform(),
      appCheckConfigured: this.appCheckConfigured,
      authInstanceId: this.authInstanceId,
      authInstanceConsistency: this.getAuthInstanceConsistency(),
      persistenceMode: this.persistenceMode,
      redirectPending: this.inspectRedirectPending(),
      lastFailure: this.getLastFailure(),
      events: this.getEvents(),
    };
  }
}
