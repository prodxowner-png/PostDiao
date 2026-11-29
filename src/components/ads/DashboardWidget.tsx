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
import { ArrowDownRight, ArrowUpRight, Rocket, TrendingUp } from 'lucide-react';
import type { AdCampaignRecord } from '../../lib/types';
import {
  buildCampaignPerformanceTrends,
  type CampaignTrendPoint,
  type TrendWindowDays,
} from '../../lib/ads/performance-trends';

export type MetricViewMode = 'both' | 'ctr' | 'conversion';

export interface DashboardWidgetProps {
  campaigns: AdCampaignRecord[];
  defaultDays?: TrendWindowDays;
  selectedCampaignId?: string;
  onSelectCampaign?: (campaignId: string) => void;
  isLoading?: boolean;
  onCreateCampaign?: () => void;
}

const METRIC_TABS: Array<{ id: MetricViewMode; label: string }> = [
  { id: 'both', label: 'ทั้งคู่' },
  { id: 'ctr', label: 'CTR' },
  { id: 'conversion', label: 'Conversion Rate' },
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
    <div className="bg-white border border-slate-200/80 rounded-xl shadow-[0_8px_24px_-8px_rgba(15,23,42,0.14)] px-3.5 py-2.5 text-xs space-y-2 min-w-[228px]">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-1.5">
        <p className="font-semibold text-slate-900">{point.fullDateLabel}</p>
        <span className="font-sans tabular-nums text-[11px] text-slate-500">
          ฿{point.spend.toLocaleString('th-TH', { maximumFractionDigits: 0 })}
        </span>
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="h-2.5 w-2.5 rounded-xs bg-indigo-600 shrink-0" aria-hidden="true" />
            Click-Through Rate (CTR)
          </span>
          <span className="font-sans tabular-nums font-semibold text-indigo-700">
            {point.ctr.toFixed(2)}%
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="h-2.5 w-2.5 rounded-xs bg-violet-600 shrink-0" aria-hidden="true" />
            Conversion Rate
          </span>
          <span className="font-sans tabular-nums font-semibold text-violet-700">
            {point.conversionRate.toFixed(2)}%
          </span>
        </div>
      </div>
      <div className="pt-1.5 border-t border-slate-100 grid grid-cols-3 gap-2 text-[11px] text-slate-500 font-sans tabular-nums">
        <span>แสดง {point.impressions.toLocaleString()}</span>
        <span className="text-center">คลิก {point.clicks.toLocaleString()}</span>
        <span className="text-right">แชท {point.conversions.toLocaleString()}</span>
      </div>
    </div>
  );
}

