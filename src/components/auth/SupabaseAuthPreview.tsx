import { useState, type FormEvent } from "react";
import { ProtectedRoute } from "./ProtectedRoute";
import { useSupabaseAuth } from "../../context/SupabaseAuthContext";

type EmailMode = "signin" | "signup";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "เกิดข้อผิดพลาด กรุณาลองใหม่";
}

export function SupabaseAuthPreview() {
  const {
    status,
    user,
    error: sessionError,
    signUpWithEmail,
    signInWithEmail,
    signInWithGoogle,
    sendPhoneOtp,
    verifyPhoneOtp,
    signOut,
  } = useSupabaseAuth();

  const [emailMode, setEmailMode] = useState<EmailMode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleEmailSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = emailMode === "signup"
        ? await signUpWithEmail(email, password, displayName)
        : await signInWithEmail(email, password);
      if (result.error) throw new Error(result.error.message);
      if (emailMode === "signup" && !result.data.session) {
        setNotice("สร้างบัญชีแล้ว กรุณาตรวจสอบอีเมลเพื่อยืนยันบัญชีก่อนเข้าสู่ระบบ");
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogle() {
    setBusy(true);
    setError(null);
    try {
      const result = await signInWithGoogle();
      if (result.error) throw new Error(result.error.message);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  async function handleSendOtp() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await sendPhoneOtp(phone);
      if (result.error) throw new Error(result.error.message);
      setOtpSent(true);
      setNotice("ส่งรหัส OTP แล้ว กรุณากรอกรหัส 6 หลัก");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await verifyPhoneOtp(phone, otp);
      if (result.error) throw new Error(result.error.message);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    setBusy(true);
    setError(null);
    try {
      const result = await signOut();
      if (result.error) throw new Error(result.error.message);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (status === "loading") {
    return (
      <main className="min-h-dvh grid place-items-center bg-[#F5F5F7] text-sm text-[#425466]">
        กำลังตรวจสอบ Supabase session…
      </main>
    );
  }

  if (status === "authenticated" && user) {
    return (
      <ProtectedRoute redirectTo="/auth/supabase-preview">
        <main className="min-h-dvh grid place-items-center bg-[#F5F5F7] px-4 py-10">
          <section className="w-full max-w-lg rounded-2xl border border-[#E3E8EE] bg-white p-7 shadow-sm space-y-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#047857]">Supabase Auth verified</p>
            <h1 className="text-xl font-semibold text-[#0A2540]">เข้าสู่ระบบสำเร็จ</h1>
            <dl className="space-y-2 text-sm text-[#425466]">
              <div><dt className="inline font-medium">User ID: </dt><dd className="inline break-all">{user.id}</dd></div>
              <div><dt className="inline font-medium">Email: </dt><dd className="inline">{user.email || "—"}</dd></div>
              <div><dt className="inline font-medium">Phone: </dt><dd className="inline">{user.phone || "—"}</dd></div>
            </dl>
            <p className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs leading-relaxed text-[#92400E]">
              หน้านี้เป็น Auth preview เท่านั้น ยังไม่เปิด Workspace หรือ API access จนกว่าจะทำ identity mapping และ server authorization migration ครบ
            </p>
            {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
            <button type="button" onClick={() => void handleSignOut()} disabled={busy} className="w-full rounded-lg bg-[#0A2540] px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50">
              {busy ? "กำลังออกจากระบบ…" : "ออกจากระบบ"}
            </button>
          </section>
        </main>
      </ProtectedRoute>
    );
  }

  return (
    <main className="min-h-dvh grid place-items-center bg-[#F5F5F7] px-4 py-10">
      <section className="w-full max-w-md rounded-2xl border border-[#E3E8EE] bg-white p-6 shadow-sm space-y-5">
        <header className="space-y-1 text-center">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#635BFF]">PostDiao · Migration Preview</p>
          <h1 className="text-xl font-semibold text-[#0A2540]">Supabase Authentication</h1>
          <p className="text-xs leading-relaxed text-[#697386]">ทดสอบ Email/Password, Google OAuth และ Phone OTP โดยไม่กระทบ Firebase login เดิม</p>
        </header>

        {(error || sessionError) && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error || sessionError}</p>}
        {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}

        <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#F1F3F6] p-1">
          <button type="button" onClick={() => setEmailMode("signin")} className={`rounded-md px-3 py-2 text-sm font-medium ${emailMode === "signin" ? "bg-white text-[#0A2540] shadow-sm" : "text-[#697386]"}`}>เข้าสู่ระบบ</button>
          <button type="button" onClick={() => setEmailMode("signup")} className={`rounded-md px-3 py-2 text-sm font-medium ${emailMode === "signup" ? "bg-white text-[#0A2540] shadow-sm" : "text-[#697386]"}`}>สมัครสมาชิก</button>
        </div>

        <form onSubmit={(event) => void handleEmailSubmit(event)} className="space-y-3">
          {emailMode === "signup" && (
            <label className="block space-y-1 text-xs font-medium text-[#425466]">
              ชื่อที่แสดง
              <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} autoComplete="name" className="w-full rounded-lg border border-[#D8DEE6] px-3 py-2.5 text-sm outline-none focus:border-[#635BFF]" />
            </label>
          )}
          <label className="block space-y-1 text-xs font-medium text-[#425466]">
            Email
            <input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" className="w-full rounded-lg border border-[#D8DEE6] px-3 py-2.5 text-sm outline-none focus:border-[#635BFF]" />
          </label>
          <label className="block space-y-1 text-xs font-medium text-[#425466]">
            Password
            <input type="password" required minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={emailMode === "signup" ? "new-password" : "current-password"} className="w-full rounded-lg border border-[#D8DEE6] px-3 py-2.5 text-sm outline-none focus:border-[#635BFF]" />
          </label>
          <button type="submit" disabled={busy} className="w-full rounded-lg bg-[#635BFF] px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50">
            {busy ? "กำลังดำเนินการ…" : emailMode === "signup" ? "สร้างบัญชีด้วย Email" : "เข้าสู่ระบบด้วย Email"}
          </button>
        </form>

        <div className="relative text-center text-[11px] text-[#9AA5B1]"><span className="bg-white px-2">หรือ</span><div className="absolute inset-x-0 top-1/2 -z-0 border-t border-[#E3E8EE]" /></div>

        <button type="button" onClick={() => void handleGoogle()} disabled={busy} className="w-full rounded-lg border border-[#D8DEE6] px-4 py-2.5 text-sm font-medium text-[#0A2540] disabled:opacity-50">
          ดำเนินการต่อด้วย Google
        </button>

        <div className="space-y-2 border-t border-[#EEF1F4] pt-4">
          <label className="block space-y-1 text-xs font-medium text-[#425466]">
            เบอร์โทรศัพท์ (E.164)
            <input type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+66812345678" autoComplete="tel" className="w-full rounded-lg border border-[#D8DEE6] px-3 py-2.5 text-sm outline-none focus:border-[#635BFF]" />
          </label>
          {!otpSent ? (
            <button type="button" onClick={() => void handleSendOtp()} disabled={busy || !phone.trim()} className="w-full rounded-lg border border-[#D8DEE6] px-4 py-2.5 text-sm font-medium text-[#0A2540] disabled:opacity-50">
              ส่ง Phone OTP
            </button>
          ) : (
            <form onSubmit={(event) => void handleVerifyOtp(event)} className="space-y-2">
              <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="รหัส 6 หลัก" className="w-full rounded-lg border border-[#D8DEE6] px-3 py-2.5 text-sm outline-none focus:border-[#635BFF]" />
              <button type="submit" disabled={busy || otp.length !== 6} className="w-full rounded-lg border border-[#D8DEE6] px-4 py-2.5 text-sm font-medium text-[#0A2540] disabled:opacity-50">
                ยืนยัน OTP
              </button>
              <button type="button" onClick={() => { setOtpSent(false); setOtp(""); }} disabled={busy} className="w-full text-xs text-[#697386] underline">เปลี่ยนเบอร์โทรศัพท์</button>
            </form>
          )}
        </div>

        <p className="text-[11px] leading-relaxed text-[#9AA5B1]">เส้นทางทดสอบนี้แยกจาก Firebase Auth เดิม และจะไม่เปิดสิทธิ์เข้า Workspace</p>
      </section>
    </main>
  );
}
