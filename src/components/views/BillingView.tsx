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
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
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
          <h1 className="text-xl sm:text-2xl font-semibold text-[#0F172A] tracking-[-0.02em]">
            แพ็กเกจและการชำระเงิน
          </h1>
          <p className="text-xs sm:text-sm text-[#64748B]">
            จัดการสิทธิ์การใช้งานร้านค้า โควตา Gemini AI และชำระเงินผ่าน PromptPay QR
          </p>
        </div>

        {isOwnerAdmin && onNavigate && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => onNavigate('admin_payments')}
            className="self-start sm:self-auto"
          >
            <ShieldCheck strokeWidth={1.75} className="h-4 w-4 text-[#7C3AED]" />
            ตรวจสลิปอนุมัติ (Admin)
          </Button>
        )}
      </div>

      {/* Current Plan Summary Card */}
      <Card className="p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-[#64748B]">แพ็กเกจปัจจุบัน</span>
              <Badge
                variant={
                  computed?.effectiveStatus === 'expired'
                    ? 'destructive'
                    : computed?.effectiveStatus === 'trialing'
                      ? 'warning'
                      : 'success'
                }
                dot
                className="text-[11px]"
              >
                {computed?.effectiveStatus === 'expired'
                  ? 'หมดอายุแล้ว'
                  : computed?.effectiveStatus === 'trialing'
                    ? 'ทดลองใช้งาน'
                    : 'กำลังใช้งาน'}
              </Badge>
            </div>
            <h2 className="text-lg sm:text-xl font-semibold text-[#0F172A] tracking-[-0.015em]">
              {currentPlan.thaiName}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-5 sm:text-right">
            <div>
              <p className="text-xs text-[#64748B]">ระยะเวลาคงเหลือ</p>
              <p className="text-lg font-semibold text-[#0F172A] font-sans tabular-nums tracking-tight">
                {isLifetime
                  ? 'ตลอดชีพ'
                  : computed?.effectiveStatus === 'expired'
                    ? '0 วัน'
                    : `เหลือ ${computed?.remainingDays ?? 7} วัน`}
              </p>
              {!isLifetime && subscription?.expiresAt && (
                <p className="text-[11px] text-[#64748B] font-sans tabular-nums">
                  ถึง {formatDateThai(subscription.expiresAt)}
                </p>
              )}
            </div>

            <div className="h-9 w-px bg-[#EDF2F7] hidden sm:block" />

            <div>
              <p className="text-xs text-[#64748B]">สิทธิ์กฎบอทอัตโนมัติ</p>
              <p className="text-lg font-semibold text-[#0F172A] font-sans tabular-nums tracking-tight">
                {formatBotRulesLimit(subscription?.botRulesLimit ?? currentPlan.botRulesLimit)}
              </p>
            </div>
          </div>
        </div>

        {/* AI Quota Progress Bar */}
        <div className="pt-4 border-t border-[#EDF2F7] space-y-2">
          <div className="flex items-center justify-between text-xs gap-2">
            <span className="font-medium text-[#334155] flex items-center gap-1.5">
              <Sparkles strokeWidth={1.75} className="h-3.5 w-3.5 text-[#7C3AED]" />
              โควตาแคปชัน Gemini AI ประจำเดือน
            </span>
            <span className="font-semibold text-[#0F172A] font-sans tabular-nums">
              {aiUsed.toLocaleString()} / {aiLimit.toLocaleString()} ครั้ง
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-[#EFF1F4] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                aiPercent >= 95 ? 'bg-[#DF1B41]' : 'bg-[#7C3AED]'
              }`}
              style={{ width: `${aiPercent}%` }}
            />
          </div>
          {subscription?.quotaResetAt && (
            <p className="text-[11px] text-[#64748B] font-sans tabular-nums">
              รีเซ็ตโควตารอบถัดไปวันที่ {formatDateThai(subscription.quotaResetAt)}
            </p>
          )}
        </div>
      </Card>

      {/* Highlighted 50-Seat Founder Pass Launch Card */}
      <Card highlighted className="p-5 sm:p-6 relative overflow-hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-3 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="primary-solid" className="text-[11px] py-1">
                <Crown strokeWidth={1.75} className="h-3.5 w-3.5" />
                Founder Pass · เปิดตัวจำนวนจำกัด
              </Badge>
              <Badge
                variant={founderSoldOut ? 'default' : 'primary'}
                dot={!founderSoldOut}
                className="text-[11px] py-1 font-semibold tabular-nums"
              >
                เหลือ {remainingSeats} / {FOUNDER_PASS_MAX_SEATS} สิทธิ์
              </Badge>
            </div>

            <div className="space-y-1">
              <h2 className="text-lg sm:text-xl font-semibold text-[#0F172A] tracking-[-0.015em]">
                {founderPlan.thaiName}
              </h2>
              <p className="text-sm text-[#334155] leading-relaxed">{founderPlan.tagline}</p>
            </div>

            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              {founderPlan.features.map((feat) => (
                <li key={feat} className="flex items-start gap-2 text-xs text-[#334155]">
                  <Check strokeWidth={2} className="h-4 w-4 text-[#7C3AED] shrink-0 mt-0.5" />
                  <span>{feat}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-end justify-between gap-4 pt-4 lg:pt-0 border-t lg:border-t-0 border-[#EDF2F7] shrink-0 lg:min-w-[220px]">
            <div className="lg:text-right">
              <p className="text-3xl font-semibold text-[#0F172A] font-sans tabular-nums tracking-[-0.025em]">
                ฿{founderPlan.priceThb.toLocaleString()}
              </p>
              <p className="text-xs text-[#64748B] mt-0.5">ชำระครั้งเดียว · ใช้งานตลอดชีพ</p>
            </div>

            <Button
              type="button"
              disabled={founderSoldOut || isLifetime}
              onClick={() => setCheckoutPlan('founder_pass')}
              className="w-full sm:w-auto lg:w-full px-5 font-semibold"
            >
              {isLifetime
                ? 'คุณถือสิทธิ์นี้แล้ว'
                : founderSoldOut
                  ? 'สิทธิ์เต็มครบ 50 ที่นั่งแล้ว'
                  : 'รับสิทธิ์ Founder Pass'}
            </Button>
          </div>
        </div>
      </Card>

      {/* Monthly / Yearly Toggle + Standard Plans */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A]">แพ็กเกจรายเดือนและรายปี</h2>
            <p className="text-xs text-[#64748B]">
              ไม่มีผูกบัตรเครดิตอัตโนมัติ ต่ออายุเมื่อต้องการใช้งานด้วย PromptPay QR
            </p>
          </div>

          {/* Segmented Billing Cycle Toggle */}
          <div
            role="tablist"
            aria-label="รอบการชำระเงิน"
            className="inline-flex p-1 rounded-lg bg-[#EFF1F4] border border-[#E7EAF0]/80 self-start sm:self-auto"
          >
            <button
              type="button"
              role="tab"
              aria-selected={billingCycle === 'monthly'}
              onClick={() => setBillingCycle('monthly')}
              className={`min-h-[38px] sm:min-h-[34px] px-3.5 py-1.5 rounded-md text-xs font-medium transition-all duration-150 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED]/25 ${
                billingCycle === 'monthly'
                  ? 'bg-white text-[#0F172A] font-semibold shadow-[0_1px_2px_rgba(10,37,64,0.06)]'
                  : 'text-[#334155] hover:text-[#0F172A]'
              }`}
            >
              รายเดือน
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={billingCycle === 'yearly'}
              onClick={() => setBillingCycle('yearly')}
              className={`min-h-[38px] sm:min-h-[34px] px-3.5 py-1.5 rounded-md text-xs font-medium transition-all duration-150 whitespace-nowrap flex items-center gap-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED]/25 ${
                billingCycle === 'yearly'
                  ? 'bg-white text-[#0F172A] font-semibold shadow-[0_1px_2px_rgba(10,37,64,0.06)]'
                  : 'text-[#334155] hover:text-[#0F172A]'
              }`}
            >
              <span>รายปี</span>
              <Badge variant="success" className="px-1.5 py-0 text-[10px]">
                ประหยัด 2 เดือน
              </Badge>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[starterPlan, proPlan].map((plan) => {
            const isPro = plan.code.startsWith('pro');
            const isCurrent =
              subscription?.planCode === plan.code && computed?.effectiveStatus === 'active';
            return (
              <Card
                key={plan.code}
                interactive
                className="p-5 sm:p-6 flex flex-col justify-between gap-5"
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-base font-semibold text-[#0F172A]">{plan.thaiName}</h3>
                        {isPro && (
                          <Badge variant="primary" className="text-[10px] px-2 py-0.5">
                            แนะนำ
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-[#64748B]">{plan.tagline}</p>
                    </div>
                    {plan.savingsBadge && (
                      <Badge variant="success" className="text-[11px] shrink-0">
                        {plan.savingsBadge}
                      </Badge>
                    )}
                  </div>

                  <div className="flex items-baseline gap-1.5">
                    <span className="text-3xl font-semibold text-[#0F172A] font-sans tabular-nums tracking-[-0.025em]">
                      ฿{plan.priceThb.toLocaleString()}
                    </span>
                    <span className="text-xs text-[#64748B] font-sans tabular-nums">
                      / {plan.durationDays} วัน
                    </span>
                  </div>

                  <ul className="space-y-2.5 pt-3 border-t border-[#EDF2F7]">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2.5 text-xs text-[#334155]">
                        <Check strokeWidth={2} className="h-4 w-4 text-[#7C3AED] shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Button
                  type="button"
                  variant={isPro ? 'default' : 'secondary'}
                  onClick={() => setCheckoutPlan(plan.code as PaidPlanCode)}
                  className="w-full font-semibold"
                >
                  {isCurrent ? 'ต่ออายุแพ็กเกจนี้' : `เลือก ${plan.thaiName}`}
                </Button>
              </Card>
            );
          })}
        </div>
      </section>

      {/* Payment History */}
      <Card className="overflow-hidden">
        <div className="px-5 py-4 border-b border-[#EDF2F7] bg-[#F7F8FA]/40 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ReceiptText strokeWidth={1.75} className="h-4 w-4 text-[#64748B]" />
            <h2 className="text-sm font-semibold text-[#0F172A]">ประวัติการแจ้งชำระเงิน</h2>
          </div>
          <span className="text-xs text-[#64748B] font-sans tabular-nums">
            {paymentSlips.length} รายการ
          </span>
        </div>

        {paymentSlips.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-[#64748B]">
            ยังไม่มีรายการแจ้งชำระเงินของร้านนี้
          </div>
        ) : (
          <div className="divide-y divide-[#EDF2F7]">
            {paymentSlips.map((slip) => {
              const slipPlan = BILLING_PLANS[slip.planCode];
              return (
                <div
                  key={slip.id}
                  className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-[#F7F8FA]/40 transition-colors"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-medium text-[#0F172A] truncate">
                      {slipPlan.thaiName}
                    </p>
                    <p className="text-xs text-[#64748B] flex items-center gap-1.5 font-sans tabular-nums">
                      <Clock strokeWidth={1.75} className="h-3.5 w-3.5 text-[#64748B] shrink-0" />
                      <span className="truncate">
                        {formatDateTimeThai(slip.createdAt)}
                        {slip.note ? ` · ${slip.note}` : ''}
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-sm font-semibold text-[#0F172A] font-sans tabular-nums">
                      ฿{slip.amountThb.toLocaleString()}
                    </span>
                    <Badge
                      variant={
                        slip.status === 'approved'
                          ? 'success'
                          : slip.status === 'rejected'
                            ? 'destructive'
                            : 'warning'
                      }
                      dot
                      className="text-[11px]"
                    >
                      {slip.status === 'approved'
                        ? 'อนุมัติแล้ว'
                        : slip.status === 'rejected'
                          ? 'ไม่ผ่านการตรวจ'
                          : 'รอตรวจสอบ'}
                    </Badge>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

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
