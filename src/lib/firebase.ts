import { initializeApp } from 'firebase/app';
import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
  ReCaptchaV3Provider,
} from 'firebase/app-check';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const app = initializeApp(firebaseConfig);

// Automatically initialize Firebase App Check if a reCAPTCHA site key is configured
const recaptchaSiteKey = (
  import.meta.env.VITE_FIREBASE_RECAPTCHA_SITE_KEY ||
  firebaseConfig.recaptchaSiteKey ||
  ''
).trim();

if (typeof window !== 'undefined' && recaptchaSiteKey) {
  if (import.meta.env.DEV) {
    (
      self as typeof self & { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean }
    ).FIREBASE_APPCHECK_DEBUG_TOKEN =
      import.meta.env.VITE_APPCHECK_DEBUG_TOKEN || true;
  }
  const useEnterprise =
    import.meta.env.VITE_FIREBASE_RECAPTCHA_ENTERPRISE !== undefined
      ? import.meta.env.VITE_FIREBASE_RECAPTCHA_ENTERPRISE === 'true'
      : Boolean(firebaseConfig.recaptchaEnterprise);
  try {
    initializeAppCheck(app, {
      provider: useEnterprise
        ? new ReCaptchaEnterpriseProvider(recaptchaSiteKey)
        : new ReCaptchaV3Provider(recaptchaSiteKey),
      isTokenAutoRefreshEnabled: true,
    });
  } catch (err) {
    console.warn('App Check initialization skipped:', err);
  }
}

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
auth.languageCode = 'th';

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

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
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code ?? '')
      : '';
  const rawMessage = err instanceof Error ? err.message : String(err ?? '');

  // Google Popup & OAuth errors
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'ยกเลิกหน้าต่างเข้าสู่ระบบ Google แล้ว กรุณากดลองใหม่อีกครั้ง';
  }
  if (code === 'auth/popup-blocked') {
    return 'เบราว์เซอร์บล็อกหน้าต่างเข้าสู่ระบบ Google กรุณาอนุญาตป๊อปอัปหรือเปิดแอปในแท็บ Chrome ปกติ';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'โดเมนนี้ยังไม่ได้รับอนุญาตใน Firebase Authentication กรุณาเปิดผ่านลิงก์หลักของแอปหรือเพิ่มโดเมนใน Firebase Console';
  }
  if (code === 'auth/account-exists-with-different-credential') {
    return 'อีเมลนี้ถูกผูกกับวิธีเข้าสู่ระบบอื่นแล้ว กรุณาเข้าสู่ระบบด้วยวิธีที่เคยสมัครไว้';
  }

  // Email/Password errors
  if (code === 'auth/invalid-email') {
    return 'รูปแบบอีเมลไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง';
  }
  if (code === 'auth/user-disabled') {
    return 'บัญชีนี้ถูกระงับการใช้งาน กรุณาติดต่อผู้ดูแลระบบ';
  }
  if (
    code === 'auth/user-not-found' ||
    code === 'auth/wrong-password' ||
    code === 'auth/invalid-credential'
  ) {
    return 'อีเมลหรือรหัสผ่านไม่ถูกต้อง กรุณาตรวจสอบแล้วลองใหม่';
  }
  if (code === 'auth/email-already-in-use') {
    return 'อีเมลนี้ถูกใช้งานแล้ว กรุณาเปลี่ยนไปหน้า “เข้าสู่ระบบ” หรือใช้อีเมลอื่น';
  }
  if (code === 'auth/weak-password') {
    return 'รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร';
  }
  if (code === 'auth/missing-password') {
    return 'กรุณากรอกรหัสผ่าน';
  }

  // Phone Authentication errors
  if (code === 'auth/invalid-phone-number' || code === 'auth/missing-phone-number') {
    return 'รูปแบบเบอร์โทรศัพท์ไม่ถูกต้อง (ตัวอย่าง: 0812345678 หรือ +66812345678)';
  }
  if (code === 'auth/invalid-verification-code') {
    return 'รหัส OTP ไม่ถูกต้อง กรุณาตรวจสอบรหัส 6 หลักอีกครั้ง';
  }
  if (code === 'auth/code-expired') {
    return 'รหัส OTP หมดอายุแล้ว กรุณากดส่งรหัสใหม่อีกครั้ง';
  }
  if (code === 'auth/quota-exceeded') {
    return 'โควตาการส่ง SMS OTP เกินกำหนดชั่วคราว กรุณาลองใหม่ภายหลัง';
  }
  if (code === 'auth/captcha-check-failed') {
    return 'การตรวจสอบ reCAPTCHA ไม่ผ่าน กรุณารีเฟรชหน้าแล้วลองใหม่';
  }
  if (code === 'auth/billing-not-enabled') {
    return 'การส่ง SMS OTP จริงต้องเปิดใช้งาน Blaze Plan ในโปรเจกต์ Firebase (หรือใช้เบอร์ทดสอบใน Firebase Console → Authentication → Sign-in method → Phone)';
  }

  // Common errors
  if (code === 'auth/too-many-requests') {
    return 'มีการลองเข้าสู่ระบบหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่อีกครั้ง';
  }
  if (code === 'auth/network-request-failed') {
    return 'ไม่สามารถเชื่อมต่อเครือข่ายเพื่อเข้าสู่ระบบได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'วิธีเข้าสู่ระบบนี้ยังไม่ได้เปิดใช้งานใน Firebase Authentication ของโปรเจกต์ postdiao';
  }
  if (
    code === 'auth/firebase-app-check-token-is-invalid' ||
    code === 'auth/app-check-token-is-invalid' ||
    code === 'auth/missing-app-check-token' ||
    rawMessage.includes('app-check-token')
  ) {
    return `การยืนยัน Firebase App Check ไม่ผ่าน (${code || 'app-check'}) กรุณาตรวจสอบว่าโดเมนนี้ได้รับอนุญาตใน reCAPTCHA และเลือกประเภท v3/Enterprise ให้ตรงกับ Firebase Console`;
  }
  if (
    code.startsWith('auth/requests-from-referer-') ||
    code === 'auth/api-key-not-valid' ||
    rawMessage.includes('requests-from-referer')
  ) {
    return `API Key ถูกจำกัดสิทธิ์โดเมน (HTTP Referrer) ใน Google Cloud Console (${code || 'api-key'})`;
  }
  if (code === 'auth/internal-error' || rawMessage.includes('auth/internal-error')) {
    return 'ระบบ Firebase Authentication ปฏิเสธการเข้าสู่ระบบ (กรุณาตรวจสอบ App Check หรือ Authorized Domains ใน Firebase Console แล้วลองใหม่)';
  }
  return code
    ? `ไม่สามารถเข้าสู่ระบบได้ในขณะนี้ (${code}) กรุณาลองใหม่อีกครั้ง`
    : 'ไม่สามารถเข้าสู่ระบบได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง';
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    phoneNumber?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
      phoneNumber?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      phoneNumber: auth.currentUser?.phoneNumber,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
          phoneNumber: provider.phoneNumber,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();
