import { useMemo, useState } from 'react';
import { AlertTriangle, Bot, Loader2, Rocket } from 'lucide-react';
import { motion } from 'motion/react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { META_AD_PRESETS } from '../../lib/ads/presets';
import {
  formatCleanCampaignName,
  getCostPerChatTier,
  type TrendWindowDays,
} from '../../lib/ads/performance-trends';
import type { AppView } from '../../lib/types';
import { DashboardWidget } from '../ads/DashboardWidget';
import { Badge, type BadgeVariant } from '../ui/badge';
import { Button } from '../ui/button';
import { Card } from '../ui/card';

interface AdsDashboardViewProps {
  onNavigate: (view: AppView) => void;
}

type DateRangeKey = 'today' | '7d' | '14d' | '30d';
type CampaignStatusFilter = 'all' | 'active' | 'paused';

const RANGE_OPTIONS: Array<{
  key: DateRangeKey;
  label: string;
  badgeLabel: string;
  factor: number;
  trendDays: TrendWindowDays;
}> = [
  { key: 'today', label: 'วันนี้', badgeLabel: 'วันนี้', factor: 0.35, trendDays: 1 },
  { key: '7d', label: '7 วัน', badgeLabel: '7 วันล่าสุด', factor: 1, trendDays: 7 },
  { key: '14d', label: '14 วัน', badgeLabel: '14 วันล่าสุด', factor: 1.8, trendDays: 14 },
  { key: '30d', label: '30 วัน', badgeLabel: '30 วันล่าสุด', factor: 2.6, trendDays: 30 },
];

const STATUS_FILTER_OPTIONS: Array<{ key: CampaignStatusFilter; label: string }> = [
  { key: 'all', label: 'ทั้งหมด' },
  { key: 'active', label: 'กำลังทำงาน' },
  { key: 'paused', label: 'หยุดอยู่' },
];

function getCostBadgeVariant(tier: ReturnType<typeof getCostPerChatTier>): BadgeVariant {
  switch (tier) {
    case 'efficient':
      return 'success';
    case 'moderate':
      return 'warning';
    case 'high':
      return 'destructive';
    default:
      return 'default';
  }
}

