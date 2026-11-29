import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BILLING_PLANS,
  FOUNDER_PASS_MAX_SEATS,
  formatBotRulesLimit,
  getRemainingFounderSeats,
} from './plans';
import {
  applyApprovedPlanToSubscription,
  checkWorkspaceAccess,
  createTrialSubscription,
} from './guard';
import { generatePromptPayQrForPlan, isAdminEmail } from './promptpay';
import {
  createPaymentSlipRecord,
  listAllPaymentSlips,
  reviewPaymentSlipRecord,
} from './server-store';

test('1. Exact pricing tiers, quotas, and Founder Pass 50-seat cap match spec', () => {
  assert.equal(BILLING_PLANS.trial.durationDays, 7);
  assert.equal(BILLING_PLANS.trial.aiQuotaLimit, 15);
  assert.equal(BILLING_PLANS.trial.botRulesLimit, 2);

  assert.equal(BILLING_PLANS.starter_monthly.priceThb, 390);
  assert.equal(BILLING_PLANS.starter_monthly.durationDays, 30);
  assert.equal(BILLING_PLANS.starter_monthly.aiQuotaLimit, 60);
  assert.equal(BILLING_PLANS.starter_monthly.botRulesLimit, 2);

  assert.equal(BILLING_PLANS.starter_yearly.priceThb, 3900);
  assert.equal(BILLING_PLANS.starter_yearly.durationDays, 365);

  assert.equal(BILLING_PLANS.pro_monthly.priceThb, 790);
  assert.equal(BILLING_PLANS.pro_monthly.durationDays, 30);
  assert.equal(BILLING_PLANS.pro_monthly.aiQuotaLimit, 250);
  assert.equal(BILLING_PLANS.pro_monthly.botRulesLimit, -1);
  assert.equal(formatBotRulesLimit(BILLING_PLANS.pro_monthly.botRulesLimit), 'ไม่จำกัด');

  assert.equal(BILLING_PLANS.pro_yearly.priceThb, 7900);
  assert.equal(BILLING_PLANS.pro_yearly.durationDays, 365);

  assert.equal(BILLING_PLANS.founder_pass.priceThb, 3990);
  assert.equal(BILLING_PLANS.founder_pass.durationDays, null);
  assert.equal(BILLING_PLANS.founder_pass.aiQuotaLimit, 100);
  assert.equal(BILLING_PLANS.founder_pass.botRulesLimit, 3);
  assert.equal(FOUNDER_PASS_MAX_SEATS, 50);
  assert.equal(getRemainingFounderSeats(18), 32);
  assert.equal(getRemainingFounderSeats(55), 0);
});

test('2. checkWorkspaceAccess enforces trial expiry, AI quota, monthly reset, and bot rules cap', () => {
  const start = new Date('2026-04-01T00:00:00.000Z');
  const trial = createTrialSubscription({
    workspaceId: 'ws_test',
    ownerId: 'uid_1',
    workspaceName: 'Test Shop',
    now: start,
  });

  // Active within 7-day trial
  const day2 = new Date('2026-04-03T00:00:00.000Z');
  const okPublish = checkWorkspaceAccess(trial, 'post_publish', { now: day2 });
  assert.equal(okPublish.allowed, true);
  assert.equal(okPublish.effectiveStatus, 'trialing');
  assert.equal(okPublish.remainingDays, 5);

  // Bot rules limit reached (trial max 2)
  const blockedRule = checkWorkspaceAccess(trial, 'create_bot_rule', {
    now: day2,
    currentRuleCount: 2,
  });
  assert.equal(blockedRule.allowed, false);
  assert.equal(blockedRule.reason, 'bot_rules_limit_reached');

  // AI quota exhausted
  const exhaustedAi = checkWorkspaceAccess({ ...trial, aiQuotaUsed: 15 }, 'ai_generation', {
    now: day2,
  });
  assert.equal(exhaustedAi.allowed, false);
  assert.equal(exhaustedAi.reason, 'ai_quota_exceeded');

  // Expired after 7 days
  const day9 = new Date('2026-04-10T00:00:00.000Z');
  const expiredPublish = checkWorkspaceAccess(trial, 'post_publish', { now: day9 });
  assert.equal(expiredPublish.allowed, false);
  assert.equal(expiredPublish.effectiveStatus, 'expired');
  assert.equal(expiredPublish.reason, 'subscription_expired');
  assert.ok(expiredPublish.message?.includes('หมดอายุ'));
});

