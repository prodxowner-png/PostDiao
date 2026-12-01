import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, Copy, Loader2, LogOut, RefreshCw, Sparkles } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { WorkspaceProvider, useWorkspace } from './context/WorkspaceContext';
import { LoginView } from './components/LoginView';
import { AppShell } from './components/AppShell';
// Route-level splitting keeps the login and initial workspace shell lightweight.
const OverviewView = lazy(() => import('./components/views/OverviewView').then((m) => ({ default: m.OverviewView })));
const ComposerView = lazy(() => import('./components/views/ComposerView').then((m) => ({ default: m.ComposerView })));
const CalendarView = lazy(() => import('./components/views/CalendarView').then((m) => ({ default: m.CalendarView })));
const GrowthInsightsView = lazy(() => import('./components/views/GrowthInsightsView').then((m) => ({ default: m.GrowthInsightsView })));
const AdsDashboardView = lazy(() => import('./components/views/AdsDashboardView').then((m) => ({ default: m.AdsDashboardView })));
const QuickBoostView = lazy(() => import('./components/views/QuickBoostView').then((m) => ({ default: m.QuickBoostView })));
const RulesView = lazy(() => import('./components/views/RulesView').then((m) => ({ default: m.RulesView })));
const ConnectionsView = lazy(() => import('./components/views/ConnectionsView').then((m) => ({ default: m.ConnectionsView })));
const AccountSettingsView = lazy(() => import('./components/views/AccountSettingsView').then((m) => ({ default: m.AccountSettingsView })));
const BillingView = lazy(() => import('./components/views/BillingView').then((m) => ({ default: m.BillingView })));
const OwnerAdminConsoleView = lazy(() => import('./components/views/OwnerAdminConsoleView').then((m) => ({ default: m.OwnerAdminConsoleView })));
import { Button } from './components/ui/button';
import { Card } from './components/ui/card';
import type { AppView } from './lib/types';

function resolveInitialView(): AppView {
  if (typeof window === 'undefined') return 'overview';
  const pathname = window.location.pathname.replace(/\/+$/, '') || '/';
  if (pathname === '/billing') return 'billing';
  if (
    pathname === '/admin' ||
    pathname === '/admin/users' ||
    pathname === '/admin/studio' ||
    pathname === '/admin/settings' ||
    pathname === '/admin/payments'
  ) {
    return 'admin_console';
  }

  const param = new URLSearchParams(window.location.search).get('view') as AppView | null;
  const valid: AppView[] = [
    'overview',
    'composer',
    'calendar',
    'insights',
    'ads',
    'boost',
    'rules',
    'connections',
    'account_settings',
    'billing',
    'admin_payments',
    'admin_console',
  ];
  return param && valid.includes(param) ? param : 'overview';
}

function viewToPathname(view: AppView): string {
  if (view === 'billing') return '/billing';
  if (view === 'admin_console' || view === 'admin_payments') return '/admin';
  return '/';
}

