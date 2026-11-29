import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { encryptToken, decryptToken } from './crypto';
import { createPostRequestSchema } from './posts/validation';
import { toMinorCurrencyUnit, normalizeObjectStoryId } from './platforms/meta-ads';
import {
  automationRuleInputSchema,
  evaluateStopLossRule,
  checkDailySpendCap,
  formatRuleSummaryTh,
} from './ads/rule-schemas';

const TEST_KEY = randomBytes(32).toString('hex');

test('1. AES-256-GCM encryptToken / decryptToken round-trip and tamper detection', () => {
  const secret = 'EAAGm0PX4ZCpsBA_postdiao_meta_page_token_1234567890';
  const encrypted = encryptToken(secret, TEST_KEY);
  const parts = encrypted.split(':');
  assert.equal(parts.length, 3, 'Encrypted payload must have iv:authTag:ciphertext');
  assert.equal(parts[0].length, 24, '12-byte IV must be 24 hex chars');
  assert.equal(parts[1].length, 32, '16-byte GCM authTag must be 32 hex chars');
  assert.notEqual(encrypted.includes(secret), true, 'Ciphertext must never expose plaintext');

  const decrypted = decryptToken(encrypted, TEST_KEY);
  assert.equal(decrypted, secret);

  // Tamper authTag
  const tamperedTag = `${parts[0]}:${parts[1].slice(0, -2)}00:${parts[2]}`;
  assert.throws(() => decryptToken(tamperedTag, TEST_KEY), 'Tampered authTag must throw');

  // Tamper ciphertext
  const flippedHex = parts[2].startsWith('a') ? 'b' : 'a';
  const tamperedCipher = `${parts[0]}:${parts[1]}:${flippedHex}${parts[2].slice(1)}`;
  assert.throws(() => decryptToken(tamperedCipher, TEST_KEY), 'Tampered ciphertext must throw');

  // Wrong key
  const wrongKey = randomBytes(32).toString('hex');
  assert.throws(() => decryptToken(encrypted, wrongKey), 'Wrong key must throw');
});

test('2. Post creation Zod validation rejects Instagram without media and past scheduledAt', () => {
  const igNoMedia = createPostRequestSchema.safeParse({
    baseCaption: 'เปิดตัวสินค้าใหม่',
    media: [],
    mode: 'now',
    targets: [
      {
        socialAccountId: 'acc_ig_1',
        platform: 'instagram',
        accountName: '@baanbotanica',
        platformAccountId: '178414001',
        customCaption: 'โพสต์ไอจีไม่มีรูป',
      },
    ],
  });
  assert.equal(igNoMedia.success, false, 'Instagram without media must fail validation');

  const pastSchedule = createPostRequestSchema.safeParse({
    baseCaption: 'ตั้งโพสต์ย้อนหลัง',
    media: [{ url: 'https://example.com/photo.jpg', type: 'image' }],
    mode: 'schedule',
    scheduledAt: new Date(Date.now() - 60_000).toISOString(),
    targets: [
      {
        socialAccountId: 'acc_fb_1',
        platform: 'facebook',
        accountName: 'Baan Botanica TH',
        platformAccountId: '100088123',
        customCaption: 'โพสต์เฟซบุ๊ก',
      },
    ],
  });
  assert.equal(pastSchedule.success, false, 'Past scheduledAt must fail validation');

  const validFuturePost = createPostRequestSchema.safeParse({
    baseCaption: 'เซรั่มบำรุงผิวสูตรธรรมชาติ',
    media: [{ url: 'https://example.com/serum.jpg', type: 'image' }],
    mode: 'schedule',
    scheduledAt: new Date(Date.now() + 3_600_000).toISOString(),
    targets: [
      {
        socialAccountId: 'acc_ig_1',
        platform: 'instagram',
        accountName: '@baanbotanica',
        platformAccountId: '178414001',
        customCaption: 'พร้อมรูปแล้ว',
      },
    ],
  });
  assert.equal(validFuturePost.success, true, 'Valid future post with media must pass');
});

