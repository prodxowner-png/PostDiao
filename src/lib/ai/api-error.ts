export type GeminiErrorActionType = 'retry' | 'billing' | 'dismiss';

export interface GeminiErrorPresentation {
  id: string;
  status: number;
  code?: string;
  severity: 'error' | 'warning';
  title: string;
  message: string;
  instruction: string;
  actionType: GeminiErrorActionType;
  actionLabel?: string;
  retryable: boolean;
  endpoint?: string;
  timestamp: number;
  onRetry?: () => void;
}

export interface ApiErrorInput {
  status: number;
  code?: string;
  serverMessage?: string;
  endpoint?: string;
  onRetry?: () => void;
}

export class ApiHttpError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly endpoint?: string;

  constructor(message: string, status: number, code?: string, endpoint?: string) {
    super(message);
    this.name = 'ApiHttpError';
    this.status = status;
    this.code = code;
    this.endpoint = endpoint;
  }
}

export function isGeminiApiUrl(url?: string | null): boolean {
  if (!url) return false;
  const lower = url.toLowerCase();
  return (
    lower.includes('/api/ai/') ||
    lower.endsWith('/api/ai') ||
    lower.includes('generativelanguage.googleapis.com')
  );
}

function isCleanThaiMessage(raw?: string | null): raw is string {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 320) return false;
  const hasThai = /[\u0E00-\u0E7F]/.test(trimmed);
  const looksTechnical =
    trimmed.includes('{') ||
    trimmed.includes('<!') ||
    /<html/i.test(trimmed) ||
    /\b(syntaxerror|typeerror|unexpected token|fetch failed|econnreset|etimedout|stack)\b/i.test(
      trimmed
    );
  return hasThai && !looksTechnical;
}

