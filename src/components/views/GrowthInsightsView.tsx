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
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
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
    color: '#7C3AED',
    badgeClass: 'bg-[#7C3AED]/[0.08] text-[#6D28D9] border border-[#7C3AED]/20',
    dotClass: 'bg-[#7C3AED]',
  },
  instagram: {
    label: 'Instagram',
    color: '#0F172A',
    badgeClass: 'bg-[#EFF1F4] text-[#0F172A] border border-[#E7EAF0]',
    dotClass: 'bg-[#0F172A]',
  },
  line: {
    label: 'LINE OA',
    color: '#047857',
    badgeClass: 'bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0]',
    dotClass: 'bg-[#047857]',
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
      <span className="h-8 w-8 rounded-lg bg-[#ECFDF5] border border-[#A7F3D0]/80 text-[#047857] flex items-center justify-center shrink-0">
        <MessageCircle strokeWidth={1.75} className="h-4 w-4" />
      </span>
    );
  }
  if (platform === 'instagram') {
    return (
      <span className="h-8 w-8 rounded-lg bg-[#EFF1F4] border border-[#E7EAF0] text-[#0F172A] flex items-center justify-center shrink-0">
        <Camera strokeWidth={1.75} className="h-4 w-4" />
      </span>
    );
  }
  return (
    <span className="h-8 w-8 rounded-lg bg-[#7C3AED]/[0.08] border border-[#7C3AED]/15 text-[#7C3AED] flex items-center justify-center shrink-0">
      <Share2 strokeWidth={1.75} className="h-4 w-4" />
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
    <div className="bg-white border border-[#E7EAF0] rounded-xl stripe-popover px-3 py-2.5 text-xs space-y-1.5 min-w-[205px]">
      <div className="flex items-center justify-between gap-3 border-b border-[#EDF2F7] pb-1.5">
        <p className="font-semibold text-[#0F172A]">{point.fullDateLabel}</p>
        <span className="px-1.5 py-0.5 rounded-md bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0] font-sans tabular-nums text-[10.5px] font-semibold">
          +{point.netNewFollowers.toLocaleString('th-TH')} ใหม่
        </span>
      </div>

      {mode === 'total' ? (
        <div className="flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 text-[#334155]">
            <span className="h-2 w-2 rounded-full bg-[#7C3AED] shrink-0" />
            ผู้ติดตามรวม
          </span>
          <span className="font-sans tabular-nums font-bold text-[#0F172A]">
            {point.totalFollowers.toLocaleString('th-TH')}
          </span>
        </div>
      ) : (
        <div className="space-y-1">
          {point.facebookFollowers > 0 && (
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 text-[#334155]">
                <span className="h-2 w-2 rounded-full bg-[#7C3AED] shrink-0" />
                Facebook
              </span>
              <span className="font-sans tabular-nums font-semibold text-[#0F172A]">
                {point.facebookFollowers.toLocaleString('th-TH')}
              </span>
            </div>
          )}
          {point.instagramFollowers > 0 && (
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 text-[#334155]">
                <span className="h-2 w-2 rounded-full bg-[#0F172A] shrink-0" />
                Instagram
              </span>
              <span className="font-sans tabular-nums font-semibold text-[#0F172A]">
                {point.instagramFollowers.toLocaleString('th-TH')}
              </span>
            </div>
          )}
          {point.lineFollowers > 0 && (
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 text-[#334155]">
                <span className="h-2 w-2 rounded-full bg-[#047857] shrink-0" />
                LINE OA
              </span>
              <span className="font-sans tabular-nums font-semibold text-[#0F172A]">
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
    <div className="bg-white border border-[#E7EAF0] rounded-xl stripe-popover px-3 py-2.5 text-xs space-y-1.5 min-w-[215px]">
      <div className="flex items-center justify-between gap-3 border-b border-[#EDF2F7] pb-1.5">
        <p className="font-semibold text-[#0F172A]">{point.fullDateLabel}</p>
        <span className="font-sans tabular-nums font-semibold text-[#047857]">
          ER {point.engagementRate.toFixed(2)}%
        </span>
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className="inline-flex items-center gap-1.5 text-[#334155] font-medium">
          <span className="h-2 w-2 rounded-xs bg-[#7C3AED] shrink-0" />
          การมีส่วนร่วมรวม
        </span>
        <span className="font-sans tabular-nums font-bold text-[#0F172A]">
          {point.engagements.toLocaleString('th-TH')} ครั้ง
        </span>
      </div>
      <div className="pt-1.5 border-t border-[#EDF2F7] grid grid-cols-3 gap-1.5 text-[10.5px] text-[#64748B] font-sans tabular-nums">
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
              <h1 className="text-lg sm:text-2xl font-semibold tracking-tight text-[#0F172A]">
                Growth Insights
              </h1>
              <Badge variant="primary" className="tabular-nums">
                {activeAccounts.length} ช่องทาง
              </Badge>
            </div>
            <p className="text-xs sm:text-sm text-[#334155] mt-0.5">
              ติดตามการเติบโตของผู้ติดตามและแนวโน้ม Engagement ทุกแพลตฟอร์มในหน้าเดียว
            </p>
          </div>

          <Button
            type="button"
            variant="default"
            onClick={() => onNavigate('composer')}
            className="self-start sm:self-auto min-h-[44px] sm:min-h-[40px] whitespace-nowrap shrink-0"
          >
            <PenSquare strokeWidth={1.75} className="h-4 w-4 shrink-0" />
            <span>สร้างโพสต์เพิ่มการเข้าถึง</span>
          </Button>
        </div>

        {/* Global Date Range Selector + Channel Filter Strip */}
        <div className="stripe-card p-2.5 sm:p-3 flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          {/* Global Date Range Selector */}
          <div
            role="group"
            aria-label="ตัวเลือกช่วงเวลาย้อนหลังทั้งหมด"
            data-testid="growth-global-date-selector"
            className="bg-[#EFF1F4] p-1 rounded-lg grid grid-cols-4 gap-1 sm:inline-grid sm:w-auto shrink-0"
          >
            {DATE_RANGE_OPTIONS.map((opt) => {
              const active = days === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setDays(opt.value)}
                  className={`relative min-h-[36px] sm:min-h-[32px] px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    active ? 'text-white' : 'text-[#334155] hover:text-[#0F172A]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="growthDateRange"
                      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                      className="absolute inset-0 rounded-md bg-[#7C3AED] shadow-xs"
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
                className={`min-h-[32px] px-2.5 sm:px-3 rounded-md text-[11px] sm:text-xs font-medium whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                  channelFilter === 'all'
                    ? 'bg-[#7C3AED]/[0.08] text-[#6D28D9] border border-[#7C3AED]/30 font-semibold'
                    : 'bg-[#EFF1F4]/70 text-[#334155] border border-[#E7EAF0] hover:bg-[#EFF1F4] hover:text-[#0F172A]'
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
                    className={`min-h-[32px] px-2.5 sm:px-3 rounded-md text-[11px] sm:text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                      active
                        ? 'bg-[#7C3AED]/[0.08] text-[#6D28D9] border border-[#7C3AED]/30 font-semibold'
                        : 'bg-white text-[#334155] border border-[#E7EAF0] hover:border-[#CBD5E1] hover:text-[#0F172A]'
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
          className="stripe-card p-8 text-center space-y-3"
        >
          <div className="h-12 w-12 rounded-xl bg-[#7C3AED]/[0.08] border border-[#7C3AED]/15 text-[#7C3AED] flex items-center justify-center mx-auto">
            <Link2 strokeWidth={1.75} className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-[#0F172A]">
              ยังไม่มีช่องทางโซเชียลที่เชื่อมต่ออยู่
            </h2>
            <p className="text-xs text-[#334155] max-w-md mx-auto">
              เชื่อมต่อ Facebook Page, Instagram หรือ LINE OA เพื่อเริ่มติดตามแนวโน้มผู้ติดตามและ Engagement แบบเรียลไทม์
            </p>
          </div>
          <Button
            type="button"
            variant="default"
            onClick={() => onNavigate('connections')}
            className="min-h-[44px] sm:min-h-[40px]"
          >
            <Link2 strokeWidth={1.75} className="h-4 w-4" />
            <span>ไปที่หน้าเชื่อมต่อช่องทาง</span>
          </Button>
        </section>
      ) : (
        <>
          {/* =================================================================
              2. 2x2 / 4-COL KPI SUMMARY GRID
          ================================================================= */}
          <section aria-label="สรุปตัวชี้วัดการเติบโต">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
              {/* KPI 1: Total Followers */}
              <div className="stripe-card p-3.5 sm:p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="h-8 w-8 rounded-lg bg-[#7C3AED]/[0.08] text-[#7C3AED] flex items-center justify-center shrink-0">
                    <Users strokeWidth={1.75} className="h-4 w-4" />
                  </span>
                  <Badge variant="success" className="tabular-nums text-[10.5px]">
                    +{insights.followerGrowthPct.toFixed(1)}%
                  </Badge>
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[#334155] truncate">ผู้ติดตามรวม</p>
                  <p
                    data-testid="growth-kpi-followers"
                    className="text-xl sm:text-2xl font-semibold tracking-tight text-[#0F172A] font-sans tabular-nums mt-0.5"
                  >
                    {insights.totalFollowers.toLocaleString('th-TH')}
                  </p>
                  <p className="text-[11px] text-[#64748B] truncate mt-0.5">
                    จาก {insights.channels.length} ช่องทางที่เลือก
                  </p>
                </div>
              </div>

              {/* KPI 2: Net New Followers */}
              <div className="stripe-card p-3.5 sm:p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="h-8 w-8 rounded-lg bg-[#EFF1F4] text-[#0F172A] flex items-center justify-center shrink-0">
                    <TrendingUp strokeWidth={1.75} className="h-4 w-4" />
                  </span>
                  <Badge variant="primary" className="tabular-nums text-[10.5px]">
                    {days} วัน
                  </Badge>
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[#334155] truncate">เติบโตสุทธิ</p>
                  <p
                    data-testid="growth-kpi-net-growth"
                    className="text-xl sm:text-2xl font-semibold tracking-tight text-[#0F172A] font-sans tabular-nums mt-0.5"
                  >
                    +{insights.totalNetGrowth.toLocaleString('th-TH')}
                  </p>
                  <p className="text-[11px] text-[#64748B] truncate mt-0.5 font-sans tabular-nums">
                    เฉลี่ย +{Math.round(insights.totalNetGrowth / days).toLocaleString('th-TH')} คน/วัน
                  </p>
                </div>
              </div>

              {/* KPI 3: Total Engagements */}
              <div className="stripe-card p-3.5 sm:p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="h-8 w-8 rounded-lg bg-[#7C3AED]/[0.08] text-[#7C3AED] flex items-center justify-center shrink-0">
                    <Heart strokeWidth={1.75} className="h-4 w-4" />
                  </span>
                  <Badge
                    variant={insights.engagementDeltaPct >= 0 ? 'success' : 'destructive'}
                    className="tabular-nums text-[10.5px]"
                  >
                    {insights.engagementDeltaPct >= 0 ? '↗ +' : '↘ '}
                    {insights.engagementDeltaPct.toFixed(1)}%
                  </Badge>
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[#334155] truncate">การมีส่วนร่วมรวม</p>
                  <p
                    data-testid="growth-kpi-engagements"
                    className="text-xl sm:text-2xl font-semibold tracking-tight text-[#0F172A] font-sans tabular-nums mt-0.5"
                  >
                    {insights.totalEngagements.toLocaleString('th-TH')}
                  </p>
                  <p className="text-[11px] text-[#64748B] truncate mt-0.5">
                    ถูกใจ คอมเมนต์ และแชร์
                  </p>
                </div>
              </div>

              {/* KPI 4: Avg Engagement Rate */}
              <div className="stripe-card p-3.5 sm:p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="h-8 w-8 rounded-lg bg-[#ECFDF5] text-[#047857] flex items-center justify-center shrink-0">
                    <Activity strokeWidth={1.75} className="h-4 w-4" />
                  </span>
                  <Badge variant="default" className="tabular-nums text-[10.5px]">
                    Peak {insights.peakEngagementPoint?.label ?? '-'}
                  </Badge>
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[#334155] truncate">
                    Engagement Rate เฉลี่ย
                  </p>
                  <p
                    data-testid="growth-kpi-er"
                    className="text-xl sm:text-2xl font-semibold tracking-tight text-[#0F172A] font-sans tabular-nums mt-0.5"
                  >
                    {insights.avgEngagementRate.toFixed(2)}%
                  </p>
                  <p className="text-[11px] text-[#64748B] truncate mt-0.5 font-sans tabular-nums">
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
              className="stripe-card p-4 sm:p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-[#0F172A] flex items-center gap-1.5">
                    <Users strokeWidth={1.75} className="h-4 w-4 text-[#7C3AED] shrink-0" />
                    <span>กราฟแนวโน้มผู้ติดตาม</span>
                  </h2>
                  <p className="text-[11px] text-[#64748B] mt-0.5 font-sans tabular-nums">
                    ย้อนหลัง {days} วัน · เพิ่มขึ้น +{insights.totalNetGrowth.toLocaleString('th-TH')} คน
                  </p>
                </div>

                {/* Chart Display Mode Switcher */}
                <div
                  role="group"
                  aria-label="รูปแบบการแสดงกราฟผู้ติดตาม"
                  className="bg-[#EFF1F4] p-0.5 rounded-lg inline-flex text-[11px] shrink-0"
                >
                  <button
                    type="button"
                    aria-pressed={followerMode === 'total'}
                    onClick={() => setFollowerMode('total')}
                    className={`h-7 px-2.5 rounded-md font-medium transition-all whitespace-nowrap cursor-pointer ${
                      followerMode === 'total'
                        ? 'bg-white text-[#7C3AED] font-semibold shadow-2xs'
                        : 'text-[#334155] hover:text-[#0F172A]'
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
                        ? 'bg-white text-[#7C3AED] font-semibold shadow-2xs'
                        : 'text-[#334155] hover:text-[#0F172A]'
                    }`}
                  >
                    แยกตามแพลตฟอร์ม
                  </button>
                </div>
              </div>

              {/* Custom Legend */}
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#334155]">
                {followerMode === 'total' ? (
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <span className="h-2 w-2 rounded-full bg-[#7C3AED]" />
                    ผู้ติดตามรวมทุกช่องทางที่เลือก
                  </span>
                ) : (
                  <>
                    {showFbSeries && (
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <span className="h-2 w-2 rounded-full bg-[#7C3AED]" />
                        Facebook
                      </span>
                    )}
                    {showIgSeries && (
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <span className="h-2 w-2 rounded-full bg-[#0F172A]" />
                        Instagram
                      </span>
                    )}
                    {showLineSeries && (
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <span className="h-2 w-2 rounded-full bg-[#047857]" />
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
                        <stop offset="5%" stopColor="#7C3AED" stopOpacity={0.22} />
                        <stop offset="95%" stopColor="#7C3AED" stopOpacity={0.01} />
                      </linearGradient>
                      <linearGradient id={fbGradId} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#7C3AED" stopOpacity={0.2} />
                        <stop offset="95%" stopColor="#7C3AED" stopOpacity={0.01} />
                      </linearGradient>
                      <linearGradient id={igGradId} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#0F172A" stopOpacity={0.16} />
                        <stop offset="95%" stopColor="#0F172A" stopOpacity={0.01} />
                      </linearGradient>
                      <linearGradient id={lineGradId} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#047857" stopOpacity={0.18} />
                        <stop offset="95%" stopColor="#047857" stopOpacity={0.01} />
                      </linearGradient>
                    </defs>

                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#EDF2F7" />

                    <XAxis
                      dataKey="label"
                      tickLine={false}
                      axisLine={{ stroke: '#EDF2F7' }}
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
                            stroke="#7C3AED"
                            strokeWidth={2}
                            fill={`url(#${fbGradId})`}
                            activeDot={{ r: 4, fill: '#7C3AED', stroke: '#FFFFFF', strokeWidth: 2 }}
                            isAnimationActive={false}
                          />
                        )}
                        {showIgSeries && (
                          <Area
                            type="monotone"
                            dataKey="instagramFollowers"
                            name="Instagram"
                            stroke="#0F172A"
                            strokeWidth={2}
                            fill={`url(#${igGradId})`}
                            activeDot={{ r: 4, fill: '#0F172A', stroke: '#FFFFFF', strokeWidth: 2 }}
                            isAnimationActive={false}
                          />
                        )}
                        {showLineSeries && (
                          <Area
                            type="monotone"
                            dataKey="lineFollowers"
                            name="LINE OA"
                            stroke="#047857"
                            strokeWidth={2}
                            fill={`url(#${lineGradId})`}
                            activeDot={{ r: 4, fill: '#047857', stroke: '#FFFFFF', strokeWidth: 2 }}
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
              className="stripe-card p-4 sm:p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-[#0F172A] flex items-center gap-1.5">
                    <Sparkles strokeWidth={1.75} className="h-4 w-4 text-[#7C3AED] shrink-0" />
                    <span>แนวโน้ม Engagement &amp; อัตรามีส่วนร่วม</span>
                  </h2>
                  <p className="text-[11px] text-[#64748B] mt-0.5 font-sans tabular-nums">
                    รวม {insights.totalEngagements.toLocaleString('th-TH')} ครั้ง · เฉลี่ย{' '}
                    {insights.avgEngagementRate.toFixed(2)}%
                  </p>
                </div>

                <Badge variant="primary" className="tabular-nums shrink-0">
                  รายวัน ({days} วัน)
                </Badge>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#334155]">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span className="h-2.5 w-2.5 rounded-xs bg-[#7C3AED]" />
                  จำนวน Engagement (แท่ง)
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span className="h-0.5 w-3 rounded-full bg-[#047857]" />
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
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#EDF2F7" />

                    <XAxis
                      dataKey="label"
                      tickLine={false}
                      axisLine={{ stroke: '#EDF2F7' }}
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
                      tick={{ fill: '#047857', fontSize: 10.5 }}
                      tickFormatter={(val: number) => `${val.toFixed(1)}%`}
                      width={44}
                    />

                    <Tooltip content={<EngagementTooltip />} />

                    <Bar
                      yAxisId="left"
                      dataKey="engagements"
                      name="Engagement"
                      fill="#7C3AED"
                      fillOpacity={0.85}
                      radius={[4, 4, 0, 0]}
                      maxBarSize={22}
                      isAnimationActive={false}
                    />

                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="engagementRate"
                      name="Engagement Rate"
                      stroke="#047857"
                      strokeWidth={2.25}
                      dot={false}
                      activeDot={{ r: 4.5, fill: '#047857', stroke: '#FFFFFF', strokeWidth: 2 }}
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
            className="stripe-card p-4 sm:p-5 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-[#0F172A]">
                  เปรียบเทียบประสิทธิภาพรายช่องทาง ({days} วันล่าสุด)
                </h2>
                <p className="text-[11px] text-[#64748B] mt-0.5">
                  แตะที่การ์ดเพื่อดูแนวโน้มเฉพาะช่องทางนั้น หรือกลับไปดูภาพรวมทั้งหมด
                </p>
              </div>
              {channelFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setChannelFilter('all')}
                  className="text-xs font-semibold text-[#7C3AED] hover:text-[#6D28D9] whitespace-nowrap shrink-0 cursor-pointer"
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
                    className={`text-left rounded-xl p-3.5 border transition-all space-y-2.5 cursor-pointer active:scale-[0.985] ${
                      isSelected
                        ? 'bg-[#7C3AED]/[0.05] border-[#7C3AED] ring-1 ring-[#7C3AED]/20'
                        : 'bg-[#F7F8FA]/60 border-[#E7EAF0] hover:border-[#CBD5E1] hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <PlatformIcon platform={ch.platform} />
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-semibold text-[#0F172A] truncate">
                            {ch.accountName}
                          </p>
                          <span
                            className={`inline-block mt-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                        </div>
                      </div>
                      <ArrowUpRight strokeWidth={1.75} className="h-4 w-4 text-[#64748B] shrink-0" />
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-[#EDF2F7] font-sans tabular-nums">
                      <div>
                        <p className="text-[10.5px] text-[#64748B]">ผู้ติดตาม</p>
                        <p className="text-sm font-semibold text-[#0F172A]">
                          {ch.currentFollowers.toLocaleString('th-TH')}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10.5px] text-[#64748B]">เติบโต ({days} วัน)</p>
                        <p className="text-sm font-semibold text-[#047857]">
                          +{ch.netGrowth.toLocaleString('th-TH')}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10.5px] text-[#64748B]">Avg. ER</p>
                        <p className="text-sm font-semibold text-[#7C3AED]">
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
