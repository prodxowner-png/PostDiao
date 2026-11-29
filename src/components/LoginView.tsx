import { useState } from 'react';
import { ArrowRight, CheckCircle2, Loader2, ShieldCheck, Sparkles, TrendingUp } from 'lucide-react';
import { PostDiaoLogo } from './brand/PostDiaoLogo';
import { useWorkspace } from '../context/WorkspaceContext';
import { mapFirebaseAuthErrorToThai } from '../lib/firebase';

export function LoginView() {
  const { signInWithGoogle, enterDemoMode } = useWorkspace();
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleGoogleLogin() {
    setError(null);
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(mapFirebaseAuthErrorToThai(err));
    } finally {
      setSigningIn(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F7F8FA] flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] p-7 sm:p-9 space-y-7">
        {/* Official 3D Vertical Lockup */}
        <div className="flex flex-col items-center text-center space-y-3">
          <PostDiaoLogo variant="vertical" size="lg" />
          <div className="space-y-1 pt-1">
            <h1 className="text-lg font-semibold tracking-tight text-slate-900">
              โพสต์เดียว ครบทุกโซเชียล ยิงแอดอัตโนมัติด้วย AI
            </h1>
            <p className="text-xs sm:text-sm text-slate-500">
              จัดการ Facebook, Instagram, LINE OA และโฆษณาในหน้าจอเดียว
            </p>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700"
          >
            {error}
          </div>
        )}

        <div className="space-y-3">
          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={signingIn}
            className="w-full min-h-[48px] inline-flex items-center justify-center gap-2.5 px-4 py-3 rounded-xl text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 transition-colors disabled:opacity-60 cursor-pointer"
          >
            {signingIn ? (
              <Loader2 strokeWidth={1.75} className="h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2 strokeWidth={1.75} className="h-4 w-4" />
            )}
            เข้าสู่ระบบด้วยบัญชี Google
          </button>

          <div className="relative py-1">
            <div className="absolute inset-0 flex items-center" aria-hidden="true">
              <div className="w-full border-t border-slate-100" />
            </div>
            <div className="relative flex justify-center text-[11px]">
              <span className="bg-white px-3 text-slate-400">หรือทดลองใช้งานทันที</span>
            </div>
          </div>

          <button
            type="button"
            onClick={enterDemoMode}
            className="w-full flex items-center justify-between px-5 py-3.5 rounded-2xl border border-slate-200/80 bg-white hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <span className="w-4 shrink-0" aria-hidden="true" />
            <span className="flex flex-col items-center leading-snug text-center">
              <span className="text-[15px] font-medium text-slate-900">
                เข้าสู่พื้นที่ทำงานสาธิต
              </span>
              <span className="text-xs font-normal text-slate-500 mt-0.5">
                (Demo Workspace)
              </span>
            </span>
            <ArrowRight strokeWidth={1.75} className="w-4 h-4 text-slate-400 shrink-0" />
          </button>
        </div>

        {/* Calm Value Strip */}
        <div className="pt-5 border-t border-slate-100 space-y-2.5 text-xs text-slate-600">
          <div className="flex items-center gap-2.5">
            <Sparkles strokeWidth={1.75} className="h-4 w-4 text-[#7C3AED] shrink-0" />
            <span>ปรับแคปชันแยกสไตล์ด้วย Gemini AI ให้ครบทั้ง 3 ช่องทาง</span>
          </div>
          <div className="flex items-center gap-2.5">
            <TrendingUp strokeWidth={1.75} className="h-4 w-4 text-slate-500 shrink-0" />
            <span>ยิงแอดด่วนและคุมงบอัตโนมัติด้วยบอทตลอด 24 ชั่วโมง</span>
          </div>
          <div className="flex items-center gap-2.5">
            <ShieldCheck strokeWidth={1.75} className="h-4 w-4 text-slate-500 shrink-0" />
            <span>มาตรฐานความปลอดภัยเข้ารหัสระดับองค์กร พร้อมเพดานงบรายวัน</span>
          </div>
        </div>

        {/* Luxury Developer Credit Footer */}
        <footer className="mt-6 pt-5 border-t border-slate-100 text-center">
          <p className="text-[11px] font-medium tracking-[0.2em] text-slate-400 uppercase">
            — DEVELOPED BY THODSAWAT —
          </p>
        </footer>
      </div>
    </div>
  );
}
