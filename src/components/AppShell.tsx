import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Bell,
  Bot,
  CalendarDays,
  CheckCircle2,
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
  Sparkles,
  X,
} from 'lucide-react';
import { PostDiaoLogo } from './brand/PostDiaoLogo';
import { APIErrorToast } from './APIErrorToast';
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
  { id: 'ads', label: 'ยิงแอด', icon: Megaphone },
  { id: 'boost', label: 'ยิงแอดด่วน', icon: Rocket },
  { id: 'rules', label: 'กฎอัตโนมัติ', icon: Bot },
  { id: 'connections', label: 'เชื่อมต่อบัญชี', icon: Link2 },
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
  { id: 'connections', label: 'เชื่อมต่อ', icon: Link2 },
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
    auditLogs,
    subscription,
    founderPassStats,
    isOwnerAdmin,
    logout,
    toastMessage,
    clearToast,
  } = useWorkspace();

  const effectiveSub = useMemo(
    () => (subscription ? computeEffectiveSubscription(subscription) : null),
    [subscription]
  );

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
    if (alertsOpen || profileOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
      return () => document.removeEventListener('mousedown', handleOutsideClick);
    }
  }, [alertsOpen, profileOpen]);

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-[#0F172A] flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200/70 z-30">
        <div className="h-16 px-5 flex items-center border-b border-slate-100">
          <button
            type="button"
            onClick={() => onNavigate('overview')}
            className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded-xl cursor-pointer"
          >
            <PostDiaoLogo variant="horizontal" size="md" />
          </button>
        </div>

        <nav aria-label="เมนูหลัก" className="flex-1 px-3 py-5 space-y-1 overflow-y-auto">
          {DESKTOP_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 cursor-pointer ${
                  isActive
                    ? 'bg-indigo-50/80 text-indigo-700 font-semibold'
                    : 'text-slate-600 font-medium hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon
                  strokeWidth={1.75}
                  className={`h-[18px] w-[18px] shrink-0 ${
                    isActive ? 'text-indigo-600' : 'text-slate-400'
                  }`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}

          {isOwnerAdmin && (
            <button
              type="button"
              onClick={() => onNavigate('admin_console')}
              aria-current={isAdminView ? 'page' : undefined}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 cursor-pointer ${
                isAdminView
                  ? 'bg-indigo-50/80 text-indigo-700 font-semibold'
                  : 'text-slate-600 font-medium hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <ShieldCheck
                strokeWidth={1.75}
                className={`h-[18px] w-[18px] shrink-0 ${
                  isAdminView ? 'text-indigo-600' : 'text-slate-400'
                }`}
              />
              <span>ศูนย์ควบคุมระบบ (Admin)</span>
            </button>
          )}
        </nav>

        <div className="p-4 border-t border-slate-100 space-y-3">
          <div className="flex items-center gap-3 px-1.5">
            {user?.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName ?? 'โปรไฟล์ผู้ใช้'}
                referrerPolicy="no-referrer"
                className="h-9 w-9 rounded-full object-cover ring-1 ring-slate-200/80 shrink-0"
              />
            ) : (
              <span className="h-9 w-9 rounded-full bg-slate-900 text-white text-xs font-semibold flex items-center justify-center ring-1 ring-slate-200/80 shrink-0">
                {avatarInitials}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-900 truncate">
                {workspace?.name ?? 'PostDiao Store'}
              </p>
              <p className="text-xs text-slate-500 truncate">
                {isDemoMode ? 'โหมดทดลองใช้งาน' : user?.email ?? 'เจ้าของร้าน'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void logout()}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-slate-600 border border-slate-200/80 hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer"
          >
            <LogOut strokeWidth={1.75} className="h-3.5 w-3.5" />
            ออกจากระบบ
          </button>
        </div>
      </aside>

      {/* Official Mobile Glassmorphic Navbar (v3.1 Spec Section 1.2) */}
      <header className="lg:hidden h-14 sticky top-0 z-30 bg-white/85 backdrop-blur-xl border-b border-slate-200/60 px-4 flex items-center justify-between">
        <button
          type="button"
          onClick={() => onNavigate('overview')}
          className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded-xl cursor-pointer"
        >
          <PostDiaoLogo variant="horizontal" size="md" />
        </button>

        {/* Clean Minimal Utility Pair: Notification Bell + Circular Profile Avatar */}
        <div ref={headerActionsRef} className="relative flex items-center gap-2.5">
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
            className="relative h-9 w-9 rounded-full flex items-center justify-center text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 cursor-pointer"
          >
            <Bell strokeWidth={1.75} className="h-[19px] w-[19px]" />
            {hasUnreadAlerts && (
              <span
                aria-hidden="true"
                className={`absolute top-2 right-2 h-2 w-2 rounded-full ring-2 ring-white ${
                  expiringAccounts.length > 0 ? 'bg-amber-500' : 'bg-[#7C3AED]'
                }`}
              />
            )}
          </button>

          {/* 2. Circular Profile Avatar */}
          <button
            type="button"
            onClick={() => {
              setProfileOpen((prev) => !prev);
              setAlertsOpen(false);
            }}
            aria-label="เมนูบัญชีและพื้นที่ทำงาน"
            aria-expanded={profileOpen}
            className="h-8 w-8 rounded-full ring-1 ring-slate-200/80 overflow-hidden flex items-center justify-center bg-slate-900 text-white text-xs font-semibold hover:ring-slate-300 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 cursor-pointer"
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
          </button>

          {/* Notification Popover */}
          {alertsOpen && (
            <div
              role="region"
              aria-label="รายการแจ้งเตือนล่าสุด"
              className="absolute right-0 top-12 w-80 max-w-[calc(100vw-2rem)] bg-white rounded-2xl border border-slate-200/80 shadow-[0_12px_32px_-8px_rgba(15,23,42,0.16)] overflow-hidden z-40"
            >
              <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-900">การแจ้งเตือนล่าสุด</p>
                <button
                  type="button"
                  onClick={() => {
                    setAlertsOpen(false);
                    onNavigate('rules');
                  }}
                  className="text-[11px] font-medium text-indigo-600 hover:text-indigo-700 cursor-pointer"
                >
                  ดูทั้งหมด
                </button>
              </div>

              <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                {expiringAccounts.map((acc) => (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => {
                      setAlertsOpen(false);
                      onNavigate('connections');
                    }}
                    className="w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors flex items-start gap-2.5 cursor-pointer"
                  >
                    <AlertTriangle
                      strokeWidth={1.75}
                      className="h-4 w-4 text-amber-600 shrink-0 mt-0.5"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-medium text-slate-900">
                        การเชื่อมต่อบัญชีโฆษณาใกล้หมดอายุ
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">{acc.accountName}</p>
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
                    className="w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors flex items-start gap-2.5 cursor-pointer"
                  >
                    <Bot
                      strokeWidth={1.75}
                      className="h-4 w-4 text-[#7C3AED] shrink-0 mt-0.5"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs text-slate-800 leading-snug line-clamp-2">
                        {log.summary}
                      </p>
                      <p className="text-[11px] text-slate-400 tabular-nums">
                        {formatShortBangkok(log.createdAt)}
                      </p>
                    </div>
                  </button>
                ))}

                {expiringAccounts.length === 0 && recentBotLogs.length === 0 && (
                  <div className="px-4 py-6 text-center text-xs text-slate-500">
                    ยังไม่มีการแจ้งเตือนใหม่ในขณะนี้
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Profile Avatar Dropdown */}
          {profileOpen && (
            <div
              role="menu"
              aria-label="เมนูผู้ใช้งาน"
              className="absolute right-0 top-12 w-64 bg-white rounded-2xl border border-slate-200/80 shadow-[0_12px_32px_-8px_rgba(15,23,42,0.16)] overflow-hidden z-40"
            >
              <div className="px-4 py-3.5 border-b border-slate-100 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-900 truncate">
                    {workspace?.name ?? 'PostDiao Store'}
                  </p>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-medium whitespace-nowrap shrink-0 ${
                      isDemoMode
                        ? 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-600/15'
                        : 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15'
                    }`}
                  >
                    {isDemoMode ? 'Demo' : 'Live'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 truncate">
                  {isDemoMode ? 'พื้นที่ทำงานสาธิต' : user?.email ?? 'เจ้าของร้าน'}
                </p>
              </div>

              <div className="p-1.5 space-y-0.5">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setProfileOpen(false);
                    onNavigate('billing');
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <CreditCard strokeWidth={1.75} className="h-4 w-4 text-slate-400" />
                  แพ็กเกจและการชำระเงิน
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setProfileOpen(false);
                    onNavigate('connections');
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <Settings strokeWidth={1.75} className="h-4 w-4 text-slate-400" />
                  ตั้งค่าและเชื่อมต่อบัญชี
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setProfileOpen(false);
                    onNavigate('rules');
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <Bot strokeWidth={1.75} className="h-4 w-4 text-slate-400" />
                  กฎบอทอัตโนมัติ
                </button>
                {isOwnerAdmin && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setProfileOpen(false);
                      onNavigate('admin_console');
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-indigo-700 hover:bg-indigo-50 transition-colors cursor-pointer"
                  >
                    <ShieldCheck strokeWidth={1.75} className="h-4 w-4 text-indigo-600" />
                    ศูนย์ควบคุมระบบ (Owner Admin)
                  </button>
                )}
                <div className="my-1 border-t border-slate-100" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setProfileOpen(false);
                    void logout();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                >
                  <LogOut strokeWidth={1.75} className="h-4 w-4" />
                  ออกจากระบบ
                </button>
              </div>
            </div>
          )}
        </div>
      </header>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {toastMessage && (
          <div className="fixed bottom-20 lg:bottom-6 right-4 lg:right-6 z-50 max-w-sm w-[calc(100%-2rem)]">
            <div
              role="status"
              className={`flex items-start gap-3 rounded-2xl border px-4 py-3 shadow-[0_8px_24px_-8px_rgba(15,23,42,0.16)] bg-white ${
                toastMessage.type === 'error'
                  ? 'border-rose-200 text-rose-800'
                  : toastMessage.type === 'success'
                    ? 'border-emerald-200 text-emerald-900'
                    : 'border-indigo-200 text-indigo-900'
              }`}
            >
              {toastMessage.type === 'error' ? (
                <AlertCircle strokeWidth={1.75} className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
              ) : toastMessage.type === 'success' ? (
                <CheckCircle2 strokeWidth={1.75} className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <Info strokeWidth={1.75} className="h-4 w-4 text-indigo-600 shrink-0 mt-0.5" />
              )}
              <p className="text-sm leading-snug flex-1">{toastMessage.text}</p>
              <button
                type="button"
                onClick={clearToast}
                aria-label="ปิดการแจ้งเตือน"
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X strokeWidth={1.75} className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        <APIErrorToast onNavigate={onNavigate} />

        {/* Global Announcement Banner from system_settings */}
        {publicSettings?.global_announcement?.enabled &&
          publicSettings.global_announcement.text &&
          !isAdminView && (
            <div className="bg-gradient-to-r from-indigo-600 via-indigo-700 to-violet-700 text-white px-4 py-2 text-xs font-medium flex items-center justify-center gap-2 text-center">
              <span>{publicSettings.global_announcement.text}</span>
              <button
                type="button"
                onClick={() => onNavigate('billing')}
                className="underline font-bold hover:text-indigo-100 whitespace-nowrap cursor-pointer"
              >
                รับสิทธิ์เลย →
              </button>
            </div>
          )}

        {/* Maintenance Mode Indicator for Owner Admin */}
        {publicSettings?.maintenance_mode?.enabled && isOwnerAdmin && (
          <div className="bg-amber-500 text-white px-4 py-1.5 text-xs font-semibold flex items-center justify-center gap-2">
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>โหมดปิดปรับปรุงระบบกำลังเปิดใช้งานอยู่ (คุณเข้าใช้งานได้ในฐานะ Owner Admin)</span>
          </div>
        )}

        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6 pb-24 lg:pb-10 space-y-5">
          {/* Maintenance Mode Screen for Non-Admin Users */}
          {publicSettings?.maintenance_mode?.enabled && !isOwnerAdmin && !isAdminView ? (
            <div className="py-16 bg-white rounded-3xl border border-slate-200/80 p-8 text-center space-y-4 max-w-lg mx-auto my-8 shadow-sm">
              <div className="h-14 w-14 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
                <AlertTriangle className="h-7 w-7" />
              </div>
              <h1 className="text-lg font-bold text-slate-900">ระบบกำลังปิดปรับปรุงชั่วคราว</h1>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                {publicSettings.maintenance_mode.message ||
                  'ระบบกำลังอัปเกรดเพื่อเพิ่มประสิทธิภาพ กรุณากลับมาใหม่ในอีกสักครู่'}
              </p>
            </div>
          ) : (
            <>
              {/* Expired Subscription Polite Read-Only Banner */}
              {effectiveSub?.effectiveStatus === 'expired' && activeView !== 'billing' && !isAdminView && (
                <div
                  role="alert"
                  className="rounded-2xl bg-white border border-rose-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <AlertCircle strokeWidth={1.75} className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs sm:text-sm font-semibold text-slate-900">
                        แพ็กเกจของคุณหมดอายุแล้ว (โหมดดูข้อมูลย้อนหลัง)
                      </p>
                      <p className="text-xs text-slate-500">
                        คุณยังดูโพสต์และสถิติเดิมได้ตามปกติ กรุณาต่ออายุเพื่อเผยแพร่โพสต์ ใช้ Gemini AI และรันบอทอัตโนมัติต่อ
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('billing')}
                    className="self-start sm:self-auto h-9 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                  >
                    ต่ออายุแพ็กเกจ
                    <ArrowRight strokeWidth={1.75} className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* Trial Countdown Banner */}
              {effectiveSub?.effectiveStatus === 'trialing' &&
                activeView !== 'billing' &&
                !isAdminView && (
                  <div className="rounded-2xl bg-white border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.03)] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Sparkles strokeWidth={1.75} className="h-4 w-4 text-[#7C3AED] shrink-0" />
                      <p className="text-xs sm:text-sm text-slate-700 leading-snug">
                        <span className="font-semibold text-slate-900 font-sans tabular-nums">
                          ทดลองใช้ฟรีเหลือ {effectiveSub.remainingDays ?? 7} วัน
                        </span>
                        <span className="text-slate-500">
                          {' '}
                          · Founder Pass ตลอดชีพ เหลือ{' '}
                          <span className="font-semibold text-slate-900 font-sans tabular-nums">
                            {founderPassStats.remainingSeats}/{founderPassStats.maxSeats}
                          </span>{' '}
                          สิทธิ์
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('billing')}
                      className="self-start sm:self-auto h-8 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                    >
                      ดูแพ็กเกจ
                      <ArrowRight strokeWidth={1.75} className="h-3.5 w-3.5" />
                    </button>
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
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-16 bg-white/90 backdrop-blur-xl border-t border-slate-200/70 pb-safe grid grid-cols-5"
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
              className={`relative flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors cursor-pointer ${
                isActive ? 'text-indigo-600 font-semibold' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 inset-x-5 h-[2px] rounded-full bg-gradient-to-r from-[#1D4ED8] via-[#4F46E5] to-[#7C3AED]"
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
