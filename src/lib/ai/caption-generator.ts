import { GoogleGenAI, ThinkingLevel, Type, type Schema } from '@google/genai';
import { z } from 'zod';
import type { GeneratedCaptionsResult } from '../types';
import { getRuntimeSecretSync } from '../security/runtime-secrets';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
export const FALLBACK_GEMINI_MODEL = 'gemini-3.5-flash-lite';

const MODEL_ALIAS_MAP: Record<string, string> = {
  'gemini flash': 'gemini-3.8-flash',
  'gemini 3.8 flash': 'gemini-3.8-flash',
  'gemini 4 flash': 'gemini-3.8-flash',
  'gemini hydrogen': 'gemini-4-hydrogen',
  'gemini 4 hydrogen': 'gemini-4-hydrogen',
  'gemini lite': 'gemini-3.5-flash-lite',
  'flash lite': 'gemini-3.5-flash-lite',
  'gemini 3.5 flash lite': 'gemini-3.5-flash-lite',
  'gemini pro': 'gemini-4-neon',
  'gemini 4': 'gemini-4-neon',
  'gemini neon': 'gemini-4-neon',
  'gemini 4 neon': 'gemini-4-neon',
  'gemini carbon': 'gemini-4-carbon',
  'gemini 4 carbon': 'gemini-4-carbon',
  'gemini argon': 'gemini-4-argon',
  'gemini 4 argon': 'gemini-4-argon',
};

const PAID_ONLY_MODELS = new Set([
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-4-argon',
]);

const DEPRECATED_OR_INVALID_MODELS = new Set([
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-pro',
  'gemini-2.0-flash',
  'gemini-2.0-pro',
  'gemini-2.0-flash-thinking',
  'gemini-3.1-flash-lite',
]);

const VALID_MODEL_ID_REGEX = /^[a-z0-9][a-z0-9._-]{2,80}$/;

