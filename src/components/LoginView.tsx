import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  FactorId,
  type ConfirmationResult,
  type PhoneMultiFactorInfo,
  type TotpMultiFactorInfo,
} from 'firebase/auth';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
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
import { Button } from './ui/button';
import { Card } from './ui/card';
import { Input } from './ui/input';
import { useWorkspace } from '../context/WorkspaceContext';
import { mapFirebaseAuthErrorToThai } from '../lib/firebase';

type AuthTab = 'email' | 'phone';
type EmailMode = 'signin' | 'signup';

const RECAPTCHA_CONTAINER_ID = 'postdiao-phone-recaptcha';

export function LoginView() {
  const {
    authError,
    authDiagnosticEvents,
    lastAuthFailure,
    getDiagnosticReport,
    clearAuthError,
    pendingMfaResolver,
    pendingMfaHints,
    clearPendingMfa,
    sendMfaPhoneVerification,
    completeMfaPhoneSignIn,
    completeMfaTotpSignIn,
    signInWithGoogle,
    signInWithGoogleRedirect,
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

  // Firebase MFA Challenge state (driven by WorkspaceContext.pendingMfaResolver for Popup, Redirect & Email)
  const [selectedMfaHintUid, setSelectedMfaHintUid] = useState<string | null>(null);
  const [mfaPhoneVerificationId, setMfaPhoneVerificationId] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');

  // Shared UI state
  const [busyAction, setBusyAction] = useState<
    | 'google'
    | 'google-redirect'
    | 'email'
    | 'reset'
    | 'phone-send'
    | 'phone-verify'
    | 'mfa-send'
    | 'mfa-verify'
    | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [copiedDiagnostics, setCopiedDiagnostics] = useState(false);

  const isBusy = busyAction !== null;
  const isPhoneOtpAvailable = import.meta.env.DEV;
  const activeError = error || authError;

  const supportedMfaHints = useMemo(
    () =>
      pendingMfaHints.filter(
        (hint): hint is PhoneMultiFactorInfo | TotpMultiFactorInfo =>
          hint.factorId === FactorId.PHONE ||
          hint.factorId === FactorId.TOTP
      ),
    [pendingMfaHints]
  );

  const activeMfaHint = useMemo(() => {
    if (supportedMfaHints.length === 0) return null;
    if (selectedMfaHintUid) {
      const matched = supportedMfaHints.find((h) => h.uid === selectedMfaHintUid);
      if (matched) return matched;
    }
    return supportedMfaHints[0];
  }, [selectedMfaHintUid, supportedMfaHints]);

  useEffect(() => {
    if (!pendingMfaResolver) {
      setSelectedMfaHintUid(null);
      setMfaPhoneVerificationId(null);
      setMfaCode('');
      return;
    }
    setError(null);
    clearAuthError();
    setMfaPhoneVerificationId(null);
    setMfaCode('');
    if (supportedMfaHints.length > 0) {
      const first = supportedMfaHints[0];
      setSelectedMfaHintUid(first.uid);
      if (first.factorId === FactorId.PHONE) {
        setInfoMessage('บัญชีนี้เปิด Firebase SMS MFA กรุณากดส่งรหัส OTP เพื่อยืนยันตัวตน');
      } else {
        setInfoMessage(
          `กรุณากรอกรหัส 6 หลักจากแอป Authenticator ของ PostDiao${first.displayName ? ` (${first.displayName})` : ''}`
        );
      }
    }
  }, [clearAuthError, pendingMfaResolver, supportedMfaHints]);

  useEffect(() => {
    return () => {
      clearPhoneRecaptcha();
    };
  }, [clearPhoneRecaptcha]);

  function handleSwitchTab(nextTab: AuthTab) {
    setActiveTab(nextTab);
    setError(null);
    clearAuthError();
    setInfoMessage(null);
  }

  function handleSelectMfaHint(uid: string) {
    setSelectedMfaHintUid(uid);
    setMfaPhoneVerificationId(null);
    setMfaCode('');
    setError(null);
    clearAuthError();
    const nextHint = supportedMfaHints.find((h) => h.uid === uid);
    if (nextHint?.factorId === FactorId.PHONE) {
      setInfoMessage('กรุณากดส่งรหัส OTP ทาง SMS เพื่อยืนยันตัวตน');
    } else if (nextHint?.factorId === FactorId.TOTP) {
      setInfoMessage('กรุณากรอกรหัส 6 หลักจากแอป Authenticator ของ PostDiao');
    }
  }

  function handleCancelMfa() {
    clearPhoneRecaptcha();
    clearPendingMfa();
    setSelectedMfaHintUid(null);
    setMfaPhoneVerificationId(null);
    setMfaCode('');
    setError(null);
    clearAuthError();
    setInfoMessage(null);
  }

  async function handleSendMfaPhoneOtp() {
    if (!activeMfaHint || activeMfaHint.factorId !== FactorId.PHONE) {
      return;
    }
    setError(null);
    clearAuthError();
    setInfoMessage(null);
    setBusyAction('mfa-send');
    try {
      const verificationId = await sendMfaPhoneVerification(
        activeMfaHint as PhoneMultiFactorInfo,
        RECAPTCHA_CONTAINER_ID
      );
      setMfaPhoneVerificationId(verificationId);
      setMfaCode('');
      setInfoMessage('ส่งรหัส SMS OTP สำหรับยืนยัน MFA แล้ว กรุณากรอกรหัส 6 หลัก');
    } catch (err) {
      setError(mapFirebaseAuthErrorToThai(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleVerifyMfa(e: FormEvent) {
    e.preventDefault();
    if (!pendingMfaResolver || !activeMfaHint) return;
    if (!/^\d{6}$/.test(mfaCode)) {
      setError(
        activeMfaHint.factorId === FactorId.PHONE
          ? 'กรุณากรอกรหัส SMS OTP 6 หลักให้ครบถ้วน'
          : 'กรุณากรอกรหัส 6 หลักจากแอป Authenticator'
      );
      return;
    }
    setError(null);
    clearAuthError();
    setInfoMessage(null);
    setBusyAction('mfa-verify');
    try {
      if (activeMfaHint.factorId === FactorId.PHONE) {
        if (!mfaPhoneVerificationId) {
          setError('กรุณากดส่งรหัส SMS OTP ก่อนยืนยัน');
          return;
        }
        await completeMfaPhoneSignIn(mfaPhoneVerificationId, mfaCode);
      } else {
        await completeMfaTotpSignIn(activeMfaHint as TotpMultiFactorInfo, mfaCode);
      }
      setMfaPhoneVerificationId(null);
      setMfaCode('');
      setInfoMessage('ยืนยันตัวตนสำเร็จ กำลังเปิด Workspace...');
    } catch (err) {
      setError(mapFirebaseAuthErrorToThai(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleGoogleLogin() {
    setError(null);
    clearAuthError();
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

  async function handleGoogleRedirectLogin() {
    setError(null);
    clearAuthError();
    setInfoMessage(null);
    setBusyAction('google-redirect');
    try {
      await signInWithGoogleRedirect();
    } catch (err) {
      setError(mapFirebaseAuthErrorToThai(err));
      setBusyAction(null);
    }
  }

  async function handleCopyDiagnostics() {
    const report = getDiagnosticReport();
    try {
      await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
      setCopiedDiagnostics(true);
      setTimeout(() => setCopiedDiagnostics(false), 2500);
    } catch {
      setShowDiagnostics(true);
    }
  }

  async function handleEmailSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    clearAuthError();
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
    <div className="min-h-dvh bg-[#F5F5F7] stripe-auth-aura flex flex-col items-center justify-center px-4 py-10 overflow-x-hidden">
      <Card className="w-full max-w-md p-6 sm:p-8 space-y-6">
        {/* Official 3D Vertical Lockup */}
        <div className="flex flex-col items-center text-center space-y-3">
          <PostDiaoLogo variant="vertical" size="lg" />
          <div className="space-y-1.5 pt-1">
            <h1 className="text-lg font-semibold tracking-[-0.015em] text-[#0A2540]">
              โพสต์เดียว ครบทุกโซเชียล ยิงแอดอัตโนมัติด้วย AI
            </h1>
            <p className="text-xs sm:text-sm text-[#697386] leading-relaxed">
              จัดการ Facebook, Instagram, LINE OA และโฆษณาในหน้าจอเดียวแบบเรียลไทม์
            </p>
          </div>
        </div>

        {/* Auth Method Segmented Tabs — Phone OTP is development-only on the free plan */}
        {isPhoneOtpAvailable && <div
          role="tablist"
          aria-label="เลือกวิธีเข้าสู่ระบบ"
          className="grid grid-cols-2 gap-1 rounded-lg bg-[#EFF1F4] p-1 border border-[#E3E8EE]/70"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'email'}
            onClick={() => handleSwitchTab('email')}
            disabled={isBusy}
            className={`min-h-[40px] sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]/25 ${
              activeTab === 'email'
                ? 'bg-white text-[#0A2540] shadow-[0_1px_2px_rgba(10,37,64,0.06)]'
                : 'text-[#697386] hover:text-[#0A2540]'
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
            className={`min-h-[40px] sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]/25 ${
              activeTab === 'phone'
                ? 'bg-white text-[#0A2540] shadow-[0_1px_2px_rgba(10,37,64,0.06)]'
                : 'text-[#697386] hover:text-[#0A2540]'
            }`}
          >
            <Phone strokeWidth={1.75} className="h-3.5 w-3.5" />
            เบอร์โทรศัพท์ (ทดสอบ OTP)
          </button>
        </div>}

        {activeError && (
          <div
            role="alert"
            className="rounded-lg border border-[#FECDD3] bg-[#FEF2F2] px-3.5 py-3 text-xs text-[#BE123C] leading-relaxed"
          >
            {activeError}
          </div>
        )}

        {(activeError || lastAuthFailure) && (
          <div
            role="status"
            data-testid="auth-diagnostic-panel"
            className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-3 text-xs text-[#92400E] space-y-2"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-0.5 min-w-0">
                <p className="font-medium text-[#78350F]">รหัสวิเคราะห์การเข้าสู่ระบบ (ไม่ระบุตัวตน)</p>
                <p className="font-mono text-[11px] font-semibold break-all text-[#B45309]">
                  {lastAuthFailure
                    ? `${lastAuthFailure.stage} · ${lastAuthFailure.errorCode}`
                    : 'AUTH_ERROR_RECORDED'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleCopyDiagnostics()}
                className="shrink-0 inline-flex items-center gap-1 rounded-md border border-[#FCD34D] bg-white px-2 py-1 text-[11px] font-medium text-[#78350F] hover:bg-[#FEF3C7] transition-colors cursor-pointer"
              >
                {copiedDiagnostics ? (
                  <Check strokeWidth={1.75} className="h-3 w-3 text-[#047857]" />
                ) : (
                  <Copy strokeWidth={1.75} className="h-3 w-3" />
                )}
                {copiedDiagnostics ? 'คัดลอกแล้ว' : 'คัดลอก'}
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => setShowDiagnostics((prev) => !prev)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#92400E] hover:text-[#78350F] cursor-pointer"
              >
                {showDiagnostics ? (
                  <ChevronUp strokeWidth={1.75} className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown strokeWidth={1.75} className="h-3.5 w-3.5" />
                )}
                {showDiagnostics
                  ? 'ซ่อนลำดับเหตุการณ์'
                  : `ดูลำดับเหตุการณ์ (${authDiagnosticEvents.length})`}
              </button>

              <button
                type="button"
                onClick={() => void handleGoogleRedirectLogin()}
                disabled={isBusy}
                className="text-[11px] font-semibold text-[#635BFF] hover:text-[#5248E5] underline cursor-pointer disabled:opacity-60"
              >
                {busyAction === 'google-redirect'
                  ? 'กำลังเปลี่ยนเส้นทางไป Google...'
                  : 'ลองเข้าสู่ระบบ Google แบบ Redirect'}
              </button>
            </div>

            {showDiagnostics && (
              <div className="mt-2 max-h-40 overflow-y-auto rounded-md border border-[#FDE68A] bg-white/80 p-2 font-mono text-[10px] leading-relaxed text-[#425466] space-y-1">
                {authDiagnosticEvents.slice(-12).map((ev, idx) => (
                  <div key={`${ev.timestamp}-${idx}`} className="break-all">
                    <span className="text-[#697386]">{ev.timestamp.slice(11, 19)}</span>{' '}
                    <span className="font-semibold text-[#0A2540]">{ev.stage}</span>
                    {ev.errorCode ? (
                      <span className="text-[#BE123C]"> [{ev.errorCode}]</span>
                    ) : null}{' '}
                    <span className="text-[#697386]">
                      ({ev.platform} · auth:{ev.authenticated ? '1' : '0'})
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {infoMessage && (
          <div
            role="status"
            className="rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] px-3.5 py-3 text-xs text-[#047857] leading-relaxed"
          >
            {infoMessage}
          </div>
        )}

        {pendingMfaResolver && activeMfaHint && (
          <form
            onSubmit={handleVerifyMfa}
            className="space-y-3.5 rounded-xl border border-[#C7D2FE] bg-[#F5F3FF] p-4"
            data-testid={
              activeMfaHint.factorId === FactorId.PHONE
                ? 'mfa-phone-challenge'
                : 'mfa-totp-challenge'
            }
          >
            <div className="flex items-center gap-2 text-[#4338CA]">
              <ShieldCheck className="h-5 w-5" />
              <h2 className="font-semibold">ยืนยันตัวตน 2 ขั้นตอน (Firebase MFA)</h2>
            </div>

            {supportedMfaHints.length > 1 && (
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="เลือกวิธียืนยัน MFA">
                {supportedMfaHints.map((hint) => {
                  const isSelected = hint.uid === activeMfaHint.uid;
                  const label =
                    hint.factorId === FactorId.PHONE
                      ? `SMS (${(hint as PhoneMultiFactorInfo).phoneNumber || hint.displayName || 'เบอร์ที่ผูกไว้'})`
                      : `Authenticator${hint.displayName ? ` (${hint.displayName})` : ''}`;
                  return (
                    <button
                      key={hint.uid}
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleSelectMfaHint(hint.uid)}
                      className={`rounded-md px-2.5 py-1.5 text-xs font-medium border transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-[#635BFF] bg-white text-[#4338CA]'
                          : 'border-[#C7D2FE] bg-transparent text-[#425466] hover:bg-white/60'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            )}

            {activeMfaHint.factorId === FactorId.PHONE ? (
              <div className="space-y-3">
                <p className="text-sm leading-relaxed text-[#425466]">
                  ยืนยันรหัส SMS OTP ไปยังเบอร์ที่ลงทะเบียน Firebase MFA ไว้
                  {(activeMfaHint as PhoneMultiFactorInfo).phoneNumber
                    ? ` (${(activeMfaHint as PhoneMultiFactorInfo).phoneNumber})`
                    : ''}
                </p>

                {!mfaPhoneVerificationId ? (
                  <Button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleSendMfaPhoneOtp()}
                    className="w-full min-h-[46px] font-semibold"
                    data-testid="mfa-phone-send-btn"
                  >
                    {busyAction === 'mfa-send' ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Phone className="h-4 w-4" />
                    )}
                    ส่งรหัส SMS OTP เพื่อยืนยันตัวตน
                  </Button>
                ) : (
                  <>
                    <Input
                      id="auth-mfa-phone-code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      required
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="000000"
                      disabled={isBusy}
                      className="text-center text-xl tracking-[0.5em] font-semibold tabular-nums"
                    />
                    <Button
                      type="submit"
                      disabled={isBusy || mfaCode.length !== 6}
                      className="w-full min-h-[46px] font-semibold"
                    >
                      {busyAction === 'mfa-verify' ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <ShieldCheck className="h-4 w-4" />
                      )}
                      ยืนยันรหัส SMS OTP และเข้าสู่ระบบ
                    </Button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleSendMfaPhoneOtp()}
                      className="w-full text-xs text-[#635BFF] underline disabled:opacity-50 cursor-pointer"
                    >
                      ส่งรหัส SMS OTP ใหม่อีกครั้ง
                    </button>
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-sm leading-relaxed text-[#425466]">
                  เปิดแอป Authenticator ที่ลงทะเบียน Firebase MFA สำหรับ PostDiao แล้วกรอกรหัส 6 หลัก
                </p>
                <Input
                  id="auth-totp-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  required
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  disabled={isBusy}
                  className="text-center text-xl tracking-[0.5em] font-semibold tabular-nums"
                />
                <Button
                  type="submit"
                  disabled={isBusy || mfaCode.length !== 6}
                  className="w-full min-h-[46px] font-semibold"
                >
                  {busyAction === 'mfa-verify' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="h-4 w-4" />
                  )}
                  ยืนยันรหัสและเข้าสู่ระบบ
                </Button>
              </div>
            )}

            <button
              type="button"
              disabled={isBusy}
              onClick={handleCancelMfa}
              className="w-full text-xs text-[#635BFF] underline disabled:opacity-50 cursor-pointer"
            >
              ยกเลิกและกลับไปหน้าเข้าสู่ระบบ
            </button>
          </form>
        )}

        {/* Email / Password Panel */}
        {activeTab === 'email' || !isPhoneOtpAvailable ? (
          <form onSubmit={handleEmailSubmit} className="space-y-3.5">
            {emailMode === 'signup' && (
              <div className="space-y-1.5">
                <label htmlFor="auth-display-name" className="block text-xs font-medium text-[#425466]">
                  ชื่อร้านหรือชื่อผู้ใช้งาน (ไม่บังคับ)
                </label>
                <Input
                  id="auth-display-name"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="เช่น ร้าน Baan Botanica TH"
                  maxLength={80}
                  disabled={isBusy}
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="auth-email" className="block text-xs font-medium text-[#425466]">
                อีเมล
              </label>
              <Input
                id="auth-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@yourshop.com"
                disabled={isBusy}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="auth-password" className="block text-xs font-medium text-[#425466]">
                  รหัสผ่าน
                </label>
                {emailMode === 'signin' && (
                  <button
                    type="button"
                    onClick={handlePasswordReset}
                    disabled={isBusy}
                    className="text-xs font-medium text-[#635BFF] hover:text-[#5248E5] transition-colors cursor-pointer"
                  >
                    {busyAction === 'reset' ? 'กำลังส่งอีเมล...' : 'ลืมรหัสผ่าน?'}
                  </button>
                )}
              </div>
              <Input
                id="auth-password"
                type="password"
                autoComplete={emailMode === 'signup' ? 'new-password' : 'current-password'}
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={emailMode === 'signup' ? 'อย่างน้อย 6 ตัวอักษร' : '••••••••'}
                disabled={isBusy}
              />
            </div>

            <Button type="submit" disabled={isBusy} className="w-full min-h-[46px] font-semibold">
              {busyAction === 'email' ? (
                <Loader2 strokeWidth={1.75} className="h-4 w-4 animate-spin" />
              ) : emailMode === 'signup' ? (
                <UserPlus strokeWidth={1.75} className="h-4 w-4" />
              ) : (
                <KeyRound strokeWidth={1.75} className="h-4 w-4" />
              )}
              {emailMode === 'signup' ? 'สมัครสมาชิกด้วยอีเมล' : 'เข้าสู่ระบบด้วยอีเมล'}
            </Button>

            <div className="text-center text-xs text-[#697386] pt-0.5">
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
                    className="font-semibold text-[#635BFF] hover:text-[#5248E5] hover:underline cursor-pointer"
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
                    className="font-semibold text-[#635BFF] hover:text-[#5248E5] hover:underline cursor-pointer"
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
                <div className="space-y-1.5">
                  <label htmlFor="auth-phone" className="block text-xs font-medium text-[#425466]">
                    เบอร์โทรศัพท์มือถือ
                  </label>
                  <Input
                    id="auth-phone"
                    type="tel"
                    autoComplete="tel"
                    required
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    placeholder="081-234-5678 หรือ +66812345678"
                    disabled={isBusy}
                    className="tabular-nums"
                  />
                  <p className="text-[11px] text-[#697386]">
                    ระบบจะแปลงเบอร์มือถือไทย (ขึ้นต้นด้วย 0) เป็น +66 ให้อัตโนมัติ
                  </p>
                </div>

                <Button type="submit" disabled={isBusy} className="w-full min-h-[46px] font-semibold">
                  {busyAction === 'phone-send' ? (
                    <Loader2 strokeWidth={1.75} className="h-4 w-4 animate-spin" />
                  ) : (
                    <Phone strokeWidth={1.75} className="h-4 w-4" />
                  )}
                  ส่งรหัส OTP ทาง SMS
                </Button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="space-y-3.5">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label htmlFor="auth-otp" className="block text-xs font-medium text-[#425466]">
                      รหัส OTP 6 หลัก
                    </label>
                    <button
                      type="button"
                      onClick={handleResetPhoneFlow}
                      disabled={isBusy}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#635BFF] hover:text-[#5248E5] cursor-pointer"
                    >
                      <ArrowLeft strokeWidth={1.75} className="h-3.5 w-3.5" />
                      เปลี่ยนเบอร์โทร
                    </button>
                  </div>
                  <Input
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
                    className="text-center text-base tracking-[0.35em] font-semibold tabular-nums"
                  />
                </div>

                <Button type="submit" disabled={isBusy} className="w-full min-h-[46px] font-semibold">
                  {busyAction === 'phone-verify' ? (
                    <Loader2 strokeWidth={1.75} className="h-4 w-4 animate-spin" />
                  ) : (
                    <ShieldCheck strokeWidth={1.75} className="h-4 w-4" />
                  )}
                  ยืนยันรหัส OTP และเข้าสู่ระบบ
                </Button>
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
              <div className="w-full border-t border-[#EDF2F7]" />
            </div>
            <div className="relative flex justify-center text-[11px]">
              <span className="bg-white px-3 text-[#697386]">หรือดำเนินการต่อด้วย</span>
            </div>
          </div>

          <Button
            type="button"
            variant="secondary"
            onClick={handleGoogleLogin}
            disabled={isBusy}
            className="w-full min-h-[46px] font-semibold gap-2.5"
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
          </Button>

          <button
            type="button"
            onClick={enterDemoMode}
            disabled={isBusy}
            className="w-full min-h-[52px] flex items-center justify-between px-4 py-3 rounded-lg border border-[#E3E8EE] bg-[#EFF1F4]/70 hover:bg-[#EFF1F4] hover:border-[#CBD5E1] active:scale-[0.985] transition-all cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]/25"
          >
            <span className="w-4 shrink-0" aria-hidden="true" />
            <span className="flex flex-col items-center leading-snug text-center">
              <span className="text-sm font-medium text-[#0A2540]">
                เข้าสู่พื้นที่ทำงานสาธิต
              </span>
              <span className="text-[11px] font-normal text-[#697386] mt-0.5">
                (Demo Workspace)
              </span>
            </span>
            <ArrowRight strokeWidth={1.75} className="w-4 h-4 text-[#697386] shrink-0" />
          </button>
        </div>

        {!isPhoneOtpAvailable && (
          <p className="px-2 text-center text-[11px] leading-relaxed text-[#8792A2]">
            เข้าสู่ระบบได้ด้วย Google หรืออีเมล · Phone OTP ยังไม่เปิดให้บริการในแพลนฟรี
          </p>
        )}

        {/* Calm Value Strip */}
        <div className="pt-5 border-t border-[#EDF2F7] space-y-2.5 text-xs text-[#425466]">
          <div className="flex items-center gap-2.5">
            <Sparkles strokeWidth={1.75} className="h-4 w-4 text-[#635BFF] shrink-0" />
            <span>ปรับแคปชันแยกสไตล์ด้วย Gemini AI ให้ครบทั้ง 3 ช่องทาง</span>
          </div>
          <div className="flex items-center gap-2.5">
            <TrendingUp strokeWidth={1.75} className="h-4 w-4 text-[#697386] shrink-0" />
            <span>ซิงก์สถานะโพสต์และโฆษณาแบบเรียลไทม์ผ่าน Cloud Firestore</span>
          </div>
          <div className="flex items-center gap-2.5">
            <ShieldCheck strokeWidth={1.75} className="h-4 w-4 text-[#697386] shrink-0" />
            <span>มาตรฐานความปลอดภัยเข้ารหัสระดับองค์กร พร้อมเพดานงบรายวัน</span>
          </div>
        </div>

        {/* Refined Developer Credit Footer */}
        <footer className="pt-4 border-t border-[#EDF2F7] text-center">
          <p className="text-[11px] font-medium tracking-[0.2em] text-[#697386] uppercase">
            — DEVELOPED BY THODSAWAT —
          </p>
        </footer>
      </Card>
    </div>
  );
}
