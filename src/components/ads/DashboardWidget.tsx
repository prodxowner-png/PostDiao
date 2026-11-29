import { useId, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Rocket, TrendingUp } from 'lucide-react';
import type { AdCampaignRecord } from '../../lib/types';
import {
  buildCampaignPerformanceTrends,
  formatCleanCampaignName,
  type CampaignTrendPoint,
  type TrendWindowDays,
} from '../../lib/ads/performance-trends';
import { META_AD_PRESETS } from '../../lib/ads/presets';

export type MetricViewMode = 'both' | 'ctr' | 'conversion';

export interface DashboardWidgetProps {
  campaigns: AdCampaignRecord[];
  days?: TrendWindowDays;
  defaultDays?: TrendWindowDays;
  periodBadgeLabel?: string;
  hideWindowSwitcher?: boolean;
  selectedCampaignId?: string;
  onSelectCampaign?: (campaignId: string) => void;
  isLoading?: boolean;
  onCreateCampaign?: () => void;
}

const METRIC_TABS: Array<{ id: MetricViewMode; label: string }> = [
  { id: 'both', label: 'ทั้งคู่' },
  { id: 'ctr', label: 'CTR' },
  { id: 'conversion', label: 'CVR' },
];

const WINDOW_OPTIONS: Array<{ value: TrendWindowDays; label: string }> = [
  { value: 7, label: '7 วัน' },
  { value: 14, label: '14 วัน' },
  { value: 30, label: '30 วัน' },
];

interface CustomTooltipPayloadItem {
  dataKey?: string;
  value?: number;
  payload?: CampaignTrendPoint;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
}

function TrendTooltip({ active, payload }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="bg-white/95 backdrop-blur-md border border-slate-200/80 rounded-xl shadow-[0_8px_24px_-8px_rgba(15,23,42,0.16)] px-3 py-2 text-xs space-y-1.5 min-w-[200px]">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-1">
        <p className="font-semibold text-slate-900">{point.fullDateLabel}</p>
        <span className="font-sans tabular-nums text-[11px] text-slate-500">
          ฿{point.spend.toLocaleString('th-TH', { maximumFractionDigits: 0 })}
        </span>
      </div>
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="h-2 w-2 rounded-full bg-indigo-600 shrink-0" aria-hidden="true" />
            CTR
          </span>
          <span className="font-sans tabular-nums font-semibold text-indigo-700">
            {point.ctr.toFixed(2)}%
          </span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="h-2 w-2 rounded-full bg-violet-600 shrink-0" aria-hidden="true" />
            Conversion Rate
          </span>
          <span className="font-sans tabular-nums font-semibold text-violet-700">
            {point.conversionRate.toFixed(2)}%
          </span>
        </div>
      </div>
      <div className="pt-1 border-t border-slate-100 grid grid-cols-3 gap-1.5 text-[10.5px] text-slate-500 font-sans tabular-nums">
        <span>แสดง {point.impressions.toLocaleString()}</span>
        <span className="text-center">คลิก {point.clicks.toLocaleString()}</span>
        <span className="text-right">แชท {point.conversions.toLocaleString()}</span>
      </div>
    </div>
  );
}

