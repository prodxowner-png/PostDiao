import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import { encryptToken, decryptToken } from './src/lib/crypto';
import {
  GeminiCaptionError,
  generateCaptionsInputSchema,
  generatePlatformCaptions,
  generateTrendingHashtags,
  generateTrendingHashtagsInputSchema,
  getGeminiRuntimeStatus,
  isGeminiApiKeyConfigured,
  logGeminiStartupCheck,
  mapGeminiErrorToThai,
} from './src/lib/ai/caption-generator';
import { fetchLineAccountAndQuota, publishToLineBroadcast } from './src/lib/platforms/line';
import { publishToFacebookPage } from './src/lib/platforms/facebook';
import { publishToInstagramBusiness } from './src/lib/platforms/instagram';
import {
  createQuickBoostCampaign,
  fetchMetaConnectedAssets,
  normalizeObjectStoryId,
  toMinorCurrencyUnit,
  updateCampaignStatus,
} from './src/lib/platforms/meta-ads';
import { createPostRequestSchema } from './src/lib/posts/validation';
import {
  automationRuleInputSchema,
  checkDailySpendCap,
  evaluateStopLossRule,
  stopLossRuleSchema,
  autoBoostRuleSchema,
} from './src/lib/ads/rule-schemas';
import fs from 'node:fs';
import firebaseConfig from './firebase-applet-config.json';
import { getAdPreset } from './src/lib/ads/presets';
import {
  FOUNDER_PASS_MAX_SEATS,
  type PaidPlanCode,
} from './src/lib/billing/plans';
import {
  generatePromptPayQrForPlan,
  isAdminEmail,
} from './src/lib/billing/promptpay';
import {
  checkServerWorkspaceAccess,
  createPaymentSlipRecord,
  getFounderPassStats,
  getOrCreateWorkspaceSubscription,
  incrementServerAiQuota,
  listAllPaymentSlips,
  listWorkspacePaymentSlips,
  reviewPaymentSlipRecord,
} from './src/lib/billing/server-store';
import {
  getFirebaseBillingStatus,
  submitFirebasePaymentSlip,
  createPaymentSlipSignedUrl,
  listFirebasePaymentSlips,
  getFirebaseFounderPassStats,
  reserveFirebaseAiQuota,
  finalizeFirebaseAiQuota,
  reviewFirebasePaymentSlip,
} from './src/lib/billing/supabase-store';
import {
  approveAdminPaymentSlipAtomic,
  cancelAdminPostJob,
  claimInitialOwnerAdmin,
  clearOrDeleteSystemSecret,
  createAdminAiPrompt,
  createAdminPlan,
  createAdminPostJob,
  createAdminProfile,
  createAdminPromoCode,
  createAdminSystemSecret,
  deleteAdminAiPrompt,
  deleteAdminPlan,
  deleteAdminPostJob,
  deleteAdminProfile,
  deleteAdminPromoCode,
  getAdminDashboardStats,
  getSystemSettingValue,
  hasActiveOwnerAdmin,
  isProfileOwnerAdminByEmail,
  listAdminAiPrompts,
  listAdminPaymentSlips,
  listAdminPlans,
  listAdminPostJobs,
  listAdminProfiles,
  listAdminPromoCodes,
  listAdminSystemSecrets,
  listAdminSystemSettings,
  recordPublishedPostToAdminQueue,
  rejectAdminPaymentSlip,
  retryAdminPostJob,
  revealSystemSecretPlaintext,
  updateAdminAiPrompt,
  updateAdminPlan,
  updateAdminPostJob,
  updateAdminProfile,
  updateAdminPromoCode,
  updateAdminSystemSecret,
  updateAdminSystemSetting,
} from './src/lib/admin/store';
import { listAdminAuditLogs } from './src/lib/admin/audit';
import { getRuntimeSecretSync, invalidateSecretCache } from './src/lib/security/runtime-secrets';
import { testSystemSecretConnection } from './src/lib/security/test-secret';
import {
  executeInngestPublishingJob,
  globalAdLaunchIdempotencyRegistry,
  resolveAdLaunchIdempotencyKey,
} from './src/lib/audit/workflow-integrity';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Server-side encrypted token vault (AES-256-GCM). Never exposed to client responses or Firestore.
const encryptedTokenVault = new Map<string, string>();
const oauthStateStore = new Map<string, { createdAt: number }>();
let latestMetaSyncedAssets: {
  syncedAt: string;
  tokenExpiresAt: string;
  socialAccounts: Array<{
    platform: 'facebook' | 'instagram';
    platformAccountId: string;
    accountName: string;
    avatarUrl: string;
  }>;
  adAccounts: Array<{
    platformAdAccountId: string;
    accountName: string;
    currency: string;
    accountStatus: number;
  }>;
} | null = null;

