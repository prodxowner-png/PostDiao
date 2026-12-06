import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

if (!process.env.APP_MASTER_ENCRYPTION_KEY && !process.env.TOKEN_ENCRYPTION_KEY) {
  process.env.TOKEN_ENCRYPTION_KEY = 'c'.repeat(64);
}
import { encryptSecret, decryptSecret, maskSecret } from '../security/crypto';
import {
  getRuntimeSecret,
  getRuntimeSecretSync,
  invalidateSecretCache,
} from '../security/runtime-secrets';
import {
  logAdminAction,
  listAdminAuditLogs,
  redactSensitiveData,
} from './audit';
import {
  approveAdminPaymentSlipAtomic,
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
  listAdminPaymentSlips,
  listAdminProfiles,
  listAdminSystemSecrets,
  retryAdminPostJob,
  revealSystemSecretPlaintext,
  updateAdminProfile,
  updateAdminSystemSecret,
  updateAdminSystemSetting,
} from './store';

describe('AES-256-GCM Secret Crypto & Masking', () => {
  it('encrypts and decrypts UTF-8 secrets losslessly with unique IVs', () => {
    const raw = 'sk-proj-postdiao-super-secret-9f2a';
    const c1 = encryptSecret(raw);
    const c2 = encryptSecret(raw);
    assert.notEqual(c1.iv, c2.iv, 'each encryption should use a fresh random IV');
    assert.equal(decryptSecret(c1), raw);
    assert.equal(decryptSecret(c2), raw);
  });

  it('masks secrets safely without leaking middle characters', () => {
    assert.equal(maskSecret('sk-proj-12345678909f2a'), 'sk-••••9f2a');
    assert.equal(maskSecret('AIzaSyD1234567890abcd'), 'AIza••••abcd');
    assert.equal(maskSecret('short'), 's••••');
    assert.equal(maskSecret(''), '');
  });
});

describe('Admin Immutable Audit Logger & Automatic Secret Redaction', () => {
  it('redacts sensitive secret/token fields automatically before storing', () => {
    const redacted = redactSensitiveData({
      key_name: 'GEMINI_API_KEY',
      encrypted_value: '112233:445566:778899',
      plaintext_value: 'AIzaSySecretKeyShouldNotAppear',
      access_token: 'line-channel-secret-token',
      safe_label: 'Google Gemini API Key',
    }) as Record<string, unknown>;

    assert.equal(redacted.encrypted_value, '[REDACTED]');
    assert.equal(redacted.plaintext_value, '[REDACTED]');
    assert.equal(redacted.access_token, '[REDACTED]');
    assert.equal(redacted.safe_label, 'Google Gemini API Key');

    const entry = logAdminAction({
      adminEmail: 'admin@example.com',
      action: 'TEST_AUDIT_REDACTION',
      targetTable: 'system_secrets',
      targetId: 'sec_test',
      details: {
        secret_key: 'TopSecret123',
        note: 'Updated key',
      },
    });

    assert.equal(entry.details.secret_key, '[REDACTED]');
    assert.equal(entry.details.note, 'Updated key');
    const logs = listAdminAuditLogs(10);
    assert.ok(logs.some((l) => l.id === entry.id));
  });
});