function makeErrorId(): string {
  return `api_err_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function normalizeEndpoint(endpoint?: string): string | undefined {
  if (!endpoint) return undefined;
  const trimmed = endpoint.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed, 'http://localhost');
    return parsed.pathname || trimmed;
  } catch {
    return trimmed;
  }
}

/**
 * Maps any 4xx/5xx Gemini API HTTP response (and error codes) into a clear,
 * user-friendly Thai title, explanation, and actionable instruction.
 */
export function formatGeminiApiError(input: ApiErrorInput): GeminiErrorPresentation {
  const status = Number.isFinite(input.status) ? input.status : 500;
  const code = (input.code ?? '').trim().toLowerCase() || undefined;
  const cleanServerMsg = isCleanThaiMessage(input.serverMessage) ? input.serverMessage.trim() : null;
  const timestamp = Date.now();
  const base = {
    id: makeErrorId(),
    status,
    code,
    endpoint: normalizeEndpoint(input.endpoint),
    timestamp,
    onRetry: input.onRetry,
  };

  if (code === 'gemini_api_key_missing') {
    return {
      ...base,
      severity: 'warning',
      title: 'ยังไม่ได้ตั้งค่าคีย์ Gemini AI',
      message:
        cleanServerMsg ??
        'ระบบยังไม่พบคีย์ GEMINI_API_KEY ในสภาพแวดล้อมปัจจุบัน จึงไม่สามารถเรียกสร้างแคปชันอัตโนมัติได้',
      instruction:
        'ไปที่ Settings > Secrets แล้วเพิ่มตัวแปร GEMINI_API_KEY จากนั้นรีเฟรชหน้าเว็บ (ระหว่างนี้คุณสามารถพิมพ์แคปชันด้วยตนเองได้ตามปกติ)',
      actionType: 'dismiss',
      retryable: false,
    };
  }

  if (status === 402 || code === 'subscription_expired' || code === 'ai_quota_exceeded') {
    return {
      ...base,
      severity: 'warning',
      title: 'โควตา AI เต็มหรือแพ็กเกจหมดอายุ',
      message:
        cleanServerMsg ??
        'สิทธิ์การใช้งาน Gemini AI ของพื้นที่ทำงานนี้ครบกำหนดแล้ว',
      instruction:
        'กดปุ่ม "ดูแพ็กเกจ" เพื่ออัปเกรดหรือต่ออายุแพ็กเกจ หรือพิมพ์แก้ไขแคปชันเองในช่องด้านล่างได้ทันที',
      actionType: 'billing',
      actionLabel: 'ดูแพ็กเกจ',
      retryable: false,
    };
  }

  if (status === 400) {
    return {
      ...base,
      severity: 'warning',
      title: 'ข้อมูลสำหรับสร้างแคปชันยังไม่ครบถ้วน',
      message:
        cleanServerMsg ??
        'รายละเอียดสินค้าที่ส่งไปยัง Gemini AI ไม่ถูกต้องหรือสั้นเกินไป',
      instruction:
        'กรุณากรอกรายละเอียดสินค้าอย่างน้อย 2 ตัวอักษร (ไม่เกิน 2,000 ตัวอักษร) แล้วกดสร้างแคปชันอีกครั้ง',
      actionType: 'dismiss',
      retryable: false,
    };
  }

  if (status === 401 || status === 403 || code === 'gemini_api_key_invalid') {
    return {
      ...base,
      severity: 'error',
      title: 'ไม่สามารถยืนยันสิทธิ์เชื่อมต่อ Gemini AI ได้',
      message:
        cleanServerMsg ??
        'คีย์เชื่อมต่อ Gemini AI ไม่ถูกต้องหรือไม่มีสิทธิ์เรียกใช้งานโมเดลนี้',
      instruction:
        'ตรวจสอบค่า GEMINI_API_KEY ใน Settings > Secrets ให้ถูกต้องและยังไม่หมดอายุ แล้วรีโหลดหน้าเว็บอีกครั้ง',
      actionType: 'dismiss',
      retryable: false,
    };
  }

  if (status === 404 || code === 'gemini_model_not_found') {
    return {
      ...base,
      severity: 'error',
      title: 'ไม่พบโมเดล Gemini AI ที่กำหนดไว้',
      message:
        cleanServerMsg ??
        'ระบบไม่สามารถเรียกใช้ชื่อโมเดล Gemini AI ที่ตั้งค่าไว้ได้',
      instruction:
        'ตรวจสอบตัวแปร GEMINI_MODEL ใน Settings > Secrets หรือปล่อยว่างไว้เพื่อใช้โมเดลมาตรฐานของระบบ แล้วกดลองใหม่',
      actionType: 'retry',
      actionLabel: 'ลองใหม่อีกครั้ง',
      retryable: true,
    };
  }

  if (status === 429 || code === 'gemini_quota_exceeded') {
    return {
      ...base,
      severity: 'warning',
      title: 'เรียกใช้งาน Gemini AI ถี่เกินไปชั่วคราว',
      message:
        cleanServerMsg ??
        'โควตาการเรียกใช้งาน Gemini AI ต่อนาทีเต็มชั่วคราว',
      instruction:
        'กรุณารอประมาณ 15–30 วินาที แล้วกดปุ่ม "ลองใหม่อีกครั้ง" หรือพิมพ์แคปชันด้วยตนเองได้ทันทีโดยไม่สะดุด',
      actionType: 'retry',
      actionLabel: 'ลองใหม่อีกครั้ง',
      retryable: true,
    };
  }

  if (status === 408 || status === 504 || code === 'gemini_timeout') {
    return {
      ...base,
      severity: 'warning',
      title: 'การเชื่อมต่อ Gemini AI ใช้เวลานานเกินกำหนด',
      message:
        cleanServerMsg ??
        'เซิร์ฟเวอร์ Gemini AI ตอบกลับช้ากว่าปกติ ระบบจึงยกเลิกคำขอเพื่อไม่ให้หน้าจอค้าง',
      instruction:
        'กด "ลองใหม่อีกครั้ง" หรือลองย่อรายละเอียดสินค้าให้กระชับขึ้นเล็กน้อยเพื่อให้ AI ประมวลผลได้เร็วขึ้น',
      actionType: 'retry',
      actionLabel: 'ลองใหม่อีกครั้ง',
      retryable: true,
    };
  }

  if (status === 503 || code === 'gemini_unavailable') {
    return {
      ...base,
      severity: 'error',
      title: 'ระบบ Gemini AI มีผู้ใช้งานหนาแน่นชั่วคราว',
      message:
        cleanServerMsg ??
        'บริการ Gemini AI ไม่สามารถให้บริการได้ชั่วคราวในขณะนี้',
      instruction:
        'รอประมาณ 10–15 วินาทีแล้วกด "ลองใหม่อีกครั้ง" ระหว่างนี้คุณยังสามารถแก้ไขแคปชันและโพสต์ได้ตามปกติ',
      actionType: 'retry',
      actionLabel: 'ลองใหม่อีกครั้ง',
      retryable: true,
    };
  }

  if (status >= 500) {
    return {
      ...base,
      severity: 'error',
      title: 'เซิร์ฟเวอร์ Gemini AI ขัดข้องชั่วคราว',
      message:
        cleanServerMsg ??
        'เกิดข้อผิดพลาดฝั่งเซิร์ฟเวอร์ระหว่างสร้างแคปชันด้วย Gemini AI',
      instruction:
        'กด "ลองใหม่อีกครั้ง" หรือรีเฟรชหน้าเว็บ หากยังพบปัญหาสามารถพิมพ์แคปชันด้วยตนเองและเผยแพร่ต่อได้ทันที',
      actionType: 'retry',
      actionLabel: 'ลองใหม่อีกครั้ง',
      retryable: true,
    };
  }

  // Fallback for other 4xx statuses
  return {
    ...base,
    severity: 'warning',
    title: 'คำขอไปยัง Gemini AI ไม่สำเร็จ',
    message:
      cleanServerMsg ??
      'ไม่สามารถประมวลผลคำขอสร้างแคปชันได้ในขณะนี้',
    instruction:
      'ตรวจสอบข้อมูลที่กรอกแล้วลองใหม่อีกครั้ง หรือพิมพ์แคปชันด้วยตนเองได้ทันที',
    actionType: 'retry',
    actionLabel: 'ลองใหม่อีกครั้ง',
    retryable: true,
  };
}

type ApiErrorListener = (error: GeminiErrorPresentation) => void;

const listeners = new Set<ApiErrorListener>();
let lastSignature = '';
let lastEmittedAt = 0;

/**
 * Centralized event bus for reporting Gemini API 4xx/5xx errors to APIErrorToast.
 * Deduplicates identical status+code+endpoint emissions within 1.5s unless an
 * enriched `onRetry` callback is provided to upgrade the toast action.
 */
export function emitGeminiApiError(input: ApiErrorInput): GeminiErrorPresentation {
  const presentation = formatGeminiApiError(input);
  const now = Date.now();
  const signature = `${presentation.status}|${presentation.code ?? ''}|${presentation.endpoint ?? ''}`;

  if (signature === lastSignature && now - lastEmittedAt < 1500 && !input.onRetry) {
    return presentation;
  }

  lastSignature = signature;
  lastEmittedAt = now;

  for (const listener of listeners) {
    listener(presentation);
  }
  return presentation;
}

export function subscribeGeminiApiErrors(listener: ApiErrorListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resetGeminiApiErrorDedupForTests(): void {
  lastSignature = '';
  lastEmittedAt = 0;
}