export function resolveGeminiModelName(envModel?: string | null): string {
  const trimmed = (envModel ?? '').trim().replace(/^models\//i, '');
  if (!trimmed) {
    return DEFAULT_GEMINI_MODEL;
  }

  const normalizedAliasKey = trimmed.toLowerCase().replace(/[-_\s]+/g, ' ').trim();
  const candidate = (MODEL_ALIAS_MAP[normalizedAliasKey] ?? trimmed).toLowerCase();

  // Keep generation on generally available Flash models; unknown/legacy IDs
  // resolve to the stable primary model instead of failing at request time.
  if (
    DEPRECATED_OR_INVALID_MODELS.has(candidate) ||
    PAID_ONLY_MODELS.has(candidate) ||
    !VALID_MODEL_ID_REGEX.test(candidate)
  ) {
    return DEFAULT_GEMINI_MODEL;
  }

  return candidate;
}

const PLACEHOLDER_API_KEYS = new Set([
  'MY_GEMINI_API_KEY',
  'YOUR_GEMINI_API_KEY',
  'GEMINI_API_KEY',
  'REPLACE_ME',
]);

export function isGeminiApiKeyConfigured(apiKey?: string | null): boolean {
  const trimmed = (apiKey ?? '').trim();
  if (!trimmed || trimmed.length < 10) {
    return false;
  }
  return !PLACEHOLDER_API_KEYS.has(trimmed.toUpperCase());
}

export interface GeminiRuntimeStatus {
  apiKeyConfigured: boolean;
  configuredModel: string | null;
  resolvedModel: string;
  modelAdjusted: boolean;
  missingKeyMessage: string | null;
}

export function getGeminiRuntimeStatus(
  env: Record<string, string | undefined> = process.env
): GeminiRuntimeStatus {
  const effectiveKey =
    env === process.env
      ? getRuntimeSecretSync('GEMINI_API_KEY') ?? env.GEMINI_API_KEY
      : env.GEMINI_API_KEY;
  const apiKeyConfigured = isGeminiApiKeyConfigured(effectiveKey);
  const rawModel = env.GEMINI_MODEL?.trim() || null;
  const resolvedModel = resolveGeminiModelName(rawModel);
  const modelAdjusted = Boolean(rawModel && rawModel !== resolvedModel);

  return {
    apiKeyConfigured,
    configuredModel: rawModel,
    resolvedModel,
    modelAdjusted,
    missingKeyMessage: apiKeyConfigured
      ? null
      : 'ยังไม่ได้ตั้งค่า GEMINI_API_KEY ในสภาพแวดล้อมปัจจุบัน กรุณาตรวจสอบใน Settings > Secrets',
  };
}

export function logGeminiStartupCheck(
  env: Record<string, string | undefined> = process.env
): GeminiRuntimeStatus {
  const status = getGeminiRuntimeStatus(env);
  if (!status.apiKeyConfigured) {
    console.warn(
      '[PostDiao][System Log] GEMINI_API_KEY is missing or still a placeholder. Gemini AI caption generation is disabled until configured in Settings > Secrets.'
    );
  } else if (status.modelAdjusted && status.configuredModel) {
    console.info(
      `[PostDiao][System Log] Gemini AI ready (GEMINI_API_KEY configured). Normalized GEMINI_MODEL "${status.configuredModel}" -> "${status.resolvedModel}".`
    );
  } else {
    console.info(
      `[PostDiao][System Log] Gemini AI ready (GEMINI_API_KEY configured, model: "${status.resolvedModel}").`
    );
  }
  return status;
}

export class GeminiCaptionError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 503, code = 'gemini_error') {
    super(message);
    this.name = 'GeminiCaptionError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export const generateCaptionsInputSchema = z.object({
  productInfo: z
    .string()
    .trim()
    .min(2, 'กรุณากรอกรายละเอียดสินค้าอย่างน้อย 2 ตัวอักษร')
    .max(2000, 'รายละเอียดสินค้าต้องไม่เกิน 2,000 ตัวอักษร'),
  tone: z.enum(['friendly', 'professional', 'urgent_promo', 'storytelling']).default('friendly'),
  targetAudience: z.string().trim().max(300).optional(),
  callToAction: z.string().trim().max(200).optional(),
  targetPlatform: z.enum(['all', 'facebook', 'instagram', 'line']).optional().default('all'),
});

export type GenerateCaptionsInput = z.infer<typeof generateCaptionsInputSchema>;

const generatedCaptionsOutputSchema = z.object({
  facebook: z.object({
    caption: z.string().min(1),
    hashtags: z.array(z.string()).min(1).max(6),
  }),
  instagram: z.object({
    caption: z.string().min(1),
    hashtags: z.array(z.string()).min(1).max(12),
  }),
  line_oa: z.object({
    message: z.string().min(1).max(300),
    button_label: z.string().min(1).max(20),
  }),
});

const responseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    facebook: {
      type: Type.OBJECT,
      properties: {
        caption: {
          type: Type.STRING,
          description:
            'แคปชันสำหรับ Facebook Page อ่านง่ายบนมือถือ แบ่งย่อหน้าเว้นบรรทัดให้ชัดเจน เล่าจุดเด่นและชวนทักแชท/คอมเมนต์',
        },
        hashtags: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'แฮชแท็กภาษาไทย/อังกฤษจำนวน 3 ถึง 5 คำ (ใส่เครื่องหมาย # นำหน้า)',
        },
      },
      required: ['caption', 'hashtags'],
    },
    instagram: {
      type: Type.OBJECT,
      properties: {
        caption: {
          type: Type.STRING,
          description: 'แคปชันสำหรับ Instagram Business กระชับ ชวนมอง โทนทันสมัย เหมาะกับรูปภาพหรือ Reels',
        },
        hashtags: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'แฮชแท็กจำนวน 6 ถึง 10 คำ (ใส่เครื่องหมาย # นำหน้า)',
        },
      },
      required: ['caption', 'hashtags'],
    },
    line_oa: {
      type: Type.OBJECT,
      properties: {
        message: {
          type: Type.STRING,
          description: 'ข้อความสั้นกระชับสำหรับ LINE OA Broadcast ความยาวไม่เกิน 300 ตัวอักษร เข้าประเด็นทันที',
        },
        button_label: {
          type: Type.STRING,
          description: 'ข้อความปุ่ม CTA สั้นกระชับ ไม่เกิน 20 ตัวอักษร เช่น สั่งซื้อเลย',
        },
      },
      required: ['message', 'button_label'],
    },
  },
  required: ['facebook', 'instagram', 'line_oa'],
};

