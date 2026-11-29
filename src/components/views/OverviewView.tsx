import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  Bot,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  FileText,
  MessageCircle,
  PenSquare,
  Rocket,
  Send,
  Sparkles,
  TrendingUp,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { computeEffectiveSubscription } from '../../lib/billing/guard';
import type { AppView, AuditLogRecord, SocialPlatform } from '../../lib/types';
import { DashboardWidget } from '../ads/DashboardWidget';

interface OverviewViewProps {
  onNavigate: (view: AppView, opts?: { postTargetId?: string }) => void;
}

type ActivityHubTab = 'posts' | 'campaigns' | 'activity';

const PROMO_DISMISS_STORAGE_KEY = 'postdiao_hide_promo_banner';

const STATUS_BADGE_MAP: Record<string, { label: string; badgeClass: string }> = {
  completed: {
    label: 'สำเร็จ',
    badgeClass: 'bg-emerald-50 text-emerald-700 border border-emerald-200/70',
  },
  scheduled: {
    label: 'ตั้งเวลา',
    badgeClass: 'bg-indigo-50 text-indigo-700 border border-indigo-200/70',
  },
  partial_failed: {
    label: 'สำเร็จบางส่วน',
    badgeClass: 'bg-amber-50 text-amber-700 border border-amber-200/70',
  },
  failed: {
    label: 'ไม่สำเร็จ',
    badgeClass: 'bg-rose-50 text-rose-700 border border-rose-200/70',
  },
  draft: {
    label: 'ฉบับร่าง',
    badgeClass: 'bg-slate-100 text-slate-600 border border-slate-200/80',
  },
  processing: {
    label: 'กำลังส่ง',
    badgeClass: 'bg-indigo-50 text-indigo-700 border border-indigo-200/70',
  },
};

const PLATFORM_CHIP_MAP: Record<SocialPlatform, { label: string; chipClass: string }> = {
  line: {
    label: 'LINE OA',
    chipClass: 'bg-[#06C755]/10 text-[#059640]',
  },
  facebook: {
    label: 'Facebook',
    chipClass: 'bg-blue-50 text-blue-600',
  },
  instagram: {
    label: 'Instagram',
    chipClass: 'bg-pink-50 text-pink-600',
  },
};