export function AdsDashboardView({ onNavigate }: AdsDashboardViewProps) {
  const { campaigns, adAccounts, loadingData, toggleCampaignStatus, showToast } = useWorkspace();
  const [range, setRange] = useState<DateRangeKey>('7d');
  const [statusFilter, setStatusFilter] = useState<CampaignStatusFilter>('all');
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [selectedTrendCampaignId, setSelectedTrendCampaignId] = useState<string>('all');

  const activeRangeOpt = RANGE_OPTIONS.find((r) => r.key === range) ?? RANGE_OPTIONS[1];
  const rangeFactor = activeRangeOpt.factor;

  const expiringAdAccounts = useMemo(() => {
    return adAccounts.filter((acc) => {
      if (!acc.isActive || !acc.tokenExpiresAt) return false;
      const daysLeft = Math.ceil(
        (new Date(acc.tokenExpiresAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24)
      );
      return daysLeft < 7;
    });
  }, [adAccounts]);

  const shortExpiringAccountName = useMemo(() => {
    if (expiringAdAccounts.length === 0) return '';
    const first = expiringAdAccounts[0].accountName;
    const baseName = first.split('—')[0]?.trim() || first;
    return baseName.replace(/\s+Ads$/i, '').trim();
  }, [expiringAdAccounts]);

  const metrics = useMemo(() => {
    let totalSpend = 0;
    let totalMessages = 0;
    let totalReach = 0;
    let totalImpressions = 0;
    let totalClicks = 0;

    for (const camp of campaigns) {
      totalSpend += camp.spend * rangeFactor;
      totalMessages += Math.round(camp.messagingConversationsStarted * rangeFactor);
      totalReach += Math.round(camp.reach * rangeFactor);
      totalImpressions += Math.round(camp.impressions * rangeFactor);
      totalClicks += Math.round(camp.clicks * rangeFactor);
    }

    const avgCostPerMessage = totalMessages > 0 ? totalSpend / totalMessages : null;
    const avgCtr = totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : 0;

    return {
      totalSpend,
      totalMessages,
      avgCostPerMessage,
      totalReach,
      avgCtr,
    };
  }, [campaigns, rangeFactor]);

  const filteredCampaigns = useMemo(() => {
    if (statusFilter === 'all') return campaigns;
    if (statusFilter === 'active') return campaigns.filter((c) => c.status === 'active');
    return campaigns.filter((c) => c.status !== 'active');
  }, [campaigns, statusFilter]);

  async function handleToggle(campaignId: string, currentStatus: string) {
    const nextStatus = currentStatus === 'active' ? 'paused' : 'active';
    setTogglingId(campaignId);
    try {
      await toggleCampaignStatus(campaignId, nextStatus);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'เปลี่ยนสถานะไม่สำเร็จ');
    } finally {
      setTogglingId(null);
    }
  }

  return (
    <div className="space-y-4 pb-4 overflow-x-hidden">
      {/* 1. Compact Hero Header & Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-0.5">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-semibold tracking-[-0.02em] text-[#0F172A]">
            แดชบอร์ดยิงแอด
          </h1>
          <p className="text-xs sm:text-sm text-[#64748B] mt-0.5 truncate">
            ติดตามผล เปิด-ปิดแคมเปญ และคุมงบอัตโนมัติ
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:flex sm:items-center shrink-0">
          <Button
            type="button"
            variant="secondary"
            onClick={() => onNavigate('rules')}
            className="font-semibold"
          >
            <Bot strokeWidth={1.75} className="h-4 w-4 text-[#7C3AED] shrink-0" />
            <span>กฎอัตโนมัติ</span>
          </Button>
          <Button
            type="button"
            onClick={() => onNavigate('boost')}
            className="font-semibold"
          >
            <Rocket strokeWidth={1.75} className="h-4 w-4 shrink-0" />
            <span>ยิงแอดด่วน</span>
          </Button>
        </div>
      </div>

      {/* 2. Slim Inline Ad-Account Expiration Warning Bar */}
      {expiringAdAccounts.length > 0 && (
        <div
          role="alert"
          className="rounded-xl bg-[#FFFBEB] border border-[#FDE68A] px-4 py-3 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertTriangle strokeWidth={1.75} className="h-4 w-4 text-[#B45309] shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#0F172A] truncate">
                บัญชี {shortExpiringAccountName} ใกล้หมดอายุ (&lt;7 วัน)
              </p>
              <p className="text-[11px] text-[#B45309] truncate">
                ต่ออายุเพื่อให้บอทดูแลโฆษณาได้ต่อเนื่อง
              </p>
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => onNavigate('connections')}
            className="shrink-0 bg-[#B45309] hover:bg-[#92400E] shadow-none"
          >
            ต่ออายุ
          </Button>
        </div>
      )}

      {/* 3. Single Global Date Range Filter */}
      <div
        role="group"
        aria-label="ช่วงเวลาสรุปผลโฆษณา"
        className="bg-[#EFF1F4] border border-[#E7EAF0]/70 p-1 rounded-lg grid grid-cols-4 gap-1"
      >
        {RANGE_OPTIONS.map((opt) => {
          const active = range === opt.key;
          return (
            <button
              key={opt.key}
              type="button"
              aria-pressed={active}
              onClick={() => setRange(opt.key)}
              className={`relative min-h-[38px] sm:min-h-[34px] rounded-md text-xs transition-colors flex items-center justify-center whitespace-nowrap cursor-pointer ${
                active
                  ? 'text-[#0F172A] font-semibold'
                  : 'text-[#334155] font-medium hover:text-[#0F172A]'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="adsDateRange"
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="absolute inset-0 rounded-md bg-white shadow-[0_1px_2px_rgba(10,37,64,0.06)] border border-[#E7EAF0]/60"
                />
              )}
              <span className="relative z-10">{opt.label}</span>
            </button>
          );
        })}
      </div>

      {/* 4. 2x2 Executive KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="p-4">
          <p className="text-xs font-medium text-[#64748B]">ยอดใช้จ่ายรวม</p>
          <p className="text-xl sm:text-2xl font-semibold text-[#0F172A] font-sans tabular-nums tracking-[-0.025em] mt-1">
            ฿{metrics.totalSpend.toLocaleString('th-TH', { maximumFractionDigits: 0 })}
          </p>
          <p className="text-[11px] text-[#64748B] mt-1 truncate">
            ทุกแคมเปญ · {activeRangeOpt.badgeLabel}
          </p>
        </Card>

        <Card className="p-4">
          <p className="text-xs font-medium text-[#64748B]">ยอดทักแชท</p>
          <p className="text-xl sm:text-2xl font-semibold text-[#0F172A] font-sans tabular-nums tracking-[-0.025em] mt-1">
            {metrics.totalMessages.toLocaleString()}
          </p>
          <p className="text-[11px] text-[#64748B] mt-1 truncate">
            การเริ่มสนทนาผ่านแชท
          </p>
        </Card>

        <Card className="p-4">
          <p className="text-xs font-medium text-[#64748B]">ต้นทุนเฉลี่ยต่อแชท</p>
          <p className="text-xl sm:text-2xl font-semibold text-[#7C3AED] font-sans tabular-nums tracking-[-0.025em] mt-1">
            {metrics.avgCostPerMessage !== null
              ? `฿${metrics.avgCostPerMessage.toFixed(2)}`
              : '—'}
          </p>
          <p className="text-[11px] text-[#64748B] mt-1 truncate">
            ต้นทุนต่อการทักแชท
          </p>
        </Card>

        <Card className="p-4">
          <p className="text-xs font-medium text-[#64748B]">ยอดเข้าถึง / CTR</p>
          <p className="text-xl sm:text-2xl font-semibold text-[#0F172A] font-sans tabular-nums tracking-[-0.025em] mt-1">
            {metrics.totalReach.toLocaleString()}
          </p>
          <p className="text-[11px] text-[#64748B] font-sans tabular-nums mt-1 truncate">
            CTR เฉลี่ย {metrics.avgCtr.toFixed(2)}%
          </p>
        </Card>
      </div>

      {/* 5. Compact Performance Trend & Metrics Card */}
      <DashboardWidget
        campaigns={campaigns}
        days={activeRangeOpt.trendDays}
        periodBadgeLabel={activeRangeOpt.badgeLabel}
        hideWindowSwitcher={true}
        selectedCampaignId={selectedTrendCampaignId}
        onSelectCampaign={setSelectedTrendCampaignId}
        isLoading={loadingData}
        onCreateCampaign={() => onNavigate('boost')}
      />

      {/* 6. Campaign Section: Mobile Card Stack + Desktop Overflow-Safe Table */}
      <section aria-label="รายการแคมเปญโฆษณา">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-sm font-semibold text-[#0F172A] whitespace-nowrap">
              รายการแคมเปญโฆษณา
            </h2>
            <Badge variant="primary" className="px-2 py-0 text-[11px] tabular-nums shrink-0">
              {filteredCampaigns.length}
            </Badge>
          </div>

          <div
            role="group"
            aria-label="กรองสถานะแคมเปญ"
            className="bg-[#EFF1F4] border border-[#E7EAF0]/70 p-1 rounded-lg inline-flex text-[11px] shrink-0"
          >
            {STATUS_FILTER_OPTIONS.map((opt) => {
              const active = statusFilter === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setStatusFilter(opt.key)}
                  className={`min-h-[32px] px-2.5 py-1 rounded-md font-medium transition-all duration-150 whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-white text-[#0F172A] font-semibold shadow-[0_1px_2px_rgba(10,37,64,0.06)]'
                      : 'text-[#334155] hover:text-[#0F172A]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Mobile Campaign Card Stack (Zero Horizontal Scroll at 375px) */}
        <div className="md:hidden space-y-3" data-testid="mobile-campaign-stack">
          {filteredCampaigns.map((camp) => {
            const isActive = camp.status === 'active';
            const scaledSpend = camp.spend * rangeFactor;
            const scaledMsgs = Math.round(camp.messagingConversationsStarted * rangeFactor);
            const cpm = scaledMsgs > 0 ? scaledSpend / scaledMsgs : null;
            const costTier = getCostPerChatTier(cpm);
            const preset = META_AD_PRESETS[camp.presetKey];
            const objectiveLabel = preset?.shortLabelTh ?? camp.objective;
            const cleanName = formatCleanCampaignName(camp.name, objectiveLabel);
            const isFocusedInChart = selectedTrendCampaignId === camp.id;

            return (
              <Card
                key={camp.id}
                highlighted={isFocusedInChart}
                className="p-4 transition-all"
              >
                {/* Top Row: Title + Metadata Pills + 1-Tap Switch */}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedTrendCampaignId((prev) => (prev === camp.id ? 'all' : camp.id))
                      }
                      className="text-left group focus-visible:outline-none cursor-pointer"
                    >
                      <p className="text-sm font-semibold text-[#0F172A] leading-snug line-clamp-2 group-hover:text-[#7C3AED] transition-colors">
                        {cleanName}
                      </p>
                    </button>

                    <div className="flex flex-wrap items-center gap-1.5 mt-2">
                      <Badge variant={isActive ? 'success' : 'default'} dot className="text-[10.5px] px-2 py-0.5">
                        {isActive ? 'กำลังทำงาน' : 'หยุดชั่วคราว'}
                      </Badge>

                      <Badge variant="primary" className="text-[10.5px] px-2 py-0.5">
                        {objectiveLabel}
                      </Badge>

                      {camp.triggeredByRuleId && (
                        <Badge variant="info" className="text-[10px] px-1.5 py-0.5">
                          บอทอัตโนมัติ
                        </Badge>
                      )}
                    </div>
                  </div>

                  {/* Instant Auto-Save Toggle Switch (44px tap area) */}
                  <div className="shrink-0">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={isActive}
                      data-state={isActive ? 'checked' : 'unchecked'}
                      aria-label={`${isActive ? 'หยุดชั่วคราว' : 'เปิดใช้งาน'}แคมเปญ ${cleanName}`}
                      disabled={togglingId === camp.id || camp.status === 'completed'}
                      onClick={() => void handleToggle(camp.id, camp.status)}
                      className="h-11 px-1 inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
                    >
                      <span
                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                          isActive ? 'bg-[#7C3AED]' : 'bg-[#CBD5E1]'
                        }`}
                      >
                        {togglingId === camp.id ? (
                          <Loader2
                            strokeWidth={2}
                            className="h-3.5 w-3.5 animate-spin text-white mx-auto"
                          />
                        ) : (
                          <span
                            className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                              isActive ? 'translate-x-6' : 'translate-x-1'
                            }`}
                          />
                        )}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Bottom 3-Column Metric Strip */}
                <div className="mt-3 pt-3 border-t border-[#EDF2F7] grid grid-cols-3 gap-2">
                  <div>
                    <p className="text-[10.5px] text-[#64748B]">งบ/วัน</p>
                    <p className="text-xs font-semibold text-[#0F172A] font-sans tabular-nums mt-0.5">
                      ฿{camp.dailyBudget.toLocaleString()}
                    </p>
                  </div>

                  <div>
                    <p className="text-[10.5px] text-[#64748B]">ใช้จ่ายแล้ว</p>
                    <p className="text-xs font-semibold text-[#0F172A] font-sans tabular-nums mt-0.5">
                      ฿{scaledSpend.toLocaleString('th-TH', { maximumFractionDigits: 0 })}
                    </p>
                  </div>

                  <div>
                    <p className="text-[10.5px] text-[#64748B]">ทักแชท / เฉลี่ย</p>
                    <div className="flex items-center gap-1.5 mt-0.5 flex-wrap font-sans tabular-nums">
                      <span className="text-xs font-semibold text-[#0F172A]">
                        {scaledMsgs.toLocaleString()}
                      </span>
                      {cpm !== null ? (
                        <Badge
                          variant={getCostBadgeVariant(costTier)}
                          className="text-[10px] px-1.5 py-0"
                        >
                          ฿{Math.round(cpm).toLocaleString()}/แชท
                        </Badge>
                      ) : (
                        <span className="text-xs text-[#64748B]">—</span>
                      )}
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}

          {filteredCampaigns.length === 0 && (
            <Card className="p-8 text-center text-xs text-[#64748B]">
              ไม่มีแคมเปญในสถานะที่เลือก
            </Card>
          )}
        </div>

        {/* Desktop Table Layout (hidden md:block, overflow-x-auto protected) */}
        <Card className="hidden md:block overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E7EAF0] bg-[#EFF1F4]/70 text-xs font-medium text-[#334155]">
                  <th className="py-3 px-5">แคมเปญ</th>
                  <th className="py-3 px-4 whitespace-nowrap">สถานะ</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">งบ/วัน</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">ใช้จ่ายแล้ว</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">ทักแชท</th>
                  <th className="py-3 px-5 text-right whitespace-nowrap">เฉลี่ย/แชท</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF2F7] text-sm">
                {filteredCampaigns.map((camp) => {
                  const isActive = camp.status === 'active';
                  const scaledSpend = camp.spend * rangeFactor;
                  const scaledMsgs = Math.round(camp.messagingConversationsStarted * rangeFactor);
                  const cpm = scaledMsgs > 0 ? scaledSpend / scaledMsgs : null;
                  const costTier = getCostPerChatTier(cpm);
                  const preset = META_AD_PRESETS[camp.presetKey];
                  const objectiveLabel = preset?.shortLabelTh ?? camp.objective;
                  const cleanName = formatCleanCampaignName(camp.name, objectiveLabel);
                  const isFocusedInChart = selectedTrendCampaignId === camp.id;

                  return (
                    <tr
                      key={camp.id}
                      className={`transition-colors ${
                        isFocusedInChart ? 'bg-[#7C3AED]/[0.05]' : 'hover:bg-[#F7F8FA]/60'
                      }`}
                    >
                      <td className="py-3.5 px-5">
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedTrendCampaignId((prev) => (prev === camp.id ? 'all' : camp.id))
                          }
                          aria-pressed={isFocusedInChart}
                          className="text-left group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED]/25 rounded-md cursor-pointer"
                        >
                          <p className="font-semibold text-[#0F172A] group-hover:text-[#7C3AED] transition-colors">
                            {cleanName}
                          </p>
                          <div className="flex items-center gap-1.5 mt-1">
                            <Badge variant="primary" className="text-[10.5px] px-2 py-0">
                              {objectiveLabel}
                            </Badge>
                            {camp.triggeredByRuleId && (
                              <span className="text-xs text-[#64748B]">· เปิดโดยบอทอัตโนมัติ</span>
                            )}
                            {isFocusedInChart && (
                              <span className="text-xs text-[#7C3AED] font-medium">
                                · กำลังแสดงบนกราฟแนวโน้ม
                              </span>
                            )}
                          </div>
                        </button>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="inline-flex items-center gap-2.5">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={isActive}
                            data-state={isActive ? 'checked' : 'unchecked'}
                            aria-label={`${isActive ? 'หยุดชั่วคราว' : 'เปิดใช้งาน'}แคมเปญ ${cleanName} (Desktop)`}
                            disabled={togglingId === camp.id || camp.status === 'completed'}
                            onClick={() => void handleToggle(camp.id, camp.status)}
                            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
                              isActive ? 'bg-[#7C3AED]' : 'bg-[#CBD5E1]'
                            }`}
                          >
                            {togglingId === camp.id ? (
                              <Loader2
                                strokeWidth={2}
                                className="h-3.5 w-3.5 animate-spin text-white mx-auto"
                              />
                            ) : (
                              <span
                                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                                  isActive ? 'translate-x-6' : 'translate-x-1'
                                }`}
                              />
                            )}
                          </button>
                          <Badge variant={isActive ? 'success' : 'default'} dot className="text-[11px]">
                            {isActive ? 'กำลังทำงาน' : 'หยุดชั่วคราว'}
                          </Badge>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-sans tabular-nums text-[#0F172A] whitespace-nowrap">
                        ฿{camp.dailyBudget.toLocaleString()}
                      </td>
                      <td className="py-3.5 px-4 text-right font-sans tabular-nums text-[#0F172A] whitespace-nowrap">
                        ฿{scaledSpend.toLocaleString('th-TH', { maximumFractionDigits: 0 })}
                      </td>
                      <td className="py-3.5 px-4 text-right font-sans tabular-nums font-semibold text-[#0F172A] whitespace-nowrap">
                        {scaledMsgs.toLocaleString()}
                      </td>
                      <td className="py-3.5 px-5 text-right font-sans tabular-nums whitespace-nowrap">
                        {cpm !== null ? (
                          <Badge
                            variant={getCostBadgeVariant(costTier)}
                            className="text-xs font-semibold"
                          >
                            ฿{Math.round(cpm).toLocaleString()}/แชท
                          </Badge>
                        ) : (
                          <span className="text-[#64748B]">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </section>
    </div>
  );
}