const TONE_LABELS: Record<GenerateCaptionsInput['tone'], string> = {
  friendly: 'เป็นกันเอง อบอุ่น เข้าถึงง่าย เหมือนเจ้าของแบรนด์ไทยมืออาชีพ',
  professional: 'น่าเชื่อถือ มืออาชีพ เน้นคุณภาพและความชัดเจน',
  urgent_promo: 'กระตุ้นการตัดสินใจ เร้าใจ ชวนรีบทักแชท (โดยไม่แต่งโปรโมชันเกินข้อมูลที่ให้)',
  storytelling: 'เล่าเรื่องชวนติดตาม เชื่อมโยงกับปัญหาและความรู้สึกของลูกค้า',
};

const SYSTEM_INSTRUCTION = `คุณคือผู้เชี่ยวชาญด้าน Thai Social Commerce Copywriting ของแพลตฟอร์ม PostDiao
กฎเหล็กที่ห้ามละเมิด:
1. เขียนภาษาไทยที่เป็นธรรมชาติ อ่านลื่นไหลบนหน้าจอมือถือ แบ่งย่อหน้าเว้นบรรทัดอย่างเหมาะสม (ห้ามพิมพ์ตัวอักษร \\n ลงในข้อความ)
2. ห้ามก๊อปปี้ข้อความซ้ำกันระหว่าง Facebook, Instagram และ LINE OA ต้องปรับโครงสร้างและจังหวะการเล่าให้เหมาะกับธรรมชาติของแต่ละแพลตฟอร์ม
3. ห้ามแต่งเติมราคา ส่วนลด ของแถม หรือโปรโมชันที่ไม่ได้ระบุไว้ในข้อมูลสินค้าที่ผู้ใช้ให้มาโดยเด็ดขาด
4. Facebook: เน้นเล่าจุดเด่นชัดเจน อ่านง่าย ชวนทักแชท/คอมเมนต์ พร้อมแฮชแท็ก 3-5 คำ
5. Instagram: กระชับ ทันสมัย ชวนมอง พร้อมแฮชแท็ก 6-10 คำ
6. LINE OA: สั้นกระชับไม่เกิน 300 ตัวอักษร และข้อความปุ่ม (button_label) ไม่เกิน 20 ตัวอักษร`;

const RETRY_DELAYS_MS = [800, 1600] as const;

export function isTransientGeminiError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const lower = raw.toLowerCase();
  return (
    raw.includes('503') ||
    raw.includes('429') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit') ||
    lower.includes('temporarily')
  );
}

