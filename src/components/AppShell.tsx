import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Bell,
  Bot,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  Info,
  LayoutDashboard,
  Link2,
  LogOut,
  Megaphone,
  PenSquare,
  Rocket,
  Settings,
  ShieldCheck,
  TrendingUp,
  X,
} from 'lucide-react';
import { PostDiaoLogo } from './brand/PostDiaoLogo';
import { APIErrorToast } from './APIErrorToast';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card } from './ui/card';
import { useWorkspace } from '../context/WorkspaceContext';
import { computeEffectiveSubscription } from '../lib/billing/guard';
import type { AppView } from '../lib/types';

interface AppShellProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  children: ReactNode;
}

const DESKTOP_NAV_ITEMS: Array<{
  id: AppView;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'overview', label: 'ภาพรวม', icon: LayoutDashboard },
  { id: 'composer', label: 'สร้างโพสต์', icon: PenSquare },
  { id: 'calendar', label: 'ปฏิทินโพสต์', icon: CalendarDays },
  { id: 'insights', label: 'วิเคราะห์การเติบโต', icon: TrendingUp },
  { id: 'ads', label: 'ยิงแอด', icon: Megaphone },
  { id: 'boost', label: 'ยิงแอดด่วน', icon: Rocket },
  { id: 'rules', label: 'กฎอัตโนมัติ', icon: Bot },
  { id: 'connections', label: 'เชื่อมต่อช่องทาง', icon: Link2 },
  { id: 'account_settings', label: 'ตั้งค่าบัญชีและร้านค้า', icon: Settings },
  { id: 'billing', label: 'แพ็กเกจและชำระเงิน', icon: CreditCard },
];

const MOBILE_NAV_ITEMS: Array<{
  id: AppView;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'overview', label: 'ภาพรวม', icon: LayoutDashboard },
  { id: 'composer', label: 'สร้างโพสต์', icon: PenSquare },
  { id: 'calendar', label: 'ปฏิทิน', icon: CalendarDays },
  { id: 'ads', label: 'ยิงแอด', icon: Megaphone },
  { id: 'connections', label: 'ช่องทาง', icon: Link2 },
];

