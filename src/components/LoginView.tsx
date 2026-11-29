import { useEffect, useState, type FormEvent } from 'react';
import type { ConfirmationResult } from 'firebase/auth';
import {
  ArrowLeft,
  ArrowRight,
  KeyRound,
  Loader2,
  Mail,
  Phone,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UserPlus,
} from 'lucide-react';
import { PostDiaoLogo } from './brand/PostDiaoLogo';
import { useWorkspace } from '../context/WorkspaceContext';
import { mapFirebaseAuthErrorToThai } from '../lib/firebase';

type AuthTab = 'email' | 'phone';
type EmailMode = 'signin' | 'signup';

const RECAPTCHA_CONTAINER_ID = 'postdiao-phone-recaptcha';

export function LoginView() {
  const {
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    sendPasswordReset,
    startPhoneSignIn,
    confirmPhoneSignIn,
    clearPhoneRecaptcha,
    enterDemoMode,
  } = useWorkspace();

  const [activeTab, setActiveTab] = useState<AuthTab>('email');
  const [emailMode, setEmailMode] = useState<EmailMode>('signin');

  // Email/Password state
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Phone Auth state
  const [phoneInput, setPhoneInput] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [confirmationResult, setConfirmationResult] = useState<ConfirmationResult | null>(null);

  // Shared UI state
  const [busyAction, setBusyAction] = useState<
    'google' | 'email' | 'reset' | 'phone-send' | 'phone-verify' | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  const isBusy = busyAction !== null;

  useEffect(() => {
    return () => {
      clearPhoneRecaptcha();
    };
  }, [clearPhoneRecaptcha]);

  function handleSwitchTab(nextTab: AuthTab) {
    setActiveTab(nextTab);
    setError(null);
    setInfoMessage(null);
  }

  async function handleGoogleLogin() {
    setError(null);
    setInfoMessage(null);
    setBusyAction('google');
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(mapFirebaseAuthErrorToThai(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleEmailSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError('กรุณากรอกอีเมลและรหัสผ่านให้ครบถ้วน');
      return;
    }

    setBusyAction('email');
    try {
      if (emailMode === 'signup') {
        await signUpWithEmail(trimmedEmail, password, displayName.trim() || undefined);
      } else {
        await signInWithEmail(trimmedEmail, password);
      }
    } catch (err) {
      setError(mapFirebaseAuthErrorToThai(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handlePasswordReset() {
    setError(null);
    setInfoMessage(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError('กรุณากรอกอีเมลของคุณก่อนกด “ลืมรหัสผ่าน”');
      return;
    }

    setBusyAction('reset');
    try {
      await sendPasswordReset(trimmedEmail);
      setInfoMessage(`ส่งลิงก์ตั้งรหัสผ่านใหม่ไปที่ ${trimmedEmail} แล้ว กรุณาตรวจสอบกล่องจดหมาย`);
    } catch (err) {
      setError(mapFirebaseAuthErrorToThai(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSendOtp(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);

    if (!phoneInput.trim()) {
      setError('กรุณากรอกเบอร์โทรศัพท์ (เช่น 0812345678 หรือ +66812345678)');
      return;
    }

    setBusyAction('phone-send');
    try {
      const result = await startPhoneSignIn(phoneInput, RECAPTCHA_CONTAINER_ID);
      setConfirmationResult(result);
      setOtpCode('');
      setInfoMessage('ส่งรหัส OTP ไปยังเบอร์โทรศัพท์ของคุณแล้ว กรุณากรอกรหัส 6 หลัก');
    } catch (err) {
      setError(mapFirebaseAuthErrorToThai(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleVerifyOtp(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);

    if (!confirmationResult) {
      setError('กรุณากดส่งรหัส OTP ก่อนยืนยัน');
      return;
    }
    if (otpCode.trim().length < 6) {
      setError('กรุณากรอกรหัส OTP 6 หลักให้ครบถ้วน');
      return;
    }

    setBusyAction('phone-verify');
    try {
      await confirmPhoneSignIn(confirmationResult, otpCode.trim());
    } catch (err) {
      setError(mapFirebaseAuthErrorToThai(err));
    } finally {
      setBusyAction(null);
    }
  }

  function handleResetPhoneFlow() {
    clearPhoneRecaptcha();
    setConfirmationResult(null);
    setOtpCode('');
    setError(null);
    setInfoMessage(null);
  }

  return (
    <div className="min-h-screen bg-[#F7F8FA] flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] p-7 sm:p-9 space-y-6">
        {/* Official 3D Vertical Lockup */}
        <div className="flex flex-col items-center text-center space-y-3">
          <PostDiaoLogo variant="vertical" size="lg" />
          <div className="space-y-1 pt-1">
            <h1 className="text-lg font-semibold tracking-tight text-slate-900">
              โพสต์เดียว ครบทุกโซเชียล ยิงแอดอัตโนมัติด้วย AI
            </h1>
            <p className="text-xs sm:text-sm text-slate-500">
              จัดการ Facebook, Instagram, LINE OA และโฆษณาในหน้าจอเดียวแบบเรียลไทม์
            </p>
          </div>
        </div>

        {/* Auth Method Tabs */}
        <div
          role="tablist"
          aria-label="เลือกวิธีเข้าสู่ระบบ"
          className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'email'}
            onClick={() => handleSwitchTab('email')}
            disabled={isBusy}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'email'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            <Mail strokeWidth={1.75} className="h-3.5 w-3.5" />
            อีเมล / รหัสผ่าน
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'phone'}
            onClick={() => handleSwitchTab('phone')}
            disabled={isBusy}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'phone'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            <Phone strokeWidth={1.75} className="h-3.5 w-3.5" />
            เบอร์โทรศัพท์ (OTP)
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 leading-relaxed"
          >
            {error}
          </div>
        )}

        {infoMessage && (
          <div
            role="status"
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-700 leading-relaxed"
          >
            {infoMessage}
          </div>
        )}

        {/* Email / Password Panel */}
        {activeTab === 'email' ? (
          <form onSubmit={handleEmailSubmit} className="space-y-3.5">
            {emailMode === 'signup' && (
              <div className="space-y-1">
                <label htmlFor="auth-display-name" className="block text-xs font-medium text-slate-700">
                  ชื่อร้านหรือชื่อผู้ใช้งาน (ไม่บังคับ)
                </label>
                <input
                  id="auth-display-name"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="เช่น ร้าน Baan Botanica TH"
                  maxLength={80}
                  disabled={isBusy}
                  className="w-full h-11 rounded-xl border border-slate-200 px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
                />
              </div>
            )}

            <div className="space-y-1">
              <label htmlFor="auth-email" className="block text-xs font-medium text-slate-700">
                อีเมล
              </label>
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@yourshop.com"
                disabled={isBusy}
                className="w-full h-11 rounded-xl border border-slate-200 px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label htmlFor="auth-password" className="block text-xs font-medium text-slate-700">
                  รหัสผ่าน
                </label>
                {emailMode === 'signin' && (
                  <button
                    type="button"
                    onClick={handlePasswordReset}
                    disabled={isBusy}
                    className="text-[11px] font-medium text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
                  >
                    {busyAction === 'reset' ? 'กำลังส่งอีเมล...' : 'ลืมรหัสผ่าน?'}
                  </button>
                )}
              </div>
              <input
                id="auth-password"
                type="password"
                autoComplete={emailMode === 'signup' ? 'new-password' : 'current-password'}
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={emailMode === 'signup' ? 'อย่างน้อย 6 ตัวอักษร' : '••••••••'}
                disabled={isBusy}
                className="w-full h-11 rounded-xl border border-slate-200 px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
              />
            </div>

            <button
              type="submit"
              disabled={isBusy}
              className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 transition-colors disabled:opacity-60 cursor-pointer"
            >
              {busyAction === 'email' ? (
                <Loader2 strokeWidth={1.75} className="h-4 w-4 animate-spin" />
              ) : emailMode === 'signup' ? (
                <UserPlus strokeWidth={1.75} className="h-4 w-4" />
              ) : (
                <KeyRound strokeWidth={1.75} className="h-4 w-4" />
              )}
              {emailMode === 'signup' ? 'สมัครสมาชิกด้วยอีเมล' : 'เข้าสู่ระบบด้วยอีเมล'}
            </button>

            <div className="text-center text-xs text-slate-500">
              {emailMode === 'signin' ? (
                <>
                  ยังไม่มีบัญชีใช่ไหม?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setEmailMode('signup');
                      setError(null);
                      setInfoMessage(null);
                    }}
                    className="font-semibold text-slate-900 hover:underline cursor-pointer"
                  >
                    สมัครสมาชิกใหม่
                  </button>
                </>
              ) : (
                <>
                  มีบัญชีอยู่แล้ว?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setEmailMode('signin');
                      setError(null);
                      setInfoMessage(null);
                    }}
                    className="font-semibold text-slate-900 hover:underline cursor-pointer"
                  >
                    กลับไปเข้าสู่ระบบ
                  </button>
                </>
              )}
            </div>
          </form>
        ) : (
          /* Phone Authentication Panel */
          <div className="space-y-3.5">
            {!confirmationResult ? (
              <form onSubmit={handleSendOtp} className="space-y-3.5">
                <div className="space-y-1">
                  <label htmlFor="auth-phone" className="block text-xs font-medium text-slate-700">
                    เบอร์โทรศัพท์มือถือ
                  </label>
                  <input
                    id="auth-phone"
                    type="tel"
                    autoComplete="tel"
                    required
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    placeholder="081-234-5678 หรือ +66812345678"
                    disabled={isBusy}
                    className="w-full h-11 rounded-xl border border-slate-200 px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
                  />
                  <p className="text-[11px] text-slate-400">
                    ระบบจะแปลงเบอร์มือถือไทย (ขึ้นต้นด้วย 0) เป็น +66 ให้อัตโนมัติ
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={isBusy}
                  className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {busyAction === 'phone-send' ? (
                    <Loader2 strokeWidth={1.75} className="h-4 w-4 animate-spin" />
                  ) : (
                    <Phone strokeWidth={1.75} className="h-4 w-4" />
                  )}
                  ส่งรหัส OTP ทาง SMS
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="space-y-3.5">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label htmlFor="auth-otp" className="block text-xs font-medium text-slate-700">
                      รหัส OTP 6 หลัก
                    </label>
                    <button
                      type="button"
                      onClick={handleResetPhoneFlow}
                      disabled={isBusy}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
                    >
                      <ArrowLeft className="h-3 w-3" />
                      เปลี่ยนเบอร์โทร
                    </button>
                  </div>
                  <input
                    id="auth-otp"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="123456"
                    disabled={isBusy}
                    className="w-full h-11 rounded-xl border border-slate-200 px-3.5 text-center text-base tracking-[0.35em] font-semibold text-slate-900 placeholder:text-slate-300 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isBusy}
                  className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {busyAction === 'phone-verify' ? (
                    <Loader2 strokeWidth={1.75} className="h-4 w-4 animate-spin" />
                  ) : (
                    <ShieldCheck strokeWidth={1.75} className="h-4 w-4" />
                  )}
                  ยืนยันรหัส OTP และเข้าสู่ระบบ
                </button>
              </form>
            )}
          </div>
        )}

        {/* Invisible reCAPTCHA mount point for Firebase Phone Authentication */}
        <div id={RECAPTCHA_CONTAINER_ID} />

        {/* Google Sign-In & Demo Mode */}
        <div className="space-y-3">
          <div className="relative py-1">
            <div className="absolute inset-0 flex items-center" aria-hidden="true">
              <div className="w-full border-t border-slate-100" />
            </div>
            <div className="relative flex justify-center text-[11px]">
              <span className="bg-white px-3 text-slate-400">หรือดำเนินการต่อด้วย</span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={isBusy}
            className="w-full min-h-[46px] inline-flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-xl text-sm font-semibold text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 transition-colors disabled:opacity-60 cursor-pointer"
          >
            {busyAction === 'google' ? (
              <Loader2 strokeWidth={1.75} className="h-4 w-4 animate-spin" />
            ) : (
              <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                />
                <path
                  fill="#34A853"
                  d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 0 0 0 10.76l3.98-3.09z"
                />
                <path
                  fill="#EA4335"
                  d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                />
              </svg>
            )}
            เข้าสู่ระบบด้วยบัญชี Google
          </button>

          <button
            type="button"
            onClick={enterDemoMode}
            disabled={isBusy}
            className="w-full flex items-center justify-between px-5 py-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 hover:bg-slate-100/70 transition-colors cursor-pointer disabled:opacity-60"
          >
            <span className="w-4 shrink-0" aria-hidden="true" />
            <span className="flex flex-col items-center leading-snug text-center">
              <span className="text-sm font-medium text-slate-900">
                เข้าสู่พื้นที่ทำงานสาธิต
              </span>
              <span className="text-[11px] font-normal text-slate-500 mt-0.5">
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
            <span>ซิงก์สถานะโพสต์และโฆษณาแบบเรียลไทม์ผ่าน Cloud Firestore</span>
          </div>
          <div className="flex items-center gap-2.5">
            <ShieldCheck strokeWidth={1.75} className="h-4 w-4 text-slate-500 shrink-0" />
            <span>มาตรฐานความปลอดภัยเข้ารหัสระดับองค์กร พร้อมเพดานงบรายวัน</span>
          </div>
        </div>

        {/* Luxury Developer Credit Footer */}
        <footer className="mt-4 pt-4 border-t border-slate-100 text-center">
          <p className="text-[11px] font-medium tracking-[0.2em] text-slate-400 uppercase">
            — DEVELOPED BY THODSAWAT —
          </p>
        </footer>
      </div>
    </div>
  );
}