function classifyGeminiError(err: unknown): { message: string; statusCode: number; code: string } {
  if (err instanceof GeminiCaptionError) {
    return {
      message: err.message,
      statusCode: err.statusCode,
      code: err.code,
    };
  }

  const raw = err instanceof Error ? err.message : String(err ?? '');
  const lower = raw.toLowerCase();

  if (
    raw.includes('503') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded')
  ) {
    return {
      message: 'ระบบ Gemini AI กำลังมีผู้ใช้งานหนาแน่นชั่วคราว กรุณากดลองใหม่อีกครั้งในอีกสักครู่',
      statusCode: 503,
      code: 'gemini_unavailable',
    };
  }

  if (
    raw.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit')
  ) {
    return {
      message: 'โควตาการเรียกใช้งาน Gemini AI เต็มชั่วคราว กรุณารอสักครู่แล้วลองใหม่อีกครั้ง',
      statusCode: 429,
      code: 'gemini_quota_exceeded',
    };
  }

  if (
    raw.includes('401') ||
    raw.includes('403') ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied') ||
    lower.includes('insufficient authentication scopes') ||
    raw.includes('GEMINI_API_KEY')
  ) {
    return {
      message: 'ยังไม่ได้ตั้งค่าหรือคีย์เชื่อมต่อ Gemini AI ไม่ถูกต้อง กรุณาตรวจสอบ Settings > Secrets',
      statusCode: 503,
      code: 'gemini_api_key_invalid',
    };
  }

  if (
    raw.includes('404') ||
    lower.includes('not_found') ||
    lower.includes('not found') ||
    lower.includes('unexpected model name format')
  ) {
    return {
      message: 'ไม่พบโมเดล Gemini AI ที่กำหนดไว้ กรุณาตรวจสอบค่า GEMINI_MODEL ใน Settings > Secrets',
      statusCode: 503,
      code: 'gemini_model_not_found',
    };
  }

  // Preserve clean internal Thai error messages (allowing safe UI terms like "Gemini AI" or "Settings > Secrets")
  const hasThai = /[\u0E00-\u0E7F]/.test(raw);
  const looksTechnical =
    raw.includes('{') ||
    raw.includes('<!') ||
    lower.includes('<html') ||
    /\b(error|exception|econnreset|etimedout|enotfound|fetch failed|unexpected token|syntaxerror|typeerror)\b/i.test(
      raw
    );
  if (hasThai && !looksTechnical) {
    return {
      message: raw,
      statusCode: 503,
      code: 'gemini_internal_error',
    };
  }

  return {
    message: 'ไม่สามารถสร้างแคปชันด้วย Gemini AI ได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง',
    statusCode: 503,
    code: 'gemini_unknown_error',
  };
}

