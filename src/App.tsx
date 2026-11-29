import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Loader2, LogOut, RefreshCw, Sparkles } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { WorkspaceProvider, useWorkspace } from './context/WorkspaceContext';
import { LoginView } from './components/LoginView';
import { AppShell } from './components/AppShell';
import { OverviewView } from './components/views/OverviewView';
import { ComposerView } from './components/views/ComposerView';
import { CalendarView } from './components/views/CalendarView';
import { GrowthInsightsView } from './components/views/GrowthInsightsView';
import { AdsDashboardView } from './components/views/AdsDashboardView';
import { QuickBoostView } from './components/views/QuickBoostView';
import { RulesView } from './components/views/RulesView';
import { ConnectionsView } from './components/views/ConnectionsView';
import { AccountSettingsView } from './components/views/AccountSettingsView';
import { BillingView } from './components/views/BillingView';
import { AdminPaymentsView } from './components/views/AdminPaymentsView';
import { OwnerAdminConsoleView } from './components/views/OwnerAdminConsoleView';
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
    retryBootstrap,
    switchToDemoWorkspace,
    logout,
  } = useWorkspace();
  const [activeView, setActiveView] = useState<AppView>(resolveInitialView);
  const [preselectedPostTargetId, setPreselectedPostTargetId] = useState<string | null>(null);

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
      <div className="min-h-screen bg-[#F7F8FA] flex flex-col items-center justify-center gap-3 text-slate-600">
        <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
        <p className="text-sm">กำลังเตรียมพื้นที่ทำงาน PostDiao...</p>
      </div>
    );
  }

  if (user && firestoreError) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] p-6 sm:p-7 space-y-5">
          <div className="flex flex-col items-center text-center space-y-2.5">
            <div className="h-12 w-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <AlertTriangle strokeWidth={1.75} className="h-6 w-6" />
            </div>
            <h1 className="text-lg font-semibold text-slate-900">
              เข้าสู่ระบบสำเร็จ แต่ Cloud Firestore บล็อกการเชื่อมต่อ
            </h1>
            <p className="text-xs text-slate-500">
              บัญชีที่เข้าสู่ระบบ:{' '}
              <span className="font-medium text-slate-700">
                {user.email || user.phoneNumber || user.uid}
              </span>
            </p>
          </div>

          <div className="rounded-xl bg-[#F7F8FA] border border-slate-200/70 p-4 space-y-2 text-xs text-slate-600 leading-relaxed">
            <p className="font-medium text-slate-800 break-words">
              รายละเอียด: {firestoreError}
            </p>
            <p className="text-slate-500">
              หากระบบแจ้งว่าไม่มีสิทธิ์หรือติด App Check กรุณาตรวจสอบ:
            </p>
            <ol className="list-decimal pl-4 space-y-1">
              <li>
                ตรวจสอบว่าได้ deploy <span className="font-medium text-slate-800">firestore.rules</span> ลงฐานข้อมูล{' '}
                <span className="font-medium text-slate-800">postdiao</span> แล้ว
              </li>
              <li>
                หากเปิดบังคับ <span className="font-medium text-slate-800">Firebase App Check</span> บน Cloud Firestore
                ให้กด <span className="font-medium text-slate-800">Unenforce</span> หรือตั้งค่า{' '}
                <span className="font-medium text-slate-800">VITE_FIREBASE_RECAPTCHA_SITE_KEY</span>
              </li>
              <li>กลับมากดปุ่ม “ลองเชื่อมต่ออีกครั้ง” ด้านล่าง</li>
            </ol>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={retryBootstrap}
              className="w-full h-11 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <RefreshCw strokeWidth={1.75} className="h-4 w-4" />
              ลองเชื่อมต่ออีกครั้ง
            </button>
            <button
              type="button"
              onClick={() => void switchToDemoWorkspace()}
              className="w-full h-10 px-4 rounded-xl border border-slate-200/80 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Sparkles strokeWidth={1.75} className="h-3.5 w-3.5 text-[#7C3AED]" />
              สลับไปดูพื้นที่ทำงานสาธิต (Demo Workspace) ชั่วคราว
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              className="w-full h-9 px-4 rounded-xl text-slate-500 hover:text-slate-700 hover:bg-slate-50 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <LogOut strokeWidth={1.75} className="h-3.5 w-3.5" />
              ออกจากระบบ
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!user && !isDemoMode) {
    return <LoginView />;
  }

  return (
    <AppShell activeView={activeView} onNavigate={(v) => handleNavigate(v)}>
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
