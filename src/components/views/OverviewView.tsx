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
import { Badge, type BadgeVariant } from '../ui/badge';
import { Button } from '../ui/button';
import { Card } from '../ui/card';

interface OverviewViewProps {
  onNavigate: (view: AppView, opts?: { postTargetId?: string }) => void;
}

type ActivityHubTab = 'posts' | 'campaigns' | 'activity';

const PROMO_DISMISS_STORAGE_KEY = 'postdiao_hide_promo_banner';

const STATUS_BADGE_MAP: Record<string, { label: string; variant: BadgeVariant }> = {
  completed: {
    label: 'สำเร็จ',
    variant: 'success',
  },
  scheduled: {
    label: 'ตั้งเวลา',
    variant: 'warning',
  },
  partial_failed: {
    label: 'สำเร็จบางส่วน',
    variant: 'warning',
  },
  failed: {
    label: 'ไม่สำเร็จ',
    variant: 'destructive',
  },
  draft: {
    label: 'ฉบับร่าง',
    variant: 'info',
  },
  processing: {
    label: 'กำลังส่ง',
    variant: 'primary',
  },
};

const PLATFORM_CHIP_MAP: Record<SocialPlatform, { label: string; chipClass: string }> = {
  line: {
    label: 'LINE OA',
    chipClass: 'bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0]',
  },
  facebook: {
    label: 'Facebook',
    chipClass: 'bg-[#F0F9FF] text-[#0369A1] border border-[#BAE6FD]',
  },
  instagram: {
    label: 'Instagram',
    chipClass: 'bg-[#FEF2F2] text-[#BE123C] border border-[#FECDD3]',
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
  badgeVariant: BadgeVariant;
  kind: 'publish' | 'bot' | 'user';
} {
  const isPublishLog =
    log.entityType === 'post' ||
    log.action.startsWith('post.') ||
    log.summary.includes('เผยแพร่โพสต์');

  if (isPublishLog) {
    return {
      label: 'ระบบเผยแพร่โพสต์',
      circleClass: 'bg-[#635BFF]/[0.08] text-[#635BFF]',
      badgeVariant: 'primary',
      kind: 'publish',
    };
  }

  if (log.actorType === 'system') {
    return {
      label: 'บอทอัตโนมัติ',
      circleClass: 'bg-[#F0F9FF] text-[#0369A1]',
      badgeVariant: 'info',
      kind: 'bot',
    };
  }

  return {
    label: 'ผู้ใช้งาน',
    circleClass: 'bg-[#FFFBEB] text-[#B45309]',
    badgeVariant: 'warning',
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
    <div className="space-y-5">
      {/* =====================================================================
          ZONE 1: SHOP HERO & QUICK ACTIONS
      ===================================================================== */}
      <section aria-label="ข้อมูลร้านค้าและปุ่มทำงานด่วน">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-semibold tracking-[-0.02em] text-[#0A2540] truncate">
                {workspace?.name ?? 'ร้านคุณแอน เสื้อผ้าแฟชั่น'}
              </h1>
              <button
                type="button"
                onClick={() => onNavigate('connections')}
                className="bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0] rounded-md px-2.5 py-0.5 text-[11px] font-medium inline-flex items-center gap-1.5 hover:bg-[#D1FAE5]/70 transition-colors cursor-pointer shrink-0"
              >
                <span className="relative flex h-1.5 w-1.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#10B981] opacity-75" />
                  <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-[#047857]" />
                </span>
                <span className="tabular-nums">เชื่อมต่อ {activeSocialCount} ช่องทาง</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('insights')}
                className="bg-[#635BFF]/[0.08] text-[#635BFF] border border-[#635BFF]/20 rounded-md px-2.5 py-0.5 text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-[#635BFF]/[0.14] transition-colors cursor-pointer shrink-0"
              >
                <TrendingUp strokeWidth={1.75} className="h-3 w-3 shrink-0" />
                <span>วิเคราะห์การเติบโต →</span>
              </button>
            </div>
            <p className="text-xs sm:text-sm text-[#697386] mt-1">
              พร้อมดูแลโพสต์ทุกแพลตฟอร์มและจัดการโฆษณาอัตโนมัติ
            </p>
          </div>

          {/* 2-Column Action Bar */}
          <div className="grid grid-cols-2 gap-2.5 mt-2 sm:mt-0 sm:flex sm:items-center shrink-0">
            <Button
              type="button"
              onClick={() => onNavigate('composer')}
              className="font-semibold"
            >
              <PenSquare strokeWidth={1.75} className="h-4 w-4 shrink-0" />
              <span>สร้างโพสต์ใหม่</span>
            </Button>

            <Button
              type="button"
              variant="secondary"
              onClick={() => onNavigate('boost')}
              className="font-semibold"
            >
              <Rocket strokeWidth={1.75} className="h-4 w-4 shrink-0 text-[#635BFF]" />
              <span>ยิงแอดด่วน</span>
            </Button>
          </div>
        </div>
      </section>

      {/* =====================================================================
          ZONE 2: SINGLE UNIFIED TRIAL / FOUNDER PASS BANNER
      ===================================================================== */}
      {showUnifiedPromoBanner && (
        <Card
          highlighted
          aria-label="สิทธิ์ทดลองใช้งานและ Founder Pass"
          data-testid="unified-promo-card"
          className="p-4 space-y-3"
        >
          {/* Top Row */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="h-8 w-8 rounded-lg bg-[#635BFF]/[0.08] text-[#635BFF] flex items-center justify-center shrink-0">
                <Sparkles strokeWidth={1.75} className="h-4 w-4" />
              </span>
              <p className="text-xs sm:text-sm font-semibold text-[#0A2540] whitespace-nowrap tabular-nums">
                ทดลองใช้ฟรีเหลือ {remainingTrialDays} วัน
              </p>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <Badge variant="primary" className="text-[11px] font-semibold tabular-nums">
                Founder Pass {remainingSeats}/{maxSeats}
              </Badge>
              <button
                type="button"
                onClick={handleDismissPromo}
                aria-label="ซ่อนแบนเนอร์โปรโมชั่น"
                className="h-8 w-8 -mr-1 rounded-lg flex items-center justify-center text-[#697386] hover:text-[#0A2540] hover:bg-[#EFF1F4] transition-colors cursor-pointer"
              >
                <X strokeWidth={1.75} className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Bottom Row: Slim Progress Bar + Compact CTA */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="h-1.5 rounded-full bg-[#EFF1F4] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#635BFF] transition-all duration-500"
                  style={{ width: `${claimedPercentage}%` }}
                />
              </div>
              <p className="text-[11px] text-[#697386] whitespace-nowrap truncate tabular-nums">
                สิทธิ์ตลอดชีพ 50 ร้านแรก · เหลือ {remainingSeats} สิทธิ์
              </p>
            </div>

            <Button
              type="button"
              size="sm"
              onClick={() => onNavigate('billing')}
              className="shrink-0"
            >
              ดูแพ็กเกจ →
            </Button>
          </div>
        </Card>
      )}

      {/* =====================================================================
          ZONE 3: UPGRADED 2x2 KPI BENTO GRID
      ===================================================================== */}
      <section aria-label="ตัวชี้วัดหลักของร้านค้า">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          {/* KPI Card 1: โพสต์ทั้งหมด */}
          <button
            type="button"
            onClick={() => onNavigate('calendar')}
            className="text-left stripe-card-interactive p-4 flex flex-col justify-between gap-3 active:scale-[0.985] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]/25"
          >
            <div className="w-full flex items-center justify-between gap-2">
              <span className="h-9 w-9 rounded-lg bg-[#635BFF]/[0.08] text-[#635BFF] flex items-center justify-center shrink-0">
                <Send strokeWidth={1.75} className="h-4 w-4" />
              </span>
              <ChevronRight strokeWidth={1.75} className="h-4 w-4 text-[#CBD5E1] shrink-0" />
            </div>

            <div className="space-y-0.5 min-w-0">
              <p className="text-xs font-medium text-[#697386] truncate">โพสต์ทั้งหมด</p>
              <p
                data-testid="kpi-value-posts"
                className="text-2xl font-semibold tracking-[-0.025em] text-[#0A2540] tabular-nums"
              >
                {posts.length.toLocaleString('th-TH')}
              </p>
              <p className="text-[11px] text-[#697386] truncate">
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
            className="text-left stripe-card-interactive p-4 flex flex-col justify-between gap-3 active:scale-[0.985] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]/25"
          >
            <div className="w-full flex items-center justify-between gap-2">
              <span className="h-9 w-9 rounded-lg bg-[#FFFBEB] border border-[#FDE68A]/70 text-[#B45309] flex items-center justify-center shrink-0">
                <Wallet strokeWidth={1.75} className="h-4 w-4" />
              </span>
              <Badge variant="success" className="text-[10px] px-2 py-0.5 tabular-nums shrink-0">
                {activeCampaignsCount} แคมเปญ
              </Badge>
            </div>

            <div className="space-y-0.5 min-w-0">
              <p className="text-xs font-medium text-[#697386] truncate">ยอดใช้จ่ายแอดสะสม</p>
              <p
                data-testid="kpi-value-spend"
                className="text-2xl font-semibold tracking-[-0.025em] text-[#0A2540] tabular-nums"
              >
                ฿{totalSpend.toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
              </p>
              <p className="text-[11px] text-[#697386] truncate tabular-nums">
                กำลังรัน {activeCampaignsCount} แคมเปญโฆษณา
              </p>
            </div>
          </button>

          {/* KPI Card 3: ยอดทักแชทจากโฆษณา */}
          <button
            type="button"
            onClick={() => onNavigate('ads')}
            className="text-left stripe-card-interactive p-4 flex flex-col justify-between gap-3 active:scale-[0.985] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]/25"
          >
            <div className="w-full flex items-center justify-between gap-2">
              <span className="h-9 w-9 rounded-lg bg-[#ECFDF5] border border-[#A7F3D0]/70 text-[#047857] flex items-center justify-center shrink-0">
                <MessageCircle strokeWidth={1.75} className="h-4 w-4" />
              </span>
              <Badge variant="success" className="text-[10px] px-2 py-0.5 tabular-nums shrink-0">
                เฉลี่ย {totalMessages > 0 ? `฿${(totalSpend / totalMessages).toFixed(2)}` : '฿0'}/แชท
              </Badge>
            </div>

            <div className="space-y-0.5 min-w-0">
              <p className="text-xs font-medium text-[#697386] truncate">ยอดทักแชทจากโฆษณา</p>
              <p
                data-testid="kpi-value-messages"
                className="text-2xl font-semibold tracking-[-0.025em] text-[#0A2540] tabular-nums"
              >
                {totalMessages.toLocaleString('th-TH')}
              </p>
              <p className="text-[11px] text-[#697386] truncate tabular-nums">
                ต้นทุนต่อแชท {totalMessages > 0 ? `฿${(totalSpend / totalMessages).toFixed(2)}` : '-'}
              </p>
            </div>
          </button>

          {/* KPI Card 4: กฎบอทอัตโนมัติ */}
          <button
            type="button"
            onClick={() => onNavigate('rules')}
            className="text-left stripe-card-interactive p-4 flex flex-col justify-between gap-3 active:scale-[0.985] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]/25"
          >
            <div className="w-full flex items-center justify-between gap-2">
              <span className="h-9 w-9 rounded-lg bg-[#F0F9FF] border border-[#BAE6FD]/70 text-[#0369A1] flex items-center justify-center shrink-0">
                <Bot strokeWidth={1.75} className="h-4 w-4" />
              </span>
              <Badge variant="success" dot className="text-[10px] px-2 py-0.5 shrink-0">
                ทำงาน 24 ชม.
              </Badge>
            </div>

            <div className="space-y-0.5 min-w-0">
              <p className="text-xs font-medium text-[#697386] truncate">กฎบอทอัตโนมัติ</p>
              <p
                data-testid="kpi-value-rules"
                className="text-2xl font-semibold tracking-[-0.025em] text-[#0A2540] tabular-nums"
              >
                {activeRulesCount.toLocaleString('th-TH')}
              </p>
              <p className="text-[11px] text-[#697386] truncate">เฝ้าระวังงบแอดตลอด 24 ชม.</p>
            </div>
          </button>
        </div>
      </section>

      {/* =====================================================================
          ZONE 4: UNIFIED SEGMENTED ACTIVITY HUB
      ===================================================================== */}
      <Card
        aria-label="ศูนย์รวมความเคลื่อนไหวโพสต์ แคมเปญ และกิจกรรมระบบ"
        data-testid="unified-activity-hub"
        className="overflow-hidden"
      >
        {/* Top Segmented Tab Bar */}
        <div className="p-3.5 pb-2.5 border-b border-[#EDF2F7] space-y-2.5">
          <div
            role="tablist"
            aria-label="เลือกหมวดหมู่กิจกรรม"
            className="bg-[#EFF1F4] p-1 rounded-lg grid grid-cols-3 gap-1 border border-[#E3E8EE]/70"
          >
            {/* Tab 1: โพสต์ล่าสุด */}
            <button
              type="button"
              role="tab"
              aria-selected={activeHubTab === 'posts'}
              onClick={() => setActiveHubTab('posts')}
              className={`relative min-h-[38px] sm:min-h-[36px] px-1.5 sm:px-2.5 rounded-md text-[11.5px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                activeHubTab === 'posts'
                  ? 'text-[#0A2540]'
                  : 'text-[#425466] hover:text-[#0A2540]'
              }`}
            >
              {activeHubTab === 'posts' && (
                <motion.span
                  layoutId="dashboardHubTab"
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="absolute inset-0 rounded-md bg-white shadow-[0_1px_2px_rgba(10,37,64,0.06)] border border-[#E3E8EE]/60"
                />
              )}
              <span className="relative z-10 whitespace-nowrap">โพสต์ล่าสุด</span>
              <span
                className={`relative z-10 px-1.5 py-0.5 rounded-md text-[10px] font-semibold tabular-nums ${
                  activeHubTab === 'posts'
                    ? 'bg-[#635BFF]/[0.08] text-[#635BFF]'
                    : 'bg-[#E3E8EE]/70 text-[#425466]'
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
              className={`relative min-h-[38px] sm:min-h-[36px] px-1.5 sm:px-2.5 rounded-md text-[11.5px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                activeHubTab === 'campaigns'
                  ? 'text-[#0A2540]'
                  : 'text-[#425466] hover:text-[#0A2540]'
              }`}
            >
              {activeHubTab === 'campaigns' && (
                <motion.span
                  layoutId="dashboardHubTab"
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="absolute inset-0 rounded-md bg-white shadow-[0_1px_2px_rgba(10,37,64,0.06)] border border-[#E3E8EE]/60"
                />
              )}
              <span className="relative z-10 whitespace-nowrap">แคมเปญแอด</span>
              <span
                className={`relative z-10 px-1.5 py-0.5 rounded-md text-[10px] font-semibold tabular-nums ${
                  activeHubTab === 'campaigns'
                    ? 'bg-[#FFFBEB] text-[#B45309]'
                    : 'bg-[#E3E8EE]/70 text-[#425466]'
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
              className={`relative min-h-[38px] sm:min-h-[36px] px-1.5 sm:px-2.5 rounded-md text-[11.5px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                activeHubTab === 'activity'
                  ? 'text-[#0A2540]'
                  : 'text-[#425466] hover:text-[#0A2540]'
              }`}
            >
              {activeHubTab === 'activity' && (
                <motion.span
                  layoutId="dashboardHubTab"
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="absolute inset-0 rounded-md bg-white shadow-[0_1px_2px_rgba(10,37,64,0.06)] border border-[#E3E8EE]/60"
                />
              )}
              <span className="relative z-10 whitespace-nowrap">กิจกรรมระบบ</span>
              <span
                className={`relative z-10 px-1.5 py-0.5 rounded-md text-[10px] font-semibold tabular-nums ${
                  activeHubTab === 'activity'
                    ? 'bg-[#F0F9FF] text-[#0369A1]'
                    : 'bg-[#E3E8EE]/70 text-[#425466]'
                }`}
              >
                {auditLogs.length}
              </span>
            </button>
          </div>

          {/* Slim Utility Bar */}
          <div className="px-1 flex items-center justify-between gap-2 text-xs">
            <span className="text-[#697386] font-medium tabular-nums truncate">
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
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#635BFF] hover:text-[#5248E5] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>ดูทั้งหมด →</span>
              </button>
            )}
            {activeHubTab === 'campaigns' && (
              <button
                type="button"
                onClick={() => onNavigate('ads')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#635BFF] hover:text-[#5248E5] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>จัดการแอด →</span>
              </button>
            )}
            {activeHubTab === 'activity' && (
              <button
                type="button"
                onClick={() => onNavigate('rules')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#635BFF] hover:text-[#5248E5] whitespace-nowrap shrink-0 cursor-pointer"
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
          <div className="divide-y divide-[#EDF2F7]">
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
                  className="p-3.5 sm:px-4 flex items-start gap-3 hover:bg-[#F5F5F7]/50 transition-colors"
                >
                  {/* Left: Square Thumbnail (52x52) */}
                  {thumb ? (
                    <img
                      src={thumb}
                      alt="ภาพประกอบโพสต์"
                      referrerPolicy="no-referrer"
                      className="h-[52px] w-[52px] rounded-lg object-cover border border-[#E3E8EE] shrink-0"
                    />
                  ) : (
                    <div className="h-[52px] w-[52px] rounded-lg bg-[#635BFF]/[0.08] text-[#635BFF] border border-[#635BFF]/15 flex items-center justify-center shrink-0">
                      <FileText strokeWidth={1.75} className="h-5 w-5" />
                    </div>
                  )}

                  {/* Center: Caption + Single Clean Metadata Row */}
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <p className="text-[13.5px] font-medium text-[#0A2540] leading-snug line-clamp-2">
                      {post.baseCaption || post.targets[0]?.customCaption || '(ไม่มีข้อความแคปชัน)'}
                    </p>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {/* Status Pill */}
                      <Badge variant={badge.variant} className="px-2 py-0.5 text-[10px]">
                        {post.status === 'completed' ? (
                          <CheckCircle2 strokeWidth={1.75} className="h-3 w-3 shrink-0" />
                        ) : post.status === 'partial_failed' || post.status === 'failed' ? (
                          <AlertTriangle strokeWidth={1.75} className="h-3 w-3 shrink-0" />
                        ) : (
                          <CalendarClock strokeWidth={1.75} className="h-3 w-3 shrink-0" />
                        )}
                        <span>{badge.label}</span>
                      </Badge>

                      {/* Color-Coded Platform Chips */}
                      {uniquePlatforms.map((platform) => {
                        const chip = PLATFORM_CHIP_MAP[platform] ?? {
                          label: platform,
                          chipClass: 'bg-[#EFF1F4] text-[#425466] border border-[#E3E8EE]',
                        };
                        return (
                          <span
                            key={platform}
                            className={`px-1.5 py-0.5 rounded-md text-[10px] font-medium whitespace-nowrap ${chip.chipClass}`}
                          >
                            {chip.label}
                          </span>
                        );
                      })}

                      {/* Formatted Timestamp */}
                      {formattedTime && (
                        <span className="text-[11px] text-[#697386] tabular-nums whitespace-nowrap">
                          {formattedTime}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Right: Boost Action Button */}
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      onNavigate(
                        'boost',
                        fbPublishedTarget ? { postTargetId: fbPublishedTarget.id } : undefined
                      )
                    }
                    className="shrink-0 self-center text-[#635BFF] border-[#635BFF]/25 bg-[#635BFF]/[0.05] hover:bg-[#635BFF]/[0.12] hover:border-[#635BFF]/40"
                  >
                    ยิงแอด
                  </Button>
                </div>
              );
            })}

            {posts.length === 0 && (
              <div className="p-8 text-center space-y-3">
                <p className="text-sm text-[#425466]">ยังไม่มีโพสต์ในระบบ</p>
                <Button type="button" size="sm" onClick={() => onNavigate('composer')}>
                  <PenSquare strokeWidth={1.75} className="h-3.5 w-3.5" />
                  เริ่มสร้างโพสต์แรก
                </Button>
              </div>
            )}
          </div>
        )}

        {/* =================================================================
            TAB 2 CONTENT: แคมเปญแอด (Ad Campaigns)
        ================================================================= */}
        {activeHubTab === 'campaigns' && (
          <div className="divide-y divide-[#EDF2F7]">
            {campaigns.slice(0, 5).map((camp) => {
              const isActive = camp.status === 'active';
              return (
                <div
                  key={camp.id}
                  className="p-3.5 sm:px-4 flex items-center justify-between gap-3 hover:bg-[#F5F5F7]/50 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {/* Left Status Indicator Bar */}
                    <span
                      aria-hidden="true"
                      className={`w-1 h-9 rounded-full shrink-0 ${
                        isActive ? 'bg-[#10B981]' : 'bg-[#CBD5E1]'
                      }`}
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="truncate font-medium text-sm text-[#0A2540]">{camp.name}</p>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-[#697386] tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <Wallet strokeWidth={1.75} className="h-3.5 w-3.5 text-[#B45309] shrink-0" />
                          <span>ใช้ไป ฿{camp.spend.toLocaleString('th-TH')}</span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MessageCircle
                            strokeWidth={1.75}
                            className="h-3.5 w-3.5 text-[#047857] shrink-0"
                          />
                          <span>ทักแชท {camp.messagingConversationsStarted.toLocaleString('th-TH')}</span>
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Right-Aligned Status Pill */}
                  <Badge variant={isActive ? 'success' : 'default'} dot={isActive} className="shrink-0 text-[11px]">
                    {isActive ? 'กำลังทำงาน' : 'หยุดชั่วคราว'}
                  </Badge>
                </div>
              );
            })}

            {campaigns.length === 0 && (
              <div className="p-8 text-center space-y-3">
                <p className="text-sm text-[#425466]">ยังไม่มีแคมเปญโฆษณา</p>
                <Button type="button" size="sm" onClick={() => onNavigate('boost')}>
                  <Rocket strokeWidth={1.75} className="h-3.5 w-3.5" />
                  เริ่มยิงแอดด่วน
                </Button>
              </div>
            )}
          </div>
        )}

        {/* =================================================================
            TAB 3 CONTENT: กิจกรรมระบบ (System & Bot Activity)
        ================================================================= */}
        {activeHubTab === 'activity' && (
          <div className="divide-y divide-[#EDF2F7]">
            {auditLogs.slice(0, 6).map((log) => {
              const source = classifyLogSource(log);
              const formattedTime = formatBangkokTime(log.createdAt);

              return (
                <div
                  key={log.id}
                  className="p-3.5 sm:px-4 flex items-start gap-3 hover:bg-[#F5F5F7]/50 transition-colors"
                >
                  {/* Distinct Colored Icon Box on Left */}
                  <span
                    className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${source.circleClass}`}
                  >
                    {source.kind === 'publish' ? (
                      <Send strokeWidth={1.75} className="h-4 w-4" />
                    ) : source.kind === 'bot' ? (
                      <Bot strokeWidth={1.75} className="h-4 w-4" />
                    ) : (
                      <User strokeWidth={1.75} className="h-4 w-4" />
                    )}
                  </span>

                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-[13px] text-[#0A2540] leading-relaxed break-words">
                      {log.summary}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={source.badgeVariant} className="px-2 py-0 text-[10px]">
                        {source.label}
                      </Badge>
                      {formattedTime && (
                        <span className="text-[11px] text-[#697386] tabular-nums">
                          {formattedTime}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {auditLogs.length === 0 && (
              <div className="p-8 text-center text-sm text-[#697386]">
                ยังไม่มีประวัติการทำงานของระบบและบอทในขณะนี้
              </div>
            )}
          </div>
        )}
      </Card>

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