export function mapGeminiErrorToThai(err: unknown): string {
  return classifyGeminiError(err).message;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

function normalizeHashtags(tags: unknown, max: number, fallback: string[]): string[] {
  const cleaned = Array.isArray(tags)
    ? tags
        .map((item) => String(item ?? '').trim())
        .filter(Boolean)
        .map((tag) => (tag.startsWith('#') ? tag : `#${tag}`))
        .slice(0, max)
    : [];
  const unique = Array.from(new Set(cleaned));
  return unique.length > 0 ? unique : fallback;
}

function canonicalCaptionKey(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

export function ensureUniquePlatformCaptions(
  result: GeneratedCaptionsResult,
  tone: GenerateCaptionsInput['tone'] = 'friendly'
): GeneratedCaptionsResult {
  const cleanText = (val: string) => val.replace(/\\n/g, '\n').trim();

  const fbCaption = cleanText(result.facebook.caption);
  let igCaption = cleanText(result.instagram.caption);
  let lineMessage = cleanText(result.line_oa.message).slice(0, 300);
  const lineButtonLabel = (cleanText(result.line_oa.button_label) || 'ทักแชทเลย').slice(0, 20);

  const fbKey = canonicalCaptionKey(fbCaption);
  const igPrefixByTone: Record<GenerateCaptionsInput['tone'], string> = {
    friendly: 'แวะมาป้ายยาไอเทมที่หลายคนถามถึง',
    professional: 'สรุปจุดเด่นครบจบในโพสต์เดียว',
    urgent_promo: 'ไฮไลต์สำคัญที่ไม่อยากให้พลาด',
    storytelling: 'เบื้องหลังความใส่ใจในทุกดีเทล',
  };

  if (canonicalCaptionKey(igCaption) === fbKey) {
    const firstSentence = igCaption.split(/\n+/)[0]?.trim() || igCaption;
    const restLines = igCaption.split(/\n+/).slice(1).join('\n').trim();
    const formattedBody = restLines ? `${firstSentence}\n\n${restLines}` : firstSentence;
    igCaption = `${igPrefixByTone[tone]} ✨\n\n${formattedBody}`;
  }

  const igKey = canonicalCaptionKey(igCaption);
  const lineKey = canonicalCaptionKey(lineMessage);
  if (lineKey === fbKey || lineKey === igKey) {
    const compactBody = lineMessage
      .replace(/#[^\s#]+/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const ctaSuffix = ` — กด "${lineButtonLabel}" ได้เลย`;
    const maxBodyLen = Math.max(40, 300 - ctaSuffix.length);
    const trimmedBody =
      compactBody.length > maxBodyLen
        ? `${compactBody.slice(0, maxBodyLen - 1).trim()}…`
        : compactBody;
    lineMessage = `${trimmedBody}${ctaSuffix}`.slice(0, 300);
  }

  return {
    facebook: {
      caption: fbCaption,
      hashtags: normalizeHashtags(result.facebook.hashtags, 6, ['#แนะนำสินค้า', '#พร้อมส่ง']),
    },
    instagram: {
      caption: igCaption,
      hashtags: normalizeHashtags(result.instagram.hashtags, 12, [
        '#แนะนำสินค้า',
        '#ของดีบอกต่อ',
        '#พร้อมส่ง',
      ]),
    },
    line_oa: {
      message: lineMessage,
      button_label: lineButtonLabel,
    },
  };
}

const GEMINI_REQUEST_TIMEOUT_MS = 25_000;

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(
        new GeminiCaptionError(
          'การเชื่อมต่อ Gemini AI ใช้เวลานานเกินกำหนด กรุณากดลองใหม่อีกครั้ง',
          504,
          'gemini_timeout'
        )
      );
    }, timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

async function callGeminiModel(
  ai: GoogleGenAI,
  modelName: string,
  userPrompt: string
) {
  const maxAttempts = 3;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const config: {
        systemInstruction: string;
        responseMimeType: string;
        responseSchema: Schema;
        thinkingConfig?: { thinkingLevel: ThinkingLevel };
      } = {
        systemInstruction: SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema,
      };

      if (modelName === 'gemini-3.8-flash' || modelName === 'gemini-3.5-flash-lite') {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
      }

      return await withTimeout(
        ai.models.generateContent({
          model: modelName,
          contents: userPrompt,
          config,
        }),
        GEMINI_REQUEST_TIMEOUT_MS
      );
    } catch (err) {
      const canRetry = isTransientGeminiError(err) && attempt < maxAttempts - 1;
      if (canRetry) {
        const delayMs = RETRY_DELAYS_MS[attempt] ?? 1600;
        await sleep(delayMs);
        continue;
      }
      throw err;
    }
  }
  return undefined;
}

