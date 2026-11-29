import { randomUUID } from 'node:crypto';
import {
  BILLING_PLANS,
  FOUNDER_PASS_MAX_SEATS,
  getRemainingFounderSeats,
  type PaidPlanCode,
} from './plans';
import {
  applyApprovedPlanToSubscription,
  checkWorkspaceAccess,
  computeEffectiveSubscription,
  createTrialSubscription,
  type PaymentSlipRecord,
  type SubscriptionRecord,
  type WorkspaceAction,
  type WorkspaceAccessResult,
} from './guard';

export interface FounderPassStats {
  approvedSeats: number;
  remainingSeats: number;
  maxSeats: number;
}

const subscriptions = new Map<string, SubscriptionRecord>();
const paymentSlips = new Map<string, PaymentSlipRecord>();
const usedSlipRefs = new Set<string>();

// Platform-wide approved Founder Pass seat counter (seeded with 12 early adopters -> 38 / 50 left)
let approvedFounderSeats = 12;

function createDemoSlipSvgDataUrl(amountLabel: string, refCode: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="480" viewBox="0 0 360 480"><rect width="360" height="480" rx="20" fill="#F8FAFC"/><rect x="20" y="20" width="320" height="440" rx="16" fill="#FFFFFF" stroke="#E2E8F0"/><circle cx="180" cy="76" r="24" fill="#ECFDF5"/><path d="M169 76l7 7 15-15" fill="none" stroke="#059669" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/><text x="180" y="126" text-anchor="middle" font-family="sans-serif" font-size="16" font-weight="700" fill="#0F172A">โอนเงินสำเร็จ</text><text x="180" y="148" text-anchor="middle" font-family="sans-serif" font-size="12" fill="#64748B">PromptPay QR Transfer</text><line x1="44" y1="172" x2="316" y2="172" stroke="#F1F5F9" stroke-width="1.5"/><text x="48" y="206" font-family="sans-serif" font-size="12" fill="#64748B">ผู้รับเงิน</text><text x="312" y="206" text-anchor="end" font-family="sans-serif" font-size="13" font-weight="600" fill="#0F172A">บจก. โพสต์เดียว เทคโนโลยี</text><text x="48" y="242" font-family="sans-serif" font-size="12" fill="#64748B">จำนวนเงิน</text><text x="312" y="242" text-anchor="end" font-family="sans-serif" font-size="20" font-weight="700" fill="#0F172A">${amountLabel}</text><text x="48" y="278" font-family="sans-serif" font-size="12" fill="#64748B">เลขที่อ้างอิง</text><text x="312" y="278" text-anchor="end" font-family="sans-serif" font-size="12" font-weight="500" fill="#334155">${refCode}</text><rect x="44" y="316" width="272" height="108" rx="12" fill="#F8FAFC" stroke="#E2E8F0"/><text x="180" y="362" text-anchor="middle" font-family="sans-serif" font-size="12" font-weight="600" fill="#475569">สลิปตัวอย่างสำหรับทดสอบระบบอนุมัติ</text><text x="180" y="386" text-anchor="middle" font-family="sans-serif" font-size="11" fill="#94A3B8">PostDiao Verified Slip Preview</text></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf-8').toString('base64')}`;
}

