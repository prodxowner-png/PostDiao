import { useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Crown,
  ReceiptText,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import {
  BILLING_PLANS,
  FOUNDER_PASS_MAX_SEATS,
  formatBotRulesLimit,
  type PaidPlanCode,
} from '../../lib/billing/plans';
import { computeEffectiveSubscription } from '../../lib/billing/guard';
import { PromptPayCheckoutDrawer } from '../billing/PromptPayCheckoutDrawer';
import type { AppView } from '../../lib/types';

interface BillingViewProps {
  onNavigate?: (view: AppView) => void;
}

function formatDateThai(iso: string | null): string {
  if (!iso) return 'ตลอดชีพ';
  return new Intl.DateTimeFormat('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(iso));
}

function formatDateTimeThai(iso: string): string {
  return new Intl.DateTimeFormat('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

export function BillingView({ onNavigate }: BillingViewProps) {
  const {
    subscription,
    paymentSlips,
    founderPassStats,
    isOwnerAdmin,
    refreshBilling,
  } = useWorkspace();

  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');
  const [checkoutPlan, setCheckoutPlan] = useState<PaidPlanCode | null>(null);

  const computed = useMemo(() => {
    if (!subscription) return null;
    return computeEffectiveSubscription(subscription);
  }, [subscription]);

  const currentPlan = subscription ? BILLING_PLANS[subscription.planCode] : BILLING_PLANS.trial;
  const aiUsed = computed?.effectiveAiQuotaUsed ?? subscription?.aiQuotaUsed ?? 0;
  const aiLimit = subscription?.aiQuotaLimit ?? currentPlan.aiQuotaLimit;
  const aiPercent = aiLimit > 0 ? Math.min(100, Math.round((aiUsed / aiLimit) * 100)) : 0;

  const isLifetime = subscription?.planCode === 'founder_pass' && computed?.effectiveStatus === 'active';
  const remainingSeats = founderPassStats.remainingSeats;
  const founderSoldOut = remainingSeats <= 0;

  const starterPlan =
    billingCycle === 'monthly' ? BILLING_PLANS.starter_monthly : BILLING_PLANS.starter_yearly;
  const proPlan =
    billingCycle === 'monthly' ? BILLING_PLANS.pro_monthly : BILLING_PLANS.pro_yearly;
  const founderPlan = BILLING_PLANS.founder_pass;

  return (
    <div className="space-y-6">
      {/* Executive Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-xl sm:text-2xl font-semibold text-slate-900 tracking-tight">
            แพ็กเกจและการชำระเงิน
          </h1>
          <p className="text-sm text-slate-500">
            จัดการสิทธิ์การใช้งานร้านค้า โควตา Gemini AI และชำระเงินผ่าน PromptPay QR
          </p>
        </div>

        {isOwnerAdmin && onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('admin_payments')}
            className="self-start sm:self-auto inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200/80 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors whitespace-nowrap cursor-pointer"
          >
            <ShieldCheck strokeWidth={1.75} className="h-4 w-4 text-slate-600" />
            ตรวจสลิปอนุมัติ (Admin)
          </button>
        )}
      </div>

      {/* Current Plan Summary Card */}
      <section className="bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-slate-500">แพ็กเกจปัจจุบัน</span>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap ${
                  computed?.effectiveStatus === 'expired'
                    ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/15'
                    : computed?.effectiveStatus === 'trialing'
                      ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-600/20'
                      : 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15'
                }`}
              >
                {computed?.effectiveStatus === 'expired'
                  ? 'หมดอายุแล้ว'
                  : computed?.effectiveStatus === 'trialing'
                    ? 'ทดลองใช้งาน'
                    : 'กำลังใช้งาน'}
              </span>
            </div>
            <h2 className="text-lg sm:text-xl font-semibold text-slate-900 tracking-tight">
              {currentPlan.thaiName}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-4 sm:text-right">
            <div>
              <p className="text-xs text-slate-500">ระยะเวลาคงเหลือ</p>
              <p className="text-lg font-semibold text-slate-900 font-sans tabular-nums tracking-tight">
                {isLifetime
                  ? 'ตลอดชีพ'
                  : computed?.effectiveStatus === 'expired'
                    ? '0 วัน'
                    : `เหลือ ${computed?.remainingDays ?? 7} วัน`}
              </p>
              {!isLifetime && subscription?.expiresAt && (
                <p className="text-[11px] text-slate-400 font-sans tabular-nums">
                  ถึง {formatDateThai(subscription.expiresAt)}
                </p>
              )}
            </div>

            <div className="h-9 w-px bg-slate-100 hidden sm:block" />

            <div>
              <p className="text-xs text-slate-500">สิทธิ์กฎบอทอัตโนมัติ</p>
              <p className="text-lg font-semibold text-slate-900 font-sans tabular-nums tracking-tight">
                {formatBotRulesLimit(subscription?.botRulesLimit ?? currentPlan.botRulesLimit)}
              </p>
            </div>
          </div>
        </div>

        {/* AI Quota Progress Bar */}
        <div className="pt-4 border-t border-slate-100 space-y-2">
          <div className="flex items-center justify-between text-xs gap-2">
            <span className="font-medium text-slate-700 flex items-center gap-1.5">
              <Sparkles strokeWidth={1.75} className="h-3.5 w-3.5 text-[#7C3AED]" />
              โควตาแคปชัน Gemini AI ประจำเดือน
            </span>
            <span className="font-semibold text-slate-900 font-sans tabular-nums">
              {aiUsed.toLocaleString()} / {aiLimit.toLocaleString()} ครั้ง
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${
                aiPercent >= 95
                  ? 'bg-rose-500'
                  : 'bg-gradient-to-r from-[#1D4ED8] via-[#4F46E5] to-[#7C3AED]'
              }`}
              style={{ width: `${aiPercent}%` }}
            />
          </div>
          {subscription?.quotaResetAt && (
            <p className="text-[11px] text-slate-400 font-sans tabular-nums">
              รีเซ็ตโควตารอบถัดไปวันที่ {formatDateThai(subscription.quotaResetAt)}
            </p>
          )}
        </div>
      </section>

      {/* Highlighted Founder Pass Launch Card */}
      <section className="bg-white rounded-2xl border border-slate-900/15 shadow-[0_2px_6px_rgba(15,23,42,0.04),0_12px_32px_-14px_rgba(15,23,42,0.14)] p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-3 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-900 text-white text-[11px] font-medium whitespace-nowrap">
                <Crown strokeWidth={1.75} className="h-3.5 w-3.5" />
                Founder Pass · เปิดตัวจำนวนจำกัด
              </span>
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold font-sans tabular-nums whitespace-nowrap ${
                  founderSoldOut
                    ? 'bg-slate-100 text-slate-500'
                    : 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-600/15'
                }`}
              >
                เหลือ {remainingSeats} / {FOUNDER_PASS_MAX_SEATS} สิทธิ์
              </span>
            </div>

            <div className="space-y-1">
              <h2 className="text-lg sm:text-xl font-semibold text-slate-900 tracking-tight">
                {founderPlan.thaiName}
              </h2>
              <p className="text-sm text-slate-600">{founderPlan.tagline}</p>
            </div>

            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              {founderPlan.features.map((feat) => (
                <li key={feat} className="flex items-start gap-2 text-xs text-slate-700">
                  <Check strokeWidth={2} className="h-4 w-4 text-slate-900 shrink-0 mt-0.5" />
                  <span>{feat}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-end justify-between gap-4 pt-4 lg:pt-0 border-t lg:border-t-0 border-slate-100 shrink-0 lg:min-w-[210px]">
            <div className="lg:text-right">
              <p className="text-3xl font-semibold text-slate-900 font-sans tabular-nums tracking-tight">
                ฿{founderPlan.priceThb.toLocaleString()}
              </p>
              <p className="text-xs text-slate-500">ชำระครั้งเดียว · ใช้งานตลอดชีพ</p>
            </div>

            <button
              type="button"
              disabled={founderSoldOut || isLifetime}
              onClick={() => setCheckoutPlan('founder_pass')}
              className="w-full sm:w-auto lg:w-full h-11 px-5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-500 text-white text-sm font-medium transition-colors whitespace-nowrap cursor-pointer"
            >
              {isLifetime
                ? 'คุณถือสิทธิ์นี้แล้ว'
                : founderSoldOut
                  ? 'สิทธิ์เต็มครบ 50 ที่นั่งแล้ว'
                  : 'รับสิทธิ์ Founder Pass'}
            </button>
          </div>
        </div>
      </section>

      {/* Monthly / Yearly Toggle + Standard Plans */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">แพ็กเกจรายเดือนและรายปี</h2>
            <p className="text-xs text-slate-500">
              ไม่มีผูกบัตรเครดิตอัตโนมัติ ต่ออายุเมื่อต้องการใช้งานด้วย PromptPay QR
            </p>
          </div>

          {/* Segmented Billing Cycle Toggle */}
          <div
            role="tablist"
            aria-label="รอบการชำระเงิน"
            className="inline-flex p-1 rounded-xl bg-slate-100 border border-slate-200/70 self-start sm:self-auto"
          >
            <button
              type="button"
              role="tab"
              aria-selected={billingCycle === 'monthly'}
              onClick={() => setBillingCycle('monthly')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all whitespace-nowrap cursor-pointer ${
                billingCycle === 'monthly'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              รายเดือน
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={billingCycle === 'yearly'}
              onClick={() => setBillingCycle('yearly')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                billingCycle === 'yearly'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>รายปี</span>
              <span className="px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-semibold">
                ประหยัด 2 เดือน
              </span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[starterPlan, proPlan].map((plan) => {
            const isPro = plan.code.startsWith('pro');
            const isCurrent =
              subscription?.planCode === plan.code && computed?.effectiveStatus === 'active';
            return (
              <div
                key={plan.code}
                className="bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] p-5 sm:p-6 flex flex-col justify-between gap-5"
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-semibold text-slate-900">{plan.thaiName}</h3>
                        {isPro && (
                          <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-semibold whitespace-nowrap">
                            แนะนำ
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500">{plan.tagline}</p>
                    </div>
                    {plan.savingsBadge && (
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-medium whitespace-nowrap shrink-0">
                        {plan.savingsBadge}
                      </span>
                    )}
                  </div>

                  <div className="flex items-baseline gap-1.5">
                    <span className="text-3xl font-semibold text-slate-900 font-sans tabular-nums tracking-tight">
                      ฿{plan.priceThb.toLocaleString()}
                    </span>
                    <span className="text-xs text-slate-500 font-sans tabular-nums">
                      / {plan.durationDays} วัน
                    </span>
                  </div>

                  <ul className="space-y-2.5 pt-2 border-t border-slate-100">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2.5 text-xs text-slate-700">
                        <Check strokeWidth={2} className="h-4 w-4 text-slate-900 shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={() => setCheckoutPlan(plan.code as PaidPlanCode)}
                  className={`w-full h-11 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                    isPro
                      ? 'bg-slate-900 hover:bg-slate-800 text-white'
                      : 'border border-slate-200/90 bg-white hover:bg-slate-50 text-slate-900'
                  }`}
                >
                  {isCurrent ? 'ต่ออายุแพ็กเกจนี้' : `เลือก ${plan.thaiName}`}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Payment History (Single-layer flat card) */}
      <section className="bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ReceiptText strokeWidth={1.75} className="h-4 w-4 text-slate-500" />
            <h2 className="text-sm font-semibold text-slate-900">ประวัติการแจ้งชำระเงิน</h2>
          </div>
          <span className="text-xs text-slate-400 font-sans tabular-nums">
            {paymentSlips.length} รายการ
          </span>
        </div>

        {paymentSlips.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-slate-500">
            ยังไม่มีรายการแจ้งชำระเงินของร้านนี้
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {paymentSlips.map((slip) => {
              const slipPlan = BILLING_PLANS[slip.planCode];
              return (
                <div
                  key={slip.id}
                  className="px-5 py-3.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-medium text-slate-900 truncate">
                      {slipPlan.thaiName}
                    </p>
                    <p className="text-xs text-slate-500 flex items-center gap-1.5 font-sans tabular-nums">
                      <Clock strokeWidth={1.75} className="h-3.5 w-3.5 text-slate-400" />
                      {formatDateTimeThai(slip.createdAt)}
                      {slip.note ? ` · ${slip.note}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-sm font-semibold text-slate-900 font-sans tabular-nums">
                      ฿{slip.amountThb.toLocaleString()}
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap ${
                        slip.status === 'approved'
                          ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15'
                          : slip.status === 'rejected'
                            ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/15'
                            : 'bg-amber-50 text-amber-800 ring-1 ring-amber-600/20'
                      }`}
                    >
                      {slip.status === 'approved'
                        ? 'อนุมัติแล้ว'
                        : slip.status === 'rejected'
                          ? 'ไม่ผ่านการตรวจ'
                          : 'รอตรวจสอบ'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <PromptPayCheckoutDrawer
        planCode={checkoutPlan}
        onClose={() => setCheckoutPlan(null)}
        onSuccess={() => {
          void refreshBilling();
        }}
      />
    </div>
  );
}