export async function generatePlatformCaptions(
  input: GenerateCaptionsInput
): Promise<GeneratedCaptionsResult> {
  const apiKey = (getRuntimeSecretSync('GEMINI_API_KEY') ?? process.env.GEMINI_API_KEY)?.trim();
  if (!isGeminiApiKeyConfigured(apiKey)) {
    throw new GeminiCaptionError(
      'ยังไม่ได้ตั้งค่า GEMINI_API_KEY ในสภาพแวดล้อมปัจจุบัน กรุณาตรวจสอบใน Settings > Secrets',
      503,
      'gemini_api_key_missing'
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const targetPlatformHint =
    input.targetPlatform && input.targetPlatform !== 'all'
      ? `แพลตฟอร์มเป้าหมายหลักที่ผู้ใช้กำลังแก้ไข: ${
          input.targetPlatform === 'facebook'
            ? 'Facebook Page'
            : input.targetPlatform === 'instagram'
              ? 'Instagram Business'
              : 'LINE OA Broadcast'
        } (ให้ปรับเนื้อหาของแพลตฟอร์มนี้ให้โดดเด่นและเหมาะสมเป็นพิเศษ)`
      : null;

  const userPrompt = [
    `ข้อมูลสินค้า/บริการ:\n${input.productInfo}`,
    `โทนภาษา: ${TONE_LABELS[input.tone]}`,
    input.targetAudience ? `กลุ่มเป้าหมาย: ${input.targetAudience}` : null,
    input.callToAction ? `Call-to-Action ที่ต้องการ: ${input.callToAction}` : null,
    targetPlatformHint,
    `คำสั่งเพิ่มเติม: สร้างทั้ง 3 แพลตฟอร์มพร้อมกันให้มีเอกลักษณ์ต่างกันชัดเจน (Facebook เล่าจุดเด่นชวนคุย+แฮชแท็ก 3-5 คำ, Instagram เปิดหัวชวนมองเว้นบรรทัดโปร่ง+แฮชแท็ก 6-10 คำ, LINE OA บรอดแคสต์สั้นตรงประเด็น <= 300 ตัวอักษร+ปุ่ม <= 20 ตัวอักษร)`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const preferredModel = resolveGeminiModelName(process.env.GEMINI_MODEL);
  const candidateModels = [...new Set([preferredModel, FALLBACK_GEMINI_MODEL])];

  let response;
  let lastError: unknown = null;

  for (const [modelIndex, modelName] of candidateModels.entries()) {
    try {
      response = await callGeminiModel(ai, modelName, userPrompt);
      lastError = null;
      break;
    } catch (err) {
      lastError = err;
      const classified = classifyGeminiError(err);

      // If the configured primary model fails, fall back to the lower-cost Flash-Lite model
      const canFallbackModel = modelIndex < candidateModels.length - 1;
      if (canFallbackModel) {
        continue;
      }

      throw new GeminiCaptionError(classified.message, classified.statusCode, classified.code);
    }
  }

  if (lastError) {
    const classified = classifyGeminiError(lastError);
    throw new GeminiCaptionError(classified.message, classified.statusCode, classified.code);
  }

  const rawText = response?.text;
  if (!rawText) {
    throw new GeminiCaptionError(
      'ไม่สามารถสร้างแคปชันด้วย Gemini AI ได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง',
      503,
      'gemini_empty_response'
    );
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(stripJsonCodeFences(rawText));
  } catch {
    throw new GeminiCaptionError(
      'ไม่สามารถประมวลผลคำตอบจาก Gemini AI ได้ กรุณากดลองใหม่อีกครั้ง',
      503,
      'gemini_invalid_json'
    );
  }

  const cleanText = (val: string) => val.replace(/\\n/g, '\n').trim();

  const validated = generatedCaptionsOutputSchema.safeParse(parsedJson);
  if (validated.success) {
    return ensureUniquePlatformCaptions(validated.data, input.tone);
  }

  const fallbackObj = parsedJson as Partial<GeneratedCaptionsResult>;
  const normalized: GeneratedCaptionsResult = {
    facebook: {
      caption: cleanText(fallbackObj.facebook?.caption ?? '') || input.productInfo,
      hashtags: normalizeHashtags(fallbackObj.facebook?.hashtags, 5, ['#แนะนำสินค้า', '#พร้อมส่ง']),
    },
    instagram: {
      caption: cleanText(fallbackObj.instagram?.caption ?? '') || input.productInfo,
      hashtags: normalizeHashtags(fallbackObj.instagram?.hashtags, 10, [
        '#แนะนำสินค้า',
        '#ของดีบอกต่อ',
        '#พร้อมส่ง',
      ]),
    },
    line_oa: {
      message: (cleanText(fallbackObj.line_oa?.message ?? '') || input.productInfo).slice(0, 300),
      button_label: (cleanText(fallbackObj.line_oa?.button_label ?? 'ทักแชทเลย') || 'ทักแชทเลย').slice(
        0,
        20
      ),
    },
  };
  return generatedCaptionsOutputSchema.parse(
    ensureUniquePlatformCaptions(normalized, input.tone)
  );
}

export const generateTrendingHashtagsInputSchema = z.object({
  productInfo: z
    .string()
    .trim()
    .min(2, 'กรุณากรอกรายละเอียดสินค้าอย่างน้อย 2 ตัวอักษรเพื่อสร้างแฮชแท็ก')
    .max(2000, 'รายละเอียดสินค้าต้องไม่เกิน 2,000 ตัวอักษร'),
  platform: z.enum(['facebook', 'instagram', 'line']).optional().default('instagram'),
});

export type GenerateTrendingHashtagsInput = z.infer<typeof generateTrendingHashtagsInputSchema>;

export interface TrendingHashtagItem {
  tag: string;
  category: 'trending' | 'niche' | 'branded';
}

export interface GeneratedHashtagsResult {
  hashtags: TrendingHashtagItem[];
}

const trendingHashtagsResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    hashtags: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          tag: {
            type: Type.STRING,
            description: 'แฮชแท็กที่กำลังนิยมในไทย/สากล (เริ่มด้วย # และไม่มีช่องว่างภายในแท็ก)',
          },
          category: {
            type: Type.STRING,
            description: 'หมวดหมู่ของแฮชแท็ก: trending, niche หรือ branded',
          },
        },
        required: ['tag', 'category'],
      },
      description: 'รายการแฮชแท็กกำลังมาแรงจำนวน 8 ถึง 12 แฮชแท็กที่เกี่ยวข้องกับสินค้าโดยตรง',
    },
  },
  required: ['hashtags'],
};