function ensureInitialSeedData() {
  if (!subscriptions.has('ws_demo_postdiao')) {
    const trial = createTrialSubscription({
      workspaceId: 'ws_demo_postdiao',
      ownerId: 'demo_owner',
      workspaceName: 'ร้าน Baan Botanica TH',
    });
    trial.aiQuotaUsed = 4;
    subscriptions.set('ws_demo_postdiao', trial);
  }

  if (!subscriptions.has('ws_demo_matchacraft')) {
    const otherTrial = createTrialSubscription({
      workspaceId: 'ws_demo_matchacraft',
      ownerId: 'demo_owner_2',
      workspaceName: 'ร้าน Matcha Craft BKK',
    });
    subscriptions.set('ws_demo_matchacraft', otherTrial);
  }

  if (paymentSlips.size === 0) {
    const seedSlipId = 'slip_demo_pending_01';
    paymentSlips.set(seedSlipId, {
      id: seedSlipId,
      ownerId: 'demo_owner_2',
      workspaceId: 'ws_demo_matchacraft',
      workspaceName: 'ร้าน Matcha Craft BKK',
      submitterEmail: 'owner@matchacraft.th',
      planCode: 'pro_monthly',
      amountThb: BILLING_PLANS.pro_monthly.priceThb,
      slipImageUrl: createDemoSlipSvgDataUrl('฿790.00', '202604019842103'),
      slipRef: null,
      status: 'pending',
      note: 'โอนผ่าน K PLUS ช่วงบ่ายครับ',
      createdAt: new Date(Date.now() - 45 * 60 * 1000).toISOString(),
      reviewedAt: null,
      reviewedBy: null,
    });
  }
}

ensureInitialSeedData();

export function getFounderPassStats(): FounderPassStats {
  ensureInitialSeedData();
  return {
    approvedSeats: approvedFounderSeats,
    remainingSeats: getRemainingFounderSeats(approvedFounderSeats),
    maxSeats: FOUNDER_PASS_MAX_SEATS,
  };
}

export function setFounderPassApprovedSeats(seats: number): FounderPassStats {
  approvedFounderSeats = Math.max(0, Math.min(FOUNDER_PASS_MAX_SEATS, Math.floor(seats)));
  return getFounderPassStats();
}

export function getOrCreateWorkspaceSubscription(params: {
  workspaceId: string;
  ownerId?: string;
  workspaceName?: string;
}): SubscriptionRecord {
  ensureInitialSeedData();
  const existing = subscriptions.get(params.workspaceId);
  if (existing) {
    const computed = computeEffectiveSubscription(existing);
    if (computed.needsQuotaReset) {
      const resetSub: SubscriptionRecord = {
        ...existing,
        aiQuotaUsed: 0,
        quotaResetAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        status: computed.effectiveStatus,
        updatedAt: new Date().toISOString(),
      };
      subscriptions.set(params.workspaceId, resetSub);
      return resetSub;
    }
    if (computed.effectiveStatus !== existing.status) {
      const updated = { ...existing, status: computed.effectiveStatus };
      subscriptions.set(params.workspaceId, updated);
      return updated;
    }
    return existing;
  }

  const trial = createTrialSubscription({
    workspaceId: params.workspaceId,
    ownerId: params.ownerId || 'owner_default',
    workspaceName: params.workspaceName || 'PostDiao Store',
  });
  subscriptions.set(params.workspaceId, trial);
  return trial;
}

export function syncWorkspaceSubscription(sub: SubscriptionRecord): SubscriptionRecord {
  ensureInitialSeedData();
  subscriptions.set(sub.workspaceId, sub);
  return sub;
}

export function checkServerWorkspaceAccess(
  workspaceId: string | undefined,
  action: WorkspaceAction,
  options?: { currentRuleCount?: number }
): WorkspaceAccessResult {
  ensureInitialSeedData();
  if (!workspaceId) {
    // Default demo workspace fallback when workspaceId is omitted in standalone API calls
    const demoSub = getOrCreateWorkspaceSubscription({ workspaceId: 'ws_demo_postdiao' });
    return checkWorkspaceAccess(demoSub, action, options);
  }
  const sub = getOrCreateWorkspaceSubscription({ workspaceId });
  return checkWorkspaceAccess(sub, action, options);
}

export function incrementServerAiQuota(workspaceId: string | undefined): SubscriptionRecord {
  const id = workspaceId || 'ws_demo_postdiao';
  const sub = getOrCreateWorkspaceSubscription({ workspaceId: id });
  const next: SubscriptionRecord = {
    ...sub,
    aiQuotaUsed: Math.min(sub.aiQuotaLimit, sub.aiQuotaUsed + 1),
    updatedAt: new Date().toISOString(),
  };
  subscriptions.set(id, next);
  return next;
}