const META_SCOPES = [
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_posts',
  'instagram_basic',
  'instagram_content_publish',
  'ads_read',
  'ads_management',
  'business_management',
].join(',');

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'postdiao' });
  });

  // Helper: Verify Firebase ID token via Identity Toolkit for server-side Admin checks
  const firebaseApiKey = (() => {
    try {
      const raw = fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf-8');
      const parsed = JSON.parse(raw) as { apiKey?: string };
      return parsed.apiKey || '';
    } catch {
      return '';
    }
  })();

  type AiWorkspaceAuthResult =
    | { ok: true; uid: string; demo: boolean }
    | { ok: false; status: 401 | 403 | 503; code: string; message: string };

  /** Verify Firebase ID token and prove workspace ownership through the user's
   *  own Firestore security-rule-authorized read. Never trust workspaceId alone.
   */
  async function authenticateAiWorkspace(
    req: express.Request,
    workspaceId: string | undefined
  ): Promise<AiWorkspaceAuthResult> {
    const authHeader = String(req.headers.authorization || '').trim();
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

    if (!idToken) {
      const demoWorkspaceId = typeof workspaceId === 'string' ? workspaceId.trim() : '';
      if (req.headers['x-demo-mode'] === '1' &&
          (demoWorkspaceId === 'ws_demo_postdiao' || demoWorkspaceId === 'ws_demo_matchacraft')) {
        return { ok: true, uid: 'demo', demo: true };
      }
      return { ok: false, status: 401, code: 'auth_required', message: 'กรุณาเข้าสู่ระบบก่อนใช้งาน AI' };
    }

    if (!firebaseApiKey || !workspaceId) {
      return { ok: false, status: 403, code: 'workspace_required', message: 'ไม่พบ Workspace ที่ต้องการใช้งาน' };
    }

    try {
      const lookup = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
        }
      );
      if (!lookup.ok) {
        return { ok: false, status: 401, code: 'invalid_auth_token', message: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่' };
      }
      const identity = (await lookup.json()) as { users?: Array<{ localId?: string; emailVerified?: boolean }> };
      const user = identity.users?.[0];
      if (!user?.localId) {
        return { ok: false, status: 401, code: 'invalid_auth_token', message: 'ไม่สามารถยืนยันตัวตนได้ กรุณาเข้าสู่ระบบใหม่' };
      }

      const projectId = firebaseConfig.projectId;
      const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
      const documentPath = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents/workspaces/${encodeURIComponent(workspaceId)}`;
      const workspaceResponse = await fetch(documentPath, {
        headers: { Authorization: `Bearer ${idToken}`, Accept: 'application/json' },
      });
      if (workspaceResponse.status === 404 || workspaceResponse.status === 403) {
        return { ok: false, status: 403, code: 'workspace_access_denied', message: 'คุณไม่มีสิทธิ์ใช้งาน Workspace นี้' };
      }
      if (!workspaceResponse.ok) {
        return { ok: false, status: 503, code: 'workspace_verification_unavailable', message: 'ไม่สามารถตรวจสอบสิทธิ์ Workspace ได้ กรุณาลองใหม่' };
      }
      const document = (await workspaceResponse.json()) as { fields?: { ownerId?: { stringValue?: string } } };
      if (document.fields?.ownerId?.stringValue !== user.localId) {
        return { ok: false, status: 403, code: 'workspace_access_denied', message: 'คุณไม่มีสิทธิ์ใช้งาน Workspace นี้' };
      }
      return { ok: true, uid: user.localId, demo: false };
    } catch {
      return { ok: false, status: 503, code: 'auth_verification_unavailable', message: 'ระบบตรวจสอบตัวตนขัดข้อง กรุณาลองใหม่' };
    }
  }

  async function resolveVerifiedAdmin(req: express.Request): Promise<{
    isAdmin: boolean;
    email: string | null;
    uid: string | null;
    isDemoAdmin: boolean;
  }> {
    const authHeader = String(req.headers.authorization || '').trim();
    if (authHeader.startsWith('Bearer ') && firebaseApiKey) {
      const idToken = authHeader.slice(7).trim();
      if (idToken.length > 20) {
        try {
          const verifyRes = await fetch(
            `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ idToken }),
            }
          );
          if (verifyRes.ok) {
            const verifyJson = (await verifyRes.json()) as {
              users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
            };
            const fbUser = verifyJson.users?.[0];
            if (fbUser?.email && fbUser.emailVerified) {
              return {
                isAdmin: isAdminEmail(fbUser.email),
                email: fbUser.email,
                uid: fbUser.localId ?? null,
                isDemoAdmin: false,
              };
            }
          }
        } catch {
          return { isAdmin: false, email: null, uid: null, isDemoAdmin: false };
        }
      }
      return { isAdmin: false, email: null, uid: null, isDemoAdmin: false };
    }

    // Preview Demo Mode allows testing /admin/payments against demo slips only
    if (req.headers['x-demo-mode'] === '1') {
      return {
        isAdmin: true,
        email: 'demo-owner@postdiao.app',
        uid: 'demo',
        isDemoAdmin: true,
      };
    }

    return { isAdmin: false, email: null, uid: null, isDemoAdmin: false };
  }

  // 1a. Non-secret Gemini AI configuration status (for fail-fast UI warning if GEMINI_API_KEY is missing)
  app.get('/api/ai/status', (_req, res) => {
    const status = getGeminiRuntimeStatus();
    return res.json({
      configured: status.apiKeyConfigured,
      model: status.resolvedModel,
      modelAdjusted: status.modelAdjusted,
      message: status.missingKeyMessage,
    });
  });

  // 1b. Gemini AI Thai Social Commerce Caption Adapter (server-side only + workspace access & quota guard)
  app.post('/api/ai/generate-captions', async (req, res) => {
    const workspaceId =
      typeof req.body?.workspaceId === 'string' ? req.body.workspaceId.trim() : undefined;
    const identity = await authenticateAiWorkspace(req, workspaceId);
    if (!identity.ok) {
      return res.status(identity.status).json({ error: identity.message, code: identity.code });
    }
    if (!isGeminiApiKeyConfigured(process.env.GEMINI_API_KEY)) {
      console.warn(
        '[PostDiao][System Log] Blocked /api/ai/generate-captions because GEMINI_API_KEY is not configured.'
      );
      return res.status(503).json({
        error:
          'ยังไม่ได้ตั้งค่า GEMINI_API_KEY ในสภาพแวดล้อมปัจจุบัน กรุณาตรวจสอบใน Settings > Secrets',
        code: 'gemini_api_key_missing',
      });
    }

    const parsed = generateCaptionsInputSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'ข้อมูลสินค้าไม่ถูกต้อง',
      });
    }

    let quotaReservationId: string | null = null;
    if (identity.demo) {
      const access = checkServerWorkspaceAccess(workspaceId, 'ai_generation');
      if (!access.allowed) {
        return res.status(402).json({
          error: access.message ?? 'แพ็กเกจหรือโควตา AI ของคุณไม่สามารถใช้งานต่อได้',
          code: access.reason ?? 'subscription_expired',
        });
      }
    } else {
      try {
        const reservation = await reserveFirebaseAiQuota({
          firebaseWorkspaceId: workspaceId!,
          firebaseOwnerUid: identity.uid,
          workspaceName: String(req.body?.workspaceName ?? 'PostDiao Store'),
          requestKey: String(req.get('Idempotency-Key') || randomUUID()),
        });
        if (reservation.idempotent === true) {
          return res.status(409).json({ error: 'คำขอนี้ถูกส่งไปแล้วหรือกำลังประมวลผล กรุณาใช้ Request ID ใหม่สำหรับงานใหม่', code: 'idempotency_key_reused' });
        }
        if (reservation.idempotent === true) {
          return res.status(409).json({ error: 'คำขอนี้ถูกส่งไปแล้วหรือกำลังประมวลผล กรุณาใช้ Request ID ใหม่สำหรับงานใหม่', code: 'idempotency_key_reused' });
        }
        const reservationRow = reservation.reservation as Record<string, unknown> | undefined;
        quotaReservationId = reservationRow?.id ? String(reservationRow.id) : null;
        if (!quotaReservationId) throw new Error('AI quota reservation ID missing');
      } catch (error) {
        const message = error instanceof Error ? error.message : '';
        const isQuota = message.includes('ai_quota_exceeded') || message.includes('subscription_expired');
        return res.status(isQuota ? 402 : 503).json({
          error: isQuota ? 'แพ็กเกจหรือโควตา AI ของคุณไม่สามารถใช้งานต่อได้' : 'ไม่สามารถจอง AI quota จากฐานข้อมูลได้',
          code: isQuota ? 'ai_quota_exceeded' : 'billing_unavailable',
        });
      }
    }

    try {
      const captions = await generatePlatformCaptions(parsed.data);
      if (quotaReservationId) {
        const finalized = await finalizeFirebaseAiQuota(quotaReservationId, 'consume');
        const quota = finalized.subscription as Record<string, unknown> | undefined;
        return res.json({
          ...captions,
          aiQuota: { used: Number(quota?.ai_quota_used ?? 0), limit: Number(quota?.ai_quota_limit ?? 0) },
        });
      }
      const updatedSub = incrementServerAiQuota(workspaceId);
      return res.json({
        ...captions,
        aiQuota: { used: updatedSub.aiQuotaUsed, limit: updatedSub.aiQuotaLimit },
      });
    } catch (err) {
      if (quotaReservationId) {
        await finalizeFirebaseAiQuota(quotaReservationId, 'release').catch((releaseError) =>
          console.error('[PostDiao][Billing] AI quota release failed:', releaseError)
        );
      }
      const statusCode = err instanceof GeminiCaptionError ? err.statusCode : 503;
      const code = err instanceof GeminiCaptionError ? err.code : 'gemini_error';
      return res.status(statusCode).json({
        error: mapGeminiErrorToThai(err),
        code,
      });
    }
  });

  // 1c. Gemini AI Trending Hashtag Generator (server-side only + workspace access & quota guard)
  app.post('/api/ai/generate-hashtags', async (req, res) => {
    const workspaceId =
      typeof req.body?.workspaceId === 'string' ? req.body.workspaceId.trim() : undefined;
    const identity = await authenticateAiWorkspace(req, workspaceId);
    if (!identity.ok) {
      return res.status(identity.status).json({ error: identity.message, code: identity.code });
    }
    const effectiveGeminiKey =
      getRuntimeSecretSync('GEMINI_API_KEY') ?? process.env.GEMINI_API_KEY;
    if (!isGeminiApiKeyConfigured(effectiveGeminiKey)) {
      console.warn(
        '[PostDiao][System Log] Blocked /api/ai/generate-hashtags because GEMINI_API_KEY is not configured.'
      );
      return res.status(503).json({
        error:
          'ยังไม่ได้ตั้งค่า GEMINI_API_KEY ในสภาพแวดล้อมปัจจุบัน กรุณาตรวจสอบใน Settings > Secrets',
        code: 'gemini_api_key_missing',
      });
    }

    const parsed = generateTrendingHashtagsInputSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'ข้อมูลสินค้าไม่ถูกต้อง',
      });
    }

    let quotaReservationId: string | null = null;
    if (identity.demo) {
      const access = checkServerWorkspaceAccess(workspaceId, 'ai_generation');
      if (!access.allowed) {
        return res.status(402).json({
          error: access.message ?? 'แพ็กเกจหรือโควตา AI ของคุณไม่สามารถใช้งานต่อได้',
          code: access.reason ?? 'subscription_expired',
        });
      }
    } else {
      try {
        const reservation = await reserveFirebaseAiQuota({
          firebaseWorkspaceId: workspaceId!,
          firebaseOwnerUid: identity.uid,
          workspaceName: String(req.body?.workspaceName ?? 'PostDiao Store'),
          requestKey: String(req.get('Idempotency-Key') || randomUUID()),
        });
        const reservationRow = reservation.reservation as Record<string, unknown> | undefined;
        quotaReservationId = reservationRow?.id ? String(reservationRow.id) : null;
        if (!quotaReservationId) throw new Error('AI quota reservation ID missing');
      } catch (error) {
        const message = error instanceof Error ? error.message : '';
        const isQuota = message.includes('ai_quota_exceeded') || message.includes('subscription_expired');
        return res.status(isQuota ? 402 : 503).json({
          error: isQuota ? 'แพ็กเกจหรือโควตา AI ของคุณไม่สามารถใช้งานต่อได้' : 'ไม่สามารถจอง AI quota จากฐานข้อมูลได้',
          code: isQuota ? 'ai_quota_exceeded' : 'billing_unavailable',
        });
      }
    }

    try {
      const result = await generateTrendingHashtags(parsed.data);
      if (quotaReservationId) {
        const finalized = await finalizeFirebaseAiQuota(quotaReservationId, 'consume');
        const quota = finalized.subscription as Record<string, unknown> | undefined;
        return res.json({
          ...result,
          aiQuota: { used: Number(quota?.ai_quota_used ?? 0), limit: Number(quota?.ai_quota_limit ?? 0) },
        });
      }
      const updatedSub = incrementServerAiQuota(workspaceId);
      return res.json({
        ...result,
        aiQuota: { used: updatedSub.aiQuotaUsed, limit: updatedSub.aiQuotaLimit },
      });
    } catch (err) {
      if (quotaReservationId) {
        await finalizeFirebaseAiQuota(quotaReservationId, 'release').catch((releaseError) =>
          console.error('[PostDiao][Billing] AI quota release failed:', releaseError)
        );
      }
      const statusCode = err instanceof GeminiCaptionError ? err.statusCode : 503;
      const code = err instanceof GeminiCaptionError ? err.code : 'gemini_error';
      return res.status(statusCode).json({
        error: mapGeminiErrorToThai(err),
        code,
      });
    }
  });

  // 2. Meta OAuth Start (CSRF state cookie)
  app.get('/api/oauth/meta/start', (req, res) => {
    const appId = process.env.META_APP_ID?.trim();
    const appUrl = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');

    if (!appId) {
      return res.status(400).json({
        error:
          'ยังไม่ได้ตั้งค่า META_APP_ID และ META_APP_SECRET ใน Settings > Secrets ของโปรเจกต์ — คุณสามารถใช้งานบัญชีสาธิตหรือเพิ่มคีย์ Meta App เพื่อเชื่อมต่อเพจจริงได้',
      });
    }

    const state = randomBytes(24).toString('hex');
    oauthStateStore.set(state, { createdAt: Date.now() });

    const redirectUri = `${appUrl}/api/oauth/meta/callback`;
    const oauthUrl = new URL('https://www.facebook.com/v21.0/dialog/oauth');
    oauthUrl.searchParams.set('client_id', appId);
    oauthUrl.searchParams.set('redirect_uri', redirectUri);
    oauthUrl.searchParams.set('state', state);
    oauthUrl.searchParams.set('scope', META_SCOPES);
    oauthUrl.searchParams.set('response_type', 'code');

    res.setHeader(
      'Set-Cookie',
      `meta_oauth_state=${state}; HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=600`
    );

    return res.json({ url: oauthUrl.toString() });
  });

  // 3. Meta OAuth Callback (verifies CSRF state, encrypts Page & User tokens separately)
  app.get('/api/oauth/meta/callback', async (req, res) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';

    const stored = state ? oauthStateStore.get(state) : undefined;
    oauthStateStore.delete(state);

    if (!code || !stored || Date.now() - stored.createdAt > 10 * 60 * 1000) {
      return res.redirect('/?view=connections&meta_error=invalid_state');
    }

    const appId = process.env.META_APP_ID?.trim();
    const appSecret = process.env.META_APP_SECRET?.trim();
    const appUrl = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');

    if (!appId || !appSecret) {
      return res.redirect('/?view=connections&meta_error=missing_config');
    }

    try {
      const redirectUri = `${appUrl}/api/oauth/meta/callback`;
      const shortUrl = new URL('https://graph.facebook.com/v21.0/oauth/access_token');
      shortUrl.searchParams.set('client_id', appId);
      shortUrl.searchParams.set('client_secret', appSecret);
      shortUrl.searchParams.set('redirect_uri', redirectUri);
      shortUrl.searchParams.set('code', code);

      const shortRes = await fetch(shortUrl.toString());
      const shortData = (await shortRes.json()) as { access_token?: string };
      if (!shortRes.ok || !shortData.access_token) {
        return res.redirect('/?view=connections&meta_error=token_exchange');
      }

      const longUrl = new URL('https://graph.facebook.com/v21.0/oauth/access_token');
      longUrl.searchParams.set('grant_type', 'fb_exchange_token');
      longUrl.searchParams.set('client_id', appId);
      longUrl.searchParams.set('client_secret', appSecret);
      longUrl.searchParams.set('fb_exchange_token', shortData.access_token);

      const longRes = await fetch(longUrl.toString());
      const longData = (await longRes.json()) as { access_token?: string };
      const longUserToken = longData.access_token ?? shortData.access_token;

      // Store encrypted User Token in server vault for Ad Accounts
      encryptedTokenVault.set('meta_user_latest', encryptToken(longUserToken));

      // Fetch real Facebook Pages (with separate Page Access Tokens), Instagram Business accounts, and Ad Accounts
      const tokenExpiresAt = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString();
      try {
        const assets = await fetchMetaConnectedAssets(longUserToken);
        const syncedSocials: Array<{
          platform: 'facebook' | 'instagram';
          platformAccountId: string;
          accountName: string;
          avatarUrl: string;
        }> = [];

        for (const page of assets.pages) {
          encryptedTokenVault.set(`facebook:${page.id}`, encryptToken(page.accessToken));
          syncedSocials.push({
            platform: 'facebook',
            platformAccountId: page.id,
            accountName: page.name,
            avatarUrl: page.avatarUrl,
          });
          if (page.instagramBusinessAccount) {
            encryptedTokenVault.set(
              `instagram:${page.instagramBusinessAccount.id}`,
              encryptToken(page.accessToken)
            );
            syncedSocials.push({
              platform: 'instagram',
              platformAccountId: page.instagramBusinessAccount.id,
              accountName: page.instagramBusinessAccount.name,
              avatarUrl: page.instagramBusinessAccount.avatarUrl,
            });
          }
        }

        for (const adAcc of assets.adAccounts) {
          encryptedTokenVault.set(`ad:${adAcc.id}`, encryptToken(longUserToken));
        }

        latestMetaSyncedAssets = {
          syncedAt: new Date().toISOString(),
          tokenExpiresAt,
          socialAccounts: syncedSocials,
          adAccounts: assets.adAccounts.map((a) => ({
            platformAdAccountId: a.id,
            accountName: a.name,
            currency: a.currency,
            accountStatus: a.accountStatus,
          })),
        };
      } catch {
        latestMetaSyncedAssets = {
          syncedAt: new Date().toISOString(),
          tokenExpiresAt,
          socialAccounts: [],
          adAccounts: [],
        };
      }

      return res.redirect('/?view=connections&meta=connected');
    } catch {
      return res.redirect('/?view=connections&meta_error=unexpected');
    }
  });

  // 3b. Non-secret Meta Synced Assets Snapshot (zero tokens returned to client)
  app.get('/api/oauth/meta/synced', (_req, res) => {
    if (!latestMetaSyncedAssets) {
      return res.json({ synced: false, socialAccounts: [], adAccounts: [] });
    }
    return res.json({
      synced: true,
      ...latestMetaSyncedAssets,
    });
  });

  // 4. LINE OA Token Verification & Encrypted Vault Storage
  const lineConnectSchema = z.object({
    channelAccessToken: z.string().trim().min(20, 'กรุณากรอก LINE Channel Access Token ให้ถูกต้อง'),
  });

  app.post('/api/connections/line', async (req, res) => {
    const parsed = lineConnectSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'ข้อมูล LINE OA ไม่ถูกต้อง',
      });
    }

    try {
      const info = await fetchLineAccountAndQuota(parsed.data.channelAccessToken);
      const encrypted = encryptToken(parsed.data.channelAccessToken);
      encryptedTokenVault.set(`line:${info.userId}`, encrypted);

      // Return ONLY non-sensitive metadata and quota (zero tokens in response)
      return res.json({
        account: {
          platform: 'line',
          platformAccountId: info.userId,
          accountName: info.displayName,
          avatarUrl: info.pictureUrl ?? '',
          isActive: true,
          quotaLimit: info.quotaLimit,
          quotaUsed: info.quotaUsed,
          isDemo: false,
        },
        quota: {
          type: info.quotaType,
          limit: info.quotaLimit,
          used: info.quotaUsed,
          remaining: info.quotaRemaining,
        },
      });
    } catch (err) {
      return res.status(400).json({
        error: err instanceof Error ? err.message : 'เชื่อมต่อ LINE OA ไม่สำเร็จ',
      });
    }
  });

  // 5. Omnichannel Publishing Dispatcher (Sequential Meta token decryption -> API auth -> isolated per-target execution -> Inngest error propagation & DB status updates)
  app.post('/api/posts/publish', async (req, res) => {
    const workspaceId =
      typeof req.body?.workspaceId === 'string' ? req.body.workspaceId.trim() : undefined;
    const parsed = createPostRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'ข้อมูลโพสต์ไม่ผ่านเงื่อนไขการตรวจสอบ',
      });
    }

    const { baseCaption, media, mode, scheduledAt, targets } = parsed.data;
    if (mode !== 'draft') {
      const access = checkServerWorkspaceAccess(workspaceId, 'post_publish');
      if (!access.allowed) {
        return res.status(402).json({
          error: access.message ?? 'แพ็กเกจของคุณหมดอายุแล้ว กรุณาต่ออายุที่หน้าการชำระเงิน',
          code: access.reason ?? 'subscription_expired',
        });
      }
    }

    const requestedIdempotencyKey =
      typeof req.body?.idempotency_key === 'string' && req.body.idempotency_key.trim()
        ? req.body.idempotency_key.trim()
        : typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()
          ? req.body.idempotencyKey.trim()
          : randomUUID();
    const requestedInngestRunId =
      typeof req.body?.inngest_run_id === 'string' && req.body.inngest_run_id.trim()
        ? req.body.inngest_run_id.trim()
        : typeof req.body?.inngestRunId === 'string' && req.body.inngestRunId.trim()
          ? req.body.inngestRunId.trim()
          : `inngest_run_${randomUUID().slice(0, 12)}`;
    const attempt =
      typeof req.body?.attempt === 'number' && Number.isFinite(req.body.attempt)
        ? Math.max(1, Math.floor(req.body.attempt))
        : 1;

    const executionReport = await executeInngestPublishingJob({
      inngestRunId: requestedInngestRunId,
      idempotencyKey: requestedIdempotencyKey,
      attempt,
      mode,
      scheduledAt,
      baseCaption,
      media,
      targets,
      tokenVault: encryptedTokenVault,
      adapters: {
        facebook: publishToFacebookPage,
        instagram: publishToInstagramBusiness,
        line: publishToLineBroadcast,
      },
    });

    recordPublishedPostToAdminQueue({
      userEmail: typeof req.body?.userEmail === 'string' ? req.body.userEmail : undefined,
      userName: typeof req.body?.userName === 'string' ? req.body.userName : undefined,
      contentText: baseCaption,
      mediaUrls: media.map((m) => m.url),
      platforms: targets.map((t) => (t.platform === 'line' ? 'line_oa' : t.platform)),
      status: executionReport.jobQueueStatus,
      scheduledAt: mode === 'schedule' ? scheduledAt : null,
      errorMessage: executionReport.errorMessage,
      inngestRunId: executionReport.inngestRunId,
      retryCount: Math.max(0, attempt - 1),
    });

    return res.json({
      idempotencyKey: executionReport.idempotencyKey,
      idempotency_key: executionReport.idempotencyKey,
      inngestRunId: executionReport.inngestRunId,
      inngest_run_id: executionReport.inngestRunId,
      attempt: executionReport.attempt,
      status: executionReport.status,
      scheduledAt: mode === 'schedule' ? scheduledAt : '',
      errorMessage: executionReport.errorMessage,
      results: executionReport.results,
      logs: executionReport.logs,
    });
  });

  // 6. Quick Boost Safe Launch (Enforces workspace access, idempotency_key deduplication, >= 50 THB, daily_spend_cap, minor currency units)
  const quickBoostBodySchema = z.object({
    workspaceId: z.string().trim().optional(),
    idempotencyKey: z.string().trim().min(1).max(200).optional(),
    idempotency_key: z.string().trim().min(1).max(200).optional(),
    inngestRunId: z.string().trim().min(1).max(128).optional(),
    inngest_run_id: z.string().trim().min(1).max(128).optional(),
    platformAdAccountId: z.string().min(1),
    pageId: z.string().min(1),
    platformPostId: z.string().min(1),
    campaignName: z.string().trim().min(2).max(160),
    presetKey: z.enum(['messages', 'engagement', 'local_awareness']),
    dailyBudget: z.number().min(50, 'งบประมาณโฆษณาขั้นต่ำ 50 บาทต่อวัน'),
    currency: z.string().default('THB'),
    durationDays: z.number().int().min(1).max(30),
    currentActiveDailyBudget: z.number().min(0),
    dailySpendCap: z.number().min(50),
    geoLocation: z
      .object({
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
        radiusKm: z.number().min(1).max(80),
      })
      .optional(),
  });

  app.post('/api/ads/quick-boost', async (req, res) => {
    const parsed = quickBoostBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'ข้อมูลแคมเปญไม่ถูกต้อง',
      });
    }

    const data = parsed.data;
    const access = checkServerWorkspaceAccess(data.workspaceId, 'post_publish');
    if (!access.allowed) {
      return res.status(402).json({
        error: access.message ?? 'แพ็กเกจของคุณหมดอายุแล้ว กรุณาต่ออายุก่อนเปิดแคมเปญโฆษณา',
        code: access.reason ?? 'subscription_expired',
      });
    }

    const canonicalIdempotencyKey = resolveAdLaunchIdempotencyKey({
      idempotencyKey: data.idempotencyKey,
      idempotency_key: data.idempotency_key,
      workspaceId: data.workspaceId,
      platformAdAccountId: data.platformAdAccountId,
      pageId: data.pageId,
      platformPostId: data.platformPostId,
      presetKey: data.presetKey,
      dailyBudget: data.dailyBudget,
      durationDays: data.durationDays,
    });

    // Idempotency Guard: If this exact idempotency_key already succeeded, return the existing campaign without re-charging budget or creating a duplicate campaign!
    const existingLaunch = globalAdLaunchIdempotencyRegistry.getSucceeded(canonicalIdempotencyKey);
    if (existingLaunch) {
      return res.status(200).json(existingLaunch);
    }

    const capCheck = checkDailySpendCap({
      currentActiveDailyBudget: data.currentActiveDailyBudget,
      newDailyBudget: data.dailyBudget,
      dailySpendCap: data.dailySpendCap,
    });

    if (!capCheck.allowed) {
      return res.status(400).json({
        error: `งบรวมต่อวัน (${capCheck.projectedTotal.toLocaleString()} บาท) เกินเพดานที่ตั้งไว้ (${data.dailySpendCap.toLocaleString()} บาท) — คงเหลือวงเงินเพิ่มได้ ${capCheck.remaining.toLocaleString()} บาท`,
      });
    }

    const minorBudget = toMinorCurrencyUnit(data.dailyBudget, data.currency);
    const objectStoryId = normalizeObjectStoryId(data.pageId, data.platformPostId);
    const preset = getAdPreset(data.presetKey);

    const encryptedUserToken =
      encryptedTokenVault.get(`ad:${data.platformAdAccountId}`) ??
      encryptedTokenVault.get('meta_user_latest');

    try {
      const envelope = await globalAdLaunchIdempotencyRegistry.executeIdempotentLaunch({
        idempotencyKey: canonicalIdempotencyKey,
        inngestRunId: data.inngest_run_id ?? data.inngestRunId,
        launcher: async () => {
          if (encryptedUserToken) {
            const userAccessToken = decryptToken(encryptedUserToken);
            if (!userAccessToken || userAccessToken.trim().length < 8) {
              throw new Error('Meta Ad Account access token is empty or invalid after decryption');
            }
            const launched = await createQuickBoostCampaign({
              platformAdAccountId: data.platformAdAccountId,
              userAccessToken: userAccessToken.trim(),
              pageId: data.pageId,
              platformPostId: data.platformPostId,
              campaignName: data.campaignName,
              presetKey: data.presetKey,
              dailyBudget: data.dailyBudget,
              currency: data.currency,
              durationDays: data.durationDays,
              geoLocation: data.geoLocation,
            });
            return {
              ...launched,
              dailyBudgetMinor: minorBudget,
              objectStoryId,
              mode: 'live' as const,
            };
          }

          const now = new Date();
          const endTime = new Date(
            now.getTime() + data.durationDays * 24 * 60 * 60 * 1000
          ).toISOString();

          return {
            platformCampaignId: `2385${Date.now().toString().slice(-10)}`,
            platformAdSetId: `2386${Date.now().toString().slice(-10)}`,
            platformCreativeId: `2387${Date.now().toString().slice(-10)}`,
            platformAdId: `2388${Date.now().toString().slice(-10)}`,
            objective: preset.objective,
            startTime: now.toISOString(),
            endTime,
            dailyBudgetMinor: minorBudget,
            objectStoryId,
            mode: 'sandbox' as const,
          };
        },
      });

      return res.status(envelope.deduplicated ? 200 : 201).json(envelope);
    } catch (err) {
      return res.status(503).json({
        error: err instanceof Error ? err.message : 'เปิดแคมเปญโฆษณาไม่สำเร็จ',
        idempotencyKey: canonicalIdempotencyKey,
        idempotency_key: canonicalIdempotencyKey,
      });
    }
  });

  // 7. Campaign Status Toggle (ACTIVE / PAUSED)
  app.patch('/api/ads/campaigns/:platformCampaignId/status', async (req, res) => {
    const status = req.body?.status === 'active' ? 'ACTIVE' : req.body?.status === 'paused' ? 'PAUSED' : null;
    if (!status) {
      return res.status(400).json({ error: 'สถานะไม่ถูกต้อง' });
    }

    const platformAdAccountId =
      typeof req.body?.platformAdAccountId === 'string'
        ? req.body.platformAdAccountId.trim()
        : '';
    const encryptedUserToken =
      (platformAdAccountId ? encryptedTokenVault.get(`ad:${platformAdAccountId}`) : undefined) ??
      encryptedTokenVault.get('meta_user_latest');

    if (encryptedUserToken) {
      try {
        await updateCampaignStatus(
          req.params.platformCampaignId,
          status,
          decryptToken(encryptedUserToken)
        );
      } catch (err) {
        return res.status(503).json({
          error: err instanceof Error ? err.message : 'เปลี่ยนสถานะแคมเปญบน Meta ไม่สำเร็จ',
        });
      }
    }

    return res.json({
      ok: true,
      status: status.toLowerCase(),
      mode: encryptedUserToken ? 'live' : 'sandbox',
    });
  });

  // 7b. Update Automation Rule (PATCH /api/ads/rules/:id)
  app.patch('/api/ads/rules/:id', (req, res) => {
    const ruleId = String(req.params.id ?? '').trim();
    if (!ruleId || !/^[a-zA-Z0-9_-]{1,128}$/.test(ruleId)) {
      return res.status(400).json({ error: 'รหัสกฎอัตโนมัติไม่ถูกต้อง' });
    }

    const parsed = automationRuleInputSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'ข้อมูลกฎอัตโนมัติไม่ถูกต้อง',
      });
    }

    return res.json({
      ok: true,
      id: ruleId,
      rule: parsed.data,
      updatedAt: new Date().toISOString(),
    });
  });

  // 8. Autonomous Worker Evaluator (Stop-Loss & Auto-Boost Engine + checkWorkspaceAccess guard)
  app.post('/api/ads/evaluate-workers', (req, res) => {
    const workspaceId =
      typeof req.body?.workspaceId === 'string' ? req.body.workspaceId.trim() : undefined;
    const access = checkServerWorkspaceAccess(workspaceId, 'bot_worker');
    if (!access.allowed) {
      return res.status(402).json({
        error: access.message ?? 'แพ็กเกจของคุณหมดอายุแล้ว กรุณาต่ออายุเพื่อให้บอททำงานต่อ',
        code: access.reason ?? 'subscription_expired',
      });
    }

    const campaigns = Array.isArray(req.body?.campaigns) ? req.body.campaigns : [];
    const rules = Array.isArray(req.body?.rules) ? req.body.rules : [];
    const posts = Array.isArray(req.body?.posts) ? req.body.posts : [];
    const adAccounts = Array.isArray(req.body?.adAccounts) ? req.body.adAccounts : [];

    const pausedCampaignIds: Array<{
      campaignId: string;
      platformCampaignId: string;
      adAccountId: string;
      ruleId: string;
      ruleName: string;
      reason: string;
    }> = [];
    const autoBoostLaunches: Array<{
      ruleId: string;
      ruleName: string;
      postId: string;
      postTargetId: string;
      pageId: string;
      platformPostId: string;
      postSnippet: string;
      adAccountId: string;
      platformAdAccountId: string;
      currency: string;
      dailySpendCap: number;
      currentActiveDailyBudget: number;
      presetKey: 'messages' | 'engagement' | 'local_awareness';
      dailyBudget: number;
      durationDays: number;
      idempotencyKey: string;
      metricValue: number;
      metadata: {
        ruleId: string;
        ruleName: string;
        postId: string;
        postTargetId: string;
        postSnippet: string;
        metricValue: number;
        dailyBudget: number;
      };
    }> = [];
    const skippedCaps: Array<{ ruleName: string; postTargetId: string; postSnippet: string; reason: string }> = [];

    const existingIdempotencyKeys = new Set<string>(
      campaigns
        .map((c: { idempotencyKey?: string; idempotency_key?: string }) =>
          String(c.idempotency_key ?? c.idempotencyKey ?? '').trim()
        )
        .filter(Boolean)
    );

    // Evaluate Stop-Loss Rules (with min_spend gate)
    for (const rawRule of rules) {
      if (!rawRule?.isActive) continue;
      if (rawRule.ruleType === 'stop_loss') {
        const parsed = stopLossRuleSchema.safeParse({
          name: rawRule.name,
          rule_type: 'stop_loss',
          is_active: rawRule.isActive,
          conditions: rawRule.conditions,
          action: rawRule.action,
        });
        if (!parsed.success) continue;

        for (const camp of campaigns) {
          if (camp.status !== 'active') continue;
          const result = evaluateStopLossRule(parsed.data.conditions, {
            spend: Number(camp.spend ?? 0),
            cpc: Number(camp.cpc ?? 0),
            cost_per_message:
              Number(camp.messagingConversationsStarted ?? 0) > 0
                ? Number(camp.costPerMessage ?? 0)
                : null,
          });
          if (result.triggered) {
            pausedCampaignIds.push({
              campaignId: String(camp.id),
              platformCampaignId: String(camp.platformCampaignId ?? ''),
              adAccountId: String(camp.adAccountId ?? ''),
              ruleId: String(rawRule.id),
              ruleName: parsed.data.name,
              reason: result.reason,
            });
          }
        }
      }

      if (rawRule.ruleType === 'auto_boost') {
        const parsed = autoBoostRuleSchema.safeParse({
          name: rawRule.name,
          rule_type: 'auto_boost',
          is_active: rawRule.isActive,
          conditions: rawRule.conditions,
          action: rawRule.action,
        });
        if (!parsed.success) continue;

        const targetAdAccount = adAccounts.find(
          (a: { id?: string; isActive?: boolean }) =>
            a.id === parsed.data.action.ad_account_id && a.isActive
        );
        if (!targetAdAccount) continue;

        let activeBudget = campaigns
          .filter(
            (c: { adAccountId?: string; status?: string }) =>
              c.adAccountId === targetAdAccount.id && c.status === 'active'
          )
          .reduce((sum: number, c: { dailyBudget?: number }) => sum + Number(c.dailyBudget ?? 0), 0);

        const nowMs = Date.now();
        const lookbackMs = parsed.data.conditions.lookback_hours * 3600_000;

        for (const post of posts) {
          for (const target of post.targets ?? []) {
            if (target.platform !== 'facebook' || target.status !== 'published') continue;
            const idempotencyKey = `autoboost_${rawRule.id}_${target.id}`;
            if (
              existingIdempotencyKeys.has(idempotencyKey) ||
              globalAdLaunchIdempotencyRegistry.hasSucceeded(idempotencyKey)
            ) {
              continue;
            }

            if (target.publishedAt) {
              const publishedMs = new Date(String(target.publishedAt)).getTime();
              if (!Number.isNaN(publishedMs) && nowMs - publishedMs > lookbackMs) {
                continue;
              }
            }

            const likes = Number(target.organicLikes ?? 0);
            const comments = Number(target.organicComments ?? 0);
            const shares = Number(target.organicShares ?? 0);
            const metricValue =
              parsed.data.conditions.metric === 'likes'
                ? likes
                : parsed.data.conditions.metric === 'comments'
                  ? comments
                  : likes + comments + shares;

            if (metricValue < parsed.data.conditions.threshold) continue;

            const rawCaption = String(target.customCaption || post.baseCaption || 'โพสต์ Facebook')
              .replace(/\s+/g, ' ')
              .trim();
            const postSnippet =
              rawCaption.length > 60 ? `${rawCaption.slice(0, 60).trimEnd()}…` : rawCaption;

            const cap = checkDailySpendCap({
              currentActiveDailyBudget: activeBudget,
              newDailyBudget: parsed.data.action.daily_budget,
              dailySpendCap: Number(targetAdAccount.dailySpendCap ?? 5000),
            });

            if (!cap.allowed) {
              skippedCaps.push({
                ruleName: parsed.data.name,
                postTargetId: String(target.id),
                postSnippet,
                reason: `ข้าม Auto-Boost โพสต์ "${postSnippet}" เนื่องจากงบรวมต่อวัน (${cap.projectedTotal.toLocaleString()} บาท) เกินเพดาน ${Number(targetAdAccount.dailySpendCap).toLocaleString()} บาท`,
              });
              continue;
            }

            const currentActiveBeforeLaunch = activeBudget;
            activeBudget += parsed.data.action.daily_budget;
            existingIdempotencyKeys.add(idempotencyKey);
            autoBoostLaunches.push({
              ruleId: String(rawRule.id),
              ruleName: parsed.data.name,
              postId: String(post.id),
              postTargetId: String(target.id),
              pageId: String(target.platformAccountId ?? ''),
              platformPostId: String(target.platformPostId ?? ''),
              postSnippet,
              adAccountId: String(targetAdAccount.id),
              platformAdAccountId: String(targetAdAccount.platformAdAccountId ?? ''),
              currency: String(targetAdAccount.currency ?? 'THB'),
              dailySpendCap: Number(targetAdAccount.dailySpendCap ?? 5000),
              currentActiveDailyBudget: currentActiveBeforeLaunch,
              presetKey: parsed.data.action.preset_key,
              dailyBudget: parsed.data.action.daily_budget,
              durationDays: parsed.data.action.duration_days,
              idempotencyKey,
              metricValue,
              metadata: {
                ruleId: String(rawRule.id),
                ruleName: parsed.data.name,
                postId: String(post.id),
                postTargetId: String(target.id),
                postSnippet,
                metricValue,
                dailyBudget: parsed.data.action.daily_budget,
              },
            });
          }
        }
      }
    }

    return res.json({
      pausedCampaignIds,
      autoBoostLaunches,
      skippedCaps,
      evaluatedAt: new Date().toISOString(),
    });
  });

  // 9. Subscription & PromptPay QR Billing API Routes
  app.get('/api/billing/status', async (req, res) => {
    const workspaceId =
      typeof req.query.workspaceId === 'string' ? req.query.workspaceId.trim() : '';
    const workspaceName =
      typeof req.query.workspaceName === 'string' ? req.query.workspaceName.trim() : 'PostDiao Store';
    if (!workspaceId) return res.status(400).json({ error: 'ไม่พบ Workspace ที่ต้องการใช้งาน' });

    const identity = await authenticateAiWorkspace(req, workspaceId);
    if (!identity.ok) return res.status(identity.status).json({ error: identity.message, code: identity.code });

    if (identity.demo) {
      const subscription = getOrCreateWorkspaceSubscription({ workspaceId });
      return res.json({
        subscription,
        slips: listWorkspacePaymentSlips(workspaceId),
        founderPass: getFounderPassStats(),
      });
    }

    try {
      const result = await getFirebaseBillingStatus({
        firebaseWorkspaceId: workspaceId,
        firebaseOwnerUid: identity.uid,
        workspaceName,
      });
      const raw = result.subscription as Record<string, unknown>;
      const subscription = {
        workspaceId,
        ownerId: identity.uid,
        workspaceName,
        planCode: String(raw.plan_code ?? 'trial'),
        status: String(raw.status ?? 'trialing'),
        expiresAt: raw.expires_at ? String(raw.expires_at) : null,
        aiQuotaLimit: Number(raw.ai_quota_limit ?? 0),
        aiQuotaUsed: Number(raw.ai_quota_used ?? 0),
        quotaResetAt: String(raw.quota_reset_at ?? new Date().toISOString()),
        botRulesLimit: Number(raw.bot_rules_limit ?? 0),
        createdAt: String(raw.created_at ?? new Date().toISOString()),
        updatedAt: String(raw.updated_at ?? new Date().toISOString()),
      };
      const rawSlips = Array.isArray(result.slips) ? result.slips as Array<Record<string, unknown>> : [];
      const slips = await Promise.all(rawSlips.map(async (slip) => ({
        id: String(slip.id),
        ownerId: identity.uid,
        workspaceId,
        workspaceName,
        submitterEmail: '',
        planCode: String(slip.plan_code),
        amountThb: Number(slip.amount_thb),
        slipImageUrl: await createPaymentSlipSignedUrl(String(slip.slip_object_path)),
        slipRef: slip.transfer_ref ? String(slip.transfer_ref) : null,
        status: String(slip.status),
        note: String(slip.note ?? ''),
        createdAt: String(slip.created_at),
        reviewedAt: slip.reviewed_at ? String(slip.reviewed_at) : null,
        reviewedBy: slip.firebase_reviewer_uid ? String(slip.firebase_reviewer_uid) : null,
      })));
      return res.json({ subscription, slips, founderPass: result.founderPass });
    } catch (error) {
      console.error('[PostDiao][Billing] status failed:', error);
      return res.status(503).json({ error: 'ไม่สามารถโหลดข้อมูล Billing จากฐานข้อมูลได้ กรุณาลองใหม่' });
    }
  });

  // Client-driven subscription writes are intentionally disabled. Supabase is the billing source of truth.
  app.post('/api/billing/sync-workspace', (_req, res) => {
    return res.status(410).json({ error: 'Billing state is server-managed and cannot be synchronized from the client.' });
  });

  const promptPayQrBodySchema = z.object({
    planCode: z.enum([
      'starter_monthly',
      'starter_yearly',
      'pro_monthly',
      'pro_yearly',
      'founder_pass',
    ]),
  });

  app.post('/api/billing/promptpay-qr', async (req, res) => {
    const parsed = promptPayQrBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'กรุณาเลือกแพ็กเกจที่ต้องการชำระเงิน' });
    }

    const planCode: PaidPlanCode = parsed.data.planCode;
    let founderPass: { approvedSeats: number; remainingSeats: number; maxSeats: number };
    try {
      founderPass = await getFirebaseFounderPassStats();
    } catch (error) {
      console.error('[PostDiao][Billing] Founder Pass stats unavailable:', error);
      return res.status(503).json({ error: 'ไม่สามารถตรวจสอบจำนวน Founder Pass คงเหลือได้' });
    }
    if (planCode === 'founder_pass' && founderPass.remainingSeats <= 0) {
      return res.status(409).json({
        error: `สิทธิ์ Founder Pass เต็มครบ ${FOUNDER_PASS_MAX_SEATS} ที่นั่งแล้ว`,
      });
    }

    try {
      const qr = await generatePromptPayQrForPlan({ planCode });
      return res.json({
        ...qr,
        founderPass,
      });
    } catch {
      return res.status(500).json({
        error: 'ไม่สามารถสร้าง PromptPay QR Code ได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง',
      });
    }
  });

  const submitSlipSchema = z.object({
    workspaceId: z.string().trim().min(1).max(128),
    workspaceName: z.string().trim().min(1).max(120).default('PostDiao Store'),
    planCode: z.enum([
      'starter_monthly',
      'starter_yearly',
      'pro_monthly',
      'pro_yearly',
      'founder_pass',
    ]),
    slipImageUrl: z.string().min(10).max(700000).regex(
      /^data:image\/(png|jpeg|jpg|webp);base64,/i,
      'รองรับเฉพาะไฟล์รูปภาพสลิป PNG, JPG หรือ WebP เท่านั้น'
    ),
    note: z.string().trim().max(300).optional().default(''),
  });

  app.post('/api/billing/submit-slip', async (req, res) => {
    const parsed = submitSlipSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'ข้อมูลการแจ้งชำระเงินไม่ถูกต้อง' });
    }
    const data = parsed.data;
    const identity = await authenticateAiWorkspace(req, data.workspaceId);
    if (!identity.ok) return res.status(identity.status).json({ error: identity.message, code: identity.code });

    if (identity.demo) {
      const created = createPaymentSlipRecord({
        ownerId: identity.uid,
        workspaceId: data.workspaceId,
        workspaceName: data.workspaceName,
        submitterEmail: '',
        planCode: data.planCode,
        slipImageUrl: data.slipImageUrl,
        note: data.note,
      });
      if (!created.ok) return res.status(created.statusCode).json({ error: created.error });
      return res.status(201).json({
        ok: true, autoApproved: false, verificationNote: null,
        slip: created.slip, subscription: created.subscription, founderPass: created.founderPass,
      });
    }

    const idempotencyKey = String(req.get('Idempotency-Key') || '').trim();
    if (!idempotencyKey) {
      return res.status(400).json({ error: 'กรุณาระบุ Idempotency-Key สำหรับป้องกันการส่งสลิปซ้ำ' });
    }
    try {
      const raw = await submitFirebasePaymentSlip({
        firebaseWorkspaceId: data.workspaceId,
        firebaseOwnerUid: identity.uid,
        workspaceName: data.workspaceName,
        planCode: data.planCode,
        slipImageDataUrl: data.slipImageUrl,
        idempotencyKey,
        note: data.note,
      });
      const slip = raw as Record<string, unknown>;
      const signedUrl = await createPaymentSlipSignedUrl(String(slip.slip_object_path));
      const status = await getFirebaseBillingStatus({
        firebaseWorkspaceId: data.workspaceId,
        firebaseOwnerUid: identity.uid,
        workspaceName: data.workspaceName,
      });
      const dbSub = status.subscription as Record<string, unknown>;
      return res.status(201).json({
        ok: true,
        autoApproved: false,
        verificationNote: null,
        slip: {
          id: String(slip.id),
          ownerId: identity.uid,
          workspaceId: data.workspaceId,
          workspaceName: data.workspaceName,
          submitterEmail: '',
          planCode: String(slip.plan_code),
          amountThb: Number(slip.amount_thb),
          slipImageUrl: signedUrl,
          slipRef: slip.transfer_ref ? String(slip.transfer_ref) : null,
          status: String(slip.status),
          note: String(slip.note ?? ''),
          createdAt: String(slip.created_at),
          reviewedAt: null,
          reviewedBy: null,
        },
        subscription: {
          workspaceId: data.workspaceId,
          ownerId: identity.uid,
          workspaceName: data.workspaceName,
          planCode: String(dbSub.plan_code ?? 'trial'),
          status: String(dbSub.status ?? 'trialing'),
          expiresAt: dbSub.expires_at ? String(dbSub.expires_at) : null,
          aiQuotaLimit: Number(dbSub.ai_quota_limit ?? 0),
          aiQuotaUsed: Number(dbSub.ai_quota_used ?? 0),
          quotaResetAt: String(dbSub.quota_reset_at ?? new Date().toISOString()),
          botRulesLimit: Number(dbSub.bot_rules_limit ?? 0),
          createdAt: String(dbSub.created_at ?? new Date().toISOString()),
          updatedAt: String(dbSub.updated_at ?? new Date().toISOString()),
        },
        founderPass: status.founderPass,
      });
    } catch (error) {
      console.error('[PostDiao][Billing] submit slip failed:', error);
      return res.status(503).json({ error: 'ไม่สามารถบันทึกสลิปในระบบ Billing ได้ กรุณาลองใหม่' });
    }
  });

  // 10. Public System Settings & Owner Admin Full-Stack Console Routes (/api/admin/*)
  app.get('/api/system/public-settings', (_req, res) => {
    const settingsList = listAdminSystemSettings();
    const map: Record<string, any> = {};
    for (const s of settingsList) {
      map[s.key] = s.value;
    }
    return res.json({
      settings: map,
      hasActiveOwnerAdmin: hasActiveOwnerAdmin(),
    });
  });

  app.get('/api/admin/me', async (req, res) => {
    const admin = await resolveVerifiedAdmin(req);
    return res.json(admin);
  });

  // Secure First-Owner Bootstrap (claim_initial_owner_admin RPC equivalent)
  app.post('/api/admin/claim-owner', async (req, res) => {
    const admin = await resolveVerifiedAdmin(req);
    const email = (
      admin.email ||
      (typeof req.body?.email === 'string' ? req.body.email.trim() : '') ||
      'b.b.thodsawat@gmail.com'
    ).toLowerCase();
    const fullName =
      typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : 'Owner Admin';

    try {
      const profile = claimInitialOwnerAdmin({ email, fullName });
      return res.json({
        ok: true,
        profile,
        hasOwnerAdmin: hasActiveOwnerAdmin(),
      });
    } catch (err: any) {
      return res.status(403).json({
        error: err?.message || 'ไม่สามารถเคลมสิทธิ์ Owner Admin ได้',
      });
    }
  });

  // Full 9-table Owner Admin Bootstrap (masked secrets only!)
  app.get('/api/admin/bootstrap', async (req, res) => {
    const admin = await resolveVerifiedAdmin(req);
    if (!admin.isAdmin && hasActiveOwnerAdmin()) {
      return res.status(403).json({
        error: 'บัญชีของคุณไม่มีสิทธิ์เข้าถึงศูนย์ควบคุมระบบ (Owner Admin Console)',
      });
    }

    let billingSlips: unknown[] = [];
    let founderPass = getFounderPassStats();
    if (admin.isDemoAdmin) {
      billingSlips = listAdminPaymentSlips();
    } else {
      try {
        const [rows, stats] = await Promise.all([listFirebasePaymentSlips(), getFirebaseFounderPassStats()]);
        billingSlips = await Promise.all(rows.map(mapFirebasePaymentSlipRow));
        founderPass = stats;
      } catch (error) {
        console.error('[PostDiao][Billing] admin bootstrap billing read failed:', error);
        return res.status(503).json({ error: 'ไม่สามารถโหลดข้อมูล Billing จากฐานข้อมูลได้' });
      }
    }

    return res.json({
      adminInfo: admin,
      stats: getAdminDashboardStats(),
      profiles: listAdminProfiles(),
      plans: listAdminPlans(),
      slips: billingSlips,
      promoCodes: listAdminPromoCodes(),
      postJobs: listAdminPostJobs(),
      aiPrompts: listAdminAiPrompts(),
      systemSettings: listAdminSystemSettings(),
      secrets: listAdminSystemSecrets(),
      auditLogs: listAdminAuditLogs(80),
      founderPass,
    });
  });

  const mapFirebasePaymentSlipRow = async (row: Record<string, unknown>) => ({
    id: String(row.id),
    ownerId: String(row.firebase_owner_uid),
    workspaceId: String(row.firebase_workspace_id),
    workspaceName: String(row.workspace_name ?? 'PostDiao Store'),
    submitterEmail: '',
    planCode: String(row.plan_code),
    amountThb: Number(row.amount_thb),
    slipImageUrl: await createPaymentSlipSignedUrl(String(row.slip_object_path)),
    slipRef: row.transfer_ref ? String(row.transfer_ref) : null,
    status: String(row.status),
    note: String(row.note ?? ''),
    createdAt: String(row.created_at),
    reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
    reviewedBy: row.firebase_reviewer_uid ? String(row.firebase_reviewer_uid) : null,
  });

  app.get('/api/admin/payments', async (req, res) => {
    const admin = await resolveVerifiedAdmin(req);
    if (!admin.isAdmin) {
      return res.status(403).json({
        error: 'บัญชีของคุณไม่มีสิทธิ์เข้าถึงหน้าอนุมัติการชำระเงิน (ตรวจสอบค่า ADMIN_EMAILS)',
      });
    }

    if (admin.isDemoAdmin) {
      return res.json({
        slips: listAllPaymentSlips({ demoOnly: true }),
        founderPass: getFounderPassStats(),
        reviewerEmail: admin.email,
        isDemoAdmin: true,
      });
    }
    try {
      const [rows, founderPass] = await Promise.all([
        listFirebasePaymentSlips(),
        getFirebaseFounderPassStats(),
      ]);
      const slips = await Promise.all(rows.map(mapFirebasePaymentSlipRow));
      return res.json({ slips, founderPass, reviewerEmail: admin.email, isDemoAdmin: false });
    } catch (error) {
      console.error('[PostDiao][Billing] admin payments read failed:', error);
      return res.status(503).json({ error: 'ไม่สามารถโหลดรายการชำระเงินจากฐานข้อมูลได้' });
    }
  });

  const reviewSlipBodySchema = z.object({
    action: z.enum(['approve', 'reject']).default('approve'),
    slipRef: z.string().trim().max(128).optional(),
    note: z.string().trim().max(300).optional(),
    rejectionReason: z.string().trim().max(300).optional(),
  });

  app.post('/api/admin/payments/:id/approve', async (req, res) => {
    const admin = await resolveVerifiedAdmin(req);
    if (!admin.isAdmin) {
      return res.status(403).json({
        error: 'ไม่มีสิทธิ์อนุมัติรายการชำระเงิน',
      });
    }

    const slipId = String(req.params.id ?? '').trim();
    if (!slipId || !/^[a-zA-Z0-9_-]{1,128}$/.test(slipId)) {
      return res.status(400).json({ error: 'รหัสรายการสลิปไม่ถูกต้อง' });
    }

    const parsed = reviewSlipBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'คำสั่งอนุมัติไม่ถูกต้อง' });
    }

    if (parsed.data.action === 'reject') {
      try {
        if (!admin.isDemoAdmin && /^[0-9a-f-]{36}$/i.test(slipId)) {
          if (!admin.uid) return res.status(401).json({ error: 'ไม่สามารถยืนยันผู้ตรวจสอบได้' });
          await reviewFirebasePaymentSlip({
            slipId,
            action: 'reject',
            reviewerFirebaseUid: admin.uid,
            rejectionReason: parsed.data.rejectionReason || parsed.data.note || 'ข้อมูลสลิปไม่ถูกต้อง',
          });
          const [rows, founderPass] = await Promise.all([listFirebasePaymentSlips(), getFirebaseFounderPassStats()]);
          const row = rows.find((item) => String(item.id) === slipId);
          if (!row) throw new Error('ไม่พบรายการสลิปหลังการตรวจสอบ');
          return res.json({ ok: true, slip: await mapFirebasePaymentSlipRow(row), founderPass });
        }
        const slip = rejectAdminPaymentSlip({
          slipId,
          reason: parsed.data.rejectionReason || parsed.data.note || 'ข้อมูลสลิปไม่ถูกต้อง',
          adminEmail: admin.email || 'b.b.thodsawat@gmail.com',
        });
        return res.json({ ok: true, slip, founderPass: getFounderPassStats() });
      } catch (err: any) {
        return res.status(400).json({ error: err?.message || 'ปฏิเสธสลิปไม่สำเร็จ' });
      }
    }

    try {
      if (!admin.isDemoAdmin && /^[0-9a-f-]{36}$/i.test(slipId)) {
        if (!admin.uid) return res.status(401).json({ error: 'ไม่สามารถยืนยันผู้ตรวจสอบได้' });
        await reviewFirebasePaymentSlip({
          slipId,
          action: 'approve',
          reviewerFirebaseUid: admin.uid,
          transferRef: parsed.data.slipRef,
        });
        const [rows, founderPass] = await Promise.all([listFirebasePaymentSlips(), getFirebaseFounderPassStats()]);
        const row = rows.find((item) => String(item.id) === slipId);
        if (!row) throw new Error('ไม่พบรายการสลิปหลังการตรวจสอบ');
        return res.json({ ok: true, slip: await mapFirebasePaymentSlipRow(row), founderPass });
      }
      const approved = approveAdminPaymentSlipAtomic({
        slipId,
        adminEmail: admin.email || 'b.b.thodsawat@gmail.com',
        slipRef: parsed.data.slipRef,
      });
      return res.json({
        ok: true,
        slip: approved.slip,
        profile: approved.profile,
        plan: approved.plan,
        founderPass: getFounderPassStats(),
      });
    } catch (err: any) {
      if (!admin.isDemoAdmin && /^[0-9a-f-]{36}$/i.test(slipId)) {
        return res.status(409).json({ error: err?.message || 'ตรวจสอบสลิปไม่สำเร็จ' });
      }
      // Legacy non-UUID slips remain on the compatibility path.
      const reviewed = reviewPaymentSlipRecord({
        slipId,
        action: 'approve',
        reviewerEmail: admin.email || 'b.b.thodsawat@gmail.com',
        slipRef: parsed.data.slipRef,
        note: parsed.data.note,
        demoOnly: false,
      });
      if (!reviewed.ok) {
        return res.status(reviewed.statusCode).json({ error: err?.message || reviewed.error });
      }
      return res.json({
        ok: true,
        slip: reviewed.slip,
        subscription: reviewed.subscription,
        founderPass: reviewed.founderPass,
      });
    }
  });

  app.post('/api/admin/payments/:id/reject', async (req, res) => {
    const admin = await resolveVerifiedAdmin(req);
    if (!admin.isAdmin) {
      return res.status(403).json({ error: 'ไม่มีสิทธิ์ปฏิเสธรายการชำระเงิน' });
    }
    const slipId = String(req.params.id ?? '').trim();
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim()
        : 'หลักฐานการโอนเงินไม่ชัดเจนหรือไม่ตรงกับยอดชำระ';

    try {
      if (!admin.isDemoAdmin && /^[0-9a-f-]{36}$/i.test(slipId)) {
        if (!admin.uid) return res.status(401).json({ error: 'ไม่สามารถยืนยันผู้ตรวจสอบได้' });
        await reviewFirebasePaymentSlip({
          slipId,
          action: 'reject',
          reviewerFirebaseUid: admin.uid,
          rejectionReason: reason,
        });
        const [rows, founderPass] = await Promise.all([listFirebasePaymentSlips(), getFirebaseFounderPassStats()]);
        const row = rows.find((item) => String(item.id) === slipId);
        if (!row) throw new Error('ไม่พบรายการสลิปหลังการตรวจสอบ');
        return res.json({ ok: true, slip: await mapFirebasePaymentSlipRow(row), founderPass });
      }
      const slip = rejectAdminPaymentSlip({
        slipId,
        reason,
        adminEmail: admin.email || 'b.b.thodsawat@gmail.com',
      });
      return res.json({
        ok: true,
        slip,
        founderPass: getFounderPassStats(),
      });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'ปฏิเสธสลิปไม่สำเร็จ' });
    }
  });

  // 10b. Users / Profiles CRUD (/api/admin/users)
  app.post('/api/admin/users', async (req, res) => {
    const admin = await resolveVerifiedAdmin(req);
    if (!admin.isAdmin) return res.status(403).json({ error: 'ไม่มีสิทธิ์จัดการผู้ใช้งาน' });
    try {
      const profile = createAdminProfile({
        email: String(req.body?.email ?? ''),
        full_name: String(req.body?.full_name ?? ''),
        phone: typeof req.body?.phone === 'string' ? req.body.phone : null,
        role: req.body?.role === 'owner_admin' ? 'owner_admin' : 'user',
        plan_id: String(req.body?.plan_id ?? 'free'),
        plan_status: req.body?.plan_status ?? 'active',
        ai_credits: Number(req.body?.ai_credits ?? 10),
        adminEmail: admin.email || 'b.b.thodsawat@gmail.com',
      });
      return res.status(201).json({ ok: true, profile });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'เพิ่มผู้ใช้งานไม่สำเร็จ' });
    }
  });

  app.patch('/api/admin/users/:id', async (req, res) => {
    const admin = await resolveVerifiedAdmin(req);
    if (!admin.isAdmin) return res.status(403).json({ error: 'ไม่มีสิทธิ์แก้ไขผู้ใช้งาน' });
    try {
      const profile = updateAdminProfile({
        id: String(req.params.id),
        patch: req.body ?? {},
        adminEmail: admin.email || 'b.b.thodsawat@gmail.com',
      });
      return res.json({ ok: true, profile });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'อัปเดตผู้ใช้งานไม่สำเร็จ' });
    }
  });

  app.delete('/api/admin/users/:id', async (req, res) => {
    const admin = await resolveVerifiedAdmin(req);
    if (!admin.isAdmin) return res.status(403).json({ error: 'ไม่มีสิทธิ์ลบผู้ใช้งาน' });
    try {
      deleteAdminProfile({
        id: String(req.params.id),
        adminEmail: admin.email || 'b.b.thodsawat@gmail.com',
      });
      return res.json({ ok: true });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'ลบผู้ใช้งานไม่สำเร็จ' });
    }
  });

  // 10c. Plans CRUD (/api/admin/plans)
  app.post('/api/admin/plans', async (req, res) => {
    const admin = await resolveVerifiedAdmin(req);
    if (!admin.isAdmin) return res.status(403).json({ error: 'ไม่มีสิทธิ์จัดการแพ็กเกจ' });
    try {
      const plan = createAdminPlan({
        id: String(req.body?.id ?? ''),
        name: String(req.body?.name ?? ''),
        price_thb: Number(req.body?.price_thb ?? 0),
        billing_cycle: req.body?.billing_cycle ?? 'monthly',
        max_seats:
          req.body?.max_seats === null || req.body?.max_seats === '' || req.body?.max_seats === undefined
            ? null
            : Number(req.body.max_seats),
        ai_credits_monthly: Number(req.body?.ai_credits_monthly ?? 100),
        max_posts_monthly: Number(req.body?.max_posts_monthly ?? 100),
        features: Array.isArray(req.body?.features) ? req.body.features : [],
        is_active: req.body?.is_active !== false,
        adminEmail: admin.email || 'b.b.thodsawat@gmail.com',
      });
      return res.status(201).json({ ok: true, plan });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'สร้างแพ็กเกจไม่สำเร็จ' });
    }
  });

  app.patch('/api/admin/plans/:id', async (req, res) => {
    const admin = await resolveVerifiedAdmin(req);
    if (!admin.isAdmin) return res.status(403).json({ error: 'ไม่มีสิทธิ์แก้ไขแพ็กเกจ' });
    try {
      const plan = updateAdminPlan({
        id: String(req.params.id),
        patch: req.body ?? {},
        adminEmail: admin.email || 'b.b.thodsawat@gmail.com',
      });
      return res.json({ ok: true, plan, founderPass: getFounderPassStats() });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'แก้ไขแพ็กเกจไม่สำเร็จ' });
    }
  });

  app.delete('/api/admin/plans/:id', async (req, res) => {
    const admin = await resolveVerifiedAdmin(req);
    if (!admin.isAdmin) return res.status(403).json({ error: 'ไม่มีสิทธิ์ลบแพ็กเกจ' });
    try {
      deleteAdminPlan({
        id: String(req.params.id),
        adminEmail: admin.email || 'b.b.thodsawat@gmail.com',
      });
      return res.json({ ok: true });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'ลบแพ็กเกจไม่สำเร็จ' });
    }
  });

  // 10d. Promo Codes CRUD (/api/admin/promos)
  app.post('/api/admin/promos', async (req, res) => {
    const admin = await resolveVerifiedAdmin(req);
    if (!admin.isAdmin) return res.status(403).json({ error: 'ไม่มีสิทธิ์จัดการโค้ดส่วนลด' });
    try {
      const promo = createAdminPromoCode({
        code: String(req.body?.code ?? ''),
        discount_type: req.body?.discount_type === 'fixed' ? 'fixed' : 'percent',
        discount_value: Number(req.body?.discount_value ?? 10),
        max_uses:
          req.body?.max_uses === null || req.body?.max_uses === '' || req.body?.max_uses === undefined
            ? null
            : Number(req.body.max_uses),
        expires_at: req.body?.expires_at || null,
        is_active: req.body?.is_active !== false,
        adminEmail: admin.email || 'b.b.thodsawat@gmail.com',
      });
      return res.status(201).json({ ok: true, promo });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'สร้างโค้ดส่วนลดไม่สำเร็จ' });
    }
  });

  app.patch('/api/admin/promos/:id', async (req, res) => {
    const admin = await resolveVerifiedAdmin(req);
    if (!admin.isAdmin) return res.status(403).json({ error: 'ไม่มีสิทธิ์แก้ไขโค้ดส่วนลด' });
    try {
      const promo = updateAdminPromoCode({
        id: String(req.params.id),
        patch: req.body ?? {},
        adminEmail: admin.email || 'b.b.thodsawat@gmail.com',
      });
      return res.json({ ok: true, promo });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'แก้ไขโค้ดส่วนลดไม่สำเร็จ' });
    }
  });

  app.delete('/api/admin/promos/:id', async (req, res) => {
    const admin = await resolveVerifiedAdmin(req);
    if (!admin.isAdmin) return res.status(403).json({ error: 'ไม่มีสิทธิ์ลบโค้ดส่วนลด' });
    try {
      deleteAdminPromoCode({
        id: String(req.params.id),
        adminEmail: admin.email || 'b.b.thodsawat@gmail.com',
      });
      return res.json({ ok: true });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'ลบโค้ดส่วนลดไม่สำเร็จ' });
    }
  });

  // 10e. Post Jobs Queue CRUD & 1-Tap Retry / Cancel (/api/admin/post-jobs)
  app.post('/api/admin/post-jobs', async (req, res) => {
    const admin = await resolveVerifiedAdmin(req);
    if (!admin.isAdmin) return res.status(403).json({ error: 'ไม่มีสิทธิ์สร้างคิวโพสต์' });
    try {
      const job = createAdminPostJob({
        user_id: typeof req.body?.user_id === 'string' ? req.body.user_id : undefined,
        content_text: String(req.body?.content_text ?? ''),
        media_urls: Array.isArray(req.body?.media_urls) ? req.body.media_urls : [],
        platforms: Array.isArray(req.body?.platforms) ? req.body.platforms : ['facebook'],
        status: req.body?.status ?? 'scheduled',
        scheduled_at: req.body?.scheduled_at || null,
        adminEmail: admin.email || 'b.b.thodsawat@gmail.com',
      });
      return res.status(201).json({ ok: true, job });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'สร้างคิวโพสต์ไม่สำเร็จ' });
    }
  });

  app.patch('/api/admin/post-jobs/:id', async (req, res) => {
    const admin = await resolveVerifiedAdmin(req);
    if (!admin.isAdmin) return res.status(403).json({ error: 'ไม่มีสิทธิ์แก้ไขคิวโพสต์' });
    try {
      const job = updateAdminPostJob({
        id: String(req.params.id),
        patch: req.body ?? {},
        adminEmail: admin.email || 'b.b.thodsawat@gmail.com',
      });
      return res.json({ ok: true, job });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'แก้ไขคิวโพสต์ไม่สำเร็จ' });
    }
  });

  app.post('/api/admin/post-jobs/:id/retry', async (req, res) => {
    const admin = await resolveVerifiedAdmin(req);
    if (!admin.isAdmin) return res.status(403).json({ error: 'ไม่มีสิทธิ์สั่ง Retry คิวโพสต์' });
    try {
      const job = retryAdminPostJob({
        id: String(req.params.id),
        adminEmail: admin.email || 'b.b.thodsawat@gmail.com',
      });
      return res.json({ ok: true, job });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'สั่ง Retry คิวโพสต์ไม่สำเร็จ' });
    }
  });

  app.post('/api/admin/post-jobs/:id/cancel', async (req, res) => {
    const admin = await resolveVerifiedAdmin(req);
    if (!admin.isAdmin) return res.status(403).json({ error: 'ไม่มีสิทธิ์ยกเลิกคิวโพสต์' });
    try {
      const job = cancelAdminPostJob({
        id: String(req.params.id),
        adminEmail: admin.email || 'b.b.thodsawat@gmail.com',
      });
      return res.json({ ok: true, job });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'ยกเลิกคิวโพสต์ไม่สำเร็จ' });
    }
  });

  app.delete('/api/admin/post-jobs/:id', async (req, res) => {
    const admin = await resolveVerifiedAdmin(req);
    if (!admin.isAdmin) return res.status(403).json({ error: 'ไม่มีสิทธิ์ลบคิวโพสต์' });
    try {
      deleteAdminPostJob({
        id: String(req.params.id),
        adminEmail: admin.email || 'b.b.thodsawat@gmail.com',
      });
      return res.json({ ok: true });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'ลบคิวโพสต์ไม่สำเร็จ' });
    }
  });

  // 10f. AI Prompt Templates CRUD (/api/admin/ai-prompts)
  app.post('/api/admin/ai-prompts', async (req, res) => {
    const admin = await resolveVerifiedAdmin(req);
    if (!admin.isAdmin) return res.status(403).json({ error: 'ไม่มีสิทธิ์สร้าง AI Prompt' });
    try {
      const prompt = createAdminAiPrompt({
        slug: String(req.body?.slug ?? ''),
        name: String(req.body?.name ?? ''),
        platform: req.body?.platform ?? 'all',
        system_prompt: String(req.body?.system_prompt ?? ''),
        model_primary: String(req.body?.model_primary ?? 'gemini-2.5-flash'),
        model_fallback: String(req.body?.model_fallback ?? 'gpt-4o-mini'),
        temperature: Number(req.body?.temperature ?? 0.7),
        max_tokens: Number(req.body?.max_tokens ?? 1024),
        is_active: req.body?.is_active !== false,
        adminEmail: admin.email || 'b.b.thodsawat@gmail.com',
      });
      return res.status(201).json({ ok: true, prompt });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'สร้าง AI Prompt ไม่สำเร็จ' });
    }
  });

  app.patch('/api/admin/ai-prompts/:id', async (req, res) => {
    const admin = await resolveVerifiedAdmin(req);
    if (!admin.isAdmin) return res.status(403).json({ error: 'ไม่มีสิทธิ์แก้ไข AI Prompt' });
    try {
      const prompt = updateAdminAiPrompt({
        id: String(req.params.id),
        patch: req.body ?? {},
        adminEmail: admin.email || 'b.b.thodsawat@gmail.com',
      });
      return res.json({ ok: true, prompt });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'แก้ไข AI Prompt ไม่สำเร็จ' });
    }
  });

  app.delete('/api/admin/ai-prompts/:id', async (req, res) => {
    const admin = await resolveVerifiedAdmin(req);
    if (!admin.isAdmin) return res.status(403).json({ error: 'ไม่มีสิทธิ์ลบ AI Prompt' });
    try {
      deleteAdminAiPrompt({
        id: String(req.params.id),
        adminEmail: admin.email || 'b.b.thodsawat@gmail.com',
      });
      return res.json({ ok: true });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'ลบ AI Prompt ไม่สำเร็จ' });
    }
  });

  // 10g. System Settings Auto-Save (/api/admin/settings/:key)
  app.patch('/api/admin/settings/:key', async (req, res) => {
    const admin = await resolveVerifiedAdmin(req);
    if (!admin.isAdmin) return res.status(403).json({ error: 'ไม่มีสิทธิ์แก้ไขการตั้งค่าระบบ' });
    try {
      const setting = updateAdminSystemSetting({
        key: String(req.params.key),
        value: req.body?.value ?? req.body,
        description: typeof req.body?.description === 'string' ? req.body.description : undefined,
        adminEmail: admin.email || 'b.b.thodsawat@gmail.com',
      });
      return res.json({ ok: true, setting });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'บันทึกการตั้งค่าระบบไม่สำเร็จ' });
    }
  });

  // 10h. Encrypted Environment & Secrets Vault CRUD + Reveal + Live Connection Test (/api/admin/secrets)
  app.post('/api/admin/secrets', async (req, res) => {
    const admin = await resolveVerifiedAdmin(req);
    if (!admin.isAdmin) return res.status(403).json({ error: 'ไม่มีสิทธิ์เพิ่ม Environment Secret' });
    try {
      const secret = createAdminSystemSecret({
        key_name: String(req.body?.key_name ?? ''),
        category: req.body?.category ?? 'other',
        label: String(req.body?.label ?? ''),
        description: String(req.body?.description ?? ''),
        plaintext_value: typeof req.body?.plaintext_value === 'string' ? req.body.plaintext_value : '',
        is_secret: req.body?.is_secret !== false,
        is_active: req.body?.is_active !== false,
        adminEmail: admin.email || 'b.b.thodsawat@gmail.com',
      });
      invalidateSecretCache(secret.key_name);
      return res.status(201).json({ ok: true, secret });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'เพิ่ม Environment Secret ไม่สำเร็จ' });
    }
  });

  app.patch('/api/admin/secrets/:id', async (req, res) => {
    const admin = await resolveVerifiedAdmin(req);
    if (!admin.isAdmin) return res.status(403).json({ error: 'ไม่มีสิทธิ์แก้ไข Environment Secret' });
    try {
      const secret = updateAdminSystemSecret({
        id: String(req.params.id),
        plaintext_value:
          typeof req.body?.plaintext_value === 'string' ? req.body.plaintext_value : undefined,
        label: typeof req.body?.label === 'string' ? req.body.label : undefined,
        description: typeof req.body?.description === 'string' ? req.body.description : undefined,
        category: req.body?.category,
        is_active: typeof req.body?.is_active === 'boolean' ? req.body.is_active : undefined,
        is_secret: typeof req.body?.is_secret === 'boolean' ? req.body.is_secret : undefined,
        adminEmail: admin.email || 'b.b.thodsawat@gmail.com',
      });
      invalidateSecretCache(secret.key_name);
      return res.json({ ok: true, secret });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'อัปเดต Environment Secret ไม่สำเร็จ' });
    }
  });

  app.post('/api/admin/secrets/:id/reveal', async (req, res) => {
    const admin = await resolveVerifiedAdmin(req);
    if (!admin.isAdmin) return res.status(403).json({ error: 'ไม่มีสิทธิ์เปิดดูค่าจริงของ Secret' });
    try {
      const revealed = revealSystemSecretPlaintext({
        id: String(req.params.id),
        adminEmail: admin.email || 'b.b.thodsawat@gmail.com',
      });
      return res.json({
        ok: true,
        key_name: revealed.key_name,
        plaintext: revealed.plaintext,
        autoHideSeconds: 15,
      });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'ไม่สามารถถอดรหัสค่า Secret ได้' });
    }
  });

  app.post('/api/admin/secrets/:id/test', async (req, res) => {
    const admin = await resolveVerifiedAdmin(req);
    if (!admin.isAdmin) return res.status(403).json({ error: 'ไม่มีสิทธิ์ทดสอบการเชื่อมต่อ Secret' });
    try {
      const outcome = await testSystemSecretConnection(
        String(req.params.id),
        admin.email || 'b.b.thodsawat@gmail.com'
      );
      return res.json(outcome);
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'ทดสอบการเชื่อมต่อไม่สำเร็จ' });
    }
  });

  app.delete('/api/admin/secrets/:id', async (req, res) => {
    const admin = await resolveVerifiedAdmin(req);
    if (!admin.isAdmin) return res.status(403).json({ error: 'ไม่มีสิทธิ์ล้างหรือลบตัวแปร Secret' });
    try {
      const mode = req.query.mode === 'delete' ? 'delete' : 'clear';
      const result = clearOrDeleteSystemSecret({
        id: String(req.params.id),
        mode,
        adminEmail: admin.email || 'b.b.thodsawat@gmail.com',
      });
      invalidateSecretCache();
      return res.json({ ok: true, ...result });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'ล้างหรือลบค่า Secret ไม่สำเร็จ' });
    }
  });

  // 10i. Audit Logs Reader (/api/admin/audit-logs)
  app.get('/api/admin/audit-logs', async (req, res) => {
    const admin = await resolveVerifiedAdmin(req);
    if (!admin.isAdmin) return res.status(403).json({ error: 'ไม่มีสิทธิ์เข้าถึงบันทึก Audit Logs' });
    const limit = Math.min(200, Math.max(10, Number(req.query.limit ?? 80)));
    return res.json({
      ok: true,
      auditLogs: listAdminAuditLogs(limit),
    });
  });

  // Ensure unmatched /api/* routes and API errors always return JSON (never HTML <!doctype html>)
  app.use('/api', (_req, res) => {
    return res.status(404).json({
      error: 'ไม่พบเส้นทาง API ที่ร้องขอ',
      code: 'api_not_found',
    });
  });

  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (req.path.startsWith('/api')) {
        const isSyntaxError =
          err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400;
        return res.status(isSyntaxError ? 400 : 500).json({
          error: isSyntaxError
            ? 'รูปแบบข้อมูล JSON ที่ส่งมาไม่ถูกต้อง'
            : 'เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์ กรุณาลองใหม่อีกครั้ง',
          code: isSyntaxError ? 'invalid_json_body' : 'internal_server_error',
        });
      }
      return next(err);
    }
  );

  // Vite middleware in development, static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PostDiao server listening on http://localhost:${PORT}`);
    logGeminiStartupCheck();
  });
}

startServer();