const TRENDING_HASHTAGS_SYSTEM_INSTRUCTION = `คุณคือผู้เชี่ยวชาญด้าน Thai Social Commerce SEO & Hashtag Strategy ของแพลตฟอร์ม PostDiao
กฎการสร้างแฮชแท็ก:
1. สร้างแฮชแท็กที่กำลังได้รับความนิยมและมีโอกาสถูกค้นหาสูงในไทยและสากล ผสมผสานระหว่างภาษาไทยและภาษาอังกฤษที่เหมาะกับสินค้า
2. ห้ามมีช่องว่างภายในแฮชแท็ก และต้องขึ้นต้นด้วยเครื่องหมาย # เสมอ
3. จัดกลุ่มแฮชแท็กเป็น 3 ประเภท: trending (คำยอดนิยมกระแสหลัก), niche (คำเฉพาะกลุ่มสินค้าที่ตรงกลุ่มผู้ซื้อ), และ branded (คำกระตุ้นการซื้อ/รีวิว/ไลฟ์สไตล์)
4. จำนวนที่เหมาะสม: 8 ถึง 12 แฮชแท็ก ไม่ซ้ำกัน และเกี่ยวข้องกับข้อมูลสินค้าที่ผู้ใช้ระบุอย่างแม่นยำ`;