function PostDiaoRouter() {
  const {
    authReady,
    user,
    isDemoMode,
    loadingData,
    firestoreError,
    lastAuthFailure,
    getDiagnosticReport,
    retryBootstrap,
    switchToDemoWorkspace,
    logout,
  } = useWorkspace();
  const [activeView, setActiveView] = useState<AppView>(resolveInitialView);
  const [preselectedPostTargetId, setPreselectedPostTargetId] = useState<string | null>(null);
  const [copiedDiag, setCopiedDiag] = useState(false);

  useEffect(() => {
    function handlePopState() {
      setActiveView(resolveInitialView());
    }
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handleNavigate = useCallback(
    (view: AppView, opts?: { postTargetId?: string }) => {
      if (opts?.postTargetId) {
        setPreselectedPostTargetId(opts.postTargetId);
      } else if (view !== 'boost') {
        setPreselectedPostTargetId(null);
      }
      setActiveView(view);
      const nextPath = viewToPathname(view);
      if (window.location.pathname !== nextPath) {
        const search = nextPath === '/' && view !== 'overview' ? `?view=${view}` : '';
        window.history.pushState({ view }, '', `${nextPath}${search}`);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    []
  );

  if (!authReady || (user && loadingData)) {
    return (
      <div className="min-h-dvh bg-[#F7F8FA] flex flex-col items-center justify-center gap-3 text-[#334155]">
        <Loader2 strokeWidth={1.75} className="h-6 w-6 animate-spin text-[#7C3AED]" />
        <p className="text-sm font-medium">กำลังเตรียมพื้นที่ทำงาน PostDiao...</p>
      </div>
    );
  }

  if (user && firestoreError) {
    const handleCopyDiag = async () => {
      try {
        await navigator.clipboard.writeText(JSON.stringify(getDiagnosticReport(), null, 2));
        setCopiedDiag(true);
        setTimeout(() => setCopiedDiag(false), 2500);
      } catch {
        // Ignore clipboard errors
      }
    };

    return (
      <div className="min-h-dvh bg-[#F7F8FA] stripe-auth-aura flex items-center justify-center px-4 py-10">
        <Card className="w-full max-w-md p-6 sm:p-7 space-y-5">
          <div className="flex flex-col items-center text-center space-y-2.5">
            <div className="h-12 w-12 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-[#B45309] flex items-center justify-center">
              <AlertTriangle strokeWidth={1.75} className="h-6 w-6" />
            </div>
            <h1 className="text-lg font-semibold tracking-[-0.01em] text-[#0F172A]">
              เข้าสู่ระบบสำเร็จ แต่ Cloud Firestore บล็อกการเชื่อมต่อ
            </h1>
            <p className="text-xs text-[#64748B]">
              สถานะบัญชี:{' '}
              <span className="font-medium text-[#0F172A]">
                {user.email || user.phoneNumber || 'เข้าสู่ระบบแล้ว'}
              </span>
            </p>
          </div>

          <div className="rounded-lg bg-[#EFF1F4] border border-[#E7EAF0] p-4 space-y-2 text-xs text-[#334155] leading-relaxed">
            <p className="font-medium text-[#0F172A] break-words">
              รายละเอียด: {firestoreError}
            </p>
            {lastAuthFailure && (
              <p className="font-mono text-[11px] text-[#B45309] break-all">
                รหัสวิเคราะห์: {lastAuthFailure.stage} · {lastAuthFailure.errorCode}
              </p>
            )}
            <p className="text-[#64748B]">
              หากระบบแจ้งว่าไม่มีสิทธิ์หรือติด App Check กรุณาตรวจสอบ:
            </p>
            <ol className="list-decimal pl-4 space-y-1">
              <li>
                ตรวจสอบว่าได้ deploy <span className="font-medium text-[#0F172A]">firestore.rules</span> ลงฐานข้อมูล{' '}
                <span className="font-medium text-[#0F172A]">postdiao</span> แล้ว
              </li>
              <li>
                ตรวจสอบว่า <span className="font-medium text-[#0F172A]">Firebase App Check (reCAPTCHA Enterprise)</span>{' '}
                ลงทะเบียน Site Key ตรงกับ Web App ID แล้ว และตรวจสอบโดเมนที่ใช้งาน โดยไม่ปิดการบังคับใช้{' '}
                <span className="font-medium text-[#0F172A]">App Check</span>
              </li>
              <li>กลับมากดปุ่ม “ลองเชื่อมต่ออีกครั้ง” ด้านล่าง</li>
            </ol>
          </div>

          <div className="space-y-2.5">
            <Button type="button" onClick={retryBootstrap} className="w-full">
              <RefreshCw strokeWidth={1.75} className="h-4 w-4" />
              ลองเชื่อมต่ออีกครั้ง
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => void handleCopyDiag()}
              className="w-full text-xs"
            >
              {copiedDiag ? (
                <Check strokeWidth={1.75} className="h-3.5 w-3.5 text-[#047857]" />
              ) : (
                <Copy strokeWidth={1.75} className="h-3.5 w-3.5 text-[#697386]" />
              )}
              {copiedDiag ? 'คัดลอกข้อมูลวิเคราะห์แล้ว' : 'คัดลอกข้อมูลวิเคราะห์ (ไม่ระบุตัวตน)'}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => void switchToDemoWorkspace()}
              className="w-full text-xs"
            >
              <Sparkles strokeWidth={1.75} className="h-3.5 w-3.5 text-[#7C3AED]" />
              สลับไปดูพื้นที่ทำงานสาธิต (Demo Workspace) ชั่วคราว
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => void logout()}
              className="w-full text-xs text-[#64748B]"
            >
              <LogOut strokeWidth={1.75} className="h-3.5 w-3.5" />
              ออกจากระบบ
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  if (!user && !isDemoMode) {
    return <LoginView />;
  }

  return (
    <AppShell activeView={activeView} onNavigate={(v) => handleNavigate(v)}>
      <Suspense
        fallback={
          <div className="min-h-[40vh] flex items-center justify-center gap-2 text-sm text-[#64748B]" role="status">
            <Loader2 className="h-4 w-4 animate-spin text-[#7C3AED]" />
            กำลังเปิดหน้า...
          </div>
        }
      >
      {activeView === 'overview' && <OverviewView onNavigate={handleNavigate} />}
      {activeView === 'composer' && <ComposerView onNavigate={(v) => handleNavigate(v)} />}
      {activeView === 'calendar' && <CalendarView onNavigate={handleNavigate} />}
      {activeView === 'insights' && <GrowthInsightsView onNavigate={(v) => handleNavigate(v)} />}
      {activeView === 'ads' && <AdsDashboardView onNavigate={(v) => handleNavigate(v)} />}
      {activeView === 'boost' && (
        <QuickBoostView
          preselectedPostTargetId={preselectedPostTargetId}
          onNavigate={(v) => handleNavigate(v)}
        />
      )}
      {activeView === 'rules' && <RulesView />}
      {activeView === 'connections' && <ConnectionsView />}
      {activeView === 'account_settings' && <AccountSettingsView />}
      {activeView === 'billing' && <BillingView onNavigate={(v) => handleNavigate(v)} />}
      {(activeView === 'admin_console' || activeView === 'admin_payments') && (
        <OwnerAdminConsoleView onNavigate={(v) => handleNavigate(v)} />
      )}
      </Suspense>
    </AppShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <WorkspaceProvider>
        <PostDiaoRouter />
      </WorkspaceProvider>
    </ErrorBoundary>
  );
}
