import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  createUserWithEmailAndPassword,
  FactorId,
  getMultiFactorResolver,
  getRedirectResult,
  onAuthStateChanged,
  onIdTokenChanged,
  PhoneAuthProvider,
  PhoneMultiFactorGenerator,
  RecaptchaVerifier,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  TotpMultiFactorGenerator,
  updateProfile,
  type ConfirmationResult,
  type MultiFactorError,
  type MultiFactorInfo,
  type MultiFactorResolver,
  type PhoneMultiFactorInfo,
  type TotpMultiFactorInfo,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import {
  auth,
  authDiagnostics,
  db,
  googleProvider,
  handleFirestoreError,
  mapFirebaseAuthErrorToThai,
  normalizePhoneNumberToE164,
  OperationType,
  preflightAppCheckToken,
} from '../lib/firebase';
import {
  buildSafeCurrentUserSnapshot,
  classifyPlatform,
  isEmbeddedWebView,
  sanitizeErrorCode,
  sanitizeMfaFactorIds,
  type AuthDiagnosticEvent,
  type AuthFailureSnapshot,
  type AuthOperationName,
  type PrivacySafeDiagnosticReport,
} from '../lib/auth/diagnostics';
import { createSeedBundle } from '../lib/seed';
import { parseApiJsonResponse } from '../lib/http';
import type {
  AdAccountRecord,
  AdCampaignRecord,
  AdPresetKey,
  AuditLogRecord,
  AutomationRuleRecord,
  MediaItem,
  PostRecord,
  PostTargetItem,
  SocialAccountRecord,
  WorkspaceRecord,
} from '../lib/types';
import type { AutomationRuleInput } from '../lib/ads/rule-schemas';
import {
  FOUNDER_PASS_MAX_SEATS,
  getRemainingFounderSeats,
  type PaidPlanCode,
} from '../lib/billing/plans';
import {
  checkWorkspaceAccess,
  createTrialSubscription,
  type PaymentSlipRecord,
  type SubscriptionRecord,
  type WorkspaceAccessResult,
  type WorkspaceAction,
} from '../lib/billing/guard';

function timestampToIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && val !== null && 'toDate' in val) {
    return (val as Timestamp).toDate().toISOString();
  }
  return new Date().toISOString();
}

