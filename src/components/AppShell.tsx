import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, CalendarDays, CheckCircle2, ChevronRight, Info, LayoutDashboard, LogOut, PenSquare, Settings, X } from 'lucide-react';
import { PostDiaoLogo } from './brand/PostDiaoLogo';
import { APIErrorToast } from './APIErrorToast';
import { Button } from './ui/button';
import { useWorkspace } from '../context/WorkspaceContext';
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
  { id: 'account_settings', label: 'ตั้งค่าบัญชีและร้านค้า', icon: Settings },
];

const MOBILE_NAV_ITEMS: Array<{
  id: AppView;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'overview', label: 'ภาพรวม', icon: LayoutDashboard },
  { id: 'composer', label: 'สร้างโพสต์', icon: PenSquare },
  { id: 'calendar', label: 'ปฏิทิน', icon: CalendarDays },
];


export function AppShell({ activeView, onNavigate, children }: AppShellProps) {
  const { workspace, user, isDemoMode, logout, toastMessage, clearToast } = useWorkspace();
  const [profileOpen, setProfileOpen] = useState(false);
  const headerActionsRef = useRef<HTMLDivElement | null>(null);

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
      if (headerActionsRef.current && !headerActionsRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setProfileOpen(false);
    }
    if (profileOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
      document.addEventListener('keydown', handleKeyDown);
      return () => {
        document.removeEventListener('mousedown', handleOutsideClick);
        document.removeEventListener('keydown', handleKeyDown);
      };
    }
  }, [profileOpen]);

  return (
    <div className="min-h-dvh bg-[#F5F5F7] text-[#0A2540] flex flex-col lg:flex-row overflow-x-hidden">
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
            className="fixed inset-0 z-40 bg-[#0A2540]/30 backdrop-blur-[4px]"
          />
        )}
      </AnimatePresence>

      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-[#E3E8EE] z-30">
        <div className="h-16 px-5 flex items-center border-b border-[#EDF2F7]">
          <button
            type="button"
            onClick={() => onNavigate('overview')}
            className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]/25 rounded-lg cursor-pointer"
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
                className={`w-full min-h-[40px] flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-all duration-150 whitespace-nowrap active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]/25 cursor-pointer ${
                  isActive
                    ? 'bg-[#635BFF]/[0.08] text-[#635BFF] font-semibold'
                    : 'text-[#425466] font-medium hover:bg-[#EFF1F4] hover:text-[#0A2540]'
                }`}
              >
                <Icon
                  strokeWidth={1.75}
                  className={`h-[18px] w-[18px] shrink-0 transition-colors ${
                    isActive ? 'text-[#635BFF]' : 'text-[#697386]'
                  }`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}

        </nav>

        <div className="p-4 border-t border-[#EDF2F7] space-y-3 bg-[#F5F5F7]/40">
          <div className="flex items-center gap-3 px-1">
            {user?.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName ?? 'โปรไฟล์ผู้ใช้'}
                referrerPolicy="no-referrer"
                className="h-9 w-9 rounded-full object-cover ring-1 ring-[#E3E8EE] shrink-0"
              />
            ) : (
              <span className="h-9 w-9 rounded-full bg-[#0A2540] text-white text-xs font-semibold flex items-center justify-center ring-1 ring-[#E3E8EE] shrink-0">
                {avatarInitials}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[#0A2540] truncate">
                {workspace?.name ?? 'PostDiao Store'}
              </p>
              <p className="text-xs text-[#697386] truncate">
                {isDemoMode ? 'โหมดทดลองใช้งาน' : user?.email ?? user?.phoneNumber ?? 'เจ้าของร้าน'}
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void logout()}
            className="w-full text-[#425466] hover:text-[#0A2540]"
          >
            <LogOut strokeWidth={1.75} className="h-3.5 w-3.5" />
            ออกจากระบบ
          </Button>
        </div>
      </aside>

      {/* Official Mobile Frosted Glass Sticky Navbar */}
      {/* Note: backdrop-blur is placed on an absolute background layer so <header> never traps fixed dropdown children */}
      <header className="lg:hidden h-16 sticky top-0 z-50 px-4 flex items-center justify-between">
        <div
          aria-hidden="true"
          className="absolute inset-0 stripe-glass-header -z-10 pointer-events-none"
        />

        <button
          type="button"
          onClick={() => onNavigate('overview')}
          className="min-h-[44px] inline-flex items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]/25 rounded-lg cursor-pointer"
        >
          <PostDiaoLogo variant="horizontal" size="md" />
        </button>

        {/* Account profile menu */}
        <div ref={headerActionsRef} className="relative flex items-center gap-1.5">
          {/* Circular Profile Avatar Trigger (44px hit area wrapping crisp 36px avatar) */}
          <button
            type="button"
            onClick={() => {
              setProfileOpen((prev) => !prev);
            }}
            aria-label="เมนูบัญชีและพื้นที่ทำงาน"
            aria-expanded={profileOpen}
            className="relative z-50 h-11 w-11 rounded-lg flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]/25 cursor-pointer"
          >
            <span
              className={`h-9 w-9 rounded-full overflow-hidden flex items-center justify-center bg-[#0A2540] text-white text-xs font-semibold transition-all duration-150 ${
                profileOpen
                  ? 'ring-2 ring-[#635BFF] shadow-[0_2px_8px_rgba(99,91,255,0.28)] scale-[0.97]'
                  : 'ring-1 ring-[#E3E8EE] hover:ring-[#CBD5E1]'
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


        </div>
      </header>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {toastMessage && (
          <div className="fixed bottom-20 lg:bottom-6 right-4 lg:right-6 z-50 max-w-sm w-[calc(100%-2rem)]">
            <div
              role="status"
              className={`flex items-start gap-3 stripe-popover px-4 py-3 ${
                toastMessage.type === 'error'
                  ? 'border-[#FECDD3]'
                  : toastMessage.type === 'success'
                    ? 'border-[#A7F3D0]'
                    : 'border-[#635BFF]/25'
              }`}
            >
              {toastMessage.type === 'error' ? (
                <AlertCircle strokeWidth={1.75} className="h-4 w-4 text-[#DF1B41] shrink-0 mt-0.5" />
              ) : toastMessage.type === 'success' ? (
                <CheckCircle2 strokeWidth={1.75} className="h-4 w-4 text-[#047857] shrink-0 mt-0.5" />
              ) : (
                <Info strokeWidth={1.75} className="h-4 w-4 text-[#635BFF] shrink-0 mt-0.5" />
              )}
              <p className="text-sm leading-snug flex-1 text-[#0A2540]">{toastMessage.text}</p>
              <button
                type="button"
                onClick={clearToast}
                aria-label="ปิดการแจ้งเตือน"
                className="h-8 w-8 -mr-1.5 -my-1 rounded-lg flex items-center justify-center text-[#697386] hover:text-[#0A2540] hover:bg-[#EFF1F4] transition-colors cursor-pointer"
              >
                <X strokeWidth={1.75} className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        <APIErrorToast onNavigate={onNavigate} />

        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6 pb-24 lg:pb-10 space-y-5">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="เมนูมือถือ"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 min-h-[64px] bg-[#F5F5F7]/92 backdrop-blur-md border-t border-[#E3E8EE] pb-safe grid grid-cols-3"
      >
        {MOBILE_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-1 min-h-[56px] pt-1.5 pb-1 transition-colors active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#635BFF]/25 cursor-pointer ${
                isActive ? 'text-[#635BFF] font-semibold' : 'text-[#697386] hover:text-[#0A2540]'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 inset-x-4 h-[2.5px] rounded-b-full bg-[#635BFF]"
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