function formatBangkokTime(iso: string): string {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('th-TH', {
      timeZone: 'Asia/Bangkok',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

function classifyLogSource(log: AuditLogRecord): {
  label: string;
  circleClass: string;
  badgeClass: string;
  kind: 'publish' | 'bot' | 'user';
} {
  const isPublishLog =
    log.entityType === 'post' ||
    log.action.startsWith('post.') ||
    log.summary.includes('เผยแพร่โพสต์');

  if (isPublishLog) {
    return {
      label: 'ระบบเผยแพร่โพสต์',
      circleClass: 'bg-violet-50 text-violet-600',
      badgeClass: 'bg-violet-50 text-violet-700 border border-violet-200/60',
      kind: 'publish',
    };
  }

  if (log.actorType === 'system') {
    return {
      label: 'บอทอัตโนมัติ',
      circleClass: 'bg-sky-50 text-sky-600',
      badgeClass: 'bg-sky-50 text-sky-700 border border-sky-200/60',
      kind: 'bot',
    };
  }

  return {
    label: 'ผู้ใช้งาน',
    circleClass: 'bg-amber-50 text-amber-600',
    badgeClass: 'bg-amber-50 text-amber-700 border border-amber-200/60',
    kind: 'user',
  };
}

export function OverviewView({ onNavigate }: OverviewViewProps) {
  const {
    workspace,
    posts,
    campaigns,
    rules,
    socialAccounts,
    auditLogs,
    subscription,
    founderPassStats,
    loadingData,
  } = useWorkspace();

  const [activeHubTab, setActiveHubTab] = useState<ActivityHubTab>('posts');
  const [promoDismissed, setPromoDismissed] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem(PROMO_DISMISS_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  const effectiveSub = useMemo(
    () => (subscription ? computeEffectiveSubscription(subscription) : null),
    [subscription]
  );

  const activeSocialCount = useMemo(
    () => socialAccounts.filter((a) => a.isActive).length,
    [socialAccounts]
  );
  const totalSpend = useMemo(
    () => campaigns.reduce((sum, c) => sum + c.spend, 0),
    [campaigns]
  );
  const totalMessages = useMemo(
    () => campaigns.reduce((sum, c) => sum + c.messagingConversationsStarted, 0),
    [campaigns]
  );
  const activeCampaignsCount = useMemo(
    () => campaigns.filter((c) => c.status === 'active').length,
    [campaigns]
  );
  const activeRulesCount = useMemo(
    () => rules.filter((r) => r.isActive).length,
    [rules]
  );
  const failedPostsCount = useMemo(
    () => posts.filter((p) => p.status === 'failed' || p.status === 'partial_failed').length,
    [posts]
  );

  const remainingTrialDays = effectiveSub?.remainingDays ?? 7;
  const remainingSeats = founderPassStats?.remainingSeats ?? 38;
  const maxSeats = founderPassStats?.maxSeats || 50;
  const claimedPercentage = Math.min(
    100,
    Math.max(12, Math.round(((maxSeats - remainingSeats) / maxSeats) * 100))
  );

  const showUnifiedPromoBanner =
    !promoDismissed && effectiveSub?.effectiveStatus !== 'active';

  const handleDismissPromo = () => {
    setPromoDismissed(true);
    try {
      window.sessionStorage.setItem(PROMO_DISMISS_STORAGE_KEY, '1');
    } catch {
      // ignore storage errors
    }
  };

  return (
    <div className="space-y-4">
      {/* =====================================================================
          ZONE 1: SHOP HERO & QUICK ACTIONS
      ===================================================================== */}
      <section aria-label="ข้อมูลร้านค้าและปุ่มทำงานด่วน">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight text-slate-900 truncate">
                {workspace?.name ?? 'ร้านคุณแอน เสื้อผ้าแฟชั่น'}
              </h1>
              <button
                type="button"
                onClick={() => onNavigate('connections')}
                className="bg-emerald-50 text-emerald-700 border border-emerald-200/70 rounded-full px-2.5 py-0.5 text-[11px] font-medium inline-flex items-center gap-1.5 hover:bg-emerald-100/70 transition-colors cursor-pointer shrink-0"
              >
                <span className="relative flex h-1.5 w-1.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500" />
                </span>
                <span className="tabular-nums">เชื่อมต่อ {activeSocialCount} ช่องทาง</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('insights')}
                className="bg-violet-50 text-violet-700 border border-violet-200/70 rounded-full px-2.5 py-0.5 text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-violet-100/70 transition-colors cursor-pointer shrink-0"
              >
                <TrendingUp strokeWidth={1.8} className="h-3 w-3 shrink-0" />
                <span>วิเคราะห์การเติบโต →</span>
              </button>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              พร้อมดูแลโพสต์ทุกแพลตฟอร์มและจัดการโฆษณาอัตโนมัติ
            </p>
          </div>

          {/* 2-Column Action Bar */}
          <div className="grid grid-cols-2 gap-2.5 mt-3.5 sm:mt-0 sm:flex sm:items-center shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('composer')}
              className="h-11 px-4 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white font-medium text-sm flex items-center justify-center gap-2 shadow-md shadow-indigo-500/20 active:scale-[0.98] transition-all whitespace-nowrap cursor-pointer"
            >
              <PenSquare strokeWidth={1.8} className="h-4 w-4 shrink-0" />
              <span>สร้างโพสต์ใหม่</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('boost')}
              className="h-11 px-4 rounded-xl bg-white border border-violet-200/80 text-violet-700 font-medium text-sm flex items-center justify-center gap-2 hover:bg-violet-50/70 active:scale-[0.98] transition-all shadow-xs whitespace-nowrap cursor-pointer"
            >
              <Rocket strokeWidth={1.8} className="h-4 w-4 shrink-0 text-violet-600" />
              <span>ยิงแอดด่วน</span>
            </button>
          </div>
        </div>
      </section>

      {/* =====================================================================
          ZONE 2: SINGLE UNIFIED TRIAL / FOUNDER PASS BANNER
      ===================================================================== */}
      {showUnifiedPromoBanner && (
        <section
          aria-label="สิทธิ์ทดลองใช้งานและ Founder Pass"
          data-testid="unified-promo-card"
          className="rounded-2xl bg-gradient-to-r from-violet-50 via-indigo-50/70 to-amber-50/60 border border-violet-200/60 p-3.5 space-y-2.5"
        >
          {/* Top Row */}
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-2 min-w-0">
              <span className="h-7 w-7 rounded-lg bg-violet-600/10 text-violet-700 flex items-center justify-center shrink-0">
                <Sparkles strokeWidth={1.8} className="h-4 w-4" />
              </span>
              <p className="text-xs sm:text-sm font-semibold text-slate-900 whitespace-nowrap tabular-nums">
                ทดลองใช้ฟรีเหลือ {remainingTrialDays} วัน
              </p>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <span className="px-2 py-0.5 rounded-full text-[10.5px] sm:text-[11px] font-semibold bg-white/90 text-violet-700 border border-violet-200/70 whitespace-nowrap tabular-nums">
                Founder Pass {remainingSeats}/{maxSeats}
              </span>
              <button
                type="button"
                onClick={handleDismissPromo}
                aria-label="ซ่อนแบนเนอร์โปรโมชั่น"
                className="h-6 w-6 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-white/60 transition-colors cursor-pointer"
              >
                <X strokeWidth={1.8} className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Bottom Row: Slim Progress Bar + Compact Pill CTA */}
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex-1 min-w-0 space-y-1">
              <div className="h-1.5 rounded-full bg-violet-200/60 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-violet-600 to-indigo-500 transition-all duration-500"
                  style={{ width: `${claimedPercentage}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-600 whitespace-nowrap truncate tabular-nums">
                สิทธิ์ตลอดชีพ 50 ร้านแรก · เหลือ {remainingSeats} สิทธิ์
              </p>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('billing')}
              className="bg-gradient-to-r from-violet-600 to-indigo-600 text-white text-xs font-medium px-3 py-1.5 rounded-full shadow-xs shadow-indigo-500/15 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              ดูแพ็กเกจ →
            </button>
          </div>
        </section>
      )}

      {/* =====================================================================
          ZONE 3: UPGRADED 2x2 KPI BENTO GRID
      ===================================================================== */}
      <section aria-label="ตัวชี้วัดหลักของร้านค้า">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {/* KPI Card 1: โพสต์ทั้งหมด */}
          <button
            type="button"
            onClick={() => onNavigate('calendar')}
            className="text-left rounded-2xl bg-white border border-slate-200/75 p-3.5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] flex flex-col justify-between gap-2.5 active:scale-[0.985] transition-transform cursor-pointer"
          >
            <div className="w-full flex items-center justify-between gap-2">
              <span className="h-[34px] w-[34px] rounded-xl bg-violet-50 text-violet-600 flex items-center justify-center shrink-0">
                <Send strokeWidth={1.8} className="h-4 w-4" />
              </span>
              <ChevronRight strokeWidth={1.75} className="h-4 w-4 text-slate-300 shrink-0" />
            </div>

            <div className="space-y-0.5 min-w-0">
              <p className="text-xs font-medium text-slate-500 truncate">โพสต์ทั้งหมด</p>
              <p
                data-testid="kpi-value-posts"
                className="text-2xl font-bold tracking-tight text-slate-900 tabular-nums"
              >
                {posts.length.toLocaleString('th-TH')}
              </p>
              <p className="text-[11px] text-slate-500 truncate">
                {failedPostsCount > 0
                  ? `รอตรวจสอบ ${failedPostsCount} รายการ`
                  : 'พร้อมเผยแพร่ทุกช่องทาง'}
              </p>
            </div>
          </button>

          {/* KPI Card 2: ยอดใช้จ่ายแอดสะสม */}
          <button
            type="button"
            onClick={() => onNavigate('ads')}
            className="text-left rounded-2xl bg-white border border-slate-200/75 p-3.5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] flex flex-col justify-between gap-2.5 active:scale-[0.985] transition-transform cursor-pointer"
          >
            <div className="w-full flex items-center justify-between gap-2">
              <span className="h-[34px] w-[34px] rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                <Wallet strokeWidth={1.8} className="h-4 w-4" />
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/70 tabular-nums shrink-0">
                {activeCampaignsCount} แคมเปญ
              </span>
            </div>

            <div className="space-y-0.5 min-w-0">
              <p className="text-xs font-medium text-slate-500 truncate">ยอดใช้จ่ายแอดสะสม</p>
              <p
                data-testid="kpi-value-spend"
                className="text-2xl font-bold tracking-tight text-slate-900 tabular-nums"
              >
                ฿{totalSpend.toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
              </p>
              <p className="text-[11px] text-slate-500 truncate tabular-nums">
                กำลังรัน {activeCampaignsCount} แคมเปญโฆษณา
              </p>
            </div>
          </button>

          {/* KPI Card 3: ยอดทักแชทจากโฆษณา */}
          <button
            type="button"
            onClick={() => onNavigate('ads')}
            className="text-left rounded-2xl bg-white border border-slate-200/75 p-3.5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] flex flex-col justify-between gap-2.5 active:scale-[0.985] transition-transform cursor-pointer"
          >
            <div className="w-full flex items-center justify-between gap-2">
              <span className="h-[34px] w-[34px] rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                <MessageCircle strokeWidth={1.8} className="h-4 w-4" />
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/70 tabular-nums shrink-0">
                เฉลี่ย {totalMessages > 0 ? `฿${(totalSpend / totalMessages).toFixed(2)}` : '฿0'}/แชท
              </span>
            </div>

            <div className="space-y-0.5 min-w-0">
              <p className="text-xs font-medium text-slate-500 truncate">ยอดทักแชทจากโฆษณา</p>
              <p
                data-testid="kpi-value-messages"
                className="text-2xl font-bold tracking-tight text-slate-900 tabular-nums"
              >
                {totalMessages.toLocaleString('th-TH')}
              </p>
              <p className="text-[11px] text-slate-500 truncate tabular-nums">
                ต้นทุนต่อแชท {totalMessages > 0 ? `฿${(totalSpend / totalMessages).toFixed(2)}` : '-'}
              </p>
            </div>
          </button>

          {/* KPI Card 4: กฎบอทอัตโนมัติ (Uniform text-slate-900 number!) */}
          <button
            type="button"
            onClick={() => onNavigate('rules')}
            className="text-left rounded-2xl bg-white border border-slate-200/75 p-3.5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] flex flex-col justify-between gap-2.5 active:scale-[0.985] transition-transform cursor-pointer"
          >
            <div className="w-full flex items-center justify-between gap-2">
              <span className="h-[34px] w-[34px] rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
                <Bot strokeWidth={1.8} className="h-4 w-4" />
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/70 inline-flex items-center gap-1 shrink-0">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                ทำงาน 24 ชม.
              </span>
            </div>

            <div className="space-y-0.5 min-w-0">
              <p className="text-xs font-medium text-slate-500 truncate">กฎบอทอัตโนมัติ</p>
              <p
                data-testid="kpi-value-rules"
                className="text-2xl font-bold tracking-tight text-slate-900 tabular-nums"
              >
                {activeRulesCount.toLocaleString('th-TH')}
              </p>
              <p className="text-[11px] text-slate-500 truncate">เฝ้าระวังงบแอดตลอด 24 ชม.</p>
            </div>
          </button>
        </div>
      </section>

      {/* =====================================================================
          ZONE 4: UNIFIED SEGMENTED ACTIVITY HUB
      ===================================================================== */}
      <section
        aria-label="ศูนย์รวมความเคลื่อนไหวโพสต์ แคมเปญ และกิจกรรมระบบ"
        data-testid="unified-activity-hub"
        className="rounded-2xl bg-white border border-slate-200/75 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)] overflow-hidden"
      >
        {/* Top Segmented Tab Bar */}
        <div className="p-3 pb-2 border-b border-slate-100 space-y-2.5">
          <div
            role="tablist"
            aria-label="เลือกหมวดหมู่กิจกรรม"
            className="bg-slate-100/90 p-1 rounded-xl grid grid-cols-3 gap-1"
          >
            {/* Tab 1: โพสต์ล่าสุด */}
            <button
              type="button"
              role="tab"
              aria-selected={activeHubTab === 'posts'}
              onClick={() => setActiveHubTab('posts')}
              className={`relative h-9 px-1.5 sm:px-2.5 rounded-lg text-[11.5px] sm:text-xs font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                activeHubTab === 'posts'
                  ? 'text-slate-900'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              {activeHubTab === 'posts' && (
                <motion.span
                  layoutId="dashboardHubTab"
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  className="absolute inset-0 rounded-lg bg-white shadow-xs border border-slate-200/60"
                />
              )}
              <span className="relative z-10 whitespace-nowrap">โพสต์ล่าสุด</span>
              <span
                className={`relative z-10 px-1.5 py-0.2 rounded-full text-[10px] font-semibold tabular-nums ${
                  activeHubTab === 'posts'
                    ? 'bg-violet-50 text-violet-700'
                    : 'bg-slate-200/70 text-slate-600'
                }`}
              >
                {posts.length}
              </span>
            </button>

            {/* Tab 2: แคมเปญแอด */}
            <button
              type="button"
              role="tab"
              aria-selected={activeHubTab === 'campaigns'}
              onClick={() => setActiveHubTab('campaigns')}
              className={`relative h-9 px-1.5 sm:px-2.5 rounded-lg text-[11.5px] sm:text-xs font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                activeHubTab === 'campaigns'
                  ? 'text-slate-900'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              {activeHubTab === 'campaigns' && (
                <motion.span
                  layoutId="dashboardHubTab"
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  className="absolute inset-0 rounded-lg bg-white shadow-xs border border-slate-200/60"
                />
              )}
              <span className="relative z-10 whitespace-nowrap">แคมเปญแอด</span>
              <span
                className={`relative z-10 px-1.5 py-0.2 rounded-full text-[10px] font-semibold tabular-nums ${
                  activeHubTab === 'campaigns'
                    ? 'bg-amber-50 text-amber-700'
                    : 'bg-slate-200/70 text-slate-600'
                }`}
              >
                {campaigns.length}
              </span>
            </button>

            {/* Tab 3: กิจกรรมระบบ */}
            <button
              type="button"
              role="tab"
              aria-selected={activeHubTab === 'activity'}
              onClick={() => setActiveHubTab('activity')}
              className={`relative h-9 px-1.5 sm:px-2.5 rounded-lg text-[11.5px] sm:text-xs font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                activeHubTab === 'activity'
                  ? 'text-slate-900'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              {activeHubTab === 'activity' && (
                <motion.span
                  layoutId="dashboardHubTab"
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  className="absolute inset-0 rounded-lg bg-white shadow-xs border border-slate-200/60"
                />
              )}
              <span className="relative z-10 whitespace-nowrap">กิจกรรมระบบ</span>
              <span
                className={`relative z-10 px-1.5 py-0.2 rounded-full text-[10px] font-semibold tabular-nums ${
                  activeHubTab === 'activity'
                    ? 'bg-sky-50 text-sky-700'
                    : 'bg-slate-200/70 text-slate-600'
                }`}
              >
                {auditLogs.length}
              </span>
            </button>
          </div>

          {/* Slim Utility Bar */}
          <div className="px-1 flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-500 font-medium tabular-nums truncate">
              {activeHubTab === 'posts' && `แสดง ${Math.min(posts.length, 4)} จาก ${posts.length} โพสต์ล่าสุด`}
              {activeHubTab === 'campaigns' &&
                `แคมเปญที่กำลังทำงาน ${activeCampaignsCount} จาก ${campaigns.length} รายการ`}
              {activeHubTab === 'activity' &&
                `บันทึกระบบและบอทล่าสุด ${Math.min(auditLogs.length, 6)} รายการ`}
            </span>

            {activeHubTab === 'posts' && (
              <button
                type="button"
                onClick={() => onNavigate('calendar')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-violet-700 hover:text-violet-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>ดูทั้งหมด →</span>
              </button>
            )}
            {activeHubTab === 'campaigns' && (
              <button
                type="button"
                onClick={() => onNavigate('ads')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-violet-700 hover:text-violet-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>จัดการแอด →</span>
              </button>
            )}
            {activeHubTab === 'activity' && (
              <button
                type="button"
                onClick={() => onNavigate('rules')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-violet-700 hover:text-violet-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>ตั้งค่ากฎบอท →</span>
              </button>
            )}
          </div>
        </div>

        {/* =================================================================
            TAB 1 CONTENT: โพสต์ล่าสุด (Recent Posts)
        ================================================================= */}
        {activeHubTab === 'posts' && (
          <div className="divide-y divide-slate-100">
            {posts.slice(0, 4).map((post) => {
              const fbPublishedTarget = post.targets.find(
                (t) => t.platform === 'facebook' && t.status === 'published'
              );
              const thumb = post.mediaUrls[0]?.url;
              const badge = STATUS_BADGE_MAP[post.status] ?? STATUS_BADGE_MAP.draft;
              const formattedTime = formatBangkokTime(post.scheduledAt || post.createdAt);
              const uniquePlatforms = Array.from(
                new Set<SocialPlatform>(post.targets.map((t) => t.platform))
              );

              return (
                <div
                  key={post.id}
                  className="p-3.5 flex items-start gap-3 hover:bg-slate-50/70 transition-colors"
                >
                  {/* Left: Square Thumbnail (52x52) */}
                  {thumb ? (
                    <img
                      src={thumb}
                      alt="ภาพประกอบโพสต์"
                      referrerPolicy="no-referrer"
                      className="h-[52px] w-[52px] rounded-xl object-cover ring-1 ring-slate-200/80 shrink-0"
                    />
                  ) : (
                    <div className="h-[52px] w-[52px] rounded-xl bg-violet-50 text-violet-600 ring-1 ring-violet-200/60 flex items-center justify-center shrink-0">
                      <FileText strokeWidth={1.75} className="h-5 w-5" />
                    </div>
                  )}

                  {/* Center: Caption + Single Clean Metadata Row */}
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <p className="text-[13.5px] font-medium text-slate-800 leading-snug line-clamp-2">
                      {post.baseCaption || post.targets[0]?.customCaption || '(ไม่มีข้อความแคปชัน)'}
                    </p>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {/* Status Pill */}
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold whitespace-nowrap ${badge.badgeClass}`}
                      >
                        {post.status === 'completed' ? (
                          <CheckCircle2 strokeWidth={1.8} className="h-3 w-3 shrink-0" />
                        ) : post.status === 'partial_failed' || post.status === 'failed' ? (
                          <AlertTriangle strokeWidth={1.8} className="h-3 w-3 shrink-0" />
                        ) : (
                          <CalendarClock strokeWidth={1.8} className="h-3 w-3 shrink-0" />
                        )}
                        <span>{badge.label}</span>
                      </span>

                      {/* Color-Coded Platform Chips (No raw uppercase strings or trailing middots) */}
                      {uniquePlatforms.map((platform) => {
                        const chip = PLATFORM_CHIP_MAP[platform] ?? {
                          label: platform,
                          chipClass: 'bg-slate-100 text-slate-700',
                        };
                        return (
                          <span
                            key={platform}
                            className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold whitespace-nowrap ${chip.chipClass}`}
                          >
                            {chip.label}
                          </span>
                        );
                      })}

                      {/* Formatted Timestamp (Zero dangling middots) */}
                      {formattedTime && (
                        <span className="text-[11px] text-slate-400 tabular-nums whitespace-nowrap">
                          {formattedTime}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Right: Boost Action Button */}
                  <button
                    type="button"
                    onClick={() =>
                      onNavigate(
                        'boost',
                        fbPublishedTarget ? { postTargetId: fbPublishedTarget.id } : undefined
                      )
                    }
                    className="shrink-0 self-center h-8 px-3 rounded-lg bg-violet-50 text-violet-700 border border-violet-200/70 text-xs font-medium hover:bg-violet-100 active:scale-[0.98] transition-all whitespace-nowrap cursor-pointer"
                  >
                    ยิงแอด
                  </button>
                </div>
              );
            })}

            {posts.length === 0 && (
              <div className="p-8 text-center space-y-3">
                <p className="text-sm text-slate-600">ยังไม่มีโพสต์ในระบบ</p>
                <button
                  type="button"
                  onClick={() => onNavigate('composer')}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold text-white bg-gradient-to-r from-violet-600 to-indigo-600 shadow-sm cursor-pointer"
                >
                  <PenSquare strokeWidth={1.8} className="h-3.5 w-3.5" />
                  เริ่มสร้างโพสต์แรก
                </button>
              </div>
            )}
          </div>
        )}

        {/* =================================================================
            TAB 2 CONTENT: แคมเปญแอด (Ad Campaigns)
        ================================================================= */}
        {activeHubTab === 'campaigns' && (
          <div className="divide-y divide-slate-100">
            {campaigns.slice(0, 5).map((camp) => {
              const isActive = camp.status === 'active';
              return (
                <div
                  key={camp.id}
                  className="p-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {/* Left Status Indicator Bar */}
                    <span
                      aria-hidden="true"
                      className={`w-1 h-9 rounded-full shrink-0 ${
                        isActive ? 'bg-emerald-500' : 'bg-slate-300'
                      }`}
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="truncate font-medium text-sm text-slate-800">{camp.name}</p>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <Wallet strokeWidth={1.75} className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                          <span>ใช้ไป ฿{camp.spend.toLocaleString('th-TH')}</span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MessageCircle
                            strokeWidth={1.75}
                            className="h-3.5 w-3.5 text-emerald-500 shrink-0"
                          />
                          <span>ทักแชท {camp.messagingConversationsStarted.toLocaleString('th-TH')}</span>
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Right-Aligned Status Pill */}
                  <span
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/70'
                        : 'bg-slate-100 text-slate-600 border border-slate-200/80'
                    }`}
                  >
                    {isActive && (
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    )}
                    <span>{isActive ? 'กำลังทำงาน' : 'หยุดชั่วคราว'}</span>
                  </span>
                </div>
              );
            })}

            {campaigns.length === 0 && (
              <div className="p-8 text-center space-y-3">
                <p className="text-sm text-slate-600">ยังไม่มีแคมเปญโฆษณา</p>
                <button
                  type="button"
                  onClick={() => onNavigate('boost')}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold text-white bg-gradient-to-r from-violet-600 to-indigo-600 shadow-sm cursor-pointer"
                >
                  <Rocket strokeWidth={1.8} className="h-3.5 w-3.5" />
                  เริ่มยิงแอดด่วน
                </button>
              </div>
            )}
          </div>
        )}

        {/* =================================================================
            TAB 3 CONTENT: กิจกรรมระบบ (System & Bot Activity)
        ================================================================= */}
        {activeHubTab === 'activity' && (
          <div className="divide-y divide-slate-100">
            {auditLogs.slice(0, 6).map((log) => {
              const source = classifyLogSource(log);
              const formattedTime = formatBangkokTime(log.createdAt);

              return (
                <div
                  key={log.id}
                  className="p-3.5 flex items-start gap-3 hover:bg-slate-50/70 transition-colors"
                >
                  {/* Distinct Colored Icon Circle on Left */}
                  <span
                    className={`h-8 w-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${source.circleClass}`}
                  >
                    {source.kind === 'publish' ? (
                      <Send strokeWidth={1.8} className="h-4 w-4" />
                    ) : source.kind === 'bot' ? (
                      <Bot strokeWidth={1.8} className="h-4 w-4" />
                    ) : (
                      <User strokeWidth={1.8} className="h-4 w-4" />
                    )}
                  </span>

                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-[13px] text-slate-700 leading-relaxed break-words">
                      {log.summary}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${source.badgeClass}`}
                      >
                        {source.label}
                      </span>
                      {formattedTime && (
                        <span className="text-[11px] text-slate-400 tabular-nums">
                          {formattedTime}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {auditLogs.length === 0 && (
              <div className="p-8 text-center text-sm text-slate-500">
                ยังไม่มีประวัติการทำงานของระบบและบอทในขณะนี้
              </div>
            )}
          </div>
        )}
      </section>

      {/* 30-Day CTR & Conversion Rate Trend Chart */}
      <DashboardWidget
        campaigns={campaigns}
        defaultDays={30}
        isLoading={loadingData}
        onCreateCampaign={() => onNavigate('boost')}
      />
    </div>
  );
}