function formatShortBangkok(iso: string): string {
  if (!iso) return '';
  return new Intl.DateTimeFormat('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

export function AppShell({ activeView, onNavigate, children }: AppShellProps) {
  const {
    workspace,
    user,
    isDemoMode,
    adAccounts,
    rules,
    auditLogs,
    subscription,
    isOwnerAdmin,
    logout,
    toastMessage,
    clearToast,
  } = useWorkspace();

  const effectiveSub = useMemo(
    () => (subscription ? computeEffectiveSubscription(subscription) : null),
    [subscription]
  );

  const activeRulesCount = useMemo(
    () => rules.filter((r) => r.isActive).length,
    [rules]
  );

  const planBadgeLabel = useMemo(() => {
    const code = subscription?.planCode;
    if (code === 'founder_pass') return 'Founder';
    if (code === 'pro_monthly' || code === 'pro_yearly') return 'Pro';
    if (code === 'starter_monthly' || code === 'starter_yearly') return 'Starter';
    return 'ทดลองใช้';
  }, [subscription?.planCode]);

  const [alertsOpen, setAlertsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [alertsSeen, setAlertsSeen] = useState(false);
  const [publicSettings, setPublicSettings] = useState<{
    maintenance_mode?: { enabled?: boolean; message?: string };
    global_announcement?: { enabled?: boolean; text?: string; type?: string };
  } | null>(null);
  const headerActionsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/system/public-settings')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!cancelled && json?.settings) {
          setPublicSettings(json.settings);
        }
      })
      .catch(() => {
        // non-blocking
      });
    return () => {
      cancelled = true;
    };
  }, [activeView]);

  const isAdsGroup = activeView === 'ads' || activeView === 'boost' || activeView === 'rules';
  const isAdminView = activeView === 'admin_console' || activeView === 'admin_payments';

  const expiringAccounts = useMemo(() => {
    return adAccounts.filter((acc) => {
      if (!acc.isActive || !acc.tokenExpiresAt) return false;
      const daysLeft = Math.ceil(
        (new Date(acc.tokenExpiresAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24)
      );
      return daysLeft < 7;
    });
  }, [adAccounts]);

  const recentBotLogs = useMemo(
    () => auditLogs.filter((l) => l.actorType === 'system').slice(0, 4),
    [auditLogs]
  );

  const hasUnreadAlerts = !alertsSeen && (expiringAccounts.length > 0 || recentBotLogs.length > 0);

  const avatarInitials = useMemo(() => {
    const source = user?.displayName || workspace?.name || user?.email || 'PD';
    const cleaned = source.replace(/^ร้าน\s*/, '').trim();
    const parts = cleaned.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return cleaned.slice(0, 2).toUpperCase() || 'PD';
  }, [user?.displayName, user?.email, workspace?.name]);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (
        headerActionsRef.current &&
        !headerActionsRef.current.contains(e.target as Node)
      ) {
        setAlertsOpen(false);
        setProfileOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setAlertsOpen(false);
        setProfileOpen(false);
      }
    }
    if (alertsOpen || profileOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
      document.addEventListener('keydown', handleKeyDown);
      return () => {
        document.removeEventListener('mousedown', handleOutsideClick);
        document.removeEventListener('keydown', handleKeyDown);
      };
    }
  }, [alertsOpen, profileOpen]);

  // When inside /admin/*, hide storefront top navbar, sidebar, and bottom nav
  // so OwnerAdminConsoleView renders its dedicated Admin App Shell
  if (isAdminView) {
    return (
      <div className="min-h-dvh bg-[#F7F8FA] text-[#0F172A]">
        {toastMessage && (
          <div className="fixed bottom-20 lg:bottom-6 right-4 lg:right-6 z-50 max-w-sm w-[calc(100%-2rem)]">
            <div
              role="status"
              className={`flex items-start gap-3 stripe-popover px-4 py-3 ${
                toastMessage.type === 'error'
                  ? 'border-[#FECDD3] text-[#BE123C]'
                  : toastMessage.type === 'success'
                    ? 'border-[#A7F3D0] text-[#047857]'
                    : 'border-[#7C3AED]/25 text-[#0F172A]'
              }`}
            >
              {toastMessage.type === 'error' ? (
                <AlertCircle strokeWidth={1.75} className="h-4 w-4 text-[#DF1B41] shrink-0 mt-0.5" />
              ) : toastMessage.type === 'success' ? (
                <CheckCircle2 strokeWidth={1.75} className="h-4 w-4 text-[#047857] shrink-0 mt-0.5" />
              ) : (
                <Info strokeWidth={1.75} className="h-4 w-4 text-[#7C3AED] shrink-0 mt-0.5" />
              )}
              <p className="text-sm leading-snug flex-1 text-[#0F172A]">{toastMessage.text}</p>
              <button
                type="button"
                onClick={clearToast}
                aria-label="ปิดการแจ้งเตือน"
                className="h-8 w-8 -mr-1.5 -my-1 rounded-lg flex items-center justify-center text-[#64748B] hover:text-[#0F172A] hover:bg-[#EFF1F4] transition-colors cursor-pointer"
              >
                <X strokeWidth={1.75} className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
        <APIErrorToast onNavigate={onNavigate} />
        {children}
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-[#F7F8FA] text-[#0F172A] flex flex-col lg:flex-row overflow-x-hidden">
      {/* Full-Screen Blurred Backdrop when Profile Dropdown is Open */}
      <AnimatePresence>
        {profileOpen && (
          <motion.div
            key="profile-dropdown-backdrop"
            data-testid="profile-dropdown-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            onClick={() => setProfileOpen(false)}
            aria-hidden="true"
            className="fixed inset-0 z-40 bg-[#0F172A]/30 backdrop-blur-[4px]"
          />
        )}
      </AnimatePresence>

      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-[248px] lg:fixed lg:inset-y-0 bg-white border-r border-[#E7EAF0] z-30">
        <div className="h-16 px-5 flex items-center border-b border-[#EEF1F5]">
          <button
            type="button"
            onClick={() => onNavigate('overview')}
            className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED]/25 rounded-lg cursor-pointer"
          >
            <PostDiaoLogo variant="horizontal" size="md" />
          </button>
        </div>

        <nav aria-label="เมนูหลัก" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {DESKTOP_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full min-h-[40px] flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-all duration-150 whitespace-nowrap active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED]/25 cursor-pointer ${
                  isActive
                    ? 'bg-[#7C3AED]/[0.08] text-[#7C3AED] font-semibold'
                    : 'text-[#334155] font-medium hover:bg-[#EFF1F4] hover:text-[#0F172A]'
                }`}
              >
                <Icon
                  strokeWidth={1.75}
                  className={`h-[18px] w-[18px] shrink-0 transition-colors ${
                    isActive ? 'text-[#7C3AED]' : 'text-[#64748B]'
                  }`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}

          {isOwnerAdmin && (
            <div className="pt-2 mt-2 border-t border-[#EDF2F7]">
              <button
                type="button"
                onClick={() => onNavigate('admin_console')}
                aria-current={isAdminView ? 'page' : undefined}
                className={`w-full min-h-[40px] flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-all duration-150 whitespace-nowrap active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED]/25 cursor-pointer ${
                  isAdminView
                    ? 'bg-[#7C3AED]/[0.08] text-[#7C3AED] font-semibold'
                    : 'text-[#334155] font-medium hover:bg-[#EFF1F4] hover:text-[#0F172A]'
                }`}
              >
                <ShieldCheck
                  strokeWidth={1.75}
                  className={`h-[18px] w-[18px] shrink-0 transition-colors ${
                    isAdminView ? 'text-[#7C3AED]' : 'text-[#64748B]'
                  }`}
                />
                <span>ศูนย์ควบคุมระบบ (Admin)</span>
              </button>
            </div>
          )}
        </nav>

        <div className="p-4 border-t border-[#EDF2F7] space-y-3 bg-[#F7F8FA]/40">
          <div className="flex items-center gap-3 px-1">
            {user?.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName ?? 'โปรไฟล์ผู้ใช้'}
                referrerPolicy="no-referrer"
                className="h-9 w-9 rounded-full object-cover ring-1 ring-[#E7EAF0] shrink-0"
              />
            ) : (
              <span className="h-9 w-9 rounded-full bg-[#0F172A] text-white text-xs font-semibold flex items-center justify-center ring-1 ring-[#E7EAF0] shrink-0">
                {avatarInitials}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[#0F172A] truncate">
                {workspace?.name ?? 'PostDiao Store'}
              </p>
              <p className="text-xs text-[#64748B] truncate">
                {isDemoMode ? 'โหมดทดลองใช้งาน' : user?.email ?? user?.phoneNumber ?? 'เจ้าของร้าน'}
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void logout()}
            className="w-full text-[#334155] hover:text-[#0F172A]"
          >
            <LogOut strokeWidth={1.75} className="h-3.5 w-3.5" />
            ออกจากระบบ
          </Button>
        </div>
      </aside>

      {/* Official Mobile Frosted Glass Sticky Navbar */}
      {/* Note: backdrop-blur is placed on an absolute background layer so <header> never traps fixed dropdown children */}
      <header className="lg:hidden h-14 sticky top-0 z-50 px-4 flex items-center justify-between">
        <div
          aria-hidden="true"
          className="absolute inset-0 stripe-glass-header -z-10 pointer-events-none"
        />

        <button
          type="button"
          onClick={() => onNavigate('overview')}
          className="min-h-[44px] inline-flex items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED]/25 rounded-lg cursor-pointer"
        >
          <PostDiaoLogo variant="horizontal" size="md" />
        </button>

        {/* Clean Minimal Utility Pair: Notification Bell + Circular Profile Avatar (44px touch targets) */}
        <div ref={headerActionsRef} className="relative flex items-center gap-1.5">
          {/* 1. Notification Bell Button */}
          <button
            type="button"
            onClick={() => {
              setAlertsOpen((prev) => !prev);
              setProfileOpen(false);
              setAlertsSeen(true);
            }}
            aria-label="การแจ้งเตือนบอทและบัญชี"
            aria-expanded={alertsOpen}
            className="relative h-11 w-11 rounded-lg flex items-center justify-center text-[#334155] hover:bg-[#EFF1F4] hover:text-[#0F172A] active:scale-[0.985] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED]/25 cursor-pointer"
          >
            <Bell strokeWidth={1.75} className="h-[19px] w-[19px]" />
            {hasUnreadAlerts && (
              <span
                aria-hidden="true"
                className={`absolute top-2.5 right-2.5 h-2 w-2 rounded-full ring-2 ring-[#F7F8FA] ${
                  expiringAccounts.length > 0 ? 'bg-[#F59E0B]' : 'bg-[#7C3AED]'
                }`}
              />
            )}
          </button>

          {/* 2. Circular Profile Avatar Trigger (44px hit area wrapping crisp 36px avatar) */}
          <button
            type="button"
            onClick={() => {
              setProfileOpen((prev) => !prev);
              setAlertsOpen(false);
            }}
            aria-label="เมนูบัญชีและพื้นที่ทำงาน"
            aria-expanded={profileOpen}
            className="relative z-50 h-11 w-11 rounded-lg flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED]/25 cursor-pointer"
          >
            <span
              className={`h-9 w-9 rounded-full overflow-hidden flex items-center justify-center bg-[#0F172A] text-white text-xs font-semibold transition-all duration-150 ${
                profileOpen
                  ? 'ring-2 ring-[#7C3AED] shadow-[0_2px_8px_rgba(124,58,237,0.28)] scale-[0.97]'
                  : 'ring-1 ring-[#E7EAF0] hover:ring-[#CBD5E1]'
              }`}
            >
              {user?.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName ?? 'โปรไฟล์'}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                <span>{avatarInitials}</span>
              )}
            </span>
          </button>

          {/* Notification Popover */}
          {alertsOpen && (
            <div
              role="region"
              aria-label="รายการแจ้งเตือนล่าสุด"
              className="absolute right-0 top-13 w-80 max-w-[calc(100vw-2rem)] stripe-popover overflow-hidden z-50"
            >
              <div className="px-4 py-3 border-b border-[#EDF2F7] bg-[#F7F8FA]/60 flex items-center justify-between">
                <p className="text-xs font-semibold text-[#0F172A]">การแจ้งเตือนล่าสุด</p>
                <button
                  type="button"
                  onClick={() => {
                    setAlertsOpen(false);
                    onNavigate('rules');
                  }}
                  className="min-h-[32px] px-1.5 text-xs font-medium text-[#7C3AED] hover:text-[#6D28D9] transition-colors cursor-pointer"
                >
                  ดูทั้งหมด
                </button>
              </div>

              <div className="divide-y divide-[#EDF2F7] max-h-72 overflow-y-auto">
                {expiringAccounts.map((acc) => (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => {
                      setAlertsOpen(false);
                      onNavigate('connections');
                    }}
                    className="w-full min-h-[52px] text-left px-4 py-3 hover:bg-[#EFF1F4]/60 transition-colors flex items-start gap-2.5 cursor-pointer"
                  >
                    <AlertTriangle
                      strokeWidth={1.75}
                      className="h-4 w-4 text-[#B45309] shrink-0 mt-0.5"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-medium text-[#0F172A]">
                        การเชื่อมต่อบัญชีโฆษณาใกล้หมดอายุ
                      </p>
                      <p className="text-[11px] text-[#64748B] truncate">{acc.accountName}</p>
                    </div>
                  </button>
                ))}

                {recentBotLogs.map((log) => (
                  <button
                    key={log.id}
                    type="button"
                    onClick={() => {
                      setAlertsOpen(false);
                      onNavigate('rules');
                    }}
                    className="w-full min-h-[52px] text-left px-4 py-3 hover:bg-[#EFF1F4]/60 transition-colors flex items-start gap-2.5 cursor-pointer"
                  >
                    <Bot
                      strokeWidth={1.75}
                      className="h-4 w-4 text-[#7C3AED] shrink-0 mt-0.5"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs text-[#0F172A] leading-snug line-clamp-2">
                        {log.summary}
                      </p>
                      <p className="text-[11px] text-[#64748B] tabular-nums">
                        {formatShortBangkok(log.createdAt)}
                      </p>
                    </div>
                  </button>
                ))}

                {expiringAccounts.length === 0 && recentBotLogs.length === 0 && (
                  <div className="px-4 py-7 text-center text-xs text-[#64748B]">
                    ยังไม่มีการแจ้งเตือนใหม่ในขณะนี้
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Upgraded 4-Zone Profile Avatar Dropdown Menu */}
          <AnimatePresence>
            {profileOpen && (
              <motion.div
                key="profile-dropdown-panel"
                role="menu"
                aria-label="เมนูผู้ใช้งาน"
                initial={{ opacity: 0, scale: 0.97, y: -6 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.97, y: -6 }}
                transition={{
                  duration: 0.18,
                  ease: [0.22, 1, 0.36, 1],
                }}
                style={{ transformOrigin: 'top right' }}
                className="fixed left-3 right-3 top-[70px] z-50 mx-auto max-w-[400px] sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[320px] sm:max-w-none stripe-popover overflow-hidden"
              >
                {/* Zone 1: Profile Header (Tinted Top Band) */}
                <div className="bg-[#EFF1F4]/70 px-4 py-3.5 border-b border-[#EDF2F7] flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {user?.photoURL ? (
                      <img
                        src={user.photoURL}
                        alt={user.displayName ?? 'โปรไฟล์'}
                        referrerPolicy="no-referrer"
                        className="h-10 w-10 rounded-full ring-2 ring-white shadow-xs object-cover shrink-0"
                      />
                    ) : (
                      <span className="h-10 w-10 rounded-full ring-2 ring-white shadow-xs bg-[#0F172A] text-white text-xs font-semibold flex items-center justify-center shrink-0">
                        {avatarInitials}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-[#0F172A] text-[15px] leading-tight truncate">
                        {workspace?.name ?? 'PostDiao Store'}
                      </p>
                      <p className="text-xs text-[#64748B] truncate mt-0.5">
                        {user?.email ?? user?.phoneNumber ?? 'contact@baanbotanica.th'}
                      </p>
                    </div>
                  </div>

                  <Badge variant="success" dot className="shrink-0 text-[11px]">
                    Live
                  </Badge>
                </div>

                {/* Zone 2: Main Account & Shop Menu */}
                <div className="p-2 space-y-0.5">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setProfileOpen(false);
                      onNavigate('billing');
                    }}
                    className="w-full min-h-[44px] px-2.5 py-2 rounded-lg flex items-center justify-between gap-3 transition-all duration-150 hover:bg-[#EFF1F4] active:scale-[0.985] cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="h-8 w-8 rounded-lg bg-[#7C3AED]/[0.08] text-[#7C3AED] flex items-center justify-center shrink-0">
                        <CreditCard strokeWidth={1.75} className="h-4 w-4" />
                      </span>
                      <span className="text-sm font-medium text-[#0F172A] truncate">
                        แพ็กเกจและการชำระเงิน
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Badge variant="primary" className="text-[11px] px-2 py-0.5">
                        {planBadgeLabel}
                      </Badge>
                      <ChevronRight strokeWidth={1.75} className="h-4 w-4 text-[#64748B]" />
                    </div>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setProfileOpen(false);
                      onNavigate('account_settings');
                    }}
                    className="w-full min-h-[44px] px-2.5 py-2 rounded-lg flex items-center justify-between gap-3 transition-all duration-150 hover:bg-[#EFF1F4] active:scale-[0.985] cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="h-8 w-8 rounded-lg bg-[#EFF1F4] text-[#334155] flex items-center justify-center shrink-0">
                        <Settings strokeWidth={1.75} className="h-4 w-4" />
                      </span>
                      <span className="text-sm font-medium text-[#0F172A] truncate">
                        ตั้งค่าบัญชีและร้านค้า
                      </span>
                    </div>
                    <ChevronRight strokeWidth={1.75} className="h-4 w-4 text-[#64748B] shrink-0" />
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setProfileOpen(false);
                      onNavigate('insights');
                    }}
                    className="w-full min-h-[44px] px-2.5 py-2 rounded-lg flex items-center justify-between gap-3 transition-all duration-150 hover:bg-[#EFF1F4] active:scale-[0.985] cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="h-8 w-8 rounded-lg bg-[#F0F9FF] text-[#0369A1] flex items-center justify-center shrink-0">
                        <TrendingUp strokeWidth={1.75} className="h-4 w-4" />
                      </span>
                      <span className="text-sm font-medium text-[#0F172A] truncate">
                        วิเคราะห์การเติบโต (Insights)
                      </span>
                    </div>
                    <ChevronRight strokeWidth={1.75} className="h-4 w-4 text-[#64748B] shrink-0" />
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setProfileOpen(false);
                      onNavigate('rules');
                    }}
                    className="w-full min-h-[44px] px-2.5 py-2 rounded-lg flex items-center justify-between gap-3 transition-all duration-150 hover:bg-[#EFF1F4] active:scale-[0.985] cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="h-8 w-8 rounded-lg bg-[#7C3AED]/[0.08] text-[#7C3AED] flex items-center justify-center shrink-0">
                        <Bot strokeWidth={1.75} className="h-4 w-4" />
                      </span>
                      <span className="text-sm font-medium text-[#0F172A] truncate">
                        กฎบอทอัตโนมัติ
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Badge variant="primary" className="text-[11px] px-2 py-0.5 tabular-nums">
                        {activeRulesCount}
                      </Badge>
                      <ChevronRight strokeWidth={1.75} className="h-4 w-4 text-[#64748B]" />
                    </div>
                  </button>
                </div>

                {/* Zone 3: Owner Admin Card (Conditional — owner_admin Only) */}
                {isOwnerAdmin && (
                  <>
                    <div className="border-t border-[#EDF2F7] mx-3 my-1" />
                    <div className="px-2 py-1.5">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setProfileOpen(false);
                          onNavigate('admin_console');
                        }}
                        className="w-full min-h-[52px] rounded-lg p-2.5 bg-[#7C3AED]/[0.06] border border-[#7C3AED]/20 hover:bg-[#7C3AED]/[0.1] hover:border-[#7C3AED]/35 active:scale-[0.985] transition-all flex items-center justify-between gap-3 text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <span className="bg-[#7C3AED] text-white h-8 w-8 rounded-lg shadow-[0_1px_2px_rgba(124,58,237,0.28)] flex items-center justify-center shrink-0">
                            <ShieldCheck strokeWidth={1.75} className="h-4 w-4" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-[#0F172A] leading-tight truncate">
                              ศูนย์ควบคุมระบบ (Owner Admin)
                            </p>
                            <p className="text-[11px] text-[#7C3AED] truncate mt-0.5">
                              จัดการผู้ใช้ แพ็กเกจ และตั้งค่าระบบ
                            </p>
                          </div>
                        </div>
                        <ChevronRight strokeWidth={1.75} className="h-4 w-4 text-[#7C3AED] shrink-0" />
                      </button>
                    </div>
                  </>
                )}

                {/* Zone 4: Isolated Logout Footer (Prevent Accidental Taps) */}
                <div className="border-t border-[#EDF2F7] bg-[#F7F8FA]/50 p-2">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setProfileOpen(false);
                      void logout();
                    }}
                    className="w-full min-h-[44px] px-2.5 py-2 rounded-lg flex items-center gap-3 text-[#BE123C] hover:bg-[#FEF2F2] active:scale-[0.985] transition-all cursor-pointer"
                  >
                    <span className="h-8 w-8 rounded-lg bg-[#FEF2F2] border border-[#FECDD3] text-[#BE123C] flex items-center justify-center shrink-0">
                      <LogOut strokeWidth={1.75} className="h-4 w-4" />
                    </span>
                    <span className="text-sm font-medium">ออกจากระบบ</span>
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </header>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-[248px] flex flex-col min-w-0">
        {toastMessage && (
          <div className="fixed bottom-20 lg:bottom-6 right-4 lg:right-6 z-50 max-w-sm w-[calc(100%-2rem)]">
            <div
              role="status"
              className={`flex items-start gap-3 stripe-popover px-4 py-3 ${
                toastMessage.type === 'error'
                  ? 'border-[#FECDD3]'
                  : toastMessage.type === 'success'
                    ? 'border-[#A7F3D0]'
                    : 'border-[#7C3AED]/25'
              }`}
            >
              {toastMessage.type === 'error' ? (
                <AlertCircle strokeWidth={1.75} className="h-4 w-4 text-[#DF1B41] shrink-0 mt-0.5" />
              ) : toastMessage.type === 'success' ? (
                <CheckCircle2 strokeWidth={1.75} className="h-4 w-4 text-[#047857] shrink-0 mt-0.5" />
              ) : (
                <Info strokeWidth={1.75} className="h-4 w-4 text-[#7C3AED] shrink-0 mt-0.5" />
              )}
              <p className="text-sm leading-snug flex-1 text-[#0F172A]">{toastMessage.text}</p>
              <button
                type="button"
                onClick={clearToast}
                aria-label="ปิดการแจ้งเตือน"
                className="h-8 w-8 -mr-1.5 -my-1 rounded-lg flex items-center justify-center text-[#64748B] hover:text-[#0F172A] hover:bg-[#EFF1F4] transition-colors cursor-pointer"
              >
                <X strokeWidth={1.75} className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        <APIErrorToast onNavigate={onNavigate} />

        {/* Maintenance Mode Indicator for Owner Admin */}
        {publicSettings?.maintenance_mode?.enabled && isOwnerAdmin && (
          <div className="bg-[#FFFBEB] border-b border-[#FDE68A] text-[#B45309] px-4 py-2 text-xs font-semibold flex items-center justify-center gap-2">
            <AlertTriangle strokeWidth={1.75} className="h-3.5 w-3.5 shrink-0" />
            <span>โหมดปิดปรับปรุงระบบกำลังเปิดใช้งานอยู่ (คุณเข้าใช้งานได้ในฐานะ Owner Admin)</span>
          </div>
        )}

        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 xl:px-8 py-5 sm:py-7 pb-24 lg:pb-10 space-y-6">
          {/* Maintenance Mode Screen for Non-Admin Users */}
          {publicSettings?.maintenance_mode?.enabled && !isOwnerAdmin && !isAdminView ? (
            <Card className="py-14 px-6 sm:px-8 text-center space-y-4 max-w-lg mx-auto my-8">
              <div className="h-14 w-14 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-[#B45309] flex items-center justify-center mx-auto">
                <AlertTriangle strokeWidth={1.75} className="h-7 w-7" />
              </div>
              <h1 className="text-lg font-semibold tracking-[-0.01em] text-[#0F172A]">
                ระบบกำลังปิดปรับปรุงชั่วคราว
              </h1>
              <p className="text-xs sm:text-sm text-[#334155] leading-relaxed">
                {publicSettings.maintenance_mode.message ||
                  'ระบบกำลังอัปเกรดเพื่อเพิ่มประสิทธิภาพ กรุณากลับมาใหม่ในอีกสักครู่'}
              </p>
            </Card>
          ) : (
            <>
              {/* Expired Subscription Polite Read-Only Banner */}
              {effectiveSub?.effectiveStatus === 'expired' && activeView !== 'billing' && !isAdminView && (
                <div
                  role="alert"
                  className="stripe-card border-[#FECDD3] px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <AlertCircle strokeWidth={1.75} className="h-4 w-4 text-[#BE123C] shrink-0 mt-0.5" />
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs sm:text-sm font-semibold text-[#0F172A]">
                        แพ็กเกจของคุณหมดอายุแล้ว (โหมดดูข้อมูลย้อนหลัง)
                      </p>
                      <p className="text-xs text-[#64748B]">
                        คุณยังดูโพสต์และสถิติเดิมได้ตามปกติ กรุณาต่ออายุเพื่อเผยแพร่โพสต์ ใช้ Gemini AI และรันบอทอัตโนมัติต่อ
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => onNavigate('billing')}
                    className="self-start sm:self-auto shrink-0"
                  >
                    ต่ออายุแพ็กเกจ
                    <ArrowRight strokeWidth={1.75} className="h-3.5 w-3.5" />
                  </Button>
                </div>
              )}

              {children}
            </>
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="เมนูมือถือ"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 min-h-[64px] bg-white/90 backdrop-blur-xl border-t border-[#E7EAF0] pb-safe grid grid-cols-5"
      >
        {MOBILE_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = item.id === 'ads' ? isAdsGroup : activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-1 min-h-[56px] pt-1.5 pb-1 transition-colors active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#7C3AED]/25 cursor-pointer ${
                isActive ? 'text-[#7C3AED] font-semibold' : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 inset-x-4 h-[2.5px] rounded-b-full bg-[#7C3AED]"
                />
              )}
              <Icon strokeWidth={1.75} className="h-5 w-5" />
              <span className="text-[11px] leading-none whitespace-nowrap">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
