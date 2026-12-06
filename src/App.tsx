import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, Copy, Loader2, LogOut, RefreshCw, Sparkles } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { WorkspaceProvider, useWorkspace } from './context/WorkspaceContext';
import { LoginView } from './components/LoginView';
import { AppShell } from './components/AppShell';
import { OverviewView } from './components/views/OverviewView';
import { ComposerView } from './components/views/ComposerView';
import { CalendarView } from './components/views/CalendarView';
import { AccountSettingsView } from './components/views/AccountSettingsView';
import { Button } from './components/ui/button';
import { Card } from './components/ui/card';
import type { AppView } from './lib/types';
import { isAvailableAppView, UNAVAILABLE_FEATURE_MESSAGE } from './lib/feature-availability';
import { SupabaseAuthProvider } from './context/SupabaseAuthContext';
import { SupabaseAuthPreview } from './components/auth/SupabaseAuthPreview';
import { supabaseBrowserClient } from './lib/supabase/client';

function resolveInitialView(): AppView {
  if (typeof window === 'undefined') return 'overview';
  const pathname = window.location.pathname.replace(/\/+$/, '') || '/';
  if (pathname === '/billing' || pathname.startsWith('/admin')) return 'overview';

  const param = new URLSearchParams(window.location.search).get('view') as AppView | null;
  return param && isAvailableAppView(param) ? param : 'overview';
}

function viewToPathname(_view: AppView): string {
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
    showToast,
  } = useWorkspace();
  const [activeView, setActiveView] = useState<AppView>(resolveInitialView);
  const [copiedDiag, setCopiedDiag] = useState(false);

  useEffect(() => {
    function handlePopState() {
      setActiveView(resolveInitialView());
    }
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handleNavigate = useCallback(
    (view: AppView) => {
      if (!isAvailableAppView(view)) {
        showToast('info', UNAVAILABLE_FEATURE_MESSAGE);
        return;
      }
      setActiveView(view);
      const nextPath = viewToPathname(view);
      if (window.location.pathname !== nextPath) {
        const search = nextPath === '/' && view !== 'overview' ? `?view=${view}` : '';
        window.history.pushState({ view }, '', `${nextPath}${search}`);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [showToast]
  );

  if (!authReady || (user && loadingData)) {
    return (
      <div className="min-h-dvh bg-[#F5F5F7] flex flex-col items-center justify-center gap-3 text-[#425466]">
        <Loader2 strokeWidth={1.75} className="h-6 w-6 animate-spin text-[#635BFF]" />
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
      <div className="min-h-dvh bg-[#F5F5F7] stripe-auth-aura flex items-center justify-center px-4 py-10">
        <Card className="w-full max-w-md p-6 sm:p-7 space-y-5">
          <div className="flex flex-col items-center text-center space-y-2.5">
            <div className="h-12 w-12 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-[#B45309] flex items-center justify-center">
              <AlertTriangle strokeWidth={1.75} className="h-6 w-6" />
            </div>
            <h1 className="text-lg font-semibold tracking-[-0.01em] text-[#0A2540]">
              เข้าสู่ระบบสำเร็จ แต่ Cloud Firestore บล็อกการเชื่อมต่อ
            </h1>
            <p className="text-xs text-[#697386]">
              สถานะบัญชี:{' '}
              <span className="font-medium text-[#0A2540]">
                {user.email || user.phoneNumber || 'เข้าสู่ระบบแล้ว'}
              </span>
            </p>
          </div>

          <div className="rounded-lg bg-[#EFF1F4] border border-[#E3E8EE] p-4 space-y-2 text-xs text-[#425466] leading-relaxed">
            <p className="font-medium text-[#0A2540] break-words">
              รายละเอียด: {firestoreError}
            </p>
            {lastAuthFailure && (
              <p className="font-mono text-[11px] text-[#B45309] break-all">
                รหัสวิเคราะห์: {lastAuthFailure.stage} · {lastAuthFailure.errorCode}
              </p>
            )}
            <p className="text-[#697386]">
              หากระบบแจ้งว่าไม่มีสิทธิ์หรือติด App Check กรุณาตรวจสอบ:
            </p>
            <ol className="list-decimal pl-4 space-y-1">
              <li>
                ตรวจสอบว่าได้ deploy <span className="font-medium text-[#0A2540]">firestore.rules</span> ลงฐานข้อมูล{' '}
                <span className="font-medium text-[#0A2540]">postdiao</span> แล้ว
              </li>
              <li>
                ตรวจสอบว่า <span className="font-medium text-[#0A2540]">Firebase App Check (reCAPTCHA Enterprise)</span>{' '}
                ลงทะเบียน Site Key ตรงกับ Web App ID แล้ว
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
              <Sparkles strokeWidth={1.75} className="h-3.5 w-3.5 text-[#635BFF]" />
              สลับไปดูพื้นที่ทำงานสาธิต (Demo Workspace) ชั่วคราว
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => void logout()}
              className="w-full text-xs text-[#697386]"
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
      {activeView === 'overview' && <OverviewView onNavigate={handleNavigate} />}
      {activeView === 'composer' && <ComposerView onNavigate={handleNavigate} />}
      {activeView === 'calendar' && <CalendarView onNavigate={handleNavigate} />}
      {activeView === 'account_settings' && <AccountSettingsView />}
    </AppShell>
  );
}

function SupabaseAuthPreviewEntry() {
  if (!supabaseBrowserClient) {
    return (
      <main className="min-h-dvh grid place-items-center bg-[#F5F5F7] px-4">
        <section className="w-full max-w-lg rounded-2xl border border-[#E3E8EE] bg-white p-6 shadow-sm space-y-2">
          <h1 className="text-lg font-semibold text-[#0A2540]">Supabase Auth Preview ยังไม่พร้อม</h1>
          <p className="text-sm leading-relaxed text-[#697386]">
            กำหนด VITE_SUPABASE_URL และ VITE_SUPABASE_PUBLISHABLE_KEY ใน Vercel Preview Environment ก่อนเปิดหน้านี้
          </p>
        </section>
      </main>
    );
  }

  const previewCallback = typeof window !== 'undefined'
    ? `${window.location.origin}/auth/supabase-preview`
    : undefined;

  return (
    <SupabaseAuthProvider
      client={supabaseBrowserClient}
      redirectTo="/auth/supabase-preview"
      emailRedirectTo={previewCallback}
    >
      <SupabaseAuthPreview />
    </SupabaseAuthProvider>
  );
}

export default function App() {
  const env = import.meta.env as ImportMetaEnv & {
    VITE_SUPABASE_AUTH_PREVIEW_ENABLED?: string;
  };
  const isSupabasePreviewRoute =
    typeof window !== 'undefined' &&
    env.VITE_SUPABASE_AUTH_PREVIEW_ENABLED === 'true' &&
    window.location.pathname === '/auth/supabase-preview';

  if (isSupabasePreviewRoute) {
    return (
      <ErrorBoundary>
        <SupabaseAuthPreviewEntry />
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <WorkspaceProvider>
        <PostDiaoRouter />
      </WorkspaceProvider>
    </ErrorBoundary>
  );
}