test('3. toMinorCurrencyUnit (THB -> satang precision) and normalizeObjectStoryId', () => {
  assert.equal(toMinorCurrencyUnit(50, 'THB'), 5000);
  assert.equal(toMinorCurrencyUnit(350.75, 'THB'), 35075);
  assert.equal(toMinorCurrencyUnit(19.99, 'USD'), 1999);
  assert.equal(toMinorCurrencyUnit(1500, 'JPY'), 1500);
  assert.throws(() => toMinorCurrencyUnit(0, 'THB'));

  assert.equal(normalizeObjectStoryId('100088123', '987654321'), '100088123_987654321');
  assert.equal(
    normalizeObjectStoryId('100088123', '100088123_987654321'),
    '100088123_987654321'
  );
});

test('4. Stop-Loss evaluation respects min_spend gate and triggers accurately when breached', () => {
  const conditions = {
    metric: 'cost_per_message' as const,
    operator: 'gt' as const,
    threshold: 60,
    min_spend: 150,
  };

  // Below min_spend gate -> MUST NOT trigger even if cost_per_message is 90
  const earlyCheck = evaluateStopLossRule(conditions, {
    spend: 90,
    cpc: 12,
    cost_per_message: 90,
  });
  assert.equal(earlyCheck.triggered, false, 'Must not pause campaign before min_spend gate');

  // Above min_spend gate & healthy CPM -> MUST NOT trigger
  const healthyCheck = evaluateStopLossRule(conditions, {
    spend: 200,
    cpc: 6,
    cost_per_message: 40,
  });
  assert.equal(healthyCheck.triggered, false);

  // Above min_spend gate & breached CPM -> MUST trigger
  const breachedCheck = evaluateStopLossRule(conditions, {
    spend: 220,
    cpc: 15,
    cost_per_message: 73.33,
  });
  assert.equal(breachedCheck.triggered, true);
  assert.equal(breachedCheck.observedValue, 73.33);
});

test('5. daily_spend_cap guardrail rejects budgets exceeding account cap', () => {
  const withinCap = checkDailySpendCap({
    currentActiveDailyBudget: 1200,
    newDailyBudget: 300,
    dailySpendCap: 2000,
  });
  assert.equal(withinCap.allowed, true);
  assert.equal(withinCap.projectedTotal, 1500);
  assert.equal(withinCap.remaining, 800);

  const overCap = checkDailySpendCap({
    currentActiveDailyBudget: 1800,
    newDailyBudget: 300,
    dailySpendCap: 2000,
  });
  assert.equal(overCap.allowed, false);
  assert.equal(overCap.projectedTotal, 2100);
  assert.equal(overCap.remaining, 200);
});

test('6. Discriminated Zod validation for auto_boost and stop_loss rule payloads', () => {
  const validAutoBoost = automationRuleInputSchema.safeParse({
    name: 'ดันโพสต์ฮิตอัตโนมัติ',
    rule_type: 'auto_boost',
    is_active: true,
    conditions: {
      metric: 'total_engagement',
      operator: 'gte',
      threshold: 50,
      lookback_hours: 24,
    },
    action: {
      ad_account_id: 'ad_acc_1',
      preset_key: 'messages',
      daily_budget: 250,
      duration_days: 3,
    },
  });
  assert.equal(validAutoBoost.success, true);
  if (validAutoBoost.success) {
    assert.ok(formatRuleSummaryTh(validAutoBoost.data).includes('250'));
  }

  const invalidAutoBoostLowBudget = automationRuleInputSchema.safeParse({
    name: 'งบต่ำกว่าขั้นต่ำ',
    rule_type: 'auto_boost',
    conditions: { metric: 'likes', operator: 'gte', threshold: 20, lookback_hours: 12 },
    action: {
      ad_account_id: 'ad_acc_1',
      preset_key: 'engagement',
      daily_budget: 30, // < 50 THB
      duration_days: 2,
    },
  });
  assert.equal(invalidAutoBoostLowBudget.success, false);

  const invalidStopLossMinSpend = automationRuleInputSchema.safeParse({
    name: 'Stop-Loss ต่ำกว่า 100',
    rule_type: 'stop_loss',
    conditions: {
      metric: 'cost_per_message',
      operator: 'gt',
      threshold: 80,
      min_spend: 50, // < 100 THB
    },
    action: { type: 'pause_ad' },
  });
  assert.equal(invalidStopLossMinSpend.success, false);
});