test('3. applyApprovedPlanToSubscription extends active plans, grants lifetime Founder Pass, and blocks >50 seats', () => {
  const start = new Date('2026-04-01T00:00:00.000Z');
  const trial = createTrialSubscription({
    workspaceId: 'ws_test',
    ownerId: 'uid_1',
    workspaceName: 'Test Shop',
    now: start,
  });

  // Approve Pro Monthly -> active 30 days, unlimited bot rules
  const proRes = applyApprovedPlanToSubscription({
    current: trial,
    planCode: 'pro_monthly',
    approvedFounderSeats: 12,
    now: start,
  });
  assert.equal(proRes.ok, true);
  if (proRes.ok) {
    assert.equal(proRes.nextSubscription.planCode, 'pro_monthly');
    assert.equal(proRes.nextSubscription.status, 'active');
    assert.equal(proRes.nextSubscription.aiQuotaLimit, 250);
    assert.equal(proRes.nextSubscription.botRulesLimit, -1);
    assert.equal(proRes.nextSubscription.expiresAt, '2026-05-01T00:00:00.000Z');

    // Unlimited bot rules check
    const ruleAllowed = checkWorkspaceAccess(proRes.nextSubscription, 'create_bot_rule', {
      now: start,
      currentRuleCount: 25,
    });
    assert.equal(ruleAllowed.allowed, true);
  }

  // Approve Founder Pass -> expiresAt null + seats incremented
  const founderRes = applyApprovedPlanToSubscription({
    current: trial,
    planCode: 'founder_pass',
    approvedFounderSeats: 12,
    now: start,
  });
  assert.equal(founderRes.ok, true);
  if (founderRes.ok) {
    assert.equal(founderRes.nextSubscription.planCode, 'founder_pass');
    assert.equal(founderRes.nextSubscription.expiresAt, null);
    assert.equal(founderRes.nextSubscription.aiQuotaLimit, 100);
    assert.equal(founderRes.nextSubscription.botRulesLimit, 3);
    assert.equal(founderRes.nextFounderSeats, 13);

    // Founder Pass monthly AI quota resets after 30 days
    const after35Days = new Date('2026-05-06T00:00:00.000Z');
    const resetCheck = checkWorkspaceAccess(
      { ...founderRes.nextSubscription, aiQuotaUsed: 100 },
      'ai_generation',
      { now: after35Days }
    );
    assert.equal(resetCheck.allowed, true);
    assert.equal(resetCheck.remainingDays, null);
    assert.equal(resetCheck.aiQuotaRemaining, 100);
  }

  // Reject Founder Pass when all 50 seats are taken
  const soldOutRes = applyApprovedPlanToSubscription({
    current: trial,
    planCode: 'founder_pass',
    approvedFounderSeats: 50,
    now: start,
  });
  assert.equal(soldOutRes.ok, false);
});

test('4. PromptPay EMVCo QR generation produces exact-amount payload and valid PNG data URL', async () => {
  const qr = await generatePromptPayQrForPlan({
    planCode: 'founder_pass',
    promptPayId: '0812345678',
    accountName: 'PostDiao Co., Ltd.',
  });

  assert.equal(qr.amountThb, 3990);
  assert.equal(qr.accountName, 'PostDiao Co., Ltd.');
  assert.equal(qr.isDemoPromptPay, false);
  assert.ok(qr.qrPayload.startsWith('000201'), 'Must be valid EMVCo PromptPay payload');
  assert.ok(qr.qrPayload.includes('3990.00'), 'Must embed exact amount 3990.00');
  assert.ok(qr.qrDataUrl.startsWith('data:image/png;base64,'));
});

test('5. ADMIN_EMAILS allowlist check handles casing, quotes, semicolons, newlines, and default owner', () => {
  assert.equal(isAdminEmail('Owner@PostDiao.com', 'owner@postdiao.com,admin@postdiao.com'), true);
  assert.equal(
    isAdminEmail('b.b.thodsawat@gmail.com', '"b.b.thodsawat@gmail.com"; other@shop.th\n'),
    true
  );
  assert.equal(isAdminEmail('B.B.THODSAWAT@GMAIL.COM', ''), true);
  assert.equal(isAdminEmail('hacker@example.com', 'owner@postdiao.com'), false);
  assert.equal(isAdminEmail('', 'owner@postdiao.com'), false);
});

test('6. Demo admin scope cannot view or approve real (non-demo) workspace payment slips', () => {
  const realSlipRes = createPaymentSlipRecord({
    id: 'slip_real_customer_01',
    ownerId: 'uid_real_customer',
    workspaceId: 'ws_real_customer_01',
    workspaceName: 'Real Customer Store',
    submitterEmail: 'buyer@realstore.th',
    planCode: 'starter_monthly',
    slipImageUrl: 'data:image/png;base64,iVBORw0KGgo=',
  });
  assert.equal(realSlipRes.ok, true);

  const demoList = listAllPaymentSlips({ demoOnly: true });
  assert.equal(
    demoList.some((s) => s.id === 'slip_real_customer_01'),
    false,
    'Demo admin list must exclude non-demo customer slips'
  );

  const blockedReview = reviewPaymentSlipRecord({
    slipId: 'slip_real_customer_01',
    action: 'approve',
    reviewerEmail: 'demo-owner@postdiao.app',
    demoOnly: true,
  });
  assert.equal(blockedReview.ok, false);
  if (!blockedReview.ok) {
    assert.equal(blockedReview.statusCode, 403);
  }
});

