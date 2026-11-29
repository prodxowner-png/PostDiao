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

function getCostPillClass(tier: ReturnType<typeof getCostPerChatTier>): string {
  switch (tier) {
    case 'efficient':
      return 'bg-emerald-50 text-emerald-700 border border-emerald-200/70';
    case 'moderate':
      return 'bg-amber-50 text-amber-700 border border-amber-200/70';
    case 'high':
      return 'bg-rose-50 text-rose-700 border border-rose-200/70';
    default:
      return 'bg-slate-100 text-slate-500';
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
    <div className="space-y-3.5 pb-4">
      {/* 1. Compact Hero Header & Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 pt-1">
        <div className="min-w-0">
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
            แดชบอร์ดยิงแอด
          </h1>
          <p className="text-xs text-slate-500 mt-0.5 truncate">
            ติดตามผล เปิด-ปิดแคมเปญ และคุมงบอัตโนมัติ
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:flex sm:items-center shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('rules')}
            className="h-10.5 px-3.5 rounded-xl bg-white border border-violet-200/80 text-violet-700 font-medium text-sm flex items-center justify-center gap-2 hover:bg-violet-50/70 active:scale-[0.98] transition-all whitespace-nowrap cursor-pointer"
          >
            <Bot strokeWidth={1.85} className="h-4 w-4 text-violet-600 shrink-0" />
            <span>กฎอัตโนมัติ</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('boost')}
            className="h-10.5 px-4 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white font-medium text-sm shadow-md shadow-indigo-500/20 flex items-center justify-center gap-2 hover:from-violet-700 hover:to-indigo-700 active:scale-[0.98] transition-all whitespace-nowrap cursor-pointer"
          >
            <Rocket strokeWidth={1.85} className="h-4 w-4 shrink-0" />
            <span>ยิงแอดด่วน</span>
          </button>
        </div>
      </div>

      {/* 2. Slim Inline Ad-Account Expiration Warning Bar */}
      {expiringAdAccounts.length > 0 && (
        <div
          role="alert"
          className="rounded-2xl bg-amber-50/90 border border-amber-200/80 px-3.5 py-2.5 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertTriangle strokeWidth={2} className="h-4.5 w-4.5 text-amber-600 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-amber-950 truncate">
                บัญชี {shortExpiringAccountName} ใกล้หมดอายุ (&lt;7 วัน)
              </p>
              <p className="text-[11px] text-amber-700/90 truncate">
                ต่ออายุเพื่อให้บอทดูแลโฆษณาได้ต่อเนื่อง
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('connections')}
            className="shrink-0 h-8 px-3 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold shadow-xs active:scale-95 transition-all cursor-pointer"
          >
            ต่ออายุ
          </button>
        </div>
      )}

      {/* 3. Single Global Date Range Filter */}
      <div
        role="group"
        aria-label="ช่วงเวลาสรุปผลโฆษณา"
        className="bg-slate-100/90 p-1 rounded-xl grid grid-cols-4 gap-1"
      >
        {RANGE_OPTIONS.map((opt) => {
          const active = range === opt.key;
          return (
            <button
              key={opt.key}
              type="button"
              aria-pressed={active}
              onClick={() => setRange(opt.key)}
              className={`relative h-8 rounded-lg text-xs transition-colors flex items-center justify-center whitespace-nowrap cursor-pointer ${
                active
                  ? 'text-white font-semibold'
                  : 'text-slate-600 font-medium hover:text-slate-900'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="adsDateRange"
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  className="absolute inset-0 rounded-lg bg-violet-600 shadow-xs"
                />
              )}
              <span className="relative z-10">{opt.label}</span>
            </button>
          );
        })}
      </div>

      {/* 4. 2x2 Executive KPI Grid (Visible Above the Fold on Mobile) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
        <div className="rounded-2xl bg-white border border-slate-200/75 p-3.5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]">
          <p className="text-[11px] font-medium text-slate-500">ยอดใช้จ่ายรวม</p>
          <p className="text-xl sm:text-2xl font-bold text-slate-900 font-sans tabular-nums tracking-tight mt-0.5">
            ฿{metrics.totalSpend.toLocaleString('th-TH', { maximumFractionDigits: 0 })}
          </p>
          <p className="text-[10.5px] text-slate-400 mt-0.5 truncate">
            ทุกแคมเปญ · {activeRangeOpt.badgeLabel}
          </p>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200/75 p-3.5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]">
          <p className="text-[11px] font-medium text-slate-500">ยอดทักแชท</p>
          <p className="text-xl sm:text-2xl font-bold text-slate-900 font-sans tabular-nums tracking-tight mt-0.5">
            {metrics.totalMessages.toLocaleString()}
          </p>
          <p className="text-[10.5px] text-slate-400 mt-0.5 truncate">
            การเริ่มสนทนาผ่านแชท
          </p>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200/75 p-3.5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]">
          <p className="text-[11px] font-medium text-slate-500">ต้นทุนเฉลี่ยต่อแชท</p>
          <p className="text-xl sm:text-2xl font-bold text-violet-700 font-sans tabular-nums tracking-tight mt-0.5">
            {metrics.avgCostPerMessage !== null
              ? `฿${metrics.avgCostPerMessage.toFixed(2)}`
              : '—'}
          </p>
          <p className="text-[10.5px] text-slate-400 mt-0.5 truncate">
            ต้นทุนต่อการทักแชท
          </p>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200/75 p-3.5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]">
          <p className="text-[11px] font-medium text-slate-500">ยอดเข้าถึง / CTR</p>
          <p className="text-xl sm:text-2xl font-bold text-slate-900 font-sans tabular-nums tracking-tight mt-0.5">
            {metrics.totalReach.toLocaleString()}
          </p>
          <p className="text-[10.5px] text-slate-400 font-sans tabular-nums mt-0.5 truncate">
            CTR เฉลี่ย {metrics.avgCtr.toFixed(2)}%
          </p>
        </div>
      </div>

      {/* 5. Compact Performance Trend & Metrics Card (Bound to Global Date Range) */}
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

      {/* 6. Campaign Section: Mobile Card Stack + Desktop Table */}
      <section aria-label="รายการแคมเปญโฆษณา">
        <div className="flex items-center justify-between gap-1.5 mb-2.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <h2 className="text-[13.5px] sm:text-sm font-bold text-slate-900 whitespace-nowrap">
              รายการแคมเปญโฆษณา
            </h2>
            <span className="inline-flex items-center justify-center h-5 min-w-5 px-1.5 rounded-full bg-violet-100 text-violet-700 text-[11px] font-bold font-sans tabular-nums shrink-0">
              {filteredCampaigns.length}
            </span>
          </div>

          <div
            role="group"
            aria-label="กรองสถานะแคมเปญ"
            className="bg-slate-100/90 p-0.5 rounded-lg inline-flex text-[10.5px] sm:text-[11px] shrink-0"
          >
            {STATUS_FILTER_OPTIONS.map((opt) => {
              const active = statusFilter === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setStatusFilter(opt.key)}
                  className={`px-2 sm:px-2.5 py-1 rounded-md font-medium transition-all whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-white text-violet-700 font-semibold shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Mobile Campaign Card Stack (Zero Horizontal Scroll) */}
        <div className="md:hidden space-y-2.5" data-testid="mobile-campaign-stack">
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
              <div
                key={camp.id}
                className={`rounded-2xl bg-white border p-3.5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] transition-colors ${
                  isFocusedInChart ? 'border-violet-400 ring-1 ring-violet-400/30' : 'border-slate-200/75'
                }`}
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
                      <p className="text-[13.5px] font-semibold text-slate-900 leading-snug line-clamp-2 group-hover:text-violet-700 transition-colors">
                        {cleanName}
                      </p>
                    </button>

                    <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-medium ${
                          isActive
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            isActive ? 'bg-emerald-500' : 'bg-slate-400'
                          }`}
                          aria-hidden="true"
                        />
                        {isActive ? 'กำลังทำงาน' : 'หยุดชั่วคราว'}
                      </span>

                      <span className="bg-violet-50 text-violet-700 text-[10.5px] px-2 py-0.5 rounded-md font-medium">
                        {objectiveLabel}
                      </span>

                      {camp.triggeredByRuleId && (
                        <span className="bg-indigo-50 text-indigo-700 text-[10px] px-1.5 py-0.5 rounded-md font-medium">
                          บอทอัตโนมัติ
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Instant Auto-Save Toggle Switch */}
                  <div className="shrink-0 pt-0.5">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={isActive}
                      data-state={isActive ? 'checked' : 'unchecked'}
                      aria-label={`${isActive ? 'หยุดชั่วคราว' : 'เปิดใช้งาน'}แคมเปญ ${cleanName}`}
                      disabled={togglingId === camp.id || camp.status === 'completed'}
                      onClick={() => void handleToggle(camp.id, camp.status)}
                      className="relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 bg-slate-200 data-[state=checked]:bg-violet-600"
                    >
                      {togglingId === camp.id ? (
                        <Loader2
                          strokeWidth={2}
                          className="h-3.5 w-3.5 animate-spin text-white mx-auto"
                        />
                      ) : (
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-2xs transition-transform ${
                            isActive ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      )}
                    </button>
                  </div>
                </div>

                {/* Bottom 3-Column Metric Strip */}
                <div className="mt-3 pt-2.5 border-t border-slate-100 grid grid-cols-3 gap-2">
                  <div>
                    <p className="text-[10px] text-slate-400">งบ/วัน</p>
                    <p className="text-xs font-semibold text-slate-800 font-sans tabular-nums mt-0.5">
                      ฿{camp.dailyBudget.toLocaleString()}
                    </p>
                  </div>

                  <div>
                    <p className="text-[10px] text-slate-400">ใช้จ่ายแล้ว</p>
                    <p className="text-xs font-semibold text-slate-800 font-sans tabular-nums mt-0.5">
                      ฿{scaledSpend.toLocaleString('th-TH', { maximumFractionDigits: 0 })}
                    </p>
                  </div>

                  <div>
                    <p className="text-[10px] text-slate-400">ทักแชท / เฉลี่ย</p>
                    <div className="flex items-center gap-1.5 mt-0.5 flex-wrap font-sans tabular-nums">
                      <span className="text-xs font-bold text-slate-900">
                        {scaledMsgs.toLocaleString()}
                      </span>
                      {cpm !== null ? (
                        <span
                          className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md ${getCostPillClass(
                            costTier
                          )}`}
                        >
                          ฿{Math.round(cpm).toLocaleString()}/แชท
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}

          {filteredCampaigns.length === 0 && (
            <div className="rounded-2xl bg-white border border-slate-200/75 p-6 text-center text-xs text-slate-500">
              ไม่มีแคมเปญในสถานะที่เลือก
            </div>
          )}
        </div>

        {/* Desktop Table Layout (hidden md:block) */}
        <div className="hidden md:block rounded-2xl bg-white border border-slate-200/75 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] overflow-hidden">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/50 text-xs font-medium text-slate-500">
                <th className="py-3 px-5">แคมเปญ</th>
                <th className="py-3 px-4 whitespace-nowrap">สถานะ</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">งบ/วัน</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">ใช้จ่ายแล้ว</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">ทักแชท</th>
                <th className="py-3 px-5 text-right whitespace-nowrap">เฉลี่ย/แชท</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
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
                      isFocusedInChart ? 'bg-violet-50/40' : 'hover:bg-slate-50/70'
                    }`}
                  >
                    <td className="py-3.5 px-5">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedTrendCampaignId((prev) => (prev === camp.id ? 'all' : camp.id))
                        }
                        aria-pressed={isFocusedInChart}
                        className="text-left group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 rounded-md cursor-pointer"
                      >
                        <p className="font-semibold text-slate-900 group-hover:text-violet-700 transition-colors">
                          {cleanName}
                        </p>
                        <div className="flex items-center gap-1.5 mt-1">
                          <span className="bg-violet-50 text-violet-700 text-[10.5px] px-2 py-0.5 rounded-md font-medium">
                            {objectiveLabel}
                          </span>
                          {camp.triggeredByRuleId && (
                            <span className="text-xs text-slate-500">· เปิดโดยบอทอัตโนมัติ</span>
                          )}
                          {isFocusedInChart && (
                            <span className="text-xs text-violet-600 font-medium">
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
                          className="relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 bg-slate-200 data-[state=checked]:bg-violet-600"
                        >
                          {togglingId === camp.id ? (
                            <Loader2
                              strokeWidth={2}
                              className="h-3.5 w-3.5 animate-spin text-white mx-auto"
                            />
                          ) : (
                            <span
                              className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-2xs transition-transform ${
                                isActive ? 'translate-x-6' : 'translate-x-1'
                              }`}
                            />
                          )}
                        </button>
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap ${
                            isActive
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              isActive ? 'bg-emerald-500' : 'bg-slate-400'
                            }`}
                            aria-hidden="true"
                          />
                          {isActive ? 'กำลังทำงาน' : 'หยุดชั่วคราว'}
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right font-sans tabular-nums text-slate-900 whitespace-nowrap">
                      ฿{camp.dailyBudget.toLocaleString()}
                    </td>
                    <td className="py-3.5 px-4 text-right font-sans tabular-nums text-slate-900 whitespace-nowrap">
                      ฿{scaledSpend.toLocaleString('th-TH', { maximumFractionDigits: 0 })}
                    </td>
                    <td className="py-3.5 px-4 text-right font-sans tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {scaledMsgs.toLocaleString()}
                    </td>
                    <td className="py-3.5 px-5 text-right font-sans tabular-nums whitespace-nowrap">
                      {cpm !== null ? (
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold ${getCostPillClass(
                            costTier
                          )}`}
                        >
                          ฿{Math.round(cpm).toLocaleString()}/แชท
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
