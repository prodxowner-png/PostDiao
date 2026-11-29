import {
  BILLING_PLANS,
  FOUNDER_PASS_MAX_SEATS,
  type PaidPlanCode,
  type PlanCode,
  type SubscriptionStatus,
} from './plans';

export interface SubscriptionRecord {
  workspaceId: string;
  ownerId: string;
  workspaceName: string;
  planCode: PlanCode;
  status: SubscriptionStatus;
  expiresAt: string | null; // null for lifetime founder_pass
  aiQuotaLimit: number;
  aiQuotaUsed: number;
  quotaResetAt: string;
  botRulesLimit: number; // -1 = unlimited
  updatedAt: string;
  createdAt: string;
}

export interface PaymentSlipRecord {
  id: string;
  ownerId: string;
  workspaceId: string;
  workspaceName: string;
  submitterEmail: string;
  planCode: PaidPlanCode;
  amountThb: number;
  slipImageUrl: string;
  slipRef: string | null;
  status: 'pending' | 'approved' | 'rejected';
  note: string;
  createdAt: string;
  reviewedAt: string | null;
  reviewedBy: string | null;
}

export type WorkspaceAction =
  | 'post_publish'
  | 'ai_generation'
  | 'bot_worker'
  | 'create_bot_rule';

export interface WorkspaceAccessResult {
  allowed: boolean;
  effectiveStatus: SubscriptionStatus;
  remainingDays: number | null; // null = lifetime
  aiQuotaRemaining: number;
  reason?:
    | 'subscription_expired'
    | 'ai_quota_exceeded'
    | 'bot_rules_limit_reached';
  message?: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function createTrialSubscription(params: {
  workspaceId: string;
  ownerId: string;
  workspaceName: string;
  now?: Date;
}): SubscriptionRecord {
  const now = params.now ?? new Date();
  const trial = BILLING_PLANS.trial;
  const expiresAt = new Date(now.getTime() + (trial.durationDays ?? 7) * DAY_MS).toISOString();
  const quotaResetAt = new Date(now.getTime() + 30 * DAY_MS).toISOString();
  const nowIso = now.toISOString();

  return {
    workspaceId: params.workspaceId,
    ownerId: params.ownerId,
    workspaceName: params.workspaceName,
    planCode: 'trial',
    status: 'trialing',
    expiresAt,
    aiQuotaLimit: trial.aiQuotaLimit,
    aiQuotaUsed: 0,
    quotaResetAt,
    botRulesLimit: trial.botRulesLimit,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function computeEffectiveSubscription(
  sub: SubscriptionRecord,
  now: Date = new Date()
): {
  effectiveStatus: SubscriptionStatus;
  remainingDays: number | null;
  effectiveAiQuotaUsed: number;
  needsQuotaReset: boolean;
} {
  const nowMs = now.getTime();
  const resetMs = sub.quotaResetAt ? new Date(sub.quotaResetAt).getTime() : Number.POSITIVE_INFINITY;
  const needsQuotaReset = Number.isFinite(resetMs) && nowMs >= resetMs;
  const effectiveAiQuotaUsed = needsQuotaReset ? 0 : Math.max(0, sub.aiQuotaUsed);

  if (sub.planCode === 'founder_pass' && sub.status === 'active') {
    return {
      effectiveStatus: 'active',
      remainingDays: null,
      effectiveAiQuotaUsed,
      needsQuotaReset,
    };
  }

  if (sub.status === 'expired') {
    return {
      effectiveStatus: 'expired',
      remainingDays: 0,
      effectiveAiQuotaUsed,
      needsQuotaReset,
    };
  }

  if (!sub.expiresAt) {
    return {
      effectiveStatus: sub.status,
      remainingDays: null,
      effectiveAiQuotaUsed,
      needsQuotaReset,
    };
  }

  const expiresMs = new Date(sub.expiresAt).getTime();
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
    return {
      effectiveStatus: 'expired',
      remainingDays: 0,
      effectiveAiQuotaUsed,
      needsQuotaReset,
    };
  }

  const remainingDays = Math.max(1, Math.ceil((expiresMs - nowMs) / DAY_MS));
  return {
    effectiveStatus: sub.status,
    remainingDays,
    effectiveAiQuotaUsed,
    needsQuotaReset,
  };
}

export function checkWorkspaceAccess(
  sub: SubscriptionRecord | null | undefined,
  action: WorkspaceAction,
  options?: {
    now?: Date;
    currentRuleCount?: number;
  }
): WorkspaceAccessResult {
  const now = options?.now ?? new Date();
  if (!sub) {
    return {
      allowed: false,
      effectiveStatus: 'expired',
      remainingDays: 0,
      aiQuotaRemaining: 0,
      reason: 'subscription_expired',
      message:
        'ไม่พบสิทธิ์การใช้งานของร้านค้า กรุณาตรวจสอบแพ็กเกจที่หน้าแพ็กเกจและการชำระเงิน',
    };
  }

  const state = computeEffectiveSubscription(sub, now);
  const aiQuotaRemaining = Math.max(0, sub.aiQuotaLimit - state.effectiveAiQuotaUsed);

  if (state.effectiveStatus === 'expired') {
    return {
      allowed: false,
      effectiveStatus: 'expired',
      remainingDays: 0,
      aiQuotaRemaining: 0,
      reason: 'subscription_expired',
      message:
        'แพ็กเกจของคุณหมดอายุแล้ว กรุณาต่ออายุที่หน้าการชำระเงินเพื่อเผยแพร่โพสต์ ใช้ Gemini AI และรันบอทอัตโนมัติต่อ (คุณยังสามารถดูโพสต์และสถิติย้อนหลังได้ตามปกติ)',
    };
  }

  if (action === 'ai_generation' && state.effectiveAiQuotaUsed >= sub.aiQuotaLimit) {
    return {
      allowed: false,
      effectiveStatus: state.effectiveStatus,
      remainingDays: state.remainingDays,
      aiQuotaRemaining: 0,
      reason: 'ai_quota_exceeded',
      message: `โควตาสร้างแคปชัน Gemini AI ครบ ${sub.aiQuotaLimit.toLocaleString()} ครั้งในรอบเดือนนี้แล้ว กรุณาอัปเกรดแพ็กเกจเพื่อเพิ่มโควตา`,
    };
  }

  if (
    action === 'create_bot_rule' &&
    sub.botRulesLimit >= 0 &&
    (options?.currentRuleCount ?? 0) >= sub.botRulesLimit
  ) {
    return {
      allowed: false,
      effectiveStatus: state.effectiveStatus,
      remainingDays: state.remainingDays,
      aiQuotaRemaining,
      reason: 'bot_rules_limit_reached',
      message: `แพ็กเกจปัจจุบันสร้างกฎบอทอัตโนมัติได้สูงสุด ${sub.botRulesLimit} กฎ กรุณาอัปเกรดแพ็กเกจเพื่อเพิ่มสิทธิ์`,
    };
  }

  return {
    allowed: true,
    effectiveStatus: state.effectiveStatus,
    remainingDays: state.remainingDays,
    aiQuotaRemaining,
  };
}

export function applyApprovedPlanToSubscription(params: {
  current: SubscriptionRecord;
  planCode: PaidPlanCode;
  approvedFounderSeats: number;
  now?: Date;
}): {
  ok: true;
  nextSubscription: SubscriptionRecord;
  nextFounderSeats: number;
} | {
  ok: false;
  error: string;
} {
  const now = params.now ?? new Date();
  const plan = BILLING_PLANS[params.planCode];

  if (params.planCode === 'founder_pass') {
    const alreadyFounder =
      params.current.planCode === 'founder_pass' && params.current.status === 'active';
    if (!alreadyFounder && params.approvedFounderSeats >= FOUNDER_PASS_MAX_SEATS) {
      return {
        ok: false,
        error: `สิทธิ์ Founder Pass เต็มจำนวน ${FOUNDER_PASS_MAX_SEATS} ที่นั่งแล้ว ไม่สามารถอนุมัติเพิ่มได้`,
      };
    }

    const nowIso = now.toISOString();
    const nextQuotaResetAt = new Date(now.getTime() + 30 * DAY_MS).toISOString();
    return {
      ok: true,
      nextFounderSeats: alreadyFounder
        ? params.approvedFounderSeats
        : params.approvedFounderSeats + 1,
      nextSubscription: {
        ...params.current,
        planCode: 'founder_pass',
        status: 'active',
        expiresAt: null,
        aiQuotaLimit: plan.aiQuotaLimit,
        aiQuotaUsed: 0,
        quotaResetAt: nextQuotaResetAt,
        botRulesLimit: plan.botRulesLimit,
        updatedAt: nowIso,
      },
    };
  }

  const durationDays = plan.durationDays ?? 30;
  const currentExpiresMs = params.current.expiresAt
    ? new Date(params.current.expiresAt).getTime()
    : 0;
  const baseMs =
    params.current.status === 'active' &&
    params.current.planCode !== 'trial' &&
    Number.isFinite(currentExpiresMs) &&
    currentExpiresMs > now.getTime()
      ? currentExpiresMs
      : now.getTime();

  const nextExpiresAt = new Date(baseMs + durationDays * DAY_MS).toISOString();
  const nextQuotaResetAt = new Date(now.getTime() + 30 * DAY_MS).toISOString();

  return {
    ok: true,
    nextFounderSeats: params.approvedFounderSeats,
    nextSubscription: {
      ...params.current,
      planCode: params.planCode,
      status: 'active',
      expiresAt: nextExpiresAt,
      aiQuotaLimit: plan.aiQuotaLimit,
      aiQuotaUsed: 0,
      quotaResetAt: nextQuotaResetAt,
      botRulesLimit: plan.botRulesLimit,
      updatedAt: now.toISOString(),
    },
  };
}
