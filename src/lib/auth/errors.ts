import { sanitizeErrorCode } from './diagnostics';

/**
 * Normalize Thai local phone numbers (e.g. 081-234-5678) into E.164 (+66812345678).
 * Numbers already starting with '+' are cleaned of spaces/hyphens and kept as-is.
 */
export function normalizePhoneNumberToE164(rawInput: string): string {
  const cleaned = rawInput.trim().replace(/[\s\-()]/g, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('+')) {
    return cleaned;
  }
  if (cleaned.startsWith('0') && cleaned.length >= 9 && cleaned.length <= 10) {
    return `+66${cleaned.slice(1)}`;
  }
  if (cleaned.startsWith('66') && cleaned.length >= 10 && cleaned.length <= 11) {
    return `+${cleaned}`;
  }
  return `+${cleaned}`;
}

export function mapFirebaseAuthErrorToThai(err: unknown): string {
  const code = sanitizeErrorCode(err) ?? '';
  const rawMessage = err instanceof Error ? err.message : String(err ?? '');

  // Firebase App Check & reCAPTCHA errors (handles trailing-period SDK codes like
  // "auth/firebase-app-check-token-is-invalid." normalized to "auth/firebase-app-check-token-is-invalid")
  if (
    code === 'auth/firebase-app-check-token-is-invalid' ||
    code === 'auth/app-check-token-is-invalid' ||
    code === 'auth/missing-app-check-token' ||
    code.startsWith('appCheck/') ||
    /app.?check/i.test(rawMessage)
  ) {
    return `การยืนยันความปลอดภัย Firebase App Check ไม่ผ่าน (${code || 'appCheck/invalid'}) กรุณาปิดตัวบล็อกโฆษณา/ตัวบล็อกสคริปต์ของ Google แล้วรีเฟรชหน้าเพื่อลองใหม่`;
  }

  // Redirect & storage-partitioning errors
  if (
    code === 'auth/missing-initial-state' ||
    code === 'storage/session-storage-lost'
  ) {
    return `เบราว์เซอร์ล้างสถานะชั่วคราว (sessionStorage) ระหว่างสลับหน้าไป Google (${code}) กรุณาเปิดผ่านแอป Chrome ปกติ (ไม่ใช่แท็บในแอปแชทหรือโหมดไม่ระบุตัวตน) แล้วลองใหม่`;
  }
  if (code === 'auth/redirect-returned-no-user') {
    return `กลับมาจากหน้า Google แล้วแต่ไม่พบสถานะการเข้าสู่ระบบ (${code}) กรุณากดลองใหม่อีกครั้งหรือเปิดผ่านแอป Chrome ปกติ`;
  }
  if (code === 'auth/redirect-timeout') {
    return `การยืนยันตัวตนจาก Google ใช้เวลานานเกินกำหนด (${code}) กรุณาตรวจสอบอินเทอร์เน็ตและลองใหม่อีกครั้ง`;
  }
  if (
    code === 'auth/redirect-cancelled-by-user' ||
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request'
  ) {
    return `ยกเลิกหน้าต่างเข้าสู่ระบบ Google แล้ว (${code}) กรุณากดลองใหม่อีกครั้ง`;
  }
  if (code === 'auth/redirect-operation-pending') {
    return `กำลังดำเนินการเข้าสู่ระบบ Google อยู่ กรุณารอสักครู่แล้วลองใหม่ (${code})`;
  }
  if (code === 'auth/popup-blocked') {
    return `เบราว์เซอร์บล็อกหน้าต่างเข้าสู่ระบบ Google (${code}) กรุณาอนุญาตป๊อปอัปหรือกดใช้ปุ่มเข้าสู่ระบบแบบ Redirect ด้านล่าง`;
  }
  if (
    code === 'auth/web-storage-unsupported' ||
    code === 'auth/operation-not-supported-in-this-environment'
  ) {
    return `เบราว์เซอร์นี้ไม่รองรับการจัดเก็บข้อมูลสำหรับเข้าสู่ระบบ (${code}) กรุณาเปิด PostDiao ในแอป Chrome หรือ Safari ปกติ`;
  }
  if (code === 'auth/embedded-webview-unsupported') {
    return `Google ไม่อนุญาตให้เข้าสู่ระบบผ่านเบราว์เซอร์ในแอปแชท (LINE/Facebook/IG) กรุณากดเมนูมุมขวาบนแล้วเลือก “เปิดใน Chrome / Safari” (${code})`;
  }
  if (code === 'auth/unauthorized-domain') {
    return `โดเมนนี้ยังไม่ได้รับอนุญาตใน Firebase Authentication (${code}) กรุณาเปิดผ่าน https://postdiao.web.app`;
  }
  if (
    code === 'auth/account-exists-with-different-credential' ||
    code === 'auth/credential-already-in-use'
  ) {
    return `อีเมลนี้ถูกผูกกับวิธีเข้าสู่ระบบอื่นแล้ว (${code}) กรุณาเข้าสู่ระบบด้วยวิธีที่เคยสมัครไว้`;
  }

  // Email/Password errors
  if (code === 'auth/invalid-email') {
    return `รูปแบบอีเมลไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง (${code})`;
  }
  if (code === 'auth/user-disabled') {
    return `บัญชีนี้ถูกระงับการใช้งาน กรุณาติดต่อผู้ดูแลระบบ (${code})`;
  }
  if (code === 'auth/user-not-found' || code === 'auth/wrong-password') {
    return `อีเมลหรือรหัสผ่านไม่ถูกต้อง กรุณาตรวจสอบแล้วลองใหม่ (${code})`;
  }
  if (code === 'auth/invalid-credential') {
    return `ข้อมูลยืนยันตัวตนไม่ถูกต้องหรือหมดอายุแล้ว (${code}) กรุณาลองเข้าสู่ระบบใหม่อีกครั้ง`;
  }
  if (code === 'auth/email-already-in-use') {
    return `อีเมลนี้ถูกใช้งานแล้ว กรุณาเปลี่ยนไปหน้า “เข้าสู่ระบบ” หรือใช้อีเมลอื่น (${code})`;
  }
  if (code === 'auth/weak-password') {
    return `รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร (${code})`;
  }
  if (code === 'auth/missing-password') {
    return `กรุณากรอกรหัสผ่าน (${code})`;
  }

  // Phone Authentication & Firebase MFA errors
  if (code === 'auth/invalid-phone-number' || code === 'auth/missing-phone-number') {
    return `รูปแบบเบอร์โทรศัพท์ไม่ถูกต้อง (ตัวอย่าง: 0812345678 หรือ +66812345678) (${code})`;
  }
  if (code === 'auth/invalid-verification-code') {
    return `รหัสยืนยัน 6 หลักไม่ถูกต้อง กรุณาตรวจสอบรหัส OTP หรือรหัสจากแอป Authenticator อีกครั้ง (${code})`;
  }
  if (code === 'auth/code-expired') {
    return `รหัสยืนยันหมดอายุแล้ว กรุณาขอรหัสใหม่หรือกรอกรหัสล่าสุดอีกครั้ง (${code})`;
  }
  if (code === 'auth/multi-factor-auth-required') {
    return `บัญชีนี้เปิดการยืนยันตัวตน 2 ขั้นตอน (Firebase MFA) กรุณายืนยันรหัสเพื่อเข้าสู่ระบบ (${code})`;
  }
  if (code === 'auth/invalid-multi-factor-session' || code === 'auth/missing-multi-factor-session') {
    return `เซสชันการยืนยัน MFA หมดอายุหรือไม่สมบูรณ์ กรุณากดเข้าสู่ระบบใหม่อีกครั้ง (${code})`;
  }
  if (code === 'auth/multi-factor-info-not-found') {
    return `ไม่พบปัจจัยยืนยันตัวตน MFA ที่เลือกในบัญชีนี้ กรุณาลองเข้าสู่ระบบใหม่อีกครั้ง (${code})`;
  }
  if (code === 'auth/mfa-unsupported-factor') {
    return `บัญชีนี้ต้องยืนยัน Firebase MFA แต่ไม่พบปัจจัยยืนยันตัวตน (SMS หรือ TOTP) ที่รองรับ กรุณาติดต่อผู้ดูแลระบบ (${code})`;
  }
  if (code === 'auth/user-token-expired') {
    return `เซสชันการเข้าสู่ระบบหมดอายุหรือถูกเพิกถอนจากเซิร์ฟเวอร์ กรุณาเข้าสู่ระบบใหม่อีกครั้ง (${code})`;
  }
  if (code === 'auth/quota-exceeded') {
    return `โควตาการส่งคำขอชั่วคราวเต็มแล้ว กรุณาลองใหม่ภายหลัง (${code})`;
  }
  if (code === 'auth/captcha-check-failed') {
    return `การตรวจสอบ reCAPTCHA ไม่ผ่าน กรุณารีเฟรชหน้าแล้วลองใหม่ (${code})`;
  }
  if (code === 'auth/billing-not-enabled') {
    return `การส่ง SMS OTP จริงต้องเปิดใช้งาน Blaze Plan ในโปรเจกต์ Firebase (${code})`;
  }

  // API key / Referrer / Network / Common errors
  if (
    code.startsWith('auth/requests-from-referer-') ||
    code === 'auth/api-key-not-valid' ||
    code === 'auth/invalid-api-key' ||
    rawMessage.includes('requests-from-referer')
  ) {
    return `API Key ถูกจำกัดสิทธิ์โดเมน (HTTP Referrer) ใน Google Cloud Console (${code || 'auth/api-key-not-valid'})`;
  }
  if (code === 'auth/too-many-requests') {
    return `มีการลองเข้าสู่ระบบหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่อีกครั้ง (${code})`;
  }
  if (code === 'auth/network-request-failed') {
    return `ไม่สามารถเชื่อมต่อเครือข่ายเพื่อเข้าสู่ระบบได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่ (${code})`;
  }
  if (code === 'auth/operation-not-allowed') {
    return `วิธีเข้าสู่ระบบนี้ยังไม่ได้เปิดใช้งานใน Firebase Authentication ของโปรเจกต์ postdiao (${code})`;
  }
  if (code === 'auth/internal-error' || rawMessage.includes('auth/internal-error')) {
    return `ระบบ Firebase Authentication ปฏิเสธการเข้าสู่ระบบ (${code || 'auth/internal-error'}) กรุณาตรวจสอบ App Check หรือ Authorized Domains แล้วลองใหม่`;
  }

  return code && code !== 'unknown'
    ? `ไม่สามารถเข้าสู่ระบบได้ในขณะนี้ (${code}) กรุณาลองใหม่อีกครั้ง`
    : 'ไม่สามารถเข้าสู่ระบบได้ในขณะนี้ (unknown) กรุณาลองใหม่อีกครั้ง';
}