export function listWorkspacePaymentSlips(workspaceId: string): PaymentSlipRecord[] {
  ensureInitialSeedData();
  return Array.from(paymentSlips.values())
    .filter((s) => s.workspaceId === workspaceId)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export function isDemoWorkspaceId(workspaceId: string): boolean {
  return workspaceId.startsWith('ws_demo_');
}

export function listAllPaymentSlips(options?: { demoOnly?: boolean }): PaymentSlipRecord[] {
  ensureInitialSeedData();
  const all = Array.from(paymentSlips.values());
  const scoped = options?.demoOnly ? all.filter((s) => isDemoWorkspaceId(s.workspaceId)) : all;
  return scoped.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export function isSlipRefAlreadyUsed(slipRef: string | null | undefined): boolean {
  if (!slipRef) return false;
  return usedSlipRefs.has(slipRef.trim());
}

export function createPaymentSlipRecord(params: {
  id?: string;
  ownerId: string;
  workspaceId: string;
  workspaceName: string;
  submitterEmail: string;
  planCode: PaidPlanCode;
  slipImageUrl: string;
  note?: string;
  slipRef?: string | null;
  autoApprove?: boolean;
  reviewedBy?: string | null;
}):
  | {
      ok: true;
      slip: PaymentSlipRecord;
      subscription: SubscriptionRecord;
      founderPass: FounderPassStats;
    }
  | {
      ok: false;
      statusCode: number;
      error: string;
    } {
  ensureInitialSeedData();
  const plan = BILLING_PLANS[params.planCode];
  const cleanRef = params.slipRef?.trim() || null;

  if (cleanRef && usedSlipRefs.has(cleanRef)) {
    return {
      ok: false,
      statusCode: 409,
      error: 'สลิปนี้ถูกใช้งานไปแล้วในระบบ ไม่สามารถส่งซ้ำได้',
    };
  }

  const currentSub = getOrCreateWorkspaceSubscription({
    workspaceId: params.workspaceId,
    ownerId: params.ownerId,
    workspaceName: params.workspaceName,
  });

  if (
    params.planCode === 'founder_pass' &&
    currentSub.planCode !== 'founder_pass' &&
    approvedFounderSeats >= FOUNDER_PASS_MAX_SEATS
  ) {
    return {
      ok: false,
      statusCode: 409,
      error: `สิทธิ์ Founder Pass เต็มครบ ${FOUNDER_PASS_MAX_SEATS} ที่นั่งแล้ว กรุณาเลือกแพ็กเกจ Starter หรือ Pro แทน`,
    };
  }

  const nowIso = new Date().toISOString();
  const slipId = params.id || `slip_${randomUUID().replace(/-/g, '').slice(0, 14)}`;

  if (params.autoApprove) {
    const applied = applyApprovedPlanToSubscription({
      current: currentSub,
      planCode: params.planCode,
      approvedFounderSeats,
    });
    if (!applied.ok) {
      return { ok: false, statusCode: 409, error: applied.error };
    }

    approvedFounderSeats = applied.nextFounderSeats;
    subscriptions.set(params.workspaceId, applied.nextSubscription);
    if (cleanRef) usedSlipRefs.add(cleanRef);

    const approvedSlip: PaymentSlipRecord = {
      id: slipId,
      ownerId: params.ownerId,
      workspaceId: params.workspaceId,
      workspaceName: params.workspaceName,
      submitterEmail: params.submitterEmail,
      planCode: params.planCode,
      amountThb: plan.priceThb,
      slipImageUrl: params.slipImageUrl,
      slipRef: cleanRef,
      status: 'approved',
      note: (params.note ?? '').trim().slice(0, 300),
      createdAt: nowIso,
      reviewedAt: nowIso,
      reviewedBy: params.reviewedBy || 'slipok-auto',
    };
    paymentSlips.set(slipId, approvedSlip);

    return {
      ok: true,
      slip: approvedSlip,
      subscription: applied.nextSubscription,
      founderPass: getFounderPassStats(),
    };
  }

  const pendingSlip: PaymentSlipRecord = {
    id: slipId,
    ownerId: params.ownerId,
    workspaceId: params.workspaceId,
    workspaceName: params.workspaceName,
    submitterEmail: params.submitterEmail,
    planCode: params.planCode,
    amountThb: plan.priceThb,
    slipImageUrl: params.slipImageUrl,
    slipRef: null,
    status: 'pending',
    note: (params.note ?? '').trim().slice(0, 300),
    createdAt: nowIso,
    reviewedAt: null,
    reviewedBy: null,
  };
  paymentSlips.set(slipId, pendingSlip);

  return {
    ok: true,
    slip: pendingSlip,
    subscription: currentSub,
    founderPass: getFounderPassStats(),
  };
}

export function reviewPaymentSlipRecord(params: {
  slipId: string;
  action: 'approve' | 'reject';
  reviewerEmail: string;
  slipRef?: string;
  note?: string;
  demoOnly?: boolean;
}):
  | {
      ok: true;
      slip: PaymentSlipRecord;
      subscription: SubscriptionRecord;
      founderPass: FounderPassStats;
    }
  | {
      ok: false;
      statusCode: number;
      error: string;
    } {
  ensureInitialSeedData();
  const slip = paymentSlips.get(params.slipId);
  if (!slip) {
    return { ok: false, statusCode: 404, error: 'ไม่พบรายการสลิปที่ระบุ' };
  }

  if (params.demoOnly && !isDemoWorkspaceId(slip.workspaceId)) {
    return {
      ok: false,
      statusCode: 403,
      error: 'โหมดสาธิตไม่สามารถอนุมัติหรือปฏิเสธสลิปของร้านค้าจริงได้ กรุณาเข้าสู่ระบบด้วยบัญชีผู้ดูแลใน ADMIN_EMAILS',
    };
  }

  if (slip.status !== 'pending') {
    return {
      ok: false,
      statusCode: 409,
      error: `รายการสลิปนี้ถูกดำเนินการแล้ว (${slip.status === 'approved' ? 'อนุมัติแล้ว' : 'ปฏิเสธแล้ว'})`,
    };
  }

  const nowIso = new Date().toISOString();
  const currentSub = getOrCreateWorkspaceSubscription({
    workspaceId: slip.workspaceId,
    ownerId: slip.ownerId,
    workspaceName: slip.workspaceName,
  });

  if (params.action === 'reject') {
    const rejected: PaymentSlipRecord = {
      ...slip,
      status: 'rejected',
      note: (params.note ?? slip.note).trim().slice(0, 300),
      reviewedAt: nowIso,
      reviewedBy: params.reviewerEmail,
    };
    paymentSlips.set(slip.id, rejected);
    return {
      ok: true,
      slip: rejected,
      subscription: currentSub,
      founderPass: getFounderPassStats(),
    };
  }

  const cleanRef =
    params.slipRef?.trim() || `MANUAL_${slip.id.slice(-8).toUpperCase()}_${Date.now().toString().slice(-5)}`;
  if (usedSlipRefs.has(cleanRef)) {
    return {
      ok: false,
      statusCode: 409,
      error: 'เลขที่อ้างอิงสลิป (slip_ref) นี้ถูกใช้งานไปแล้ว',
    };
  }

  const applied = applyApprovedPlanToSubscription({
    current: currentSub,
    planCode: slip.planCode,
    approvedFounderSeats,
  });

  if (!applied.ok) {
    return { ok: false, statusCode: 409, error: applied.error };
  }

  approvedFounderSeats = applied.nextFounderSeats;
  usedSlipRefs.add(cleanRef);
  subscriptions.set(slip.workspaceId, applied.nextSubscription);

  const approved: PaymentSlipRecord = {
    ...slip,
    status: 'approved',
    slipRef: cleanRef,
    note: (params.note ?? slip.note).trim().slice(0, 300),
    reviewedAt: nowIso,
    reviewedBy: params.reviewerEmail,
  };
  paymentSlips.set(slip.id, approved);

  return {
    ok: true,
    slip: approved,
    subscription: applied.nextSubscription,
    founderPass: getFounderPassStats(),
  };
}