describe('Owner Admin 9-Table Full CRUD Store & Runtime Secret Resolution', () => {
  it('supports full CRUD across profiles, plans, promo_codes, post_jobs, ai_prompt_templates, system_settings, and system_secrets', async () => {
    const adminEmail = 'admin@example.com';

    // 1. Profile CRUD
    const createdUser = createAdminProfile({
      email: 'crud-test@postdiao.com',
      full_name: 'ร้านทดสอบ CRUD',
      phone: '0890001111',
      plan_id: 'free',
      ai_credits: 25,
      adminEmail,
    });
    assert.equal(createdUser.email, 'crud-test@postdiao.com');
    const updatedUser = updateAdminProfile({
      id: createdUser.id,
      patch: { ai_credits: 75, plan_id: 'starter_monthly' },
      adminEmail,
    });
    assert.equal(updatedUser.ai_credits, 75);
    assert.equal(updatedUser.plan_id, 'starter_monthly');
    deleteAdminProfile({ id: createdUser.id, adminEmail });

    // 2. Plan CRUD
    const createdPlan = createAdminPlan({
      id: 'vip_test_plan',
      name: 'VIP Test Plan',
      price_thb: 999,
      billing_cycle: 'monthly',
      max_seats: 20,
      ai_credits_monthly: 500,
      max_posts_monthly: 300,
      features: ['ฟีเจอร์ทดสอบ 1'],
      adminEmail,
    });
    assert.equal(createdPlan.id, 'vip_test_plan');
    deleteAdminPlan({ id: 'vip_test_plan', adminEmail });

    // 3. Promo Code CRUD
    const promo = createAdminPromoCode({
      code: 'UNITTEST50',
      discount_type: 'percent',
      discount_value: 50,
      max_uses: 10,
      adminEmail,
    });
    assert.equal(promo.code, 'UNITTEST50');
    deleteAdminPromoCode({ id: promo.id, adminEmail });

    // 4. Post Job CRUD + Retry
    const job = createAdminPostJob({
      content_text: 'ทดสอบโพสต์จาก Unit Test',
      platforms: ['facebook', 'line_oa'],
      status: 'failed',
      adminEmail,
    });
    const retried = retryAdminPostJob({ id: job.id, adminEmail });
    assert.equal(retried.status, 'scheduled');
    assert.equal(retried.retry_count, 1);
    deleteAdminPostJob({ id: job.id, adminEmail });

    // 5. AI Prompt CRUD
    const prompt = createAdminAiPrompt({
      slug: 'unit-test-prompt',
      name: 'Unit Test Prompt',
      platform: 'facebook',
      system_prompt: 'เขียนแคปชันสั้นกระชับ',
      model_primary: 'gemini-2.5-flash',
      model_fallback: 'gpt-4o-mini',
      temperature: 0.6,
      max_tokens: 512,
      adminEmail,
    });
    assert.equal(prompt.slug, 'unit-test-prompt');
    deleteAdminAiPrompt({ id: prompt.id, adminEmail });

    // 6. System Settings Update
    const setting = updateAdminSystemSetting({
      key: 'maintenance_mode',
      value: { enabled: false, message: 'พร้อมให้บริการ' },
      adminEmail,
    });
    assert.equal((setting.value as any).enabled, false);

    // 7. System Secrets AES-256-GCM Vault + Runtime Resolver
    const secret = createAdminSystemSecret({
      key_name: 'CUSTOM_TEST_SECRET_KEY',
      category: 'other',
      label: 'Custom Unit Test Secret',
      description: 'ใช้ทดสอบการเข้ารหัสและถอดรหัส Runtime',
      plaintext_value: 'sk-custom-runtime-secret-8899',
      adminEmail,
    });
    assert.equal(secret.is_configured, true);
    assert.equal(secret.masked_value, 'sk-••••8899');
    assert.ok(!('encrypted_value' in secret), 'public secret object must not expose encrypted_value');

    invalidateSecretCache('CUSTOM_TEST_SECRET_KEY');
    const resolvedSync = getRuntimeSecretSync('CUSTOM_TEST_SECRET_KEY');
    const resolvedAsync = await getRuntimeSecret('CUSTOM_TEST_SECRET_KEY');
    assert.equal(resolvedSync, 'sk-custom-runtime-secret-8899');
    assert.equal(resolvedAsync, 'sk-custom-runtime-secret-8899');

    const revealed = revealSystemSecretPlaintext({ id: secret.id, adminEmail });
    assert.equal(revealed.plaintext, 'sk-custom-runtime-secret-8899');

    const rotated = updateAdminSystemSecret({
      id: secret.id,
      plaintext_value: 'sk-rotated-value-1122',
      adminEmail,
    });
    invalidateSecretCache('CUSTOM_TEST_SECRET_KEY');
    assert.equal(rotated.masked_value, 'sk-••••1122');
    assert.equal(getRuntimeSecretSync('CUSTOM_TEST_SECRET_KEY'), 'sk-rotated-value-1122');
  });

  it('executes atomic payment slip approval (approve_payment_slip RPC logic)', () => {
    const slips = listAdminPaymentSlips();
    const pending = slips.find((s) => s.status === 'pending');
    assert.ok(pending, 'seeded store should have a pending slip');

    const profilesBefore = listAdminProfiles();
    const targetUserBefore = profilesBefore.find((p) => p.id === pending.user_id);
    const prevCredits = targetUserBefore?.ai_credits ?? 0;

    const statsBefore = getAdminDashboardStats();
    const result = approveAdminPaymentSlipAtomic({
      slipId: pending.id,
      adminEmail: 'admin@example.com',
    });

    assert.equal(result.slip.status, 'approved');
    assert.equal(result.profile.plan_id, pending.plan_id);
    assert.ok(result.profile.ai_credits > prevCredits, 'should add plan monthly AI credits');

    const statsAfter = getAdminDashboardStats();
    assert.ok(statsAfter.salesTodayThb >= statsBefore.salesTodayThb + pending.amount_thb);
  });
});
