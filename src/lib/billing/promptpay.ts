import generatePayload from 'promptpay-qr';
import QRCode from 'qrcode';
import { BILLING_PLANS, type PaidPlanCode } from './plans';
import { getSystemSettingValue } from '../admin/store';

const DEFAULT_DEMO_PROMPTPAY_ID = '081-234-5678';
const DEFAULT_DEMO_ACCOUNT_NAME = 'บจก. โพสต์เดียว เทคโนโลยี (บัญชีตัวอย่าง)';
const DEFAULT_OWNER_ADMIN_EMAIL = 'b.b.thodsawat@gmail.com';

export interface PromptPayQrResult {
  planCode: PaidPlanCode;
  planName: string;
  amountThb: number;
  promptPayIdMasked: string;
  accountName: string;
  qrPayload: string;
  qrDataUrl: string;
  isDemoPromptPay: boolean;
}

export function maskPromptPayId(rawId: string): string {
  const digits = rawId.replace(/\D/g, '');
  if (digits.length === 10) {
    return `${digits.slice(0, 3)}-xxx-${digits.slice(6)}`;
  }
  if (digits.length === 13) {
    return `${digits.slice(0, 1)}-xxxx-xxxxx-${digits.slice(10, 12)}-${digits.slice(12)}`;
  }
  return rawId;
}

export function normalizePromptPayId(rawId: string): string {
  const digits = rawId.replace(/\D/g, '');
  if (digits.length === 10 || digits.length === 13 || digits.length === 15) {
    return digits;
  }
  return DEFAULT_DEMO_PROMPTPAY_ID.replace(/\D/g, '');
}

export async function generatePromptPayQrForPlan(params: {
  planCode: PaidPlanCode;
  promptPayId?: string;
  accountName?: string;
}): Promise<PromptPayQrResult> {
  const plan = BILLING_PLANS[params.planCode];
  const settingConfig = getSystemSettingValue<{
    promptpay_id?: string;
    account_name?: string;
    bank_name?: string;
  }>('promptpay_config', {});

  const configuredId = (
    params.promptPayId ??
    process.env.PROMPTPAY_ID ??
    settingConfig?.promptpay_id ??
    ''
  ).trim();
  const configuredName = (
    params.accountName ??
    process.env.PROMPTPAY_ACCOUNT_NAME ??
    settingConfig?.account_name ??
    ''
  ).trim();

  const isDemoPromptPay = configuredId.length === 0;
  const effectiveId = normalizePromptPayId(
    isDemoPromptPay ? DEFAULT_DEMO_PROMPTPAY_ID : configuredId
  );
  const effectiveAccountName = configuredName || DEFAULT_DEMO_ACCOUNT_NAME;

  const qrPayload = generatePayload(effectiveId, { amount: plan.priceThb });
  const qrDataUrl = await QRCode.toDataURL(qrPayload, {
    width: 320,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0F172A',
      light: '#FFFFFF',
    },
  });

  return {
    planCode: params.planCode,
    planName: plan.thaiName,
    amountThb: plan.priceThb,
    promptPayIdMasked: maskPromptPayId(effectiveId),
    accountName: effectiveAccountName,
    qrPayload,
    qrDataUrl,
    isDemoPromptPay,
  };
}

export function parseAdminEmails(rawEnv?: string): string[] {
  const ownerEnv = (process.env.OWNER_EMAIL ?? '').trim();
  const source = (rawEnv ?? process.env.ADMIN_EMAILS ?? '').trim();
  const combined = [source, ownerEnv, DEFAULT_OWNER_ADMIN_EMAIL].filter(Boolean).join(',');
  const parsed = combined
    .split(/[,;\s]+/)
    .map((e) => e.replace(/^['"]+|['"]+$/g, '').trim().toLowerCase())
    .filter((e) => e.length > 3 && e.includes('@') && !e.includes('['));
  return parsed.length > 0 ? Array.from(new Set(parsed)) : [DEFAULT_OWNER_ADMIN_EMAIL.toLowerCase()];
}

export function isAdminEmail(email: string | null | undefined, rawEnv?: string): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  return parseAdminEmails(rawEnv).includes(normalized);
}

export interface SlipOkVerificationResult {
  attempted: boolean;
  verified: boolean;
  slipRef: string | null;
  amountDetected: number | null;
  errorMessage?: string;
}

function isSafeHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function verifySlipWithSlipOK(params: {
  slipImageUrl: string;
  expectedAmountThb: number;
}): Promise<SlipOkVerificationResult> {
  const apiUrl = (process.env.SLIPOK_API_URL ?? '').trim();
  const apiKey = (process.env.SLIPOK_API_KEY ?? '').trim();

  if (!apiUrl || !apiKey) {
    return {
      attempted: false,
      verified: false,
      slipRef: null,
      amountDetected: null,
    };
  }

  if (!isSafeHttpsUrl(apiUrl)) {
    return {
      attempted: true,
      verified: false,
      slipRef: null,
      amountDetected: null,
      errorMessage: 'SLIPOK_API_URL ไม่ถูกต้อง (ต้องเป็น HTTPS ภายนอกเท่านั้น)',
    };
  }

  try {
    const response = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-authorization': apiKey,
      },
      body: JSON.stringify({
        url: params.slipImageUrl.startsWith('https://') ? params.slipImageUrl : undefined,
        data: params.slipImageUrl.startsWith('data:image/') ? params.slipImageUrl : undefined,
        amount: params.expectedAmountThb,
        log: true,
      }),
    });

    const json = (await response.json()) as {
      success?: boolean;
      data?: {
        transRef?: string;
        amount?: number | string;
        success?: boolean;
      };
      message?: string;
    };

    if (!response.ok || !json.success || !json.data?.transRef) {
      return {
        attempted: true,
        verified: false,
        slipRef: null,
        amountDetected: null,
        errorMessage: 'ไม่สามารถตรวจสอบสลิปอัตโนมัติได้ ระบบจะส่งให้ทีมงานตรวจสอบให้ทันที',
      };
    }

    const detected = Number(json.data.amount ?? 0);
    if (!Number.isFinite(detected) || detected < params.expectedAmountThb) {
      return {
        attempted: true,
        verified: false,
        slipRef: String(json.data.transRef),
        amountDetected: Number.isFinite(detected) ? detected : null,
        errorMessage: `ยอดโอนในสลิป (฿${detected.toLocaleString()}) น้อยกว่ายอดแพ็กเกจ (฿${params.expectedAmountThb.toLocaleString()})`,
      };
    }

    return {
      attempted: true,
      verified: true,
      slipRef: String(json.data.transRef).slice(0, 128),
      amountDetected: detected,
    };
  } catch {
    return {
      attempted: true,
      verified: false,
      slipRef: null,
      amountDetected: null,
      errorMessage: 'เชื่อมต่อระบบตรวจสอบสลิปอัตโนมัติไม่สำเร็จ ระบบบันทึกสลิปไว้รอตรวจสอบแล้ว',
    };
  }
}
