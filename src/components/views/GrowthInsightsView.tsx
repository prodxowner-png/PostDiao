import { useId, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  ArrowUpRight,
  Camera,
  Heart,
  Link2,
  MessageCircle,
  PenSquare,
  Share2,
  Sparkles,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import {
  buildGrowthInsights,
  type GrowthDailyPoint,
  type GrowthWindowDays,
} from '../../lib/analytics/growth-insights';
import type { AppView, SocialPlatform } from '../../lib/types';

interface GrowthInsightsViewProps {
  onNavigate: (view: AppView) => void;
}

type FollowerChartMode = 'total' | 'by_platform';

const DATE_RANGE_OPTIONS: Array<{ value: GrowthWindowDays; label: string }> = [
  { value: 7, label: '7 วัน' },
  { value: 14, label: '14 วัน' },
  { value: 30, label: '30 วัน' },
  { value: 90, label: '90 วัน' },
];

const PLATFORM_META: Record<
  SocialPlatform,
  { label: string; color: string; badgeClass: string; dotClass: string }
> = {
  facebook: {
    label: 'Facebook',
    color: '#2563EB',
    badgeClass: 'bg-blue-50 text-blue-700 border border-blue-200/70',
    dotClass: 'bg-blue-600',
  },
  instagram: {
    label: 'Instagram',
    color: '#DB2777',
    badgeClass: 'bg-pink-50 text-pink-700 border border-pink-200/70',
    dotClass: 'bg-pink-600',
  },
  line: {
    label: 'LINE OA',
    color: '#059640',
    badgeClass: 'bg-[#06C755]/10 text-[#059640] border border-[#06C755]/25',
    dotClass: 'bg-[#059640]',
  },
};

function formatCompactCount(val: number): string {
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(1)}k`;
  return val.toLocaleString('th-TH');
}

function PlatformIcon({ platform }: { platform: SocialPlatform }) {
  if (platform === 'line') {
    return (
      <span className="h-8 w-8 rounded-xl bg-[#06C755]/12 text-[#059640] flex items-center justify-center shrink-0">
        <MessageCircle strokeWidth={1.9} className="h-4 w-4" />
      </span>
    );
  }
  if (platform === 'instagram') {
    return (
      <span className="h-8 w-8 rounded-xl bg-gradient-to-tr from-amber-50 via-pink-50 to-purple-50 text-pink-600 flex items-center justify-center shrink-0">
        <Camera strokeWidth={1.9} className="h-4 w-4" />
      </span>
    );
  }
  return (
    <span className="h-8 w-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
      <Share2 strokeWidth={1.9} className="h-4 w-4" />
    </span>
  );
}

interface ChartTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: GrowthDailyPoint }>;
  mode?: FollowerChartMode;
}

function FollowerTooltip({ active, payload, mode = 'total' }: ChartTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="bg-white/95 backdrop-blur-md border border-slate-200/80 rounded-xl shadow-[0_10px_28px_-8px_rgba(15,23,42,0.18)] px-3 py-2.5 text-xs space-y-1.5 min-w-[205px]">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-1">
        <p className="font-semibold text-slate-900">{point.fullDateLabel}</p>
        <span className="px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-sans tabular-nums text-[10.5px] font-semibold">
          +{point.netNewFollowers.toLocaleString('th-TH')} ใหม่
        </span>
      </div>

      {mode === 'total' ? (
        <div className="flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="h-2 w-2 rounded-full bg-violet-600 shrink-0" />
            ผู้ติดตามรวม
          </span>
          <span className="font-sans tabular-nums font-bold text-slate-900">
            {point.totalFollowers.toLocaleString('th-TH')}
          </span>
        </div>
      ) : (
        <div className="space-y-1">
          {point.facebookFollowers > 0 && (
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 text-slate-600">
                <span className="h-2 w-2 rounded-full bg-blue-600 shrink-0" />
                Facebook
              </span>
              <span className="font-sans tabular-nums font-semibold text-slate-900">
                {point.facebookFollowers.toLocaleString('th-TH')}
              </span>
            </div>
          )}
          {point.instagramFollowers > 0 && (
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 text-slate-600">
                <span className="h-2 w-2 rounded-full bg-pink-600 shrink-0" />
                Instagram
              </span>
              <span className="font-sans tabular-nums font-semibold text-slate-900">
                {point.instagramFollowers.toLocaleString('th-TH')}
              </span>
            </div>
          )}
          {point.lineFollowers > 0 && (
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 text-slate-600">
                <span className="h-2 w-2 rounded-full bg-[#059640] shrink-0" />
                LINE OA
              </span>
              <span className="font-sans tabular-nums font-semibold text-slate-900">
                {point.lineFollowers.toLocaleString('th-TH')}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function EngagementTooltip({ active, payload }: ChartTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="bg-white/95 backdrop-blur-md border border-slate-200/80 rounded-xl shadow-[0_10px_28px_-8px_rgba(15,23,42,0.18)] px-3 py-2.5 text-xs space-y-1.5 min-w-[215px]">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-1">
        <p className="font-semibold text-slate-900">{point.fullDateLabel}</p>
        <span className="font-sans tabular-nums font-semibold text-violet-700">
          ER {point.engagementRate.toFixed(2)}%
        </span>
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-slate-600 font-medium">การมีส่วนร่วมรวม</span>
        <span className="font-sans tabular-nums font-bold text-slate-900">
          {point.engagements.toLocaleString('th-TH')} ครั้ง
        </span>
      </div>
      <div className="pt-1 border-t border-slate-100 grid grid-cols-3 gap-1.5 text-[10.5px] text-slate-500 font-sans tabular-nums">
        <span>ถูกใจ {point.likes.toLocaleString('th-TH')}</span>
        <span className="text-center">เม้นต์ {point.comments.toLocaleString('th-TH')}</span>
        <span className="text-right">แชร์ {point.shares.toLocaleString('th-TH')}</span>
      </div>
    </div>
  );
}

export function GrowthInsightsView({ onNavigate }: GrowthInsightsViewProps) {
  const { socialAccounts, posts } = useWorkspace();
  const [days, setDays] = useState<GrowthWindowDays>(30);
  const [channelFilter, setChannelFilter] = useState<string>('all');
  const [followerMode, setFollowerMode] = useState<FollowerChartMode>('total');

  const chartUid = useId().replace(/:/g, '');
  const totalGradId = `growthTotal-${chartUid}`;
  const fbGradId = `growthFb-${chartUid}`;
  const igGradId = `growthIg-${chartUid}`;
  const lineGradId = `growthLine-${chartUid}`;

  const activeAccounts = useMemo(
    () => socialAccounts.filter((acc) => acc.isActive),
    [socialAccounts]
  );

  const insights = useMemo(
    () =>
      buildGrowthInsights(socialAccounts, posts, {
        days,
        channelFilter,
      }),
    [socialAccounts, posts, days, channelFilter]
  );

  const showFbSeries =
    insights.channels.some((c) => c.platform === 'facebook') &&
    (channelFilter === 'all' ||
      channelFilter === 'facebook' ||
      insights.channels.some((c) => c.accountId === channelFilter && c.platform === 'facebook'));

  const showIgSeries =
    insights.channels.some((c) => c.platform === 'instagram') &&
    (channelFilter === 'all' ||
      channelFilter === 'instagram' ||
      insights.channels.some((c) => c.accountId === channelFilter && c.platform === 'instagram'));

  const showLineSeries =
    insights.channels.some((c) => c.platform === 'line') &&
    (channelFilter === 'all' ||
      channelFilter === 'line' ||
      insights.channels.some((c) => c.accountId === channelFilter && c.platform === 'line'));

  const xMinTickGap = days >= 90 ? 38 : days >= 30 ? 24 : 10;

  return (
    <div className="space-y-4">
      {/* =====================================================================
          1. COMPACT HEADER & GLOBAL DATE RANGE SELECTOR
      ===================================================================== */}
      <section aria-label="ส่วนหัวและตัวเลือกช่วงเวลาวิเคราะห์การเติบโต" className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
                Growth Insights
              </h1>
              <span className="px-2 py-0.5 rounded-full bg-violet-50 text-violet-700 border border-violet-200/70 text-[11px] font-semibold tabular-nums">
                {activeAccounts.length} ช่องทาง
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              ติดตามการเติบโตของผู้ติดตามและแนวโน้ม Engagement ทุกแพลตฟอร์มในหน้าเดียว
            </p>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('composer')}
            className="self-start sm:self-auto h-10 px-4 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white text-xs sm:text-sm font-medium inline-flex items-center gap-2 shadow-sm shadow-indigo-500/20 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer"
          >
            <PenSquare strokeWidth={1.8} className="h-4 w-4 shrink-0" />
            <span>สร้างโพสต์เพิ่มการเข้าถึง</span>
          </button>
        </div>

        {/* Global Date Range Selector + Channel Filter Strip */}
        <div className="rounded-2xl bg-white border border-slate-200/75 p-2.5 sm:p-3 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          {/* Global Date Range Selector */}
          <div
            role="group"
            aria-label="ตัวเลือกช่วงเวลาย้อนหลังทั้งหมด"
            data-testid="growth-global-date-selector"
            className="bg-slate-100/90 p-1 rounded-xl grid grid-cols-4 gap-1 sm:inline-grid sm:w-auto shrink-0"
          >
            {DATE_RANGE_OPTIONS.map((opt) => {
              const active = days === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setDays(opt.value)}
                  className={`relative h-8 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    active ? 'text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="growthDateRange"
                      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                      className="absolute inset-0 rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 shadow-xs"
                    />
                  )}
                  <span className="relative z-10">{opt.label}</span>
                </button>
              );
            })}
          </div>

          {/* Connected Channel Filter Chips */}
          {activeAccounts.length > 0 && (
            <div
              role="group"
              aria-label="กรองตามช่องทางที่เชื่อมต่อ"
              className="flex flex-wrap items-center gap-1.5"
            >
              <button
                type="button"
                aria-pressed={channelFilter === 'all'}
                onClick={() => setChannelFilter('all')}
                className={`h-7 sm:h-8 px-2.5 sm:px-3 rounded-full text-[11px] sm:text-xs font-medium whitespace-nowrap transition-all cursor-pointer shrink-0 ${
                  channelFilter === 'all'
                    ? 'bg-violet-50 text-violet-700 border border-violet-300 font-semibold'
                    : 'bg-slate-50 text-slate-600 border border-slate-200/80 hover:bg-slate-100'
                }`}
              >
                ทุกช่องทาง ({activeAccounts.length})
              </button>

              {activeAccounts.map((acc) => {
                const meta = PLATFORM_META[acc.platform];
                const active = channelFilter === acc.id;
                return (
                  <button
                    key={acc.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setChannelFilter(acc.id)}
                    className={`h-7 sm:h-8 px-2.5 sm:px-3 rounded-full text-[11px] sm:text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer shrink-0 ${
                      active
                        ? 'bg-violet-50 text-violet-700 border border-violet-300 font-semibold'
                        : 'bg-white text-slate-600 border border-slate-200/80 hover:bg-slate-50'
                    }`}
                  >
                    <span className={`h-2 w-2 rounded-full ${meta.dotClass} shrink-0`} />
                    <span className="max-w-[115px] sm:max-w-[140px] truncate">{acc.accountName}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {!insights.hasData ? (
        <section
          data-testid="growth-insights-empty"
          className="rounded-2xl bg-white border border-slate-200/75 p-8 text-center space-y-3 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]"
        >
          <div className="h-12 w-12 rounded-2xl bg-violet-50 text-violet-600 flex items-center justify-center mx-auto">
            <Link2 strokeWidth={1.8} className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-bold text-slate-900">
              ยังไม่มีช่องทางโซเชียลที่เชื่อมต่ออยู่
            </h2>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              เชื่อมต่อ Facebook Page, Instagram หรือ LINE OA เพื่อเริ่มติดตามแนวโน้มผู้ติดตามและ Engagement แบบเรียลไทม์
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('connections')}
            className="h-10 px-4 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white text-xs font-semibold inline-flex items-center gap-2 shadow-sm cursor-pointer"
          >
            <Link2 strokeWidth={1.8} className="h-4 w-4" />
            <span>ไปที่หน้าเชื่อมต่อช่องทาง</span>
          </button>
        </section>
      ) : (
        <>
          {/* =================================================================
              2. 2x2 / 4-COL KPI SUMMARY GRID
          ================================================================= */}
          <section aria-label="สรุปตัวชี้วัดการเติบโต">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
              {/* KPI 1: Total Followers */}
              <div className="rounded-2xl bg-white border border-slate-200/75 p-3 sm:p-3.5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] space-y-1.5 sm:space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="h-8 w-8 rounded-xl bg-violet-50 text-violet-600 flex items-center justify-center shrink-0">
                    <Users strokeWidth={1.8} className="h-4 w-4" />
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/70 font-sans tabular-nums">
                    +{insights.followerGrowthPct.toFixed(1)}%
                  </span>
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-500 truncate">ผู้ติดตามรวม</p>
                  <p
                    data-testid="growth-kpi-followers"
                    className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 font-sans tabular-nums mt-0.5"
                  >
                    {insights.totalFollowers.toLocaleString('th-TH')}
                  </p>
                  <p className="text-[11px] text-slate-400 truncate mt-0.5">
                    จาก {insights.channels.length} ช่องทางที่เลือก
                  </p>
                </div>
              </div>

              {/* KPI 2: Net New Followers */}
              <div className="rounded-2xl bg-white border border-slate-200/75 p-3 sm:p-3.5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] space-y-1.5 sm:space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="h-8 w-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                    <TrendingUp strokeWidth={1.8} className="h-4 w-4" />
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-violet-50 text-violet-700 border border-violet-200/60 font-sans tabular-nums">
                    {days} วัน
                  </span>
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-500 truncate">เติบโตสุทธิ</p>
                  <p
                    data-testid="growth-kpi-net-growth"
                    className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 font-sans tabular-nums mt-0.5"
                  >
                    +{insights.totalNetGrowth.toLocaleString('th-TH')}
                  </p>
                  <p className="text-[11px] text-slate-400 truncate mt-0.5 font-sans tabular-nums">
                    เฉลี่ย +{Math.round(insights.totalNetGrowth / days).toLocaleString('th-TH')} คน/วัน
                  </p>
                </div>
              </div>

              {/* KPI 3: Total Engagements */}
              <div className="rounded-2xl bg-white border border-slate-200/75 p-3 sm:p-3.5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] space-y-1.5 sm:space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="h-8 w-8 rounded-xl bg-pink-50 text-pink-600 flex items-center justify-center shrink-0">
                    <Heart strokeWidth={1.8} className="h-4 w-4" />
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold font-sans tabular-nums ${
                      insights.engagementDeltaPct >= 0
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/70'
                        : 'bg-rose-50 text-rose-700 border border-rose-200/70'
                    }`}
                  >
                    {insights.engagementDeltaPct >= 0 ? '↗ +' : '↘ '}
                    {insights.engagementDeltaPct.toFixed(1)}%
                  </span>
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-500 truncate">การมีส่วนร่วมรวม</p>
                  <p
                    data-testid="growth-kpi-engagements"
                    className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 font-sans tabular-nums mt-0.5"
                  >
                    {insights.totalEngagements.toLocaleString('th-TH')}
                  </p>
                  <p className="text-[11px] text-slate-400 truncate mt-0.5">
                    ถูกใจ คอมเมนต์ และแชร์
                  </p>
                </div>
              </div>

              {/* KPI 4: Avg Engagement Rate */}
              <div className="rounded-2xl bg-white border border-slate-200/75 p-3 sm:p-3.5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] space-y-1.5 sm:space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="h-8 w-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                    <Activity strokeWidth={1.8} className="h-4 w-4" />
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-slate-100 text-slate-700 font-sans tabular-nums">
                    Peak {insights.peakEngagementPoint?.label ?? '-'}
                  </span>
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-500 truncate">
                    Engagement Rate เฉลี่ย
                  </p>
                  <p
                    data-testid="growth-kpi-er"
                    className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 font-sans tabular-nums mt-0.5"
                  >
                    {insights.avgEngagementRate.toFixed(2)}%
                  </p>
                  <p className="text-[11px] text-slate-400 truncate mt-0.5 font-sans tabular-nums">
                    สูงสุด {insights.peakEngagementPoint?.engagements.toLocaleString('th-TH') ?? 0} ครั้ง/วัน
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* =================================================================
              3. CHARTS GRID (Follower Growth + Engagement Trends)
          ================================================================= */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {/* CHART 1: FOLLOWER GROWTH */}
            <section
              aria-label="กราฟการเติบโตของผู้ติดตาม"
              data-testid="follower-growth-chart-card"
              className="rounded-2xl bg-white border border-slate-200/75 p-3.5 sm:p-4 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <Users strokeWidth={1.9} className="h-4 w-4 text-violet-600 shrink-0" />
                    <span>กราฟแนวโน้มผู้ติดตาม</span>
                  </h2>
                  <p className="text-[11px] text-slate-500 mt-0.5 font-sans tabular-nums">
                    ย้อนหลัง {days} วัน · เพิ่มขึ้น +{insights.totalNetGrowth.toLocaleString('th-TH')} คน
                  </p>
                </div>

                {/* Chart Display Mode Switcher */}
                <div
                  role="group"
                  aria-label="รูปแบบการแสดงกราฟผู้ติดตาม"
                  className="bg-slate-100 p-0.5 rounded-lg inline-flex text-[11px] shrink-0"
                >
                  <button
                    type="button"
                    aria-pressed={followerMode === 'total'}
                    onClick={() => setFollowerMode('total')}
                    className={`h-7 px-2.5 rounded-md font-medium transition-all whitespace-nowrap cursor-pointer ${
                      followerMode === 'total'
                        ? 'bg-white text-violet-700 font-semibold shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    ภาพรวมรวม
                  </button>
                  <button
                    type="button"
                    aria-pressed={followerMode === 'by_platform'}
                    onClick={() => setFollowerMode('by_platform')}
                    className={`h-7 px-2.5 rounded-md font-medium transition-all whitespace-nowrap cursor-pointer ${
                      followerMode === 'by_platform'
                        ? 'bg-white text-violet-700 font-semibold shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    แยกตามแพลตฟอร์ม
                  </button>
                </div>
              </div>

              {/* Custom Legend */}
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                {followerMode === 'total' ? (
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <span className="h-2 w-2 rounded-full bg-violet-600" />
                    ผู้ติดตามรวมทุกช่องทางที่เลือก
                  </span>
                ) : (
                  <>
                    {showFbSeries && (
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <span className="h-2 w-2 rounded-full bg-blue-600" />
                        Facebook
                      </span>
                    )}
                    {showIgSeries && (
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <span className="h-2 w-2 rounded-full bg-pink-600" />
                        Instagram
                      </span>
                    )}
                    {showLineSeries && (
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <span className="h-2 w-2 rounded-full bg-[#059640]" />
                        LINE OA
                      </span>
                    )}
                  </>
                )}
              </div>

              <div
                className="w-full h-56 sm:h-64"
                role="img"
                aria-label={`กราฟการเติบโตของผู้ติดตามในช่วง ${days} วันที่ผ่านมา`}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={insights.points}
                    margin={{ top: 8, right: 10, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id={totalGradId} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#7C3AED" stopOpacity={0.24} />
                        <stop offset="95%" stopColor="#7C3AED" stopOpacity={0.01} />
                      </linearGradient>
                      <linearGradient id={fbGradId} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#2563EB" stopOpacity={0.2} />
                        <stop offset="95%" stopColor="#2563EB" stopOpacity={0.01} />
                      </linearGradient>
                      <linearGradient id={igGradId} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#DB2777" stopOpacity={0.2} />
                        <stop offset="95%" stopColor="#DB2777" stopOpacity={0.01} />
                      </linearGradient>
                      <linearGradient id={lineGradId} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#059640" stopOpacity={0.2} />
                        <stop offset="95%" stopColor="#059640" stopOpacity={0.01} />
                      </linearGradient>
                    </defs>

                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />

                    <XAxis
                      dataKey="label"
                      tickLine={false}
                      axisLine={{ stroke: '#E2E8F0' }}
                      tick={{ fill: '#64748B', fontSize: 10.5 }}
                      minTickGap={xMinTickGap}
                    />

                    <YAxis
                      tickLine={false}
                      axisLine={false}
                      domain={['auto', 'auto']}
                      tick={{ fill: '#64748B', fontSize: 10.5 }}
                      tickFormatter={(val: number) => formatCompactCount(val)}
                      width={48}
                    />

                    <Tooltip content={<FollowerTooltip mode={followerMode} />} />

                    {followerMode === 'total' ? (
                      <Area
                        type="monotone"
                        dataKey="totalFollowers"
                        name="ผู้ติดตามรวม"
                        stroke="#7C3AED"
                        strokeWidth={2.25}
                        fill={`url(#${totalGradId})`}
                        activeDot={{ r: 4.5, fill: '#7C3AED', stroke: '#FFFFFF', strokeWidth: 2 }}
                        isAnimationActive={false}
                      />
                    ) : (
                      <>
                        {showFbSeries && (
                          <Area
                            type="monotone"
                            dataKey="facebookFollowers"
                            name="Facebook"
                            stroke="#2563EB"
                            strokeWidth={2}
                            fill={`url(#${fbGradId})`}
                            activeDot={{ r: 4, fill: '#2563EB', stroke: '#FFFFFF', strokeWidth: 2 }}
                            isAnimationActive={false}
                          />
                        )}
                        {showIgSeries && (
                          <Area
                            type="monotone"
                            dataKey="instagramFollowers"
                            name="Instagram"
                            stroke="#DB2777"
                            strokeWidth={2}
                            fill={`url(#${igGradId})`}
                            activeDot={{ r: 4, fill: '#DB2777', stroke: '#FFFFFF', strokeWidth: 2 }}
                            isAnimationActive={false}
                          />
                        )}
                        {showLineSeries && (
                          <Area
                            type="monotone"
                            dataKey="lineFollowers"
                            name="LINE OA"
                            stroke="#059640"
                            strokeWidth={2}
                            fill={`url(#${lineGradId})`}
                            activeDot={{ r: 4, fill: '#059640', stroke: '#FFFFFF', strokeWidth: 2 }}
                            isAnimationActive={false}
                          />
                        )}
                      </>
                    )}
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </section>

            {/* CHART 2: ENGAGEMENT TRENDS */}
            <section
              aria-label="กราฟแนวโน้มการมีส่วนร่วมและ Engagement Rate"
              data-testid="engagement-trends-chart-card"
              className="rounded-2xl bg-white border border-slate-200/75 p-3.5 sm:p-4 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <Sparkles strokeWidth={1.9} className="h-4 w-4 text-indigo-600 shrink-0" />
                    <span>แนวโน้ม Engagement &amp; อัตรามีส่วนร่วม</span>
                  </h2>
                  <p className="text-[11px] text-slate-500 mt-0.5 font-sans tabular-nums">
                    รวม {insights.totalEngagements.toLocaleString('th-TH')} ครั้ง · เฉลี่ย{' '}
                    {insights.avgEngagementRate.toFixed(2)}%
                  </p>
                </div>

                <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200/60 text-[11px] font-semibold shrink-0">
                  รายวัน ({days} วัน)
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span className="h-2.5 w-2.5 rounded-xs bg-indigo-500/80" />
                  จำนวน Engagement (แท่ง)
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span className="h-0.5 w-3 rounded-full bg-violet-600" />
                  Engagement Rate % (เส้น)
                </span>
              </div>

              <div
                className="w-full h-56 sm:h-64"
                role="img"
                aria-label={`กราฟแสดงจำนวน Engagement และ Engagement Rate ในช่วง ${days} วันที่ผ่านมา`}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={insights.points}
                    margin={{ top: 8, right: 4, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />

                    <XAxis
                      dataKey="label"
                      tickLine={false}
                      axisLine={{ stroke: '#E2E8F0' }}
                      tick={{ fill: '#64748B', fontSize: 10.5 }}
                      minTickGap={xMinTickGap}
                    />

                    <YAxis
                      yAxisId="left"
                      tickLine={false}
                      axisLine={false}
                      tick={{ fill: '#64748B', fontSize: 10.5 }}
                      tickFormatter={(val: number) => formatCompactCount(val)}
                      width={44}
                    />

                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      tickLine={false}
                      axisLine={false}
                      domain={[0, 'auto']}
                      tick={{ fill: '#7C3AED', fontSize: 10.5 }}
                      tickFormatter={(val: number) => `${val.toFixed(1)}%`}
                      width={44}
                    />

                    <Tooltip content={<EngagementTooltip />} />

                    <Bar
                      yAxisId="left"
                      dataKey="engagements"
                      name="Engagement"
                      fill="#6366F1"
                      fillOpacity={0.78}
                      radius={[4, 4, 0, 0]}
                      maxBarSize={22}
                      isAnimationActive={false}
                    />

                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="engagementRate"
                      name="Engagement Rate"
                      stroke="#7C3AED"
                      strokeWidth={2.25}
                      dot={false}
                      activeDot={{ r: 4.5, fill: '#7C3AED', stroke: '#FFFFFF', strokeWidth: 2 }}
                      isAnimationActive={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          {/* =================================================================
              4. PER-CHANNEL BREAKDOWN CARDS
          ================================================================= */}
          <section
            aria-label="สรุปรายละเอียดรายช่องทาง"
            className="rounded-2xl bg-white border border-slate-200/75 p-3.5 sm:p-4 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-slate-900">
                  เปรียบเทียบประสิทธิภาพรายช่องทาง ({days} วันล่าสุด)
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  แตะที่การ์ดเพื่อดูแนวโน้มเฉพาะช่องทางนั้น หรือกลับไปดูภาพรวมทั้งหมด
                </p>
              </div>
              {channelFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setChannelFilter('all')}
                  className="text-xs font-semibold text-violet-700 hover:text-violet-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  ดูครบทุกช่องทาง →
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {insights.channels.map((ch) => {
                const meta = PLATFORM_META[ch.platform];
                const isSelected = channelFilter === ch.accountId;
                return (
                  <button
                    key={ch.accountId}
                    type="button"
                    onClick={() =>
                      setChannelFilter((prev) => (prev === ch.accountId ? 'all' : ch.accountId))
                    }
                    className={`text-left rounded-xl p-3.5 border transition-all space-y-2.5 cursor-pointer ${
                      isSelected
                        ? 'bg-violet-50/50 border-violet-400 ring-1 ring-violet-400/30'
                        : 'bg-slate-50/50 border-slate-200/80 hover:border-violet-300 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <PlatformIcon platform={ch.platform} />
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                            {ch.accountName}
                          </p>
                          <span
                            className={`inline-block mt-0.5 px-1.5 py-0.2 rounded-md text-[10px] font-semibold ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                        </div>
                      </div>
                      <ArrowUpRight className="h-4 w-4 text-slate-300 shrink-0" />
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200/60 font-sans tabular-nums">
                      <div>
                        <p className="text-[10.5px] text-slate-500">ผู้ติดตาม</p>
                        <p className="text-sm font-bold text-slate-900">
                          {ch.currentFollowers.toLocaleString('th-TH')}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10.5px] text-slate-500">เติบโต ({days} วัน)</p>
                        <p className="text-sm font-bold text-emerald-700">
                          +{ch.netGrowth.toLocaleString('th-TH')}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10.5px] text-slate-500">Avg. ER</p>
                        <p className="text-sm font-bold text-violet-700">
                          {ch.avgEngagementRate.toFixed(2)}%
                        </p>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