export function normalizeTrendingHashtags(rawItems: unknown): TrendingHashtagItem[] {
  if (!Array.isArray(rawItems)) return [];
  const seen = new Set<string>();
  const normalized: TrendingHashtagItem[] = [];

  for (const raw of rawItems) {
    const rawTag =
      typeof raw === 'string'
        ? raw
        : typeof raw === 'object' && raw !== null && 'tag' in raw
          ? String((raw as { tag?: unknown }).tag ?? '')
          : '';
    const cleanedBody = rawTag
      .trim()
      .replace(/^#+/, '')
      .replace(/\s+/g, '')
      .replace(/[^\p{L}\p{M}\p{N}_]/gu, '');
    if (!cleanedBody || cleanedBody.length < 2) continue;

    const formattedTag = `#${cleanedBody}`;
    const dedupeKey = formattedTag.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const rawCat =
      typeof raw === 'object' && raw !== null && 'category' in raw
        ? String((raw as { category?: unknown }).category ?? '').toLowerCase()
        : 'trending';
    const category: TrendingHashtagItem['category'] =
      rawCat === 'niche' || rawCat === 'branded' ? rawCat : 'trending';

    normalized.push({ tag: formattedTag, category });
    if (normalized.length >= 12) break;
  }

  return normalized;
}

export async function generateTrendingHashtags(
  input: GenerateTrendingHashtagsInput
): Promise<GeneratedHashtagsResult> {
  const apiKey = (getRuntimeSecretSync('GEMINI_API_KEY') ?? process.env.GEMINI_API_KEY)?.trim();
  if (!isGeminiApiKeyConfigured(apiKey)) {
    throw new GeminiCaptionError(
      'ยังไม่ได้ตั้งค่า GEMINI_API_KEY ในสภาพแวดล้อมปัจจุบัน กรุณาตรวจสอบใน Settings > Secrets',
      503,
      'gemini_api_key_missing'
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const platformName =
    input.platform === 'facebook'
      ? 'Facebook Page'
      : input.platform === 'line'
        ? 'LINE OA'
        : 'Instagram Business';

  const userPrompt = [
    `รายละเอียดสินค้า/บริการ:\n${input.productInfo}`,
    `แพลตฟอร์มเป้าหมาย: ${platformName}`,
    `กรุณาสร้างแฮชแท็กกำลังมาแรงจำนวน 8-10 แฮชแท็กที่ตรงกับสินค้านี้และช่วยเพิ่มการเข้าถึงบน ${platformName}`,
  ].join('\n\n');

  const preferredModel = resolveGeminiModelName(process.env.GEMINI_MODEL);
  const candidateModels = [...new Set([preferredModel, FALLBACK_GEMINI_MODEL])];

  let response;
  let lastError: unknown = null;

  for (const [modelIndex, modelName] of candidateModels.entries()) {
    try {
      const maxAttempts = 3;
      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        try {
          const config: {
            systemInstruction: string;
            responseMimeType: string;
            responseSchema: Schema;
            thinkingConfig?: { thinkingLevel: ThinkingLevel };
          } = {
            systemInstruction: TRENDING_HASHTAGS_SYSTEM_INSTRUCTION,
            responseMimeType: 'application/json',
            responseSchema: trendingHashtagsResponseSchema,
          };

          if (modelName === 'gemini-3.8-flash' || modelName === 'gemini-3.5-flash-lite') {
            config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
          }

          response = await withTimeout(
            ai.models.generateContent({
              model: modelName,
              contents: userPrompt,
              config,
            }),
            GEMINI_REQUEST_TIMEOUT_MS
          );
          lastError = null;
          break;
        } catch (attemptErr) {
          const canRetry = isTransientGeminiError(attemptErr) && attempt < maxAttempts - 1;
          if (canRetry) {
            await sleep(RETRY_DELAYS_MS[attempt] ?? 1600);
            continue;
          }
          throw attemptErr;
        }
      }
      if (!lastError) break;
    } catch (err) {
      lastError = err;
      const canFallbackModel = modelIndex < candidateModels.length - 1;
      if (canFallbackModel) {
        continue;
      }
      const classified = classifyGeminiError(err);
      throw new GeminiCaptionError(classified.message, classified.statusCode, classified.code);
    }
  }

  if (lastError) {
    const classified = classifyGeminiError(lastError);
    throw new GeminiCaptionError(classified.message, classified.statusCode, classified.code);
  }

  const rawText = response?.text;
  if (!rawText) {
    throw new GeminiCaptionError(
      'ไม่สามารถสร้างแฮชแท็กด้วย Gemini AI ได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง',
      503,
      'gemini_empty_response'
    );
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(stripJsonCodeFences(rawText));
  } catch {
    throw new GeminiCaptionError(
      'ไม่สามารถประมวลผลแฮชแท็กจาก Gemini AI ได้ กรุณากดลองใหม่อีกครั้ง',
      503,
      'gemini_invalid_json'
    );
  }

  const rawHashtags =
    typeof parsedJson === 'object' && parsedJson !== null && 'hashtags' in parsedJson
      ? (parsedJson as { hashtags?: unknown }).hashtags
      : parsedJson;
  const hashtags = normalizeTrendingHashtags(rawHashtags);

  if (hashtags.length === 0) {
    throw new GeminiCaptionError(
      'ไม่พบแฮชแท็กที่เหมาะสมจาก Gemini AI กรุณาลองระบุรายละเอียดสินค้าเพิ่มเติม',
      503,
      'gemini_empty_hashtags'
    );
  }

  return { hashtags };
}