export function DashboardWidget({
  campaigns,
  defaultDays = 30,
  selectedCampaignId: controlledCampaignId,
  onSelectCampaign,
  isLoading = false,
  onCreateCampaign,
}: DashboardWidgetProps) {
  const [days, setDays] = useState<TrendWindowDays>(defaultDays);
  const [metricView, setMetricView] = useState<MetricViewMode>('both');
  const [internalCampaignId, setInternalCampaignId] = useState<string>('all');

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
    return Math.ceil((maxVal * 1.2) * 2) / 2;
  }, [trend, showCtr, showConversion]);

  return (
    <section
      data-testid="dashboard-widget"
      data-window-days={days}
      data-metric-view={metricView}
      data-series-count={activeSeriesCount}
      aria-labelledby={`trend-heading-${gradientUid}`}
      className="bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] overflow-hidden"
    >
      {/* Header & Controls */}
      <div className="px-5 py-4 border-b border-slate-100 flex flex-col gap-3.5 xl:flex-row xl:items-center xl:justify-between">
        <div className="space-y-0.5 min-w-0">
          <h2
            id={`trend-heading-${gradientUid}`}
            className="text-sm sm:text-base font-semibold text-slate-900 flex items-center gap-2"
          >
            <TrendingUp strokeWidth={1.75} className="h-4 w-4 text-indigo-600 shrink-0" aria-hidden="true" />
            <span>แนวโน้มประสิทธิภาพแคมเปญโฆษณา ({days} วันล่าสุด)</span>
          </h2>
          <p className="text-xs text-slate-500">
            เปรียบเทียบ Click-Through Rate (CTR) และ Conversion Rate รายวัน
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 xl:flex-nowrap xl:shrink-0">
          {/* Campaign Filter */}
          {campaigns.length > 0 && (
            <div className="flex items-center">
              <label htmlFor={selectId} className="sr-only">
                เลือกแคมเปญโฆษณา
              </label>
              <select
                id={selectId}
                value={effectiveCampaignId}
                onChange={(e) => handleCampaignChange(e.target.value)}
                className="min-h-[38px] max-w-[190px] truncate rounded-xl border border-slate-200/90 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 cursor-pointer"
              >
                <option value="all">ทุกแคมเปญ ({campaigns.length})</option>
                {campaigns.map((camp) => (
                  <option key={camp.id} value={camp.id}>
                    {camp.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Metric View Segmented Control */}
          <div
            role="group"
            aria-label="เลือกตัวชี้วัดบนกราฟ"
            className="inline-flex items-center gap-1 p-1 bg-slate-100/80 rounded-xl"
          >
            {METRIC_TABS.map((tab) => {
              const active = metricView === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setMetricView(tab.id)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 cursor-pointer ${
                    active
                      ? 'bg-white text-slate-900 font-semibold shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Window Length Switcher */}
          <div
            role="group"
            aria-label="ช่วงเวลาย้อนหลัง"
            className="inline-flex items-center gap-1 p-1 bg-slate-100/80 rounded-xl"
          >
            {WINDOW_OPTIONS.map((opt) => {
              const active = days === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setDays(opt.value)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 cursor-pointer ${
                    active
                      ? 'bg-white text-slate-900 font-semibold shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {isLoading ? (
        <div aria-busy="true" aria-label="กำลังโหลดแนวโน้มประสิทธิภาพแคมเปญ">
          <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 border-b border-slate-100">
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="px-5 py-4 space-y-2">
                <div className="h-3.5 w-32 rounded bg-slate-100 animate-pulse" />
                <div className="h-7 w-24 rounded bg-slate-200/80 animate-pulse" />
                <div className="h-3 w-40 rounded bg-slate-100 animate-pulse" />
              </div>
            ))}
          </div>
          <div className="p-4 sm:p-5">
            <div className="w-full h-[280px] sm:h-[320px] rounded-xl bg-slate-50 border border-slate-100 animate-pulse" />
          </div>
        </div>
      ) : !trend.hasData ? (
        <div className="p-10 text-center space-y-3">
          <p className="text-sm font-medium text-slate-900">
            ยังไม่มีข้อมูลแนวโน้มแคมเปญโฆษณาในช่วง {days} วันล่าสุด
          </p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            เมื่อเริ่มเปิดแคมเปญโฆษณา ระบบจะแสดงกราฟแนวโน้ม Click-Through Rate และ Conversion Rate รายวันโดยอัตโนมัติ
          </p>
          {onCreateCampaign && (
            <button
              type="button"
              onClick={onCreateCampaign}
              className="mt-2 min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 cursor-pointer"
            >
              <Rocket strokeWidth={1.75} className="h-3.5 w-3.5" />
              เริ่มยิงแอดแคมเปญแรก
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Inline Metric Summary Strip (Flat dividers, zero nested cards, zero font-mono) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 border-b border-slate-100">
            <div className="px-5 py-4 space-y-1">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
                <span className="h-2.5 w-2.5 rounded-xs bg-indigo-600 shrink-0" aria-hidden="true" />
                <span>Click-Through Rate (CTR)</span>
              </div>
              <div className="flex items-baseline gap-2.5">
                <span className="text-2xl font-semibold text-slate-900 font-sans tabular-nums tracking-tight">
                  {trend.avgCtr.toFixed(2)}%
                </span>
                <span
                  className={`inline-flex items-center gap-0.5 text-xs font-medium font-sans tabular-nums ${
                    trend.ctrDeltaPct >= 0 ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {trend.ctrDeltaPct >= 0 ? (
                    <ArrowUpRight strokeWidth={1.75} className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <ArrowDownRight strokeWidth={1.75} className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {trend.ctrDeltaPct >= 0 ? '+' : ''}
                  {trend.ctrDeltaPct.toFixed(1)}%
                </span>
              </div>
              <p className="text-xs text-slate-500 font-sans tabular-nums">
                สูงสุด {trend.peakCtrPoint?.ctr.toFixed(2)}% เมื่อ {trend.peakCtrPoint?.label}
              </p>
            </div>

            <div className="px-5 py-4 space-y-1">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
                <span className="h-2.5 w-2.5 rounded-xs bg-violet-600 shrink-0" aria-hidden="true" />
                <span>Conversion Rate</span>
              </div>
              <div className="flex items-baseline gap-2.5">
                <span className="text-2xl font-semibold text-[#7C3AED] font-sans tabular-nums tracking-tight">
                  {trend.avgConversionRate.toFixed(2)}%
                </span>
                <span
                  className={`inline-flex items-center gap-0.5 text-xs font-medium font-sans tabular-nums ${
                    trend.conversionDeltaPct >= 0 ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {trend.conversionDeltaPct >= 0 ? (
                    <ArrowUpRight strokeWidth={1.75} className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <ArrowDownRight strokeWidth={1.75} className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {trend.conversionDeltaPct >= 0 ? '+' : ''}
                  {trend.conversionDeltaPct.toFixed(1)}%
                </span>
              </div>
              <p className="text-xs text-slate-500 font-sans tabular-nums">
                สูงสุด {trend.peakConversionPoint?.conversionRate.toFixed(2)}% เมื่อ{' '}
                {trend.peakConversionPoint?.label}
              </p>
            </div>

            <div className="px-5 py-4 space-y-1">
              <p className="text-xs font-medium text-slate-500">
                สรุปคลิกและการทักแชท ({days} วัน)
              </p>
              <p className="text-2xl font-semibold text-slate-900 font-sans tabular-nums tracking-tight">
                {trend.totalConversions.toLocaleString()}
                <span className="text-xs font-normal text-slate-500 ml-1.5">
                  คอนเวอร์ชัน
                </span>
              </p>
              <p className="text-xs text-slate-500 font-sans tabular-nums">
                จาก {trend.totalClicks.toLocaleString()} คลิก · {trend.totalImpressions.toLocaleString()} แสดงผล
              </p>
            </div>
          </div>

          {/* Recharts Area Chart Canvas */}
          <div className="p-4 sm:p-5">
            <div
              className="w-full h-[280px] sm:h-[320px]"
              role="img"
              aria-label={`กราฟเส้นแสดงแนวโน้ม Click-Through Rate เฉลี่ย ${trend.avgCtr.toFixed(
                2
              )}% และ Conversion Rate เฉลี่ย ${trend.avgConversionRate.toFixed(
                2
              )}% ตลอด ${days} วันล่าสุด`}
            >
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={trend.points}
                  margin={{ top: 12, right: 12, left: -12, bottom: 4 }}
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
                    tick={{ fill: '#64748B', fontSize: 11 }}
                    minTickGap={days === 30 ? 28 : 14}
                  />

                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    domain={[0, yDomainMax]}
                    tick={{ fill: '#64748B', fontSize: 11 }}
                    tickFormatter={(val: number) => `${val.toFixed(1)}%`}
                    width={52}
                  />

                  <Tooltip content={<TrendTooltip />} />

                  {showCtr && (
                    <ReferenceLine
                      y={trend.avgCtr}
                      stroke="#4F46E5"
                      strokeDasharray="4 4"
                      strokeOpacity={0.45}
                    />
                  )}

                  {showConversion && (
                    <ReferenceLine
                      y={trend.avgConversionRate}
                      stroke="#7C3AED"
                      strokeDasharray="4 4"
                      strokeOpacity={0.45}
                    />
                  )}

                  {showCtr && (
                    <Area
                      type="monotone"
                      dataKey="ctr"
                      name="Click-Through Rate (CTR)"
                      stroke="#4F46E5"
                      strokeWidth={2.25}
                      fill={`url(#${ctrGradId})`}
                      activeDot={{ r: 5, fill: '#4F46E5', stroke: '#FFFFFF', strokeWidth: 2 }}
                      isAnimationActive={false}
                    />
                  )}

                  {showConversion && (
                    <Area
                      type="monotone"
                      dataKey="conversionRate"
                      name="Conversion Rate"
                      stroke="#7C3AED"
                      strokeWidth={2.25}
                      fill={`url(#${convGradId})`}
                      activeDot={{ r: 5, fill: '#7C3AED', stroke: '#FFFFFF', strokeWidth: 2 }}
                      isAnimationActive={false}
                    />
                  )}
                </AreaChart>
              </ResponsiveContainer>
            </div>

            {/* Clean Unboxed Legend Footer */}
            <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <div className="flex flex-wrap items-center gap-4">
                {showCtr && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-xs bg-indigo-600" aria-hidden="true" />
                    <span>Click-Through Rate (CTR %)</span>
                  </span>
                )}
                {showConversion && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-xs bg-violet-600" aria-hidden="true" />
                    <span>Conversion Rate (% ทักแชทต่อคลิก)</span>
                  </span>
                )}
              </div>
              <span className="text-[11px] text-slate-400">
                เส้นประแสดงค่าเฉลี่ยตลอดช่วงเวลาที่เลือก (เวลาไทย Asia/Bangkok)
              </span>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