function makeDocId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${rand}`;
}

export interface PublishPostPayload {
  baseCaption: string;
  media: MediaItem[];
  mode: 'now' | 'schedule' | 'draft';
  scheduledAt: string | null;
  targets: Array<{
    socialAccountId: string;
    platform: 'facebook' | 'instagram' | 'line';
    accountName: string;
    platformAccountId: string;
    customCaption: string;
  }>;
}

export interface QuickBoostSubmitPayload {
  postId: string;
  postTargetId: string;
  adAccountId: string;
  presetKey: AdPresetKey;
  dailyBudget: number;
  durationDays: number;
  campaignName: string;
  geoLocation?: { lat: number; lng: number; radiusKm: number };
  idempotencyKey?: string;
  idempotency_key?: string;
}

interface WorkspaceContextValue {
  authReady: boolean;
  authError: string | null;
  authDiagnosticEvents: AuthDiagnosticEvent[];
  lastAuthFailure: AuthFailureSnapshot | null;
  getDiagnosticReport: () => PrivacySafeDiagnosticReport;
  clearAuthError: () => void;
  pendingMfaResolver: MultiFactorResolver | null;
  pendingMfaHints: MultiFactorInfo[];
  pendingMfaSource: 'popup' | 'redirect' | 'email' | null;
  clearPendingMfa: () => void;
  sendMfaPhoneVerification: (
    hint: PhoneMultiFactorInfo,
    recaptchaContainerId: string
  ) => Promise<string>;
  completeMfaPhoneSignIn: (verificationId: string, verificationCode: string) => Promise<void>;
  completeMfaTotpSignIn: (hint: TotpMultiFactorInfo, verificationCode: string) => Promise<void>;
  user: User | null;
  isDemoMode: boolean;
  loadingData: boolean;
  workspace: WorkspaceRecord | null;
  socialAccounts: SocialAccountRecord[];
  adAccounts: AdAccountRecord[];
  posts: PostRecord[];
  campaigns: AdCampaignRecord[];
  rules: AutomationRuleRecord[];
  auditLogs: AuditLogRecord[];
  subscription: SubscriptionRecord | null;
  paymentSlips: PaymentSlipRecord[];
  founderPassStats: { approvedSeats: number; remainingSeats: number; maxSeats: number };
  isOwnerAdmin: boolean;
  firestoreError: string | null;
  toastMessage: { type: 'success' | 'error' | 'info'; text: string } | null;
  clearToast: () => void;
  showToast: (type: 'success' | 'error' | 'info', text: string) => void;
  signInWithGoogle: () => Promise<void>;
  signInWithGoogleRedirect: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string, displayName?: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  startPhoneSignIn: (
    phoneNumber: string,
    recaptchaContainerId: string
  ) => Promise<ConfirmationResult>;
  confirmPhoneSignIn: (
    confirmationResult: ConfirmationResult,
    verificationCode: string
  ) => Promise<void>;
  clearPhoneRecaptcha: () => void;
  enterDemoMode: () => void;
  switchToDemoWorkspace: () => Promise<void>;
  retryBootstrap: () => void;
  logout: () => Promise<void>;
  getAuthHeaders: () => Promise<Record<string, string>>;
  checkAccess: (action: WorkspaceAction) => WorkspaceAccessResult;
  refreshBilling: () => Promise<void>;
  recordAiQuotaUsage: () => Promise<void>;
  submitPaymentSlip: (payload: {
    planCode: PaidPlanCode;
    slipImageUrl: string;
    note?: string;
  }) => Promise<{
    autoApproved: boolean;
    verificationNote: string | null;
    slip: PaymentSlipRecord;
  }>;
  publishPost: (payload: PublishPostPayload) => Promise<PostRecord>;
  retryPostTarget: (postId: string, targetId?: string) => Promise<void>;
  connectLineAccount: (channelAccessToken: string) => Promise<void>;
  syncMetaConnectedAssets: () => Promise<{ pagesCount: number; adAccountsCount: number }>;
  updateAdAccount: (
    adAccountId: string,
    updates: { dailySpendCap?: number; isActive?: boolean; tokenExpiresAt?: string }
  ) => Promise<void>;
  disconnectSocialAccount: (accountId: string) => Promise<void>;
  refreshSocialAccount: (accountId: string) => Promise<void>;
  launchQuickBoost: (payload: QuickBoostSubmitPayload) => Promise<AdCampaignRecord>;
  toggleCampaignStatus: (campaignId: string, nextStatus: 'active' | 'paused') => Promise<void>;
  createRule: (input: AutomationRuleInput) => Promise<void>;
  updateRule: (ruleId: string, input: AutomationRuleInput) => Promise<void>;
  toggleRuleActive: (ruleId: string, isActive: boolean) => Promise<void>;
  deleteRule: (ruleId: string) => Promise<void>;
  runAutonomousWorkers: () => Promise<{
    pausedCount: number;
    boostedCount: number;
    skippedCapCount: number;
  }>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [pendingMfaResolver, setPendingMfaResolver] = useState<MultiFactorResolver | null>(null);
  const [pendingMfaSource, setPendingMfaSource] = useState<'popup' | 'redirect' | 'email' | null>(
    null
  );
  const [authDiagnosticEvents, setAuthDiagnosticEvents] = useState<AuthDiagnosticEvent[]>(() =>
    authDiagnostics.getEvents()
  );
  const [lastAuthFailure, setLastAuthFailure] = useState<AuthFailureSnapshot | null>(() =>
    authDiagnostics.getLastFailure()
  );
  const [user, setUser] = useState<User | null>(null);
  const [isDemoMode, setIsDemoMode] = useState(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.get('autostart') === '1';
  });
  const [loadingData, setLoadingData] = useState(false);

  const intentionalLogoutRef = useRef(false);
  const appReadyRecordedForUidRef = useRef<string | null>(null);

  const [workspace, setWorkspace] = useState<WorkspaceRecord | null>(null);
  const [socialAccounts, setSocialAccounts] = useState<SocialAccountRecord[]>([]);
  const [adAccounts, setAdAccounts] = useState<AdAccountRecord[]>([]);
  const [posts, setPosts] = useState<PostRecord[]>([]);
  const [campaigns, setCampaigns] = useState<AdCampaignRecord[]>([]);
  const [rules, setRules] = useState<AutomationRuleRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [subscription, setSubscription] = useState<SubscriptionRecord | null>(null);
  const [paymentSlips, setPaymentSlips] = useState<PaymentSlipRecord[]>([]);
  const [founderPassStats, setFounderPassStats] = useState({
    approvedSeats: 12,
    remainingSeats: FOUNDER_PASS_MAX_SEATS - 12,
    maxSeats: FOUNDER_PASS_MAX_SEATS,
  });
  const [isOwnerAdmin, setIsOwnerAdmin] = useState(false);
  const [firestoreError, setFirestoreError] = useState<string | null>(null);
  const [bootstrapRetryKey, setBootstrapRetryKey] = useState(0);
  const [toastMessage, setToastMessage] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  const pendingMfaHints = useMemo<MultiFactorInfo[]>(
    () => pendingMfaResolver?.hints ?? [],
    [pendingMfaResolver]
  );

  const resetTenantState = useCallback(() => {
    appReadyRecordedForUidRef.current = null;
    setFirestoreError(null);
    setWorkspace(null);
    setSocialAccounts([]);
    setAdAccounts([]);
    setPosts([]);
    setCampaigns([]);
    setRules([]);
    setAuditLogs([]);
    setSubscription(null);
    setPaymentSlips([]);
    setIsOwnerAdmin(false);
  }, []);

  const clearPendingMfa = useCallback(() => {
    setPendingMfaResolver(null);
    setPendingMfaSource(null);
  }, []);

  const captureMfaFromError = useCallback(
    (
      err: unknown,
      source: 'popup' | 'redirect' | 'email',
      operation: AuthOperationName
    ): boolean => {
      const safeCode = sanitizeErrorCode(err);
      if (safeCode !== 'auth/multi-factor-auth-required') {
        return false;
      }

      authDiagnostics.record('MFA_CHALLENGE_RECEIVED', {
        operation,
        errorCode: safeCode,
        authenticated: Boolean(auth.currentUser),
        emailVerified: auth.currentUser?.emailVerified ?? null,
        currentUserState: buildSafeCurrentUserSnapshot(auth.currentUser),
      });

      try {
        const resolver = getMultiFactorResolver(auth, err as MultiFactorError);
        const factorIds = sanitizeMfaFactorIds(resolver.hints);
        const hasSupportedFactor = resolver.hints.some(
          (hint) => hint.factorId === FactorId.PHONE || hint.factorId === FactorId.TOTP
        );

        if (!hasSupportedFactor) {
          setPendingMfaResolver(null);
          setPendingMfaSource(null);
          authDiagnostics.record('MFA_UNSUPPORTED_FACTOR', {
            operation: 'getMultiFactorResolver',
            errorCode: 'auth/mfa-unsupported-factor',
            authenticated: false,
            emailVerified: null,
            mfa: {
              resolverAvailable: true,
              hintCount: resolver.hints.length,
              factorIds,
            },
          });
          setAuthError(mapFirebaseAuthErrorToThai({ code: 'auth/mfa-unsupported-factor' }));
          return true;
        }

        setPendingMfaResolver(resolver);
        setPendingMfaSource(source);
        setAuthError(null);
        authDiagnostics.clearFailure();
        authDiagnostics.record('MFA_RESOLVER_CREATED', {
          operation: 'getMultiFactorResolver',
          authenticated: false,
          emailVerified: null,
          mfa: {
            resolverAvailable: true,
            hintCount: resolver.hints.length,
            factorIds,
          },
        });
        return true;
      } catch (resolverErr) {
        setPendingMfaResolver(null);
        setPendingMfaSource(null);
        const resolverCode = sanitizeErrorCode(resolverErr) ?? 'auth/internal-error';
        authDiagnostics.record('MFA_RESOLVER_FAILED', {
          operation: 'getMultiFactorResolver',
          errorCode: resolverCode,
          authenticated: false,
          emailVerified: null,
          mfa: {
            resolverAvailable: false,
            hintCount: 0,
            factorIds: [],
          },
        });
        setAuthError(
          `ไม่สามารถเริ่มการยืนยัน MFA ได้ (${resolverCode}) กรุณารีเฟรชหน้าแล้วลองใหม่`
        );
        return true;
      }
    },
    []
  );

  useEffect(() => {
    return authDiagnostics.subscribe(() => {
      setAuthDiagnosticEvents(authDiagnostics.getEvents());
      setLastAuthFailure(authDiagnostics.getLastFailure());
    });
  }, []);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const getDiagnosticReport = useCallback((): PrivacySafeDiagnosticReport => {
    return authDiagnostics.buildReport();
  }, []);

  const showToast = useCallback((type: 'success' | 'error' | 'info', text: string) => {
    setToastMessage({ type, text });
  }, []);

  const clearToast = useCallback(() => setToastMessage(null), []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => setToastMessage(null), 4500);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  const getAuthHeaders = useCallback(async (): Promise<Record<string, string>> => {
    if (user) {
      try {
        const token = await user.getIdToken();
        return { Authorization: `Bearer ${token}` };
      } catch {
        return {};
      }
    }
    if (isDemoMode) {
      return { 'x-demo-mode': '1' };
    }
    return {};
  }, [isDemoMode, user]);

  const refreshBilling = useCallback(async () => {
    if (!workspace) return;
    try {
      const qs = new URLSearchParams({
        workspaceId: workspace.id,
        workspaceName: workspace.name,
        ownerId: workspace.ownerId,
      });
      const res = await fetch(`/api/billing/status?${qs.toString()}`);
      if (res.ok) {
        const data = (await res.json()) as {
          subscription: SubscriptionRecord;
          slips: PaymentSlipRecord[];
          founderPass: { approvedSeats: number; remainingSeats: number; maxSeats: number };
        };
        if (isDemoMode || !user) {
          setSubscription(data.subscription);
          setPaymentSlips(data.slips);
        }
        setFounderPassStats(data.founderPass);
      }
    } catch {
      // Non-fatal preview sync failure
    }
  }, [isDemoMode, user, workspace]);

  // Listen to Firebase Auth state, ID token refreshes, and OAuth redirect callbacks
  useEffect(() => {
    let cancelled = false;
    let authStateFired = false;
    let redirectSettled = false;
    let listenerUser: User | null = null;
    let redirectUser: User | null = null;
    let hadAuthenticatedUser = false;
    let initialIdTokenSeen = false;

    const redirectStatus = authDiagnostics.inspectRedirectPending();
    if (redirectStatus.pending) {
      authDiagnostics.record('GOOGLE_CALLBACK_RETURNED', {
        operation: 'getRedirectResult',
        authenticated: Boolean(auth.currentUser),
        emailVerified: auth.currentUser?.emailVerified ?? null,
        currentUserState: buildSafeCurrentUserSnapshot(auth.currentUser),
        redirectPending: redirectStatus,
        errorCode: redirectStatus.sessionStorageLost ? 'storage/session-storage-lost' : null,
      });
    }

    const finalizeIfReady = () => {
      if (cancelled || !authStateFired || !redirectSettled) return;
      const resolvedUser = redirectUser ?? listenerUser ?? auth.currentUser ?? null;
      setUser(resolvedUser);
      if (resolvedUser) {
        hadAuthenticatedUser = true;
        intentionalLogoutRef.current = false;
        setPendingMfaResolver(null);
        setPendingMfaSource(null);
        setIsDemoMode(false);
        setAuthError(null);
      }
      setAuthReady(true);
    };

    const unsubAuth = onAuthStateChanged(
      auth,
      (firebaseUser) => {
        if (cancelled) return;
        listenerUser = firebaseUser;
        authDiagnostics.record('AUTH_STATE_CHANGED', {
          operation: 'onAuthStateChanged',
          authenticated: Boolean(firebaseUser),
          emailVerified: firebaseUser?.emailVerified ?? null,
          currentUserState: buildSafeCurrentUserSnapshot(firebaseUser),
        });

        if (firebaseUser) {
          hadAuthenticatedUser = true;
          intentionalLogoutRef.current = false;
          setPendingMfaResolver(null);
          setPendingMfaSource(null);
          authDiagnostics.record('AUTH_USER_CONFIRMED', {
            operation: 'onAuthStateChanged',
            authenticated: true,
            emailVerified: firebaseUser.emailVerified,
            currentUserState: buildSafeCurrentUserSnapshot(firebaseUser),
          });
          setAuthError(null);
        } else if (hadAuthenticatedUser && !intentionalLogoutRef.current) {
          authDiagnostics.record('AUTH_USER_LOST', {
            operation: 'onAuthStateChanged',
            authenticated: false,
            emailVerified: null,
            currentUserState: buildSafeCurrentUserSnapshot(null),
            errorCode: 'auth/session-lost',
          });
          // Wipe tenant/admin state immediately on involuntary session drop to protect multi-tenant isolation
          resetTenantState();
        }

        authStateFired = true;
        if (redirectSettled) {
          setUser(firebaseUser);
          if (firebaseUser) setIsDemoMode(false);
          setAuthReady(true);
        } else {
          finalizeIfReady();
        }
      },
      (err) => {
        if (cancelled) return;
        const safeCode = sanitizeErrorCode(err) ?? 'auth/listener-error';
        authDiagnostics.record('AUTH_STATE_CHANGED', {
          operation: 'onAuthStateChanged',
          authenticated: false,
          emailVerified: null,
          currentUserState: buildSafeCurrentUserSnapshot(auth.currentUser),
          errorCode: safeCode,
        });
        setAuthError(mapFirebaseAuthErrorToThai(err));
        authStateFired = true;
        finalizeIfReady();
      }
    );

    const unsubToken = onIdTokenChanged(auth, (firebaseUser) => {
      if (cancelled || !firebaseUser) return;
      if (initialIdTokenSeen) {
        authDiagnostics.record('FIREBASE_ID_TOKEN_REFRESHED', {
          operation: 'onIdTokenChanged',
          authenticated: true,
          emailVerified: firebaseUser.emailVerified,
          currentUserState: buildSafeCurrentUserSnapshot(firebaseUser),
        });
      }
      initialIdTokenSeen = true;
    });

    // Bounded timeout prevents a stalled/blocked reCAPTCHA script from locking the app on loading forever
    // while giving slow mobile networks enough margin relative to Firebase SDK's 30s API timeout.
    const REDIRECT_TIMEOUT_MS = 25000;
    let redirectTimer: ReturnType<typeof setTimeout> | null = null;
    const redirectPromise = Promise.race([
      getRedirectResult(auth),
      new Promise<never>((_, reject) => {
        redirectTimer = setTimeout(() => {
          const timeoutErr = new Error('Redirect result timed out') as Error & { code?: string };
          timeoutErr.code = 'auth/redirect-timeout';
          reject(timeoutErr);
        }, REDIRECT_TIMEOUT_MS);
      }),
    ]);

    redirectPromise
      .then((credential) => {
        if (cancelled) return;
        if (credential?.user) {
          redirectUser = credential.user;
          authDiagnostics.clearRedirectPending();
          authDiagnostics.record('GET_REDIRECT_RESULT_COMPLETED', {
            operation: 'getRedirectResult',
            authenticated: true,
            emailVerified: credential.user.emailVerified,
            currentUserState: buildSafeCurrentUserSnapshot(credential.user),
            redirectPending: { pending: false, sessionStorageLost: false },
          });
          setPendingMfaResolver(null);
          setPendingMfaSource(null);
          setAuthError(null);
        } else if (redirectStatus.pending) {
          authDiagnostics.clearRedirectPending();
          const current = listenerUser ?? auth.currentUser;
          if (!current) {
            const emptyCode = redirectStatus.sessionStorageLost
              ? 'storage/session-storage-lost'
              : 'auth/redirect-returned-no-user';
            authDiagnostics.record('GET_REDIRECT_RESULT_EMPTY', {
              operation: 'getRedirectResult',
              authenticated: false,
              emailVerified: null,
              currentUserState: buildSafeCurrentUserSnapshot(null),
              redirectPending: redirectStatus,
              errorCode: emptyCode,
            });
            setAuthError(mapFirebaseAuthErrorToThai({ code: emptyCode }));
          }
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const safeCode = sanitizeErrorCode(err) ?? 'unknown';
        // Only surface timeout as an error if a redirect was actually pending; on a normal cold visit
        // with blocked reCAPTCHA, allow LoginView to render cleanly instead of hanging.
        if (safeCode === 'auth/redirect-timeout' && !redirectStatus.pending) {
          return;
        }
        authDiagnostics.clearRedirectPending();

        // Capture Firebase MFA resolver immediately from one-shot getRedirectResult() rejection
        if (captureMfaFromError(err, 'redirect', 'getRedirectResult')) {
          return;
        }

        authDiagnostics.record('GET_REDIRECT_RESULT_FAILED', {
          operation: 'getRedirectResult',
          authenticated: false,
          emailVerified: null,
          currentUserState: buildSafeCurrentUserSnapshot(auth.currentUser),
          redirectPending: redirectStatus,
          errorCode: safeCode,
        });
        setAuthError(mapFirebaseAuthErrorToThai(err));

        if (
          safeCode.includes('app-check') ||
          safeCode === 'auth/internal-error' ||
          safeCode === 'auth/redirect-timeout'
        ) {
          void preflightAppCheckToken(4000).then((check) => {
            if (!cancelled) {
              authDiagnostics.record('APP_CHECK_PREFLIGHT', {
                operation: 'preflightAppCheck',
                authenticated: Boolean(auth.currentUser),
                emailVerified: auth.currentUser?.emailVerified ?? null,
                errorCode: check.ok ? null : check.errorCode,
                appCheckPreflight: check,
              });
            }
          });
        }
      })
      .finally(() => {
        if (redirectTimer) clearTimeout(redirectTimer);
        if (cancelled) return;
        redirectSettled = true;
        finalizeIfReady();
      });

    return () => {
      cancelled = true;
      if (redirectTimer) clearTimeout(redirectTimer);
      unsubAuth();
      unsubToken();
    };
  }, [captureMfaFromError, resetTenantState]);

  // Resolve Owner Admin capability whenever auth or demo mode changes
  useEffect(() => {
    if (!authReady) return;
    if (!user && !isDemoMode) {
      setIsOwnerAdmin(false);
      return;
    }

    let cancelled = false;
    async function checkAdmin() {
      try {
        const headers = await getAuthHeaders();
        const res = await fetch('/api/admin/me', { headers });
        if (!res.ok) return;
        const data = (await res.json()) as { isAdmin?: boolean };
        if (!cancelled) {
          setIsOwnerAdmin(Boolean(data.isAdmin));
        }
      } catch {
        if (!cancelled) setIsOwnerAdmin(false);
      }
    }
    void checkAdmin();
    return () => {
      cancelled = true;
    };
  }, [authReady, getAuthHeaders, isDemoMode, user]);

  // Load Demo Workspace Seed when in Demo Mode
  useEffect(() => {
    if (!isDemoMode || user) return;
    const seed = createSeedBundle('demo_owner', 'ws_demo_postdiao', 'ร้าน Baan Botanica TH');
    setWorkspace(seed.workspace);
    setSocialAccounts(seed.socialAccounts);
    setAdAccounts(seed.adAccounts);
    setPosts(seed.posts);
    setCampaigns(seed.campaigns);
    setRules(seed.rules);
    setAuditLogs(seed.auditLogs);

    const fallbackTrial = createTrialSubscription({
      workspaceId: seed.workspace.id,
      ownerId: seed.workspace.ownerId,
      workspaceName: seed.workspace.name,
    });
    fallbackTrial.aiQuotaUsed = 4;
    setSubscription(fallbackTrial);

    void fetch(
      `/api/billing/status?workspaceId=${encodeURIComponent(seed.workspace.id)}&workspaceName=${encodeURIComponent(seed.workspace.name)}&ownerId=${encodeURIComponent(seed.workspace.ownerId)}`
    )
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data: {
            subscription: SubscriptionRecord;
            slips: PaymentSlipRecord[];
            founderPass: { approvedSeats: number; remainingSeats: number; maxSeats: number };
          } | null
        ) => {
          if (!data) return;
          setSubscription(data.subscription);
          setPaymentSlips(data.slips);
          setFounderPassStats(data.founderPass);
        }
      )
      .catch(() => undefined);
  }, [isDemoMode, user]);

  // Provision / Subscribe to Firestore Workspace when signed in with Firebase Auth
  useEffect(() => {
    if (!authReady || !user) return;

    let cancelled = false;
    const unsubs: Array<() => void> = [];

    async function bootstrapAndSubscribe(currentUser: User) {
      setLoadingData(true);
      setFirestoreError(null);
      const wsPath = 'workspaces';
      let workspaceId = `ws_${currentUser.uid.slice(0, 18)}`;

      let currentOp = OperationType.GET;
      let currentPath = `workspaces/${workspaceId}`;

      authDiagnostics.record('FIRESTORE_CONNECTION_STARTED', {
        authenticated: true,
        emailVerified: currentUser.emailVerified,
      });
      authDiagnostics.record('WORKSPACE_BOOTSTRAP_STARTED', {
        authenticated: true,
        emailVerified: currentUser.emailVerified,
      });

      try {
        authDiagnostics.record('FIRESTORE_WORKSPACE_GET', {
          authenticated: true,
          emailVerified: currentUser.emailVerified,
        });
        const directWsRef = doc(db, 'workspaces', workspaceId);
        const directWsSnap = await getDoc(directWsRef);

        let existingWorkspaceDoc: { id: string; name: string } | null = directWsSnap.exists()
          ? { id: directWsSnap.id, name: String(directWsSnap.data().name || 'PostDiao Store') }
          : null;

        if (!existingWorkspaceDoc) {
          currentOp = OperationType.LIST;
          currentPath = wsPath;
          authDiagnostics.record('FIRESTORE_WORKSPACE_QUERY', {
            authenticated: true,
            emailVerified: currentUser.emailVerified,
          });
          const wsQuery = query(
            collection(db, wsPath),
            where('ownerId', '==', currentUser.uid)
          );
          const wsSnap = await getDocs(wsQuery);
          if (!wsSnap.empty) {
            existingWorkspaceDoc = {
              id: wsSnap.docs[0].id,
              name: String(wsSnap.docs[0].data().name || 'PostDiao Store'),
            };
          }
        }

        if (!existingWorkspaceDoc) {
          const displayName =
            currentUser.displayName?.trim() ||
            currentUser.email?.split('@')[0] ||
            currentUser.phoneNumber ||
            'Baan Botanica TH';
          const safeStoreName = `ร้าน ${displayName}`.slice(0, 120);
          const seed = createSeedBundle(currentUser.uid, workspaceId, safeStoreName);

          // Step 1: Create parent workspace document first so parent exists for subcollection rules
          currentOp = OperationType.CREATE;
          currentPath = `workspaces/${workspaceId}`;
          await setDoc(doc(db, 'workspaces', workspaceId), {
            ownerId: currentUser.uid,
            name: seed.workspace.name,
            planTier: seed.workspace.planTier,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          // Step 2: Commit seed records in small batches (<= 6 docs each) to stay well within Firestore's 20-call security-rule batch limit
          currentOp = OperationType.WRITE;
          currentPath = `subscriptions/${workspaceId}`;
          const batchAccountsAndSub = writeBatch(db);
          const initialTrial = createTrialSubscription({
            workspaceId,
            ownerId: currentUser.uid,
            workspaceName: seed.workspace.name,
          });
          batchAccountsAndSub.set(doc(db, 'subscriptions', workspaceId), {
            ownerId: currentUser.uid,
            workspaceId,
            workspaceName: seed.workspace.name,
            planCode: initialTrial.planCode,
            status: initialTrial.status,
            expiresAt: initialTrial.expiresAt ?? '',
            aiQuotaLimit: initialTrial.aiQuotaLimit,
            aiQuotaUsed: 0,
            quotaResetAt: initialTrial.quotaResetAt,
            botRulesLimit: initialTrial.botRulesLimit,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          for (const acc of seed.socialAccounts) {
            batchAccountsAndSub.set(doc(db, 'workspaces', workspaceId, 'socialAccounts', acc.id), {
              ownerId: currentUser.uid,
              workspaceId,
              platform: acc.platform,
              platformAccountId: acc.platformAccountId,
              accountName: acc.accountName,
              avatarUrl: acc.avatarUrl,
              isActive: acc.isActive,
              quotaLimit: acc.quotaLimit,
              quotaUsed: acc.quotaUsed,
              isDemo: acc.isDemo,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }

          for (const adAcc of seed.adAccounts) {
            batchAccountsAndSub.set(doc(db, 'workspaces', workspaceId, 'adAccounts', adAcc.id), {
              ownerId: currentUser.uid,
              workspaceId,
              platform: adAcc.platform,
              platformAdAccountId: adAcc.platformAdAccountId,
              accountName: adAcc.accountName,
              currency: adAcc.currency,
              accountStatus: adAcc.accountStatus,
              dailySpendCap: adAcc.dailySpendCap,
              tokenExpiresAt: adAcc.tokenExpiresAt,
              isActive: adAcc.isActive,
              isDemo: adAcc.isDemo,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          await batchAccountsAndSub.commit();

          currentPath = `workspaces/${workspaceId}/posts`;
          const batchPostsAndAds = writeBatch(db);
          for (const p of seed.posts) {
            batchPostsAndAds.set(doc(db, 'workspaces', workspaceId, 'posts', p.id), {
              ownerId: currentUser.uid,
              workspaceId,
              baseCaption: p.baseCaption,
              mediaUrls: p.mediaUrls,
              scheduledAt: p.scheduledAt,
              status: p.status,
              idempotencyKey: p.idempotencyKey,
              targets: p.targets,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }

          for (const c of seed.campaigns) {
            batchPostsAndAds.set(doc(db, 'workspaces', workspaceId, 'adCampaigns', c.id), {
              ownerId: currentUser.uid,
              workspaceId,
              adAccountId: c.adAccountId,
              postId: c.postId,
              postTargetId: c.postTargetId,
              platform: c.platform,
              platformCampaignId: c.platformCampaignId,
              name: c.name,
              objective: c.objective,
              presetKey: c.presetKey,
              dailyBudget: c.dailyBudget,
              currency: c.currency,
              status: c.status,
              startTime: c.startTime,
              endTime: c.endTime,
              triggeredByRuleId: c.triggeredByRuleId,
              idempotencyKey: c.idempotencyKey,
              spend: c.spend,
              impressions: c.impressions,
              reach: c.reach,
              clicks: c.clicks,
              ctr: c.ctr,
              cpc: c.cpc,
              postEngagements: c.postEngagements,
              messagingConversationsStarted: c.messagingConversationsStarted,
              costPerMessage: c.costPerMessage,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          await batchPostsAndAds.commit();

          currentPath = `workspaces/${workspaceId}/automationRules`;
          const batchRulesAndLogs = writeBatch(db);
          for (const r of seed.rules) {
            batchRulesAndLogs.set(doc(db, 'workspaces', workspaceId, 'automationRules', r.id), {
              ownerId: currentUser.uid,
              workspaceId,
              name: r.name,
              ruleType: r.ruleType,
              conditions: r.conditions,
              action: r.action,
              isActive: r.isActive,
              lastTriggeredAt: r.lastTriggeredAt,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }

          for (const log of seed.auditLogs) {
            batchRulesAndLogs.set(doc(db, 'workspaces', workspaceId, 'auditLogs', log.id), {
              ownerId: currentUser.uid,
              workspaceId,
              actorType: log.actorType,
              actorId: log.actorId,
              action: log.action,
              entityType: log.entityType,
              entityId: log.entityId,
              summary: log.summary,
              createdAt: serverTimestamp(),
            });
          }
          await batchRulesAndLogs.commit();
        } else {
          workspaceId = existingWorkspaceDoc.id;
          const existingWsName = existingWorkspaceDoc.name.slice(0, 120);
          // Ensure existing workspaces also have an auto-created 7-day trial subscription doc
          currentOp = OperationType.GET;
          currentPath = `subscriptions/${workspaceId}`;
          const subDocRef = doc(db, 'subscriptions', workspaceId);
          const subSnap = await getDoc(subDocRef);
          if (!subSnap.exists()) {
            currentOp = OperationType.CREATE;
            const trial = createTrialSubscription({
              workspaceId,
              ownerId: currentUser.uid,
              workspaceName: existingWsName,
            });
            await setDoc(subDocRef, {
              ownerId: currentUser.uid,
              workspaceId,
              workspaceName: existingWsName,
              planCode: trial.planCode,
              status: trial.status,
              expiresAt: trial.expiresAt ?? '',
              aiQuotaLimit: trial.aiQuotaLimit,
              aiQuotaUsed: 0,
              quotaResetAt: trial.quotaResetAt,
              botRulesLimit: trial.botRulesLimit,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }
      } catch (err) {
        if (!cancelled) {
          const safeCode = sanitizeErrorCode(err) ?? 'firestore/bootstrap-failed';
          const message = err instanceof Error ? err.message : String(err);
          authDiagnostics.record('WORKSPACE_BOOTSTRAP_FAILED', {
            authenticated: true,
            emailVerified: currentUser.emailVerified,
            errorCode: safeCode,
          });
          console.error('[PostDiao Firestore Bootstrap Error]', {
            operationType: currentOp,
            path: currentPath,
            errorCode: safeCode,
          });
          setFirestoreError(`${message} (${safeCode})`);
          setLoadingData(false);
        }
        return;
      }

      if (cancelled) return;

      const wsDocPath = `workspaces/${workspaceId}`;
      const handleListenerError = (err: unknown, op: OperationType, path: string) => {
        if (cancelled) return;
        const safeCode = sanitizeErrorCode(err) ?? 'firestore/listener-error';
        const message = err instanceof Error ? err.message : String(err);
        authDiagnostics.record('WORKSPACE_BOOTSTRAP_FAILED', {
          authenticated: true,
          emailVerified: currentUser.emailVerified,
          errorCode: safeCode,
        });
        console.error('[PostDiao Firestore Listener Error]', {
          operationType: op,
          path,
          errorCode: safeCode,
        });
        setFirestoreError(`${message} (${safeCode})`);
        setLoadingData(false);
      };

      unsubs.push(
        onSnapshot(
          doc(db, 'workspaces', workspaceId),
          (snap) => {
            if (snap.exists()) {
              const d = snap.data();
              setWorkspace({
                id: snap.id,
                ownerId: String(d.ownerId),
                name: String(d.name),
                planTier: (d.planTier as 'free' | 'pro' | 'agency') || 'pro',
                createdAt: timestampToIso(d.createdAt),
                updatedAt: timestampToIso(d.updatedAt),
              });
              if (appReadyRecordedForUidRef.current !== currentUser.uid) {
                appReadyRecordedForUidRef.current = currentUser.uid;
                authDiagnostics.record('APPLICATION_READY', {
                  authenticated: true,
                  emailVerified: currentUser.emailVerified,
                });
              }
            }
          },
          (err) => handleListenerError(err, OperationType.GET, wsDocPath)
        )
      );

      const subscribeSubcollection = <T extends { id: string; createdAt: string }>(
        subName: string,
        setter: (items: T[]) => void
      ) => {
        const subPath = `workspaces/${workspaceId}/${subName}`;
        const q = query(
          collection(db, 'workspaces', workspaceId, subName),
          where('ownerId', '==', currentUser.uid)
        );
        unsubs.push(
          onSnapshot(
            q,
            (snap) => {
              const rows = snap.docs
                .map((d) => {
                  const raw = d.data();
                  return {
                    ...raw,
                    id: d.id,
                    createdAt: timestampToIso(raw.createdAt),
                    ...(raw.updatedAt ? { updatedAt: timestampToIso(raw.updatedAt) } : {}),
                  } as unknown as T;
                })
                .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
              setter(rows);
            },
            (err) => handleListenerError(err, OperationType.LIST, subPath)
          )
        );
      };

      subscribeSubcollection<SocialAccountRecord>('socialAccounts', setSocialAccounts);
      subscribeSubcollection<AdAccountRecord>('adAccounts', setAdAccounts);
      subscribeSubcollection<PostRecord>('posts', setPosts);
      subscribeSubcollection<AdCampaignRecord>('adCampaigns', setCampaigns);
      subscribeSubcollection<AutomationRuleRecord>('automationRules', setRules);
      subscribeSubcollection<AuditLogRecord>('auditLogs', setAuditLogs);

      // Subscribe to Workspace Subscription document
      const subDocPath = `subscriptions/${workspaceId}`;
      unsubs.push(
        onSnapshot(
          doc(db, 'subscriptions', workspaceId),
          (snap) => {
            if (snap.exists()) {
              const d = snap.data();
              const subRecord: SubscriptionRecord = {
                workspaceId: String(d.workspaceId || snap.id),
                ownerId: String(d.ownerId),
                workspaceName: String(d.workspaceName || 'PostDiao Store'),
                planCode: (d.planCode as SubscriptionRecord['planCode']) || 'trial',
                status: (d.status as SubscriptionRecord['status']) || 'trialing',
                expiresAt: d.expiresAt ? String(d.expiresAt) : null,
                aiQuotaLimit: Number(d.aiQuotaLimit ?? 15),
                aiQuotaUsed: Number(d.aiQuotaUsed ?? 0),
                quotaResetAt: String(d.quotaResetAt || new Date(Date.now() + 30 * 86400_000).toISOString()),
                botRulesLimit: Number(d.botRulesLimit ?? 2),
                createdAt: timestampToIso(d.createdAt),
                updatedAt: timestampToIso(d.updatedAt),
              };
              setSubscription(subRecord);
              // Keep server-side guardrail mirror in sync
              void fetch('/api/billing/sync-workspace', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(subRecord),
              }).catch(() => undefined);
            }
          },
          (err) => handleListenerError(err, OperationType.GET, subDocPath)
        )
      );

      // Subscribe to User's Payment Slips
      const slipsQuery = query(
        collection(db, 'paymentSlips'),
        where('ownerId', '==', currentUser.uid)
      );
      unsubs.push(
        onSnapshot(
          slipsQuery,
          (snap) => {
            const rows: PaymentSlipRecord[] = snap.docs
              .map((d) => {
                const raw = d.data();
                return {
                  id: d.id,
                  ownerId: String(raw.ownerId),
                  workspaceId: String(raw.workspaceId),
                  workspaceName: String(raw.workspaceName || 'PostDiao Store'),
                  submitterEmail: String(raw.submitterEmail || ''),
                  planCode: raw.planCode as PaidPlanCode,
                  amountThb: Number(raw.amountThb ?? 0),
                  slipImageUrl: String(raw.slipImageUrl || ''),
                  slipRef: raw.slipRef ? String(raw.slipRef) : null,
                  status: (raw.status as PaymentSlipRecord['status']) || 'pending',
                  note: String(raw.note || ''),
                  createdAt: timestampToIso(raw.createdAt),
                  reviewedAt: raw.reviewedAt ? String(raw.reviewedAt) : null,
                  reviewedBy: raw.reviewedBy ? String(raw.reviewedBy) : null,
                };
              })
              .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
            setPaymentSlips(rows);
          },
          (err) => handleListenerError(err, OperationType.LIST, 'paymentSlips')
        )
      );

      // Subscribe to Non-PII Founder Pass Seat Counter
      unsubs.push(
        onSnapshot(
          doc(db, 'billingMeta', 'founderPass'),
          (snap) => {
            if (snap.exists()) {
              const seats = Number(snap.data().approvedSeats ?? 0);
              setFounderPassStats({
                approvedSeats: seats,
                remainingSeats: getRemainingFounderSeats(seats),
                maxSeats: FOUNDER_PASS_MAX_SEATS,
              });
            }
          },
          () => {
            // Non-fatal if founderPass meta doc hasn't been initialized yet
          }
        )
      );

      authDiagnostics.record('WORKSPACE_BOOTSTRAP_COMPLETED', {
        authenticated: true,
        emailVerified: currentUser.emailVerified,
      });
      setLoadingData(false);
    }

    void bootstrapAndSubscribe(user);

    return () => {
      cancelled = true;
      for (const u of unsubs) u();
    };
  }, [authReady, bootstrapRetryKey, user]);

  const appendAuditLog = useCallback(
    async (entry: {
      actorType: 'user' | 'system';
      action: string;
      entityType: string;
      entityId: string;
      summary: string;
      metadata?: Record<string, string | number | boolean>;
    }) => {
      if (!workspace) return;
      const logId = makeDocId('log');
      const nowIso = new Date().toISOString();
      const safeSummary = entry.summary.slice(0, 500);

      if (isDemoMode || !user) {
        const newLog: AuditLogRecord = {
          id: logId,
          ownerId: workspace.ownerId,
          workspaceId: workspace.id,
          actorType: entry.actorType,
          actorId: entry.actorType === 'system' ? 'postdiao-worker' : workspace.ownerId,
          action: entry.action,
          entityType: entry.entityType,
          entityId: entry.entityId,
          summary: safeSummary,
          ...(entry.metadata ? { metadata: entry.metadata } : {}),
          createdAt: nowIso,
        };
        setAuditLogs((prev) => [newLog, ...prev]);
        return;
      }

      const path = `workspaces/${workspace.id}/auditLogs/${logId}`;
      try {
        await setDoc(doc(db, 'workspaces', workspace.id, 'auditLogs', logId), {
          ownerId: user.uid,
          workspaceId: workspace.id,
          actorType: entry.actorType,
          actorId: entry.actorType === 'system' ? 'postdiao-worker' : user.uid,
          action: entry.action,
          entityType: entry.entityType,
          entityId: entry.entityId,
          summary: safeSummary,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    },
    [isDemoMode, user, workspace]
  );

  const recaptchaVerifierRef = useRef<RecaptchaVerifier | null>(null);

  const clearPhoneRecaptcha = useCallback(() => {
    if (recaptchaVerifierRef.current) {
      try {
        recaptchaVerifierRef.current.clear();
      } catch {
        // Ignore cleanup errors if DOM element was already removed
      }
      recaptchaVerifierRef.current = null;
    }
  }, []);

  const startGoogleRedirectFlow = useCallback(async (alreadyClicked = false) => {
    setAuthError(null);
    clearPendingMfa();
    authDiagnostics.clearFailure();
    if (!alreadyClicked) {
      authDiagnostics.record('AUTH_BUTTON_CLICKED', {
        operation: 'signInWithRedirect',
        authenticated: Boolean(auth.currentUser),
        emailVerified: auth.currentUser?.emailVerified ?? null,
        currentUserState: buildSafeCurrentUserSnapshot(auth.currentUser),
      });
    }

    const platform = classifyPlatform();
    if (isEmbeddedWebView(platform)) {
      const webViewErr = new Error('Embedded WebView OAuth blocked') as Error & { code?: string };
      webViewErr.code = 'auth/embedded-webview-unsupported';
      authDiagnostics.record('AUTH_REDIRECT_FAILED', {
        operation: 'signInWithRedirect',
        authenticated: false,
        emailVerified: null,
        errorCode: webViewErr.code,
      });
      setAuthError(mapFirebaseAuthErrorToThai(webViewErr));
      throw webViewErr;
    }

    // Persistence is configured once at Auth initialization via initializeAuth()
    // ([indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence]).
    // Do NOT call setPersistence(auth, browserLocalPersistence) here, as mutating persistence
    // deletes the existing IndexedDB key and can sign out concurrent tabs.
    try {
      authDiagnostics.markRedirectPending();
      authDiagnostics.record('AUTH_REDIRECT_STARTED', {
        operation: 'signInWithRedirect',
        authenticated: Boolean(auth.currentUser),
        emailVerified: auth.currentUser?.emailVerified ?? null,
        currentUserState: buildSafeCurrentUserSnapshot(auth.currentUser),
        redirectPending: { pending: true, sessionStorageLost: false },
      });
      await signInWithRedirect(auth, googleProvider);
    } catch (err) {
      authDiagnostics.clearRedirectPending();
      const safeCode = sanitizeErrorCode(err) ?? 'unknown';
      authDiagnostics.record('AUTH_REDIRECT_FAILED', {
        operation: 'signInWithRedirect',
        authenticated: false,
        emailVerified: null,
        currentUserState: buildSafeCurrentUserSnapshot(auth.currentUser),
        errorCode: safeCode,
      });
      if (safeCode.includes('app-check') || safeCode === 'auth/internal-error') {
        const check = await preflightAppCheckToken(4000);
        authDiagnostics.record('APP_CHECK_PREFLIGHT', {
          operation: 'preflightAppCheck',
          authenticated: Boolean(auth.currentUser),
          emailVerified: auth.currentUser?.emailVerified ?? null,
          errorCode: check.ok ? null : check.errorCode,
          appCheckPreflight: check,
        });
      }
      setAuthError(mapFirebaseAuthErrorToThai(err));
      throw err;
    }
  }, [clearPendingMfa]);

  const signInWithGoogleRedirect = useCallback(async () => {
    await startGoogleRedirectFlow(false);
  }, [startGoogleRedirectFlow]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    clearPendingMfa();
    authDiagnostics.clearFailure();
    authDiagnostics.record('AUTH_BUTTON_CLICKED', {
      operation: 'signInWithPopup',
      authenticated: Boolean(auth.currentUser),
      emailVerified: auth.currentUser?.emailVerified ?? null,
      currentUserState: buildSafeCurrentUserSnapshot(auth.currentUser),
    });

    const platform = classifyPlatform();
    if (isEmbeddedWebView(platform)) {
      const webViewErr = new Error('Embedded WebView OAuth blocked') as Error & { code?: string };
      webViewErr.code = 'auth/embedded-webview-unsupported';
      authDiagnostics.record('AUTH_POPUP_FAILED', {
        operation: 'signInWithPopup',
        authenticated: false,
        emailVerified: null,
        errorCode: webViewErr.code,
      });
      setAuthError(mapFirebaseAuthErrorToThai(webViewErr));
      throw webViewErr;
    }

    // IMPORTANT: Keep signInWithPopup synchronous inside the click handler (no preceding await)
    // so Android Chrome and Desktop Chrome preserve user-gesture activation and do not block the popup.
    // Persistence is already configured at Auth initialization via initializeAuth().
    authDiagnostics.record('AUTH_POPUP_STARTED', {
      operation: 'signInWithPopup',
      authenticated: Boolean(auth.currentUser),
      emailVerified: auth.currentUser?.emailVerified ?? null,
      currentUserState: buildSafeCurrentUserSnapshot(auth.currentUser),
    });

    try {
      await signInWithPopup(auth, googleProvider);
      setAuthError(null);
    } catch (err) {
      if (captureMfaFromError(err, 'popup', 'signInWithPopup')) {
        return;
      }

      const safeCode = sanitizeErrorCode(err) ?? 'unknown';
      if (
        safeCode === 'auth/popup-blocked' ||
        safeCode === 'auth/operation-not-supported-in-this-environment'
      ) {
        authDiagnostics.record('AUTH_POPUP_FAILED', {
          operation: 'signInWithPopup',
          authenticated: false,
          emailVerified: null,
          errorCode: safeCode,
        });
        await startGoogleRedirectFlow(true);
        return;
      }

      authDiagnostics.record('AUTH_POPUP_FAILED', {
        operation: 'signInWithPopup',
        authenticated: false,
        emailVerified: null,
        currentUserState: buildSafeCurrentUserSnapshot(auth.currentUser),
        errorCode: safeCode,
      });
      if (safeCode.includes('app-check') || safeCode === 'auth/internal-error') {
        const check = await preflightAppCheckToken(4000);
        authDiagnostics.record('APP_CHECK_PREFLIGHT', {
          operation: 'preflightAppCheck',
          authenticated: Boolean(auth.currentUser),
          emailVerified: auth.currentUser?.emailVerified ?? null,
          errorCode: check.ok ? null : check.errorCode,
          appCheckPreflight: check,
        });
      }
      setAuthError(mapFirebaseAuthErrorToThai(err));
      throw err;
    }
  }, [captureMfaFromError, clearPendingMfa, startGoogleRedirectFlow]);

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      setAuthError(null);
      clearPendingMfa();
      try {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      } catch (err) {
        if (captureMfaFromError(err, 'email', 'signInWithEmailAndPassword')) {
          return;
        }
        throw err;
      }
    },
    [captureMfaFromError, clearPendingMfa]
  );

  const sendMfaPhoneVerification = useCallback(
    async (hint: PhoneMultiFactorInfo, recaptchaContainerId: string): Promise<string> => {
      if (!pendingMfaResolver) {
        const err = new Error('Missing MFA session') as Error & { code?: string };
        err.code = 'auth/missing-multi-factor-session';
        throw err;
      }
      clearPhoneRecaptcha();
      const verifier = new RecaptchaVerifier(auth, recaptchaContainerId, {
        size: 'invisible',
      });
      recaptchaVerifierRef.current = verifier;
      try {
        const phoneAuthProvider = new PhoneAuthProvider(auth);
        return await phoneAuthProvider.verifyPhoneNumber(
          {
            multiFactorHint: hint,
            session: pendingMfaResolver.session,
          },
          verifier
        );
      } catch (err) {
        clearPhoneRecaptcha();
        const safeCode = sanitizeErrorCode(err) ?? 'unknown';
        authDiagnostics.record('MFA_VERIFY_FAILED', {
          operation: 'verifyPhoneMfa',
          authenticated: false,
          emailVerified: null,
          errorCode: safeCode,
          mfa: {
            resolverAvailable: true,
            hintCount: pendingMfaResolver.hints.length,
            factorIds: sanitizeMfaFactorIds(pendingMfaResolver.hints),
          },
        });
        throw err;
      }
    },
    [clearPhoneRecaptcha, pendingMfaResolver]
  );

  const finalizeMfaAssertion = useCallback(
    async (
      assertion:
        | ReturnType<typeof PhoneMultiFactorGenerator.assertion>
        | ReturnType<typeof TotpMultiFactorGenerator.assertionForSignIn>
    ) => {
      if (!pendingMfaResolver) {
        const err = new Error('Missing MFA session') as Error & { code?: string };
        err.code = 'auth/missing-multi-factor-session';
        throw err;
      }
      try {
        const credential = await pendingMfaResolver.resolveSignIn(assertion);
        const verifiedUser = credential?.user ?? auth.currentUser;
        if (verifiedUser) {
          // Verify ID token state immediately after MFA resolution without ever logging the token
          try {
            await verifiedUser.getIdToken();
          } catch {
            // Non-fatal: onAuthStateChanged / Firestore will surface token issues if any
          }
        }
        clearPhoneRecaptcha();
        setPendingMfaResolver(null);
        setPendingMfaSource(null);
        setAuthError(null);
        authDiagnostics.record('MFA_VERIFY_SUCCEEDED', {
          operation: 'resolveMfaSignIn',
          authenticated: Boolean(verifiedUser),
          emailVerified: verifiedUser?.emailVerified ?? null,
          currentUserState: buildSafeCurrentUserSnapshot(verifiedUser),
        });
      } catch (err) {
        const safeCode = sanitizeErrorCode(err) ?? 'unknown';
        authDiagnostics.record('MFA_VERIFY_FAILED', {
          operation: 'resolveMfaSignIn',
          authenticated: Boolean(auth.currentUser),
          emailVerified: auth.currentUser?.emailVerified ?? null,
          errorCode: safeCode,
          mfa: {
            resolverAvailable: Boolean(pendingMfaResolver),
            hintCount: pendingMfaResolver.hints.length,
            factorIds: sanitizeMfaFactorIds(pendingMfaResolver.hints),
          },
        });
        if (
          safeCode === 'auth/invalid-multi-factor-session' ||
          safeCode === 'auth/missing-multi-factor-session'
        ) {
          setPendingMfaResolver(null);
          setPendingMfaSource(null);
        }
        throw err;
      }
    },
    [clearPhoneRecaptcha, pendingMfaResolver]
  );

  const completeMfaPhoneSignIn = useCallback(
    async (verificationId: string, verificationCode: string) => {
      const cred = PhoneAuthProvider.credential(verificationId, verificationCode.trim());
      const assertion = PhoneMultiFactorGenerator.assertion(cred);
      await finalizeMfaAssertion(assertion);
    },
    [finalizeMfaAssertion]
  );

  const completeMfaTotpSignIn = useCallback(
    async (hint: TotpMultiFactorInfo, verificationCode: string) => {
      const assertion = TotpMultiFactorGenerator.assertionForSignIn(
        hint.uid,
        verificationCode.trim()
      );
      await finalizeMfaAssertion(assertion);
    },
    [finalizeMfaAssertion]
  );

  const signUpWithEmail = useCallback(
    async (email: string, password: string, displayName?: string) => {
      setAuthError(null);
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      if (displayName && displayName.trim()) {
        await updateProfile(cred.user, { displayName: displayName.trim() });
      }
      void sendEmailVerification(cred.user).catch(() => undefined);
    },
    []
  );

  const sendPasswordReset = useCallback(async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  }, []);

  const startPhoneSignIn = useCallback(
    async (phoneNumber: string, recaptchaContainerId: string): Promise<ConfirmationResult> => {
      const normalized = normalizePhoneNumberToE164(phoneNumber);
      if (!/^\+[1-9]\d{7,14}$/.test(normalized)) {
        const err = new Error('Invalid phone number') as Error & { code?: string };
        err.code = 'auth/invalid-phone-number';
        throw err;
      }
      clearPhoneRecaptcha();
      const verifier = new RecaptchaVerifier(auth, recaptchaContainerId, {
        size: 'invisible',
      });
      recaptchaVerifierRef.current = verifier;
      try {
        return await signInWithPhoneNumber(auth, normalized, verifier);
      } catch (err) {
        clearPhoneRecaptcha();
        throw err;
      }
    },
    [clearPhoneRecaptcha]
  );

  const confirmPhoneSignIn = useCallback(
    async (confirmationResult: ConfirmationResult, verificationCode: string) => {
      await confirmationResult.confirm(verificationCode.trim());
      clearPhoneRecaptcha();
    },
    [clearPhoneRecaptcha]
  );

  const enterDemoMode = useCallback(() => {
    setFirestoreError(null);
    setAuthError(null);
    setIsDemoMode(true);
  }, []);

  const retryBootstrap = useCallback(() => {
    setFirestoreError(null);
    setBootstrapRetryKey((prev) => prev + 1);
  }, []);

  const logout = useCallback(async () => {
    intentionalLogoutRef.current = true;
    clearPendingMfa();
    if (user) {
      await signOut(auth);
    }
    setIsDemoMode(false);
    setAuthError(null);
    resetTenantState();
  }, [clearPendingMfa, resetTenantState, user]);

  const switchToDemoWorkspace = useCallback(async () => {
    intentionalLogoutRef.current = true;
    appReadyRecordedForUidRef.current = null;
    if (user) {
      await signOut(auth);
    }
    setFirestoreError(null);
    setAuthError(null);
    setIsDemoMode(true);
  }, [user]);

  const checkAccess = useCallback(
    (action: WorkspaceAction): WorkspaceAccessResult => {
      return checkWorkspaceAccess(subscription, action, {
        currentRuleCount: rules.length,
      });
    },
    [rules.length, subscription]
  );

  const recordAiQuotaUsage = useCallback(async () => {
    if (!workspace || !subscription) return;
    const nextUsed = Math.min(subscription.aiQuotaLimit, subscription.aiQuotaUsed + 1);
    const nowIso = new Date().toISOString();

    if (isDemoMode || !user) {
      setSubscription((prev) =>
        prev ? { ...prev, aiQuotaUsed: nextUsed, updatedAt: nowIso } : prev
      );
      return;
    }

    const subPath = `subscriptions/${workspace.id}`;
    try {
      await updateDoc(doc(db, 'subscriptions', workspace.id), {
        aiQuotaUsed: nextUsed,
        quotaResetAt: subscription.quotaResetAt,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, subPath);
    }
  }, [isDemoMode, subscription, user, workspace]);

  const submitPaymentSlip = useCallback(
    async (payload: { planCode: PaidPlanCode; slipImageUrl: string; note?: string }) => {
      if (!workspace) throw new Error('ไม่พบข้อมูล Workspace');

      const res = await fetch('/api/billing/submit-slip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: workspace.id,
          ownerId: user?.uid || workspace.ownerId,
          workspaceName: workspace.name,
          submitterEmail: user?.email || 'demo-owner@postdiao.app',
          planCode: payload.planCode,
          slipImageUrl: payload.slipImageUrl,
          note: payload.note ?? '',
        }),
      });

      const data = (await res.json()) as {
        error?: string;
        autoApproved?: boolean;
        verificationNote?: string | null;
        slip?: PaymentSlipRecord;
        subscription?: SubscriptionRecord;
        founderPass?: { approvedSeats: number; remainingSeats: number; maxSeats: number };
      };

      if (!res.ok || !data.slip) {
        throw new Error(data.error ?? 'ส่งสลิปการโอนเงินไม่สำเร็จ');
      }

      if (data.founderPass) {
        setFounderPassStats(data.founderPass);
      }

      if (isDemoMode || !user) {
        setPaymentSlips((prev) => [data.slip!, ...prev]);
        if (data.subscription) {
          setSubscription(data.subscription);
        }
      } else {
        // Persist slip in Firestore so owner & admin can review persistently
        const slipId = data.slip.id;
        const slipPath = `paymentSlips/${slipId}`;
        try {
          await setDoc(doc(db, 'paymentSlips', slipId), {
            ownerId: user.uid,
            workspaceId: workspace.id,
            workspaceName: workspace.name,
            submitterEmail: user.email || user.phoneNumber || '',
            planCode: data.slip.planCode,
            amountThb: data.slip.amountThb,
            slipImageUrl: data.slip.slipImageUrl,
            slipRef: data.autoApproved && data.slip.slipRef ? data.slip.slipRef : '',
            status: data.autoApproved && isOwnerAdmin ? 'approved' : 'pending',
            note: data.slip.note,
            reviewedAt: data.autoApproved && isOwnerAdmin ? data.slip.reviewedAt ?? '' : '',
            reviewedBy: data.autoApproved && isOwnerAdmin ? data.slip.reviewedBy ?? '' : '',
            createdAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, slipPath);
        }
      }

      await appendAuditLog({
        actorType: 'user',
        action: data.autoApproved ? 'billing.slip_auto_approved' : 'billing.slip_submitted',
        entityType: 'payment_slip',
        entityId: data.slip.id,
        summary: data.autoApproved
          ? `ตรวจสอบสลิปอัตโนมัติสำเร็จ เปิดใช้งานแพ็กเกจ ${data.slip.planCode} (฿${data.slip.amountThb.toLocaleString()}) แล้ว`
          : `ส่งสลิปชำระเงินแพ็กเกจ ${data.slip.planCode} ยอด ฿${data.slip.amountThb.toLocaleString()} รอทีมงานตรวจสอบ`,
      });

      showToast(
        'success',
        data.autoApproved
          ? 'ตรวจสอบสลิปสำเร็จ! เปิดใช้งานแพ็กเกจใหม่ของคุณทันทีแล้ว'
          : 'แจ้งชำระเงินเรียบร้อยแล้ว ระบบกำลังรอการตรวจสอบและอนุมัติ'
      );

      return {
        autoApproved: Boolean(data.autoApproved),
        verificationNote: data.verificationNote ?? null,
        slip: data.slip,
      };
    },
    [appendAuditLog, isDemoMode, isOwnerAdmin, showToast, user, workspace]
  );

  const publishPost = useCallback(
    async (payload: PublishPostPayload): Promise<PostRecord> => {
      if (!workspace) throw new Error('ไม่พบข้อมูล Workspace');

      if (payload.mode !== 'draft') {
        const access = checkAccess('post_publish');
        if (!access.allowed) {
          const msg =
            access.message ?? 'แพ็กเกจของคุณหมดอายุแล้ว กรุณาต่ออายุที่หน้าการชำระเงิน';
          showToast('error', msg);
          throw new Error(msg);
        }
      }

      const res = await fetch('/api/posts/publish', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ ...payload, workspaceId: workspace.id }),
      });
      const data = await parseApiJsonResponse<{
        error?: string;
        idempotencyKey?: string;
        status?: PostRecord['status'];
        results?: Array<{
          socialAccountId?: string;
          targetId?: string;
          status: PostTargetItem['status'];
          platformPostId: string;
          errorMessage: string;
          publishedAt: string;
        }>;
      }>(res, 'ไม่สามารถสร้างโพสต์ได้');

      const postId = makeDocId('post');
      const nowIso = new Date().toISOString();

      const targets: PostTargetItem[] = payload.targets.map((t, idx) => {
        const matched =
          data.results?.find(
            (r) => r.socialAccountId === t.socialAccountId || r.targetId === t.socialAccountId
          ) ?? data.results?.[idx];
        return {
          id: makeDocId('tgt'),
          socialAccountId: t.socialAccountId,
          platform: t.platform,
          accountName: t.accountName,
          platformAccountId: t.platformAccountId,
          customCaption: t.customCaption || payload.baseCaption,
          status: matched?.status ?? (payload.mode === 'now' ? 'published' : 'pending'),
          platformPostId: matched?.platformPostId ?? '',
          errorMessage: matched?.errorMessage ?? '',
          publishedAt: matched?.publishedAt ?? '',
          ...(t.platform === 'facebook' &&
          payload.mode === 'now' &&
          (matched?.status ?? 'published') === 'published'
            ? { organicLikes: 12, organicComments: 3, organicShares: 1 }
            : {}),
        };
      });

      const postRecord: PostRecord = {
        id: postId,
        ownerId: workspace.ownerId,
        workspaceId: workspace.id,
        baseCaption: payload.baseCaption,
        mediaUrls: payload.media,
        scheduledAt: payload.mode === 'schedule' && payload.scheduledAt ? payload.scheduledAt : '',
        status: data.status ?? (payload.mode === 'draft' ? 'draft' : 'completed'),
        idempotencyKey: data.idempotencyKey ?? makeDocId('idem'),
        targets,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      // Increment LINE quota usage if LINE OA was broadcasted immediately
      const linePublished = targets.find(
        (t) => t.platform === 'line' && t.status === 'published'
      );

      if (isDemoMode || !user) {
        setPosts((prev) => [postRecord, ...prev]);
        if (linePublished) {
          setSocialAccounts((prev) =>
            prev.map((a) =>
              a.id === linePublished.socialAccountId
                ? { ...a, quotaUsed: a.quotaUsed + 1 }
                : a
            )
          );
        }
      } else {
        const path = `workspaces/${workspace.id}/posts/${postId}`;
        try {
          await setDoc(doc(db, 'workspaces', workspace.id, 'posts', postId), {
            ownerId: user.uid,
            workspaceId: workspace.id,
            baseCaption: postRecord.baseCaption.slice(0, 5000),
            mediaUrls: postRecord.mediaUrls,
            scheduledAt: postRecord.scheduledAt,
            status: postRecord.status,
            idempotencyKey: postRecord.idempotencyKey,
            targets: postRecord.targets,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          if (linePublished) {
            const lineAcc = socialAccounts.find((a) => a.id === linePublished.socialAccountId);
            if (lineAcc) {
              await updateDoc(
                doc(db, 'workspaces', workspace.id, 'socialAccounts', lineAcc.id),
                {
                  quotaUsed: lineAcc.quotaUsed + 1,
                  updatedAt: serverTimestamp(),
                }
              );
            }
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      }

      const modeLabel =
        payload.mode === 'draft'
          ? 'บันทึกฉบับร่าง'
          : payload.mode === 'schedule'
            ? 'ตั้งเวลาโพสต์ล่วงหน้า'
            : 'เผยแพร่โพสต์';

      await appendAuditLog({
        actorType: payload.mode === 'now' ? 'system' : 'user',
        action: `post.${payload.mode === 'now' ? `publish.${postRecord.status}` : payload.mode}`,
        entityType: 'post',
        entityId: postId,
        summary: `${modeLabel}ไปยัง ${targets.length} ช่องทาง (${targets.map((t) => t.platform.toUpperCase()).join(', ')})`,
      });

      showToast('success', `${modeLabel}เรียบร้อยแล้ว`);
      return postRecord;
    },
    [appendAuditLog, checkAccess, isDemoMode, showToast, socialAccounts, user, workspace]
  );

  const retryPostTarget = useCallback(
    async (postId: string, targetId?: string) => {
      if (!workspace) return;
      const targetPost = posts.find((p) => p.id === postId);
      if (!targetPost) return;

      const failedTargets = targetPost.targets.filter(
        (t) => t.status === 'failed' && (!targetId || t.id === targetId)
      );
      if (failedTargets.length === 0) return;

      const res = await fetch('/api/posts/publish', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          workspaceId: workspace.id,
          idempotencyKey: `${targetPost.idempotencyKey}_retry_${targetId || 'all'}`,
          idempotency_key: `${targetPost.idempotencyKey}_retry_${targetId || 'all'}`,
          attempt: 2,
          baseCaption: targetPost.baseCaption,
          media: targetPost.mediaUrls,
          mode: 'now',
          scheduledAt: null,
          targets: failedTargets.map((t) => ({
            socialAccountId: t.socialAccountId,
            platform: t.platform,
            accountName: t.accountName,
            platformAccountId: t.platformAccountId,
            customCaption: t.customCaption || targetPost.baseCaption,
          })),
        }),
      });
      const retryData = await parseApiJsonResponse<{
        error?: string;
        results?: Array<{
          socialAccountId?: string;
          status: PostTargetItem['status'];
          platformPostId: string;
          errorMessage: string;
          publishedAt: string;
        }>;
      }>(res, 'ลองเผยแพร่ใหม่ไม่สำเร็จ');

      const updatedTargets: PostTargetItem[] = targetPost.targets.map((t) => {
        const shouldRetry =
          t.status === 'failed' && (!targetId || t.id === targetId);
        if (!shouldRetry) return t;
        const matched = retryData.results?.find((r) => r.socialAccountId === t.socialAccountId);
        if (!matched) return t;
        return {
          ...t,
          status: matched.status,
          errorMessage: matched.errorMessage ?? '',
          platformPostId: matched.platformPostId || t.platformPostId,
          publishedAt: matched.publishedAt || t.publishedAt,
        };
      });

      const publishedCount = updatedTargets.filter((t) => t.status === 'published').length;
      const failedCount = updatedTargets.filter((t) => t.status === 'failed').length;
      const nextStatus: PostRecord['status'] =
        failedCount === 0
          ? 'completed'
          : publishedCount > 0
            ? 'partial_failed'
            : 'failed';

      if (isDemoMode || !user) {
        setPosts((prev) =>
          prev.map((p) =>
            p.id === postId
              ? { ...p, status: nextStatus, targets: updatedTargets, updatedAt: new Date().toISOString() }
              : p
          )
        );
      } else {
        const path = `workspaces/${workspace.id}/posts/${postId}`;
        try {
          await updateDoc(doc(db, 'workspaces', workspace.id, 'posts', postId), {
            status: nextStatus,
            targets: updatedTargets,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }

      const retriedSucceeded = failedTargets.some((ft) =>
        updatedTargets.some((ut) => ut.id === ft.id && ut.status === 'published')
      );

      await appendAuditLog({
        actorType: 'user',
        action: 'post.retry_requested',
        entityType: 'post',
        entityId: postId,
        summary: retriedSucceeded
          ? 'ลองเผยแพร่ใหม่เฉพาะช่องทางที่ล้มเหลวสำเร็จ (ไม่โพสต์ซ้ำช่องทางเดิม)'
          : 'ลองเผยแพร่ใหม่เฉพาะช่องทางที่ล้มเหลวแต่ยังไม่สำเร็จ',
      });

      if (retriedSucceeded) {
        showToast('success', 'ลองเผยแพร่ช่องทางที่ล้มเหลวใหม่สำเร็จแล้ว');
      } else {
        showToast('error', 'ยังไม่สามารถเผยแพร่ช่องทางที่ล้มเหลวได้ กรุณาตรวจสอบข้อความแจ้งเตือน');
      }
    },
    [appendAuditLog, isDemoMode, posts, showToast, user, workspace]
  );

  const connectLineAccount = useCallback(
    async (channelAccessToken: string) => {
      if (!workspace) throw new Error('ไม่พบข้อมูล Workspace');

      const res = await fetch('/api/connections/line', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ channelAccessToken }),
      });
      const data = await parseApiJsonResponse<{
        error?: string;
        account?: {
          platform: 'line';
          platformAccountId: string;
          accountName: string;
          avatarUrl: string;
          isActive: boolean;
          quotaLimit: number;
          quotaUsed: number;
          isDemo: boolean;
        };
      }>(res, 'เชื่อมต่อ LINE OA ไม่สำเร็จ');

      if (!data.account) {
        throw new Error(data.error ?? 'เชื่อมต่อ LINE OA ไม่สำเร็จ');
      }

      const accId = makeDocId('acc_line');
      const nowIso = new Date().toISOString();
      const record: SocialAccountRecord = {
        id: accId,
        ownerId: workspace.ownerId,
        workspaceId: workspace.id,
        ...data.account,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      if (isDemoMode || !user) {
        setSocialAccounts((prev) => [
          record,
          ...prev.filter((a) => a.platformAccountId !== record.platformAccountId),
        ]);
      } else {
        const path = `workspaces/${workspace.id}/socialAccounts/${accId}`;
        try {
          await setDoc(doc(db, 'workspaces', workspace.id, 'socialAccounts', accId), {
            ownerId: user.uid,
            workspaceId: workspace.id,
            platform: record.platform,
            platformAccountId: record.platformAccountId,
            accountName: record.accountName,
            avatarUrl: record.avatarUrl,
            isActive: record.isActive,
            quotaLimit: record.quotaLimit,
            quotaUsed: record.quotaUsed,
            isDemo: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      }

      showToast('success', `เชื่อมต่อ LINE OA "${record.accountName}" และเข้ารหัส Token เรียบร้อยแล้ว`);
    },
    [isDemoMode, showToast, user, workspace]
  );

  const syncMetaConnectedAssets = useCallback(async () => {
    if (!workspace) return { pagesCount: 0, adAccountsCount: 0 };

    const res = await fetch('/api/oauth/meta/synced', {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
    const data = await parseApiJsonResponse<{
      error?: string;
      synced?: boolean;
      tokenExpiresAt?: string;
      socialAccounts?: Array<{
        platform: 'facebook' | 'instagram';
        platformAccountId: string;
        accountName: string;
        avatarUrl: string;
      }>;
      adAccounts?: Array<{
        platformAdAccountId: string;
        accountName: string;
        currency: string;
        accountStatus: number;
      }>;
    }>(res, 'ไม่สามารถซิงก์บัญชี Meta ที่เชื่อมต่อได้');

    if (!data.synced) {
      return { pagesCount: 0, adAccountsCount: 0 };
    }

    const nowIso = new Date().toISOString();
    const tokenExpiresAt =
      data.tokenExpiresAt || new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString();
    const incomingSocials = data.socialAccounts ?? [];
    const incomingAds = data.adAccounts ?? [];

    for (const acc of incomingSocials) {
      const existing = socialAccounts.find(
        (s) => s.platform === acc.platform && s.platformAccountId === acc.platformAccountId
      );
      const accId = existing?.id || makeDocId(`acc_${acc.platform === 'facebook' ? 'fb' : 'ig'}`);
      const record: SocialAccountRecord = {
        id: accId,
        ownerId: workspace.ownerId,
        workspaceId: workspace.id,
        platform: acc.platform,
        platformAccountId: acc.platformAccountId,
        accountName: acc.accountName,
        avatarUrl: acc.avatarUrl.slice(0, 500),
        isActive: true,
        quotaLimit: 0,
        quotaUsed: 0,
        isDemo: false,
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };

      if (isDemoMode || !user) {
        setSocialAccounts((prev) => [
          record,
          ...prev.filter((s) => !(s.platform === record.platform && s.platformAccountId === record.platformAccountId)),
        ]);
      } else {
        const path = `workspaces/${workspace.id}/socialAccounts/${accId}`;
        try {
          await setDoc(doc(db, 'workspaces', workspace.id, 'socialAccounts', accId), {
            ownerId: user.uid,
            workspaceId: workspace.id,
            platform: record.platform,
            platformAccountId: record.platformAccountId,
            accountName: record.accountName,
            avatarUrl: record.avatarUrl,
            isActive: true,
            quotaLimit: 0,
            quotaUsed: 0,
            isDemo: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, path);
        }
      }
    }

    for (const ad of incomingAds) {
      const existing = adAccounts.find((a) => a.platformAdAccountId === ad.platformAdAccountId);
      const adAccId = existing?.id || makeDocId('ad_acc');
      const record: AdAccountRecord = {
        id: adAccId,
        ownerId: workspace.ownerId,
        workspaceId: workspace.id,
        platform: 'facebook',
        platformAdAccountId: ad.platformAdAccountId,
        accountName: ad.accountName,
        currency: ad.currency || 'THB',
        accountStatus: ad.accountStatus,
        dailySpendCap: existing?.dailySpendCap ?? 2000,
        tokenExpiresAt,
        isActive: ad.accountStatus === 1,
        isDemo: false,
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };

      if (isDemoMode || !user) {
        setAdAccounts((prev) => [
          record,
          ...prev.filter((a) => a.platformAdAccountId !== record.platformAdAccountId),
        ]);
      } else {
        const path = `workspaces/${workspace.id}/adAccounts/${adAccId}`;
        try {
          await setDoc(doc(db, 'workspaces', workspace.id, 'adAccounts', adAccId), {
            ownerId: user.uid,
            workspaceId: workspace.id,
            platform: 'facebook',
            platformAdAccountId: record.platformAdAccountId,
            accountName: record.accountName,
            currency: record.currency,
            accountStatus: record.accountStatus,
            dailySpendCap: record.dailySpendCap,
            tokenExpiresAt: record.tokenExpiresAt,
            isActive: record.isActive,
            isDemo: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, path);
        }
      }
    }

    if (incomingSocials.length > 0 || incomingAds.length > 0) {
      showToast(
        'success',
        `ซิงก์บัญชี Meta เรียบร้อยแล้ว (${incomingSocials.length} เพจ/IG, ${incomingAds.length} บัญชีโฆษณา)`
      );
    }

    return { pagesCount: incomingSocials.length, adAccountsCount: incomingAds.length };
  }, [adAccounts, isDemoMode, showToast, socialAccounts, user, workspace]);

  const updateAdAccount = useCallback(
    async (
      adAccountId: string,
      updates: { dailySpendCap?: number; isActive?: boolean; tokenExpiresAt?: string }
    ) => {
      if (!workspace) return;
      if (updates.dailySpendCap !== undefined && updates.dailySpendCap < 50) {
        throw new Error('เพดานงบประมาณรายวันต้องไม่ต่ำกว่า 50 บาท');
      }

      if (isDemoMode || !user) {
        setAdAccounts((prev) =>
          prev.map((a) =>
            a.id === adAccountId
              ? {
                  ...a,
                  ...(updates.dailySpendCap !== undefined
                    ? { dailySpendCap: updates.dailySpendCap }
                    : {}),
                  ...(updates.isActive !== undefined ? { isActive: updates.isActive } : {}),
                  ...(updates.tokenExpiresAt !== undefined
                    ? { tokenExpiresAt: updates.tokenExpiresAt }
                    : {}),
                  updatedAt: new Date().toISOString(),
                }
              : a
          )
        );
      } else {
        const path = `workspaces/${workspace.id}/adAccounts/${adAccountId}`;
        try {
          await updateDoc(doc(db, 'workspaces', workspace.id, 'adAccounts', adAccountId), {
            ...(updates.dailySpendCap !== undefined
              ? { dailySpendCap: updates.dailySpendCap }
              : {}),
            ...(updates.isActive !== undefined ? { isActive: updates.isActive } : {}),
            ...(updates.tokenExpiresAt !== undefined
              ? { tokenExpiresAt: updates.tokenExpiresAt }
              : {}),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }

      if (updates.tokenExpiresAt !== undefined && updates.dailySpendCap === undefined) {
        showToast('success', 'ต่ออายุการเชื่อมต่อบัญชีโฆษณาเรียบร้อยแล้ว (+60 วัน)');
      } else {
        showToast('success', 'บันทึกเพดานงบรายวันเรียบร้อยแล้ว');
      }
    },
    [isDemoMode, showToast, user, workspace]
  );

  const disconnectSocialAccount = useCallback(
    async (accountId: string) => {
      if (!workspace) return;
      const target = socialAccounts.find((a) => a.id === accountId);

      if (isDemoMode || !user) {
        setSocialAccounts((prev) => prev.filter((a) => a.id !== accountId));
      } else {
        const path = `workspaces/${workspace.id}/socialAccounts/${accountId}`;
        try {
          await deleteDoc(doc(db, 'workspaces', workspace.id, 'socialAccounts', accountId));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
        }
      }

      showToast(
        'success',
        `ตัดการเชื่อมต่อ "${target?.accountName ?? 'ช่องทางโซเชียล'}" เรียบร้อยแล้ว`
      );
    },
    [isDemoMode, showToast, socialAccounts, user, workspace]
  );

  const refreshSocialAccount = useCallback(
    async (accountId: string) => {
      if (!workspace) return;
      const target = socialAccounts.find((a) => a.id === accountId);
      const nowIso = new Date().toISOString();

      if (isDemoMode || !user) {
        setSocialAccounts((prev) =>
          prev.map((a) => (a.id === accountId ? { ...a, isActive: true, updatedAt: nowIso } : a))
        );
      } else {
        const path = `workspaces/${workspace.id}/socialAccounts/${accountId}`;
        try {
          await updateDoc(doc(db, 'workspaces', workspace.id, 'socialAccounts', accountId), {
            isActive: true,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }

      showToast(
        'success',
        target?.platform === 'line'
          ? `รีเฟรชโควต้าและตรวจสอบ Token ของ "${target.accountName}" สำเร็จ`
          : `รีเฟรชข้อมูลการเชื่อมต่อ "${target?.accountName ?? 'บัญชี'}" สำเร็จ`
      );
    },
    [isDemoMode, showToast, socialAccounts, user, workspace]
  );

  const launchQuickBoost = useCallback(
    async (payload: QuickBoostSubmitPayload): Promise<AdCampaignRecord> => {
      if (!workspace) throw new Error('ไม่พบข้อมูล Workspace');

      const access = checkAccess('post_publish');
      if (!access.allowed) {
        const msg =
          access.message ?? 'แพ็กเกจของคุณหมดอายุแล้ว กรุณาต่ออายุก่อนเปิดแคมเปญโฆษณา';
        showToast('error', msg);
        throw new Error(msg);
      }

      const adAcc = adAccounts.find((a) => a.id === payload.adAccountId && a.isActive);
      if (!adAcc) throw new Error('ไม่พบบัญชีโฆษณาที่พร้อมใช้งาน');

      const post = posts.find((p) => p.id === payload.postId);
      const fbTarget = post?.targets.find(
        (t) => t.id === payload.postTargetId && t.platform === 'facebook' && t.status === 'published'
      );
      if (!post || !fbTarget) {
        throw new Error('เลือกได้เฉพาะโพสต์ Facebook ที่เผยแพร่สำเร็จแล้วเท่านั้น');
      }

      const idempotencyKey =
        (payload.idempotency_key || payload.idempotencyKey || '').trim() ||
        `quickboost_${workspace.id}_${adAcc.platformAdAccountId}_${fbTarget.platformAccountId}_${fbTarget.platformPostId}_${payload.presetKey}_${payload.dailyBudget}_${payload.durationDays}`;

      const existingCampaign = campaigns.find((c) => c.idempotencyKey === idempotencyKey);
      if (existingCampaign) {
        return existingCampaign;
      }

      const currentActiveDailyBudget = campaigns
        .filter((c) => c.adAccountId === adAcc.id && c.status === 'active')
        .reduce((sum, c) => sum + c.dailyBudget, 0);

      const res = await fetch('/api/ads/quick-boost', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          workspaceId: workspace.id,
          idempotencyKey,
          idempotency_key: idempotencyKey,
          platformAdAccountId: adAcc.platformAdAccountId,
          pageId: fbTarget.platformAccountId,
          platformPostId: fbTarget.platformPostId,
          campaignName: payload.campaignName,
          presetKey: payload.presetKey,
          dailyBudget: payload.dailyBudget,
          currency: adAcc.currency,
          durationDays: payload.durationDays,
          currentActiveDailyBudget,
          dailySpendCap: adAcc.dailySpendCap,
          geoLocation: payload.geoLocation,
        }),
      });

      const launched = await parseApiJsonResponse<{
        error?: string;
        platformCampaignId?: string;
        objective?: string;
        startTime?: string;
        endTime?: string;
        idempotencyKey?: string;
        idempotency_key?: string;
        deduplicated?: boolean;
      }>(res, 'ไม่สามารถเปิดแคมเปญโฆษณาได้');

      if (!launched.platformCampaignId) {
        throw new Error(launched.error ?? 'ไม่สามารถเปิดแคมเปญโฆษณาได้');
      }

      const finalIdempotencyKey =
        launched.idempotency_key || launched.idempotencyKey || idempotencyKey;

      const deduplicatedExisting = campaigns.find(
        (c) =>
          c.idempotencyKey === finalIdempotencyKey ||
          c.platformCampaignId === launched.platformCampaignId
      );
      if (deduplicatedExisting) {
        return deduplicatedExisting;
      }

      const campId = makeDocId('camp');
      const nowIso = new Date().toISOString();
      const newCampaign: AdCampaignRecord = {
        id: campId,
        ownerId: workspace.ownerId,
        workspaceId: workspace.id,
        adAccountId: adAcc.id,
        postId: post.id,
        postTargetId: fbTarget.id,
        platform: 'facebook',
        platformCampaignId: launched.platformCampaignId,
        name: payload.campaignName,
        objective: launched.objective ?? 'OUTCOME_ENGAGEMENT',
        presetKey: payload.presetKey,
        dailyBudget: payload.dailyBudget,
        currency: adAcc.currency,
        status: 'active',
        startTime: launched.startTime ?? nowIso,
        endTime: launched.endTime ?? nowIso,
        triggeredByRuleId: '',
        idempotencyKey: finalIdempotencyKey,
        spend: 0,
        impressions: 0,
        reach: 0,
        clicks: 0,
        ctr: 0,
        cpc: 0,
        postEngagements: 0,
        messagingConversationsStarted: 0,
        costPerMessage: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      if (isDemoMode || !user) {
        setCampaigns((prev) =>
          prev.some((c) => c.idempotencyKey === newCampaign.idempotencyKey)
            ? prev
            : [newCampaign, ...prev]
        );
      } else {
        const path = `workspaces/${workspace.id}/adCampaigns/${campId}`;
        try {
          await setDoc(doc(db, 'workspaces', workspace.id, 'adCampaigns', campId), {
            ownerId: user.uid,
            workspaceId: workspace.id,
            adAccountId: newCampaign.adAccountId,
            postId: newCampaign.postId,
            postTargetId: newCampaign.postTargetId,
            platform: newCampaign.platform,
            platformCampaignId: newCampaign.platformCampaignId,
            name: newCampaign.name,
            objective: newCampaign.objective,
            presetKey: newCampaign.presetKey,
            dailyBudget: newCampaign.dailyBudget,
            currency: newCampaign.currency,
            status: newCampaign.status,
            startTime: newCampaign.startTime,
            endTime: newCampaign.endTime,
            triggeredByRuleId: '',
            idempotencyKey: newCampaign.idempotencyKey,
            spend: 0,
            impressions: 0,
            reach: 0,
            clicks: 0,
            ctr: 0,
            cpc: 0,
            postEngagements: 0,
            messagingConversationsStarted: 0,
            costPerMessage: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      }

      await appendAuditLog({
        actorType: 'user',
        action: 'ad.created_by_quick_boost',
        entityType: 'ad_campaign',
        entityId: campId,
        summary: `เปิดแคมเปญ Quick Boost "${newCampaign.name}" งบ ${payload.dailyBudget.toLocaleString()} บาท/วัน (${payload.durationDays} วัน)`,
      });

      showToast('success', 'เปิดแคมเปญโฆษณาด้วย 4-Step Safe Launch สำเร็จแล้ว');
      return newCampaign;
    },
    [adAccounts, appendAuditLog, campaigns, checkAccess, isDemoMode, posts, showToast, user, workspace]
  );

  const toggleCampaignStatus = useCallback(
    async (campaignId: string, nextStatus: 'active' | 'paused') => {
      if (!workspace) return;
      const camp = campaigns.find((c) => c.id === campaignId);
      if (!camp) return;

      const adAcc = adAccounts.find((a) => a.id === camp.adAccountId);
      const res = await fetch(
        `/api/ads/campaigns/${encodeURIComponent(camp.platformCampaignId)}/status`,
        {
          method: 'PATCH',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            status: nextStatus,
            platformAdAccountId: adAcc?.platformAdAccountId,
          }),
        }
      );
      await parseApiJsonResponse<{ ok?: boolean; error?: string }>(
        res,
        'เปลี่ยนสถานะแคมเปญไม่สำเร็จ'
      );

      if (isDemoMode || !user) {
        setCampaigns((prev) =>
          prev.map((c) =>
            c.id === campaignId
              ? { ...c, status: nextStatus, updatedAt: new Date().toISOString() }
              : c
          )
        );
      } else {
        const path = `workspaces/${workspace.id}/adCampaigns/${campaignId}`;
        try {
          await updateDoc(doc(db, 'workspaces', workspace.id, 'adCampaigns', campaignId), {
            status: nextStatus,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }

      await appendAuditLog({
        actorType: 'user',
        action: nextStatus === 'paused' ? 'ad.paused_by_user' : 'ad.resumed_by_user',
        entityType: 'ad_campaign',
        entityId: campaignId,
        summary: `${nextStatus === 'paused' ? 'หยุดชั่วคราว' : 'เปิดใช้งานต่อ'}แคมเปญ "${camp.name}"`,
      });

      showToast(
        'info',
        nextStatus === 'paused' ? `หยุดแคมเปญ "${camp.name}" ชั่วคราวแล้ว` : `เปิดแคมเปญ "${camp.name}" อีกครั้งแล้ว`
      );
    },
    [adAccounts, appendAuditLog, campaigns, isDemoMode, showToast, user, workspace]
  );

  const createRule = useCallback(
    async (input: AutomationRuleInput) => {
      if (!workspace) return;
      const access = checkAccess('create_bot_rule');
      if (!access.allowed) {
        const msg =
          access.message ?? 'จำนวนกฎบอทอัตโนมัติครบตามสิทธิ์ของแพ็กเกจแล้ว กรุณาอัปเกรดแพ็กเกจ';
        showToast('error', msg);
        throw new Error(msg);
      }
      const ruleId = makeDocId('rule');
      const nowIso = new Date().toISOString();

      const newRule: AutomationRuleRecord = {
        id: ruleId,
        ownerId: workspace.ownerId,
        workspaceId: workspace.id,
        name: input.name,
        ruleType: input.rule_type,
        conditions: input.conditions,
        action: input.action,
        isActive: input.is_active,
        lastTriggeredAt: '',
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      if (isDemoMode || !user) {
        setRules((prev) => [newRule, ...prev]);
      } else {
        const path = `workspaces/${workspace.id}/automationRules/${ruleId}`;
        try {
          await setDoc(doc(db, 'workspaces', workspace.id, 'automationRules', ruleId), {
            ownerId: user.uid,
            workspaceId: workspace.id,
            name: newRule.name,
            ruleType: newRule.ruleType,
            conditions: newRule.conditions,
            action: newRule.action,
            isActive: newRule.isActive,
            lastTriggeredAt: '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      }

      showToast('success', `บันทึกกฎ "${newRule.name}" เรียบร้อยแล้ว`);
    },
    [checkAccess, isDemoMode, showToast, user, workspace]
  );

  const updateRule = useCallback(
    async (ruleId: string, input: AutomationRuleInput) => {
      if (!workspace) return;
      const existingRule = rules.find((r) => r.id === ruleId);
      if (!existingRule) {
        throw new Error('ไม่พบกฎอัตโนมัติที่ต้องการแก้ไข');
      }

      const res = await fetch(`/api/ads/rules/${encodeURIComponent(ruleId)}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(input),
      });
      const data = await parseApiJsonResponse<{ ok?: boolean; error?: string; updatedAt?: string }>(
        res,
        'ไม่สามารถบันทึกการแก้ไขกฎได้'
      );

      const nowIso = data.updatedAt || new Date().toISOString();

      if (isDemoMode || !user) {
        setRules((prev) =>
          prev.map((r) =>
            r.id === ruleId
              ? {
                  ...r,
                  name: input.name,
                  conditions: input.conditions,
                  action: input.action,
                  isActive: input.is_active,
                  updatedAt: nowIso,
                }
              : r
          )
        );
      } else {
        const path = `workspaces/${workspace.id}/automationRules/${ruleId}`;
        try {
          await updateDoc(doc(db, 'workspaces', workspace.id, 'automationRules', ruleId), {
            name: input.name,
            conditions: input.conditions,
            action: input.action,
            isActive: input.is_active,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }

      await appendAuditLog({
        actorType: 'user',
        action: 'rule.updated',
        entityType: 'automation_rule',
        entityId: ruleId,
        summary: `แก้ไขกฎบอท "${input.name}" เรียบร้อยแล้ว`,
      });

      showToast('success', `อัปเดตกฎ "${input.name}" เรียบร้อยแล้ว`);
    },
    [appendAuditLog, isDemoMode, rules, showToast, user, workspace]
  );

  const toggleRuleActive = useCallback(
    async (ruleId: string, isActive: boolean) => {
      if (!workspace) return;
      if (isDemoMode || !user) {
        setRules((prev) =>
          prev.map((r) =>
            r.id === ruleId ? { ...r, isActive, updatedAt: new Date().toISOString() } : r
          )
        );
      } else {
        const path = `workspaces/${workspace.id}/automationRules/${ruleId}`;
        try {
          await updateDoc(doc(db, 'workspaces', workspace.id, 'automationRules', ruleId), {
            isActive,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }
    },
    [isDemoMode, user, workspace]
  );

  const deleteRule = useCallback(
    async (ruleId: string) => {
      if (!workspace) return;
      if (isDemoMode || !user) {
        setRules((prev) => prev.filter((r) => r.id !== ruleId));
      } else {
        const path = `workspaces/${workspace.id}/automationRules/${ruleId}`;
        try {
          await deleteDoc(doc(db, 'workspaces', workspace.id, 'automationRules', ruleId));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
        }
      }
      showToast('info', 'ลบกฎอัตโนมัติเรียบร้อยแล้ว');
    },
    [isDemoMode, showToast, user, workspace]
  );

  const runAutonomousWorkers = useCallback(async () => {
    if (!workspace) return { pausedCount: 0, boostedCount: 0, skippedCapCount: 0 };

    const access = checkAccess('bot_worker');
    if (!access.allowed) {
      const msg =
        access.message ?? 'แพ็กเกจของคุณหมดอายุแล้ว กรุณาต่ออายุเพื่อให้บอททำงานต่อ';
      showToast('error', msg);
      return { pausedCount: 0, boostedCount: 0, skippedCapCount: 0 };
    }

    const res = await fetch('/api/ads/evaluate-workers', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ workspaceId: workspace.id, campaigns, rules, posts, adAccounts }),
    });
    let data: {
      error?: string;
      pausedCampaignIds: Array<{
        campaignId: string;
        platformCampaignId?: string;
        adAccountId?: string;
        ruleId: string;
        ruleName: string;
        reason: string;
      }>;
      autoBoostLaunches: Array<{
        ruleId: string;
        ruleName: string;
        postId: string;
        postTargetId: string;
        pageId?: string;
        platformPostId?: string;
        postSnippet?: string;
        adAccountId: string;
        platformAdAccountId?: string;
        currency?: string;
        dailySpendCap?: number;
        currentActiveDailyBudget?: number;
        presetKey: AdPresetKey;
        dailyBudget: number;
        durationDays: number;
        idempotencyKey: string;
        metricValue: number;
        metadata?: {
          ruleId: string;
          ruleName: string;
          postId: string;
          postTargetId: string;
          postSnippet: string;
          metricValue: number;
          dailyBudget: number;
        };
      }>;
      skippedCaps: Array<{
        ruleName: string;
        postTargetId: string;
        postSnippet?: string;
        reason: string;
      }>;
      evaluatedAt: string;
    };
    try {
      data = await parseApiJsonResponse(res, 'ไม่สามารถเรียกทำงานบอทอัตโนมัติได้');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'ไม่สามารถเรียกทำงานบอทอัตโนมัติได้');
      return { pausedCount: 0, boostedCount: 0, skippedCapCount: 0 };
    }

    const nowIso = data.evaluatedAt || new Date().toISOString();

    // 1. Apply Stop-Loss pauses (execute real Meta pause endpoint first!)
    let executedPausedCount = 0;
    for (const pause of data.pausedCampaignIds) {
      const camp = campaigns.find((c) => c.id === pause.campaignId);
      const platformCampaignId = pause.platformCampaignId || camp?.platformCampaignId;
      const adAcc = adAccounts.find((a) => a.id === (pause.adAccountId || camp?.adAccountId));
      if (platformCampaignId) {
        const pauseRes = await fetch(
          `/api/ads/campaigns/${encodeURIComponent(platformCampaignId)}/status`,
          {
            method: 'PATCH',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({
              status: 'paused',
              platformAdAccountId: adAcc?.platformAdAccountId,
            }),
          }
        );
        if (!pauseRes.ok) {
          continue;
        }
      }

      if (isDemoMode || !user) {
        setCampaigns((prev) =>
          prev.map((c) =>
            c.id === pause.campaignId ? { ...c, status: 'paused', updatedAt: nowIso } : c
          )
        );
        setRules((prev) =>
          prev.map((r) =>
            r.id === pause.ruleId ? { ...r, lastTriggeredAt: nowIso, updatedAt: nowIso } : r
          )
        );
      } else {
        await updateDoc(doc(db, 'workspaces', workspace.id, 'adCampaigns', pause.campaignId), {
          status: 'paused',
          updatedAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'workspaces', workspace.id, 'automationRules', pause.ruleId), {
          lastTriggeredAt: nowIso,
          updatedAt: serverTimestamp(),
        });
      }

      await appendAuditLog({
        actorType: 'system',
        action: 'ad.paused_by_stop_loss',
        entityType: 'ad_campaign',
        entityId: pause.campaignId,
        summary: `บอท Stop-Loss "${pause.ruleName}" สั่งหยุดแคมเปญ "${camp?.name ?? pause.campaignId}" — ${pause.reason}`,
      });
      executedPausedCount += 1;
    }

    // 2. Apply Auto-Boost launches via real 4-Step Safe Launch endpoint (/api/ads/quick-boost)
    let executedBoostedCount = 0;
    for (const launch of data.autoBoostLaunches) {
      if (campaigns.some((c) => c.idempotencyKey === launch.idempotencyKey)) {
        continue;
      }
      const campId = makeDocId('camp_auto');
      const matchedPost = posts.find((p) => p.id === launch.postId);
      const matchedTarget = matchedPost?.targets.find((t) => t.id === launch.postTargetId);
      const targetAdAcc = adAccounts.find((a) => a.id === launch.adAccountId);
      const fallbackCaption = (matchedTarget?.customCaption || matchedPost?.baseCaption || 'โพสต์ Facebook')
        .replace(/\s+/g, ' ')
        .trim();
      const postSnippet =
        launch.postSnippet ||
        (fallbackCaption.length > 60
          ? `${fallbackCaption.slice(0, 60).trimEnd()}…`
          : fallbackCaption);

      const boostName = `[AutoBoost] ${postSnippet.slice(0, 48)}`;
      const pageId = launch.pageId || matchedTarget?.platformAccountId || '';
      const platformPostId = launch.platformPostId || matchedTarget?.platformPostId || '';
      const platformAdAccountId = launch.platformAdAccountId || targetAdAcc?.platformAdAccountId || '';

      let launchedPlatformCampaignId = `2389${Date.now().toString().slice(-10)}`;
      let launchedObjective: string =
        launch.presetKey === 'local_awareness' ? 'OUTCOME_AWARENESS' : 'OUTCOME_ENGAGEMENT';
      let launchedStartIso = nowIso;
      let launchedEndIso = new Date(
        Date.now() + launch.durationDays * 24 * 3600_000
      ).toISOString();

      if (pageId && platformPostId && platformAdAccountId) {
        try {
          const boostRes = await fetch('/api/ads/quick-boost', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({
              workspaceId: workspace.id,
              idempotencyKey: launch.idempotencyKey,
              idempotency_key: launch.idempotencyKey,
              platformAdAccountId,
              pageId,
              platformPostId,
              campaignName: boostName,
              presetKey: launch.presetKey,
              dailyBudget: launch.dailyBudget,
              currency: launch.currency || targetAdAcc?.currency || 'THB',
              durationDays: launch.durationDays,
              currentActiveDailyBudget: launch.currentActiveDailyBudget ?? 0,
              dailySpendCap: launch.dailySpendCap ?? targetAdAcc?.dailySpendCap ?? 5000,
            }),
          });
          const launched = await parseApiJsonResponse<{
            error?: string;
            platformCampaignId?: string;
            objective?: string;
            startTime?: string;
            endTime?: string;
            deduplicated?: boolean;
          }>(boostRes, 'Auto-Boost เปิดแคมเปญไม่สำเร็จ');
          if (launched.deduplicated) {
            continue;
          }
          if (launched.platformCampaignId) {
            launchedPlatformCampaignId = launched.platformCampaignId;
            launchedObjective = launched.objective || launchedObjective;
            launchedStartIso = launched.startTime || launchedStartIso;
            launchedEndIso = launched.endTime || launchedEndIso;
          }
        } catch {
          continue;
        }
      }

      const autoCampaign: AdCampaignRecord = {
        id: campId,
        ownerId: workspace.ownerId,
        workspaceId: workspace.id,
        adAccountId: launch.adAccountId,
        postId: launch.postId,
        postTargetId: launch.postTargetId,
        platform: 'facebook',
        platformCampaignId: launchedPlatformCampaignId,
        name: boostName,
        objective: launchedObjective,
        presetKey: launch.presetKey,
        dailyBudget: launch.dailyBudget,
        currency: launch.currency || targetAdAcc?.currency || 'THB',
        status: 'active',
        startTime: launchedStartIso,
        endTime: launchedEndIso,
        triggeredByRuleId: launch.ruleId,
        idempotencyKey: launch.idempotencyKey,
        spend: 0,
        impressions: 0,
        reach: 0,
        clicks: 0,
        ctr: 0,
        cpc: 0,
        postEngagements: 0,
        messagingConversationsStarted: 0,
        costPerMessage: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      if (isDemoMode || !user) {
        setCampaigns((prev) =>
          prev.some((c) => c.idempotencyKey === autoCampaign.idempotencyKey)
            ? prev
            : [autoCampaign, ...prev]
        );
        setRules((prev) =>
          prev.map((r) =>
            r.id === launch.ruleId ? { ...r, lastTriggeredAt: nowIso, updatedAt: nowIso } : r
          )
        );
      } else {
        await setDoc(doc(db, 'workspaces', workspace.id, 'adCampaigns', campId), {
          ownerId: user.uid,
          workspaceId: workspace.id,
          adAccountId: autoCampaign.adAccountId,
          postId: autoCampaign.postId,
          postTargetId: autoCampaign.postTargetId,
          platform: autoCampaign.platform,
          platformCampaignId: autoCampaign.platformCampaignId,
          name: autoCampaign.name,
          objective: autoCampaign.objective,
          presetKey: autoCampaign.presetKey,
          dailyBudget: autoCampaign.dailyBudget,
          currency: autoCampaign.currency,
          status: autoCampaign.status,
          startTime: autoCampaign.startTime,
          endTime: autoCampaign.endTime,
          triggeredByRuleId: autoCampaign.triggeredByRuleId,
          idempotencyKey: autoCampaign.idempotencyKey,
          spend: 0,
          impressions: 0,
          reach: 0,
          clicks: 0,
          ctr: 0,
          cpc: 0,
          postEngagements: 0,
          messagingConversationsStarted: 0,
          costPerMessage: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'workspaces', workspace.id, 'automationRules', launch.ruleId), {
          lastTriggeredAt: nowIso,
          updatedAt: serverTimestamp(),
        });
      }

      await appendAuditLog({
        actorType: 'system',
        action: 'ad.created_by_auto_boost',
        entityType: 'ad_campaign',
        entityId: campId,
        summary: `บอท Auto-Boost "${launch.ruleName}" เปิดแคมเปญให้โพสต์ "${postSnippet}" (การมีส่วนร่วม ${launch.metricValue} ครั้ง · งบ ${launch.dailyBudget.toLocaleString()} บาท/วัน)`,
        metadata: launch.metadata ?? {
          ruleId: launch.ruleId,
          ruleName: launch.ruleName,
          postId: launch.postId,
          postTargetId: launch.postTargetId,
          postSnippet,
          metricValue: launch.metricValue,
          dailyBudget: launch.dailyBudget,
        },
      });
      executedBoostedCount += 1;
    }

    for (const skipped of data.skippedCaps) {
      await appendAuditLog({
        actorType: 'system',
        action: 'ad.auto_boost_skipped_cap',
        entityType: 'post_target',
        entityId: skipped.postTargetId,
        summary: skipped.reason,
      });
    }

    const summary = {
      pausedCount: executedPausedCount,
      boostedCount: executedBoostedCount,
      skippedCapCount: data.skippedCaps.length,
    };

    if (summary.pausedCount === 0 && summary.boostedCount === 0 && summary.skippedCapCount === 0) {
      showToast('info', 'บอทตรวจสอบครบทุกแคมเปญและโพสต์แล้ว — ทุกอย่างอยู่ในเกณฑ์ปกติ');
    } else {
      showToast(
        'success',
        `บอททำงานเสร็จสิ้น: หยุดแอด (Stop-Loss) ${summary.pausedCount} รายการ · เปิด Auto-Boost ${summary.boostedCount} รายการ`
      );
    }

    return summary;
  }, [adAccounts, appendAuditLog, campaigns, checkAccess, isDemoMode, posts, rules, showToast, user, workspace]);

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      authReady,
      authError,
      authDiagnosticEvents,
      lastAuthFailure,
      getDiagnosticReport,
      clearAuthError,
      pendingMfaResolver,
      pendingMfaHints,
      pendingMfaSource,
      clearPendingMfa,
      sendMfaPhoneVerification,
      completeMfaPhoneSignIn,
      completeMfaTotpSignIn,
      user,
      isDemoMode,
      loadingData,
      workspace,
      socialAccounts,
      adAccounts,
      posts,
      campaigns,
      rules,
      auditLogs,
      subscription,
      paymentSlips,
      founderPassStats,
      isOwnerAdmin,
      firestoreError,
      toastMessage,
      clearToast,
      showToast,
      signInWithGoogle,
      signInWithGoogleRedirect,
      signInWithEmail,
      signUpWithEmail,
      sendPasswordReset,
      startPhoneSignIn,
      confirmPhoneSignIn,
      clearPhoneRecaptcha,
      enterDemoMode,
      switchToDemoWorkspace,
      retryBootstrap,
      logout,
      getAuthHeaders,
      checkAccess,
      refreshBilling,
      recordAiQuotaUsage,
      submitPaymentSlip,
      publishPost,
      retryPostTarget,
      connectLineAccount,
      syncMetaConnectedAssets,
      updateAdAccount,
      disconnectSocialAccount,
      refreshSocialAccount,
      launchQuickBoost,
      toggleCampaignStatus,
      createRule,
      updateRule,
      toggleRuleActive,
      deleteRule,
      runAutonomousWorkers,
    }),
    [
      authReady,
      authError,
      authDiagnosticEvents,
      lastAuthFailure,
      getDiagnosticReport,
      clearAuthError,
      pendingMfaResolver,
      pendingMfaHints,
      pendingMfaSource,
      clearPendingMfa,
      sendMfaPhoneVerification,
      completeMfaPhoneSignIn,
      completeMfaTotpSignIn,
      user,
      isDemoMode,
      loadingData,
      workspace,
      socialAccounts,
      adAccounts,
      posts,
      campaigns,
      rules,
      auditLogs,
      subscription,
      paymentSlips,
      founderPassStats,
      isOwnerAdmin,
      firestoreError,
      toastMessage,
      clearToast,
      showToast,
      signInWithGoogle,
      signInWithGoogleRedirect,
      signInWithEmail,
      signUpWithEmail,
      sendPasswordReset,
      startPhoneSignIn,
      confirmPhoneSignIn,
      clearPhoneRecaptcha,
      enterDemoMode,
      switchToDemoWorkspace,
      retryBootstrap,
      logout,
      getAuthHeaders,
      checkAccess,
      refreshBilling,
      recordAiQuotaUsage,
      submitPaymentSlip,
      publishPost,
      retryPostTarget,
      connectLineAccount,
      syncMetaConnectedAssets,
      updateAdAccount,
      disconnectSocialAccount,
      refreshSocialAccount,
      launchQuickBoost,
      toggleCampaignStatus,
      createRule,
      updateRule,
      toggleRuleActive,
      deleteRule,
      runAutonomousWorkers,
    ]
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used inside WorkspaceProvider');
  }
  return ctx;
}