export function DashboardWidget({
  campaigns,
  days: controlledDays,
  defaultDays = 30,
  periodBadgeLabel,
  hideWindowSwitcher = false,
  selectedCampaignId: controlledCampaignId,
  onSelectCampaign,
  isLoading = false,
  onCreateCampaign,
}: DashboardWidgetProps) {
  const [internalDays, setInternalDays] = useState<TrendWindowDays>(defaultDays);
  const [metricView, setMetricView] = useState<MetricViewMode>('both');
  const [internalCampaignId, setInternalCampaignId] = useState<string>('all');

  const days = controlledDays ?? internalDays;
  const shouldShowWindowSwitcher = !hideWindowSwitcher && controlledDays === undefined;

  const badgeText =
    periodBadgeLabel ?? (days === 1 ? 'วันนี้' : `${days} วันล่าสุด`);

  const gradientUid = useId().replace(/:/g, '');
  const ctrGradId = `ctrFill-${gradientUid}`;
  const convGradId = `convFill-${gradientUid}`;
  const selectId = `campaign-trend-select-${gradientUid}`;

  const rawSelectedCampaignId = controlledCampaignId ?? internalCampaignId;

  const handleCampaignChange = (nextId: string) => {
    if (onSelectCampaign) {
      onSelectCampaign(nextId);
    } else {
      setInternalCampaignId(nextId);
    }
  };

  const effectiveCampaignId = useMemo(() => {
    if (rawSelectedCampaignId === 'all') return 'all';
    return campaigns.some((c) => c.id === rawSelectedCampaignId) ? rawSelectedCampaignId : 'all';
  }, [campaigns, rawSelectedCampaignId]);

  const trend = useMemo(
    () =>
      buildCampaignPerformanceTrends(campaigns, {
        days,
        campaignId: effectiveCampaignId,
      }),
    [campaigns, days, effectiveCampaignId]
  );

  const showCtr = metricView === 'both' || metricView === 'ctr';
  const showConversion = metricView === 'both' || metricView === 'conversion';
  const activeSeriesCount = (showCtr ? 1 : 0) + (showConversion ? 1 : 0);

  const yDomainMax = useMemo(() => {
    if (!trend.hasData) return 6;
    let maxVal = 1;
    for (const pt of trend.points) {
      if (showCtr && pt.ctr > maxVal) maxVal = pt.ctr;
      if (showConversion && pt.conversionRate > maxVal) maxVal = pt.conversionRate;
    }
    return Math.ceil(maxVal * 1.2 * 2) / 2;
  }, [trend, showCtr, showConversion]);

  return (
    <section
      data-testid="dashboard-widget"
      data-window-days={days}
      data-metric-view={metricView}
      data-series-count={activeSeriesCount}
      aria-labelledby={`trend-heading-${gradientUid}`}
      className="rounded-2xl bg-white border border-slate-200/75 p-3.5 sm:p-4 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]"
    >
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2">
        <h2
          id={`trend-heading-${gradientUid}`}
          className="text-sm font-bold text-slate-900 flex items-center gap-1.5 min-w-0"
        >
          <TrendingUp
            strokeWidth={2}
            className="h-4 w-4 text-violet-600 shrink-0"
            aria-hidden="true"
          />
          <span className="truncate">แนวโน้มประสิทธิภาพแคมเปญ</span>
        </h2>

        {shouldShowWindowSwitcher ? (
          <div
            role="group"
            aria-label="ช่วงเวลาย้อนหลัง"
            className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg shrink-0"
          >
            {WINDOW_OPTIONS.map((opt) => {
              const active = days === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setInternalDays(opt.value)}
                  className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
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
        ) : (
          <span className="shrink-0 inline-flex items-center px-2.5 py-0.5 rounded-full bg-violet-50 text-violet-700 border border-violet-200/60 text-[11px] font-semibold">
            {badgeText}
          </span>
        )}
      </div>

      {/* Single-Row Compact Control Bar */}
      <div className="flex items-center gap-2 mt-2.5">
        <div className="flex-1 min-w-0">
          <label htmlFor={selectId} className="sr-only">
            เลือกแคมเปญโฆษณา
          </label>
          <select
            id={selectId}
            value={effectiveCampaignId}
            onChange={(e) => handleCampaignChange(e.target.value)}
            className="w-full h-9 truncate rounded-xl border border-slate-200/85 bg-slate-50/70 px-2.5 text-xs font-medium text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 cursor-pointer"
          >
            <option value="all">ทุกแคมเปญ ({campaigns.length})</option>
            {campaigns.map((camp) => {
              const preset = META_AD_PRESETS[camp.presetKey];
              const cleanTitle = formatCleanCampaignName(camp.name, preset?.shortLabelTh);
              return (
                <option key={camp.id} value={camp.id}>
                  {cleanTitle}
                </option>
              );
            })}
          </select>
        </div>

        <div
          role="group"
          aria-label="เลือกตัวชี้วัดบนกราฟ"
          className="shrink-0 bg-slate-100 p-0.5 rounded-lg inline-flex text-[11px]"
        >
          {METRIC_TABS.map((tab) => {
            const active = metricView === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={active}
                onClick={() => setMetricView(tab.id)}
                className={`h-8 px-2.5 rounded-md font-medium transition-all whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-white text-violet-700 font-semibold shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {isLoading ? (
        <div aria-busy="true" aria-label="กำลังโหลดแนวโน้มประสิทธิภาพแคมเปญ" className="mt-3 space-y-2.5">
          <div className="grid grid-cols-2 gap-2.5">
            {[0, 1].map((idx) => (
              <div key={idx} className="rounded-xl bg-slate-50/80 border border-slate-200/70 p-3 space-y-2">
                <div className="h-3 w-20 rounded bg-slate-200/70 animate-pulse" />
                <div className="h-6 w-24 rounded bg-slate-200 animate-pulse" />
                <div className="h-2.5 w-28 rounded bg-slate-200/60 animate-pulse" />
              </div>
            ))}
          </div>
          <div className="h-9 rounded-xl bg-violet-50/60 animate-pulse" />
          <div className="w-full h-48 sm:h-56 rounded-xl bg-slate-50 border border-slate-100 animate-pulse" />
        </div>
      ) : !trend.hasData ? (
        <div className="py-8 px-4 text-center space-y-2.5 mt-3 rounded-xl bg-slate-50/60 border border-slate-100">
          <p className="text-sm font-semibold text-slate-900">
            ยังไม่มีข้อมูลแนวโน้มแคมเปญโฆษณาในช่วง {badgeText}
          </p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            เมื่อเริ่มเปิดแคมเปญโฆษณา ระบบจะแสดงกราฟแนวโน้ม CTR และ Conversion Rate โดยอัตโนมัติ
          </p>
          {onCreateCampaign && (
            <button
              type="button"
              onClick={onCreateCampaign}
              className="mt-1 h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl text-xs font-semibold text-white bg-gradient-to-r from-violet-600 to-indigo-600 shadow-sm cursor-pointer"
            >
              <Rocket strokeWidth={1.75} className="h-3.5 w-3.5" />
              เริ่มยิงแอดแคมเปญแรก
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Side-by-Side 2-Column Metric Cards (CTR & Conversion Rate) */}
          <div className="grid grid-cols-2 gap-2.5 mt-3">
            {/* CTR Card */}
            <div className="rounded-xl bg-slate-50/80 border border-slate-200/70 p-3">
              <div className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-indigo-600 shrink-0" aria-hidden="true" />
                <span className="text-[11px] font-medium text-slate-500 truncate">CTR</span>
              </div>
              <div className="flex items-center justify-between gap-1.5 mt-1">
                <span className="text-xl font-bold text-slate-900 font-sans tabular-nums tracking-tight">
                  {trend.avgCtr.toFixed(2)}%
                </span>
                <span
                  className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full font-sans tabular-nums shrink-0 ${
                    trend.ctrDeltaPct >= 0
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-rose-50 text-rose-700'
                  }`}
                >
                  {trend.ctrDeltaPct >= 0 ? '↗ +' : '↘ '}
                  {trend.ctrDeltaPct.toFixed(1)}%
                </span>
              </div>
              <p className="text-[10px] text-slate-400 font-sans tabular-nums mt-1 truncate">
                สูงสุด {trend.peakCtrPoint?.ctr.toFixed(2)}% · {trend.peakCtrPoint?.label}
              </p>
            </div>

            {/* Conversion Rate Card */}
            <div className="rounded-xl bg-slate-50/80 border border-slate-200/70 p-3">
              <div className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-violet-600 shrink-0" aria-hidden="true" />
                <span className="text-[11px] font-medium text-slate-500 truncate">
                  Conversion Rate
                </span>
              </div>
              <div className="flex items-center justify-between gap-1.5 mt-1">
                <span className="text-xl font-bold text-slate-900 font-sans tabular-nums tracking-tight">
                  {trend.avgConversionRate.toFixed(2)}%
                </span>
                <span
                  className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full font-sans tabular-nums shrink-0 ${
                    trend.conversionDeltaPct >= 0
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-rose-50 text-rose-700'
                  }`}
                >
                  {trend.conversionDeltaPct >= 0 ? '↗ +' : '↘ '}
                  {trend.conversionDeltaPct.toFixed(1)}%
                </span>
              </div>
              <p className="text-[10px] text-slate-400 font-sans tabular-nums mt-1 truncate">
                สูงสุด {trend.peakConversionPoint?.conversionRate.toFixed(2)}% ·{' '}
                {trend.peakConversionPoint?.label}
              </p>
            </div>
          </div>

          {/* Compact Conversions Summary Strip */}
          <div className="mt-2.5 rounded-xl bg-violet-50/60 border border-violet-100 px-3 py-2 flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-600 truncate">
              สรุปคลิกและการทักแชท
            </span>
            <div className="flex items-baseline gap-1.5 shrink-0 font-sans tabular-nums">
              <span className="text-sm font-bold text-violet-700">
                {trend.totalConversions.toLocaleString()} คอนเวอร์ชัน
              </span>
              <span className="text-[11px] text-slate-500">
                ({trend.totalClicks.toLocaleString()} คลิก)
              </span>
            </div>
          </div>

          {/* Recharts Area Chart Canvas */}
          <div className="mt-3">
            <div
              className="w-full h-48 sm:h-56"
              role="img"
              aria-label={`กราฟเส้นแสดงแนวโน้ม CTR เฉลี่ย ${trend.avgCtr.toFixed(
                2
              )}% และ Conversion Rate เฉลี่ย ${trend.avgConversionRate.toFixed(
                2
              )}% สำหรับช่วง ${badgeText}`}
            >
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={trend.points}
                  margin={{ top: 8, right: 8, left: -6, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id={ctrGradId} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#4F46E5" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#4F46E5" stopOpacity={0.01} />
                    </linearGradient>
                    <linearGradient id={convGradId} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#7C3AED" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#7C3AED" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>

                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke="#E2E8F0"
                  />

                  <XAxis
                    dataKey="label"
                    tickLine={false}
                    axisLine={{ stroke: '#E2E8F0' }}
                    tick={{ fill: '#64748B', fontSize: 10.5 }}
                    minTickGap={days === 30 ? 26 : 12}
                  />

                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    domain={[0, yDomainMax]}
                    tick={{ fill: '#64748B', fontSize: 10.5 }}
                    tickFormatter={(val: number) => `${val.toFixed(1)}%`}
                    width={42}
                  />

                  <Tooltip content={<TrendTooltip />} />

                  {showCtr && (
                    <ReferenceLine
                      y={trend.avgCtr}
                      stroke="#4F46E5"
                      strokeDasharray="4 4"
                      strokeOpacity={0.4}
                    />
                  )}

                  {showConversion && (
                    <ReferenceLine
                      y={trend.avgConversionRate}
                      stroke="#7C3AED"
                      strokeDasharray="4 4"
                      strokeOpacity={0.4}
                    />
                  )}

                  {showCtr && (
                    <Area
                      type="monotone"
                      dataKey="ctr"
                      name="CTR"
                      stroke="#4F46E5"
                      strokeWidth={2}
                      fill={`url(#${ctrGradId})`}
                      activeDot={{ r: 4.5, fill: '#4F46E5', stroke: '#FFFFFF', strokeWidth: 2 }}
                      isAnimationActive={false}
                    />
                  )}

                  {showConversion && (
                    <Area
                      type="monotone"
                      dataKey="conversionRate"
                      name="Conversion Rate"
                      stroke="#7C3AED"
                      strokeWidth={2}
                      fill={`url(#${convGradId})`}
                      activeDot={{ r: 4.5, fill: '#7C3AED', stroke: '#FFFFFF', strokeWidth: 2 }}
                      isAnimationActive={false}
                    />
                  )}
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
