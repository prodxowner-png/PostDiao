import { randomUUID } from 'node:crypto';
import { decryptSecret, encryptSecret, maskSecret } from '../security/crypto';
import { logAdminAction } from './audit';
import {
  getFounderPassStats,
  listAllPaymentSlips,
  reviewPaymentSlipRecord,
  setFounderPassApprovedSeats,
} from '../billing/server-store';

export type ProfileRole = 'owner_admin' | 'user';
export type PlanStatus = 'active' | 'expired' | 'suspended' | 'cancelled';

export interface AdminProfileRecord {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  avatar_url: string | null;
  role: ProfileRole;
  plan_id: string;
  plan_status: PlanStatus;
  ai_credits: number;
  is_suspended: boolean;
  created_at: string;
  updated_at: string;
}

export interface AdminPlanRecord {
  id: string;
  name: string;
  price_thb: number;
  billing_cycle: 'monthly' | 'yearly' | 'lifetime' | 'one_time';
  max_seats: number | null;
  seats_claimed: number;
  ai_credits_monthly: number;
  max_posts_monthly: number;
  features: string[];
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface AdminPaymentSlipRecord {
  id: string;
  user_id: string;
  user_email: string;
  user_name: string;
  plan_id: string;
  plan_name: string;
  amount_thb: number;
  slip_image_url: string;
  transfer_ref: string | null;
  note?: string;
  status: 'pending' | 'approved' | 'rejected';
  rejection_reason: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface AdminPromoCodeRecord {
  id: string;
  code: string;
  discount_type: 'percent' | 'fixed';
  discount_value: number;
  max_uses: number | null;
  used_count: number;
  expires_at: string | null;
  is_active: boolean;
  created_at: string;
}

export type PostJobStatus =
  | 'draft'
  | 'scheduled'
  | 'processing'
  | 'published'
  | 'failed'
  | 'cancelled';

export interface AdminPostJobRecord {
  id: string;
  user_id: string;
  user_email: string;
  user_name: string;
  content_text: string;
  media_urls: string[];
  platforms: string[];
  status: PostJobStatus;
  scheduled_at: string | null;
  published_at: string | null;
  error_message: string | null;
  retry_count: number;
  inngest_run_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminAiPromptRecord {
  id: string;
  slug: string;
  name: string;
  platform: 'all' | 'facebook' | 'instagram' | 'tiktok' | 'line_oa';
  system_prompt: string;
  model_primary: string;
  model_fallback: string;
  temperature: number;
  max_tokens: number;
  is_active: boolean;
  updated_at: string;
}

export interface AdminSystemSettingRecord {
  key: string;
  value: Record<string, unknown>;
  description: string;
  updated_at: string;
}

export type AdminSecretCategory = 'ai' | 'line' | 'social' | 'payment' | 'system' | 'other';

export interface InternalSystemSecretRecord {
  id: string;
  key_name: string;
  category: AdminSecretCategory;
  label: string;
  description: string;
  encrypted_value: string | null;
  iv: string | null;
  auth_tag: string | null;
  masked_value: string | null;
  is_secret: boolean;
  is_configured: boolean;
  is_active: boolean;
  last_tested_at: string | null;
  last_test_status: 'untested' | 'passed' | 'failed';
  last_test_message: string | null;
  updated_by: string | null;
  updated_at: string;
}

export interface AdminSystemSecretPublic {
  id: string;
  key_name: string;
  category: AdminSecretCategory;
  label: string;
  description: string;
  masked_value: string | null;
  is_secret: boolean;
  is_configured: boolean;
  is_active: boolean;
  env_fallback_present: boolean;
  last_tested_at: string | null;
  last_test_status: 'untested' | 'passed' | 'failed';
  last_test_message: string | null;
  updated_at: string;
}

const isoAgo = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
const isoFuture = (daysAhead: number) =>
  new Date(Date.now() + daysAhead * 24 * 3600_000).toISOString();

// 1. PROFILES STORE
const profilesStore = new Map<string, AdminProfileRecord>([
  [
    'prof_owner_admin',
    {
      id: 'prof_owner_admin',
      email: 'b.b.thodsawat@gmail.com',
      full_name: 'คุณทศวรรษ (Owner Admin)',
      phone: '081-234-5678',
      avatar_url: null,
      role: 'owner_admin',
      plan_id: 'founder_pass',
      plan_status: 'active',
      ai_credits: 9999,
      is_suspended: false,
      created_at: isoAgo(4320),
      updated_at: isoAgo(30),
    },
  ],
  [
    'demo_owner_1',
    {
      id: 'demo_owner_1',
      email: 'contact@baanbotanica.th',
      full_name: 'ร้าน Baan Botanica TH',
      phone: '089-456-7890',
      avatar_url: null,
      role: 'user',
      plan_id: 'founder_pass',
      plan_status: 'active',
      ai_credits: 480,
      is_suspended: false,
      created_at: isoAgo(2880),
      updated_at: isoAgo(60),
    },
  ],
  [
    'demo_owner_2',
    {
      id: 'demo_owner_2',
      email: 'owner@matchacraft.th',
      full_name: 'ร้าน Matcha Craft BKK',
      phone: '086-111-2233',
      avatar_url: null,
      role: 'user',
      plan_id: 'free',
      plan_status: 'active',
      ai_credits: 10,
      is_suspended: false,
      created_at: isoAgo(1440),
      updated_at: isoAgo(45),
    },
  ],
  [
    'prof_velvet_bag',
    {
      id: 'prof_velvet_bag',
      email: 'hello@velvetleather.co.th',
      full_name: 'Velvet Leather Studio',
      phone: '082-888-9900',
      avatar_url: null,
      role: 'user',
      plan_id: 'pro_monthly',
      plan_status: 'active',
      ai_credits: 350,
      is_suspended: false,
      created_at: isoAgo(2160),
      updated_at: isoAgo(120),
    },
  ],
]);

// 2. PLANS STORE
const plansStore = new Map<string, AdminPlanRecord>([
  [
    'free',
    {
      id: 'free',
      name: 'Free Trial (ทดลองใช้)',
      price_thb: 0,
      billing_cycle: 'monthly',
      max_seats: null,
      seats_claimed: 0,
      ai_credits_monthly: 15,
      max_posts_monthly: 10,
      features: ['เชื่อมต่อได้ 1 ช่องทาง', 'สร้างแคปชัน AI 15 ครั้ง/เดือน'],
      is_active: true,
      created_at: isoAgo(4320),
      updated_at: isoAgo(60),
    },
  ],
  [
    'starter_monthly',
    {
      id: 'starter_monthly',
      name: 'Starter รายเดือน',
      price_thb: 390,
      billing_cycle: 'monthly',
      max_seats: null,
      seats_claimed: 0,
      ai_credits_monthly: 150,
      max_posts_monthly: 60,
      features: ['เชื่อมต่อได้ 3 ช่องทาง', 'สร้างแคปชัน AI 150 ครั้ง/เดือน', 'ตั้งเวลาโพสต์ล่วงหน้า'],
      is_active: true,
      created_at: isoAgo(4320),
      updated_at: isoAgo(60),
    },
  ],
  [
    'pro_monthly',
    {
      id: 'pro_monthly',
      name: 'Pro Social Commerce',
      price_thb: 790,
      billing_cycle: 'monthly',
      max_seats: null,
      seats_claimed: 0,
      ai_credits_monthly: 500,
      max_posts_monthly: 300,
      features: ['เชื่อมต่อทุกแพลตฟอร์ม', 'สร้างแคปชัน AI 500 ครั้ง/เดือน', 'LINE OA Broadcast', 'Priority Queue'],
      is_active: true,
      created_at: isoAgo(4320),
      updated_at: isoAgo(60),
    },
  ],
  [
    'founder_pass',
    {
      id: 'founder_pass',
      name: 'Founder Pass (ตลอดชีพ 50 สิทธิ์แรก)',
      price_thb: 1990,
      billing_cycle: 'lifetime',
      max_seats: 50,
      seats_claimed: 12,
      ai_credits_monthly: 1000,
      max_posts_monthly: 1000,
      features: [
        'สิทธิ์ผู้ก่อตั้ง จ่ายครั้งเดียวใช้ได้ตลอดชีพ',
        'เครดิต AI 1,000 ครั้ง/เดือน (รีเซ็ตทุกเดือน)',
        'ปลดล็อกทุกแพลตฟอร์ม + LINE OA',
        'ดูแลพิเศษ VIP Support',
      ],
      is_active: true,
      created_at: isoAgo(4320),
      updated_at: isoAgo(60),
    },
  ],
]);

// 3. PROMO CODES STORE
const promoCodesStore = new Map<string, AdminPromoCodeRecord>([
  [
    'promo_founder500',
    {
      id: 'promo_founder500',
      code: 'FOUNDER500',
      discount_type: 'fixed',
      discount_value: 500,
      max_uses: 50,
      used_count: 12,
      expires_at: isoFuture(30),
      is_active: true,
      created_at: isoAgo(2880),
    },
  ],
  [
    'promo_welcome20',
    {
      id: 'promo_welcome20',
      code: 'WELCOME20',
      discount_type: 'percent',
      discount_value: 20,
      max_uses: 200,
      used_count: 34,
      expires_at: isoFuture(60),
      is_active: true,
      created_at: isoAgo(2880),
    },
  ],
]);

// 4. POST JOBS QUEUE STORE
const postJobsStore = new Map<string, AdminPostJobRecord>([
  [
    'job_failed_ig_01',
    {
      id: 'job_failed_ig_01',
      user_id: 'demo_owner_1',
      user_name: 'ร้าน Baan Botanica TH',
      user_email: 'contact@baanbotanica.th',
      platforms: ['instagram', 'facebook'],
      content_text:
        'Timeless camel tan leather silhouette for everyday elegance. #LeatherBagTH #MinimalStyle #OOTDThailand #กระเป๋าแฟชั่น',
      media_urls: ['/src/assets/sample-bag.png'],
      scheduled_at: isoAgo(40),
      published_at: null,
      status: 'failed',
      error_message:
        'Instagram Container Timeout: ระบบประมวลผลภาพบน Graph API ล่าช้าชั่วคราว กรุณากด Retry',
      retry_count: 1,
      created_at: isoAgo(45),
      updated_at: isoAgo(40),
    },
  ],
  [
    'job_failed_line_02',
    {
      id: 'job_failed_line_02',
      user_id: 'demo_owner_2',
      user_name: 'ร้าน Matcha Craft BKK',
      user_email: 'owner@matchacraft.th',
      platforms: ['line_oa'],
      content_text: 'โปรโมชันมัทฉะลาเต้นมโอ๊ตเย็น ซื้อ 2 แก้วลดทันที 15% เฉพาะสัปดาห์นี้เท่านั้น!',
      media_urls: ['/src/assets/sample-drink.png'],
      scheduled_at: isoAgo(20),
      published_at: null,
      status: 'failed',
      error_message: 'LINE Messaging API (429): โควตาบรอดแคสต์รายเดือนของร้านค้าใกล้เต็ม',
      retry_count: 2,
      created_at: isoAgo(25),
      updated_at: isoAgo(20),
    },
  ],
  [
    'job_sched_fb_03',
    {
      id: 'job_sched_fb_03',
      user_id: 'demo_owner_1',
      user_name: 'ร้าน Baan Botanica TH',
      user_email: 'contact@baanbotanica.th',
      platforms: ['facebook', 'instagram', 'line_oa'],
      content_text:
        'เติมความสดชื่นยามบ่ายด้วย มัทฉะลาเต้นมโอ๊ตเย็น หอมมัทฉะแท้จากเกียวโต ผสมนมโอ๊ตเข้มข้นหวานน้อย',
      media_urls: ['/src/assets/sample-drink.png'],
      scheduled_at: isoFuture(1),
      published_at: null,
      status: 'scheduled',
      error_message: null,
      retry_count: 0,
      created_at: isoAgo(60),
      updated_at: isoAgo(60),
    },
  ],
  [
    'job_done_fb_04',
    {
      id: 'job_done_fb_04',
      user_id: 'prof_velvet_bag',
      user_name: 'Velvet Leather Studio',
      user_email: 'hello@velvetleather.co.th',
      platforms: ['facebook'],
      content_text: 'ผิวแพ้ง่ายต้องลอง! เซรั่มยูคาลิปตัสและโสม Baan Botanica 30ml ซึมเข้าผิวทันที',
      media_urls: ['/src/assets/sample-product.png'],
      scheduled_at: isoAgo(180),
      published_at: isoAgo(179),
      status: 'published',
      error_message: null,
      retry_count: 0,
      created_at: isoAgo(185),
      updated_at: isoAgo(180),
    },
  ],
]);

// 5. AI PROMPT TEMPLATES STORE
const aiPromptsStore = new Map<string, AdminAiPromptRecord>([
  [
    'tpl_sales_01',
    {
      id: 'tpl_sales_01',
      slug: 'default-thai-sales',
      name: 'แคปชันขายของสายป้ายยา (Thai Social Commerce)',
      platform: 'all',
      system_prompt:
        'คุณคือนักเขียนแคปชันมืออาชีพสำหรับแม่ค้าออนไลน์ไทย เขียนแคปชันให้น่าดึงดูด อ่านง่ายบนมือถือ มี Emoji พอเหมาะ กระตุ้นการตัดสินใจซื้อ และใส่ Hashtag ที่เกี่ยวข้อง 5 อันท้ายโพสต์',
      model_primary: 'gemini-2.5-flash',
      model_fallback: 'gpt-4o-mini',
      temperature: 0.7,
      max_tokens: 1024,
      is_active: true,
      updated_at: isoAgo(60),
    },
  ],
  [
    'tpl_line_02',
    {
      id: 'tpl_line_02',
      slug: 'line-oa-broadcast',
      name: 'บรอดแคสต์ LINE OA กระชับปิดการขายไว',
      platform: 'line_oa',
      system_prompt:
        'คุณคือผู้เชี่ยวชาญการเขียนข้อความ LINE Official Account เขียนข้อความสั้น กระชับ ไม่เกิน 4 บรรทัด เปิดด้วยโปรโมชั่นเด่นสุด พร้อม Call-to-Action ให้กดลิงก์หรือทักแชททันที',
      model_primary: 'gemini-2.5-flash',
      model_fallback: 'gpt-4o-mini',
      temperature: 0.6,
      max_tokens: 512,
      is_active: true,
      updated_at: isoAgo(60),
    },
  ],
]);

// 6. SYSTEM SETTINGS STORE
const systemSettingsStore = new Map<string, AdminSystemSettingRecord>([
  [
    'feature_flags',
    {
      key: 'feature_flags',
      value: {
        enable_signup: true,
        enable_founder_pass: true,
        enable_ai_caption: true,
        enable_auto_schedule: true,
      },
      description: 'เปิด/ปิดฟีเจอร์หลักของระบบ',
      updated_at: isoAgo(30),
    },
  ],
  [
    'platform_toggles',
    {
      key: 'platform_toggles',
      value: {
        facebook: true,
        instagram: true,
        tiktok: true,
        line_oa: true,
      },
      description: 'เปิด/ปิดช่องทางโซเชียลมีเดีย',
      updated_at: isoAgo(30),
    },
  ],
  [
    'maintenance_mode',
    {
      key: 'maintenance_mode',
      value: {
        enabled: false,
        message: 'ระบบกำลังอัปเกรดเพื่อเพิ่มประสิทธิภาพ กรุณากลับมาใหม่ในอีกสักครู่',
      },
      description: 'โหมดปิดปรับปรุงระบบ',
      updated_at: isoAgo(30),
    },
  ],
  [
    'global_announcement',
    {
      key: 'global_announcement',
      value: {
        enabled: true,
        text: '🔥 เปิดจอง Founder Pass ตลอดชีพ 1,990.- จำกัดเพียง 50 สิทธิ์แรกเท่านั้น!',
        type: 'promo',
      },
      description: 'แบนเนอร์ประกาศด้านบนสุดของแอป',
      updated_at: isoAgo(30),
    },
  ],
  [
    'promptpay_config',
    {
      key: 'promptpay_config',
      value: {
        promptpay_id: process.env.PROMPTPAY_ID?.trim() || '0812345678',
        account_name: process.env.PROMPTPAY_ACCOUNT_NAME?.trim() || 'PostDiao Official',
        bank_name: 'PromptPay',
      },
      description: 'ข้อมูลบัญชีรับเงิน PromptPay QR',
      updated_at: isoAgo(30),
    },
  ],
  [
    'branding_config',
    {
      key: 'branding_config',
      value: {
        app_name: 'PostDiao (โพสต์เดียว)',
        tagline: 'โพสต์เดียวครบทุกโซเชียล ด้วยพลัง AI',
        support_line: '@postdiao',
      },
      description: 'ข้อมูลแบรนด์และช่องทางติดต่อ',
      updated_at: isoAgo(30),
    },
  ],
]);

// 7. SYSTEM SECRETS STORE (AES-256-GCM Encrypted Vault)
const initialSecretCatalog: Array<{
  id: string;
  key_name: string;
  category: AdminSecretCategory;
  label: string;
  description: string;
}> = [
  {
    id: 'sec_gemini_api_key',
    key_name: 'GEMINI_API_KEY',
    category: 'ai',
    label: 'Google Gemini API Key',
    description: 'คีย์หลักสำหรับสร้างแคปชัน AI (gemini-2.5-flash)',
  },
  {
    id: 'sec_openai_api_key',
    key_name: 'OPENAI_API_KEY',
    category: 'ai',
    label: 'OpenAI API Key (Fallback)',
    description: 'คีย์สำรองกรณี Gemini ตอบสนองช้า (gpt-4o-mini)',
  },
  {
    id: 'sec_line_access_token',
    key_name: 'LINE_CHANNEL_ACCESS_TOKEN',
    category: 'line',
    label: 'LINE OA Channel Access Token',
    description: 'โทเค็นสำหรับส่งบรอดแคสต์และแจ้งเตือนผ่าน LINE Official Account',
  },
  {
    id: 'sec_line_channel_secret',
    key_name: 'LINE_CHANNEL_SECRET',
    category: 'line',
    label: 'LINE OA Channel Secret',
    description: 'รหัสลับสำหรับตรวจสอบลายเซ็น Webhook ของ LINE OA',
  },
  {
    id: 'sec_fb_app_id',
    key_name: 'FB_APP_ID',
    category: 'social',
    label: 'Facebook / Instagram App ID',
    description: 'Meta App ID สำหรับเชื่อมต่อเพจและบัญชี Instagram Business',
  },
  {
    id: 'sec_fb_app_secret',
    key_name: 'FB_APP_SECRET',
    category: 'social',
    label: 'Facebook / Instagram App Secret',
    description: 'Meta App Secret สำหรับ OAuth 2.0',
  },
  {
    id: 'sec_tiktok_client_key',
    key_name: 'TIKTOK_CLIENT_KEY',
    category: 'social',
    label: 'TikTok Client Key',
    description: 'Client Key สำหรับ TikTok Content Posting API',
  },
  {
    id: 'sec_tiktok_client_secret',
    key_name: 'TIKTOK_CLIENT_SECRET',
    category: 'social',
    label: 'TikTok Client Secret',
    description: 'Client Secret สำหรับ TikTok OAuth',
  },
  {
    id: 'sec_inngest_event_key',
    key_name: 'INNGEST_EVENT_KEY',
    category: 'system',
    label: 'Inngest Event Key',
    description: 'คีย์สำหรับส่ง Event เข้าคิวโพสต์ตั้งเวลา',
  },
  {
    id: 'sec_inngest_signing_key',
    key_name: 'INNGEST_SIGNING_KEY',
    category: 'system',
    label: 'Inngest Signing Key',
    description: 'คีย์ยืนยันความปลอดภัยของ Background Worker',
  },
  {
    id: 'sec_slip_verify_key',
    key_name: 'SLIP_VERIFY_API_KEY',
    category: 'payment',
    label: 'Slip Verification API Key',
    description: 'คีย์สำหรับตรวจสลิปโอนเงินอัตโนมัติ (ถ้ามี)',
  },
];

const PLACEHOLDER_ENV_VALS = new Set([
  'MY_GEMINI_API_KEY',
  'YOUR_GEMINI_API_KEY',
  'GEMINI_API_KEY',
  'MY_APP_URL',
  'REPLACE_ME',
]);

function isRealEnvValue(val?: string | null): val is string {
  const trimmed = (val ?? '').trim();
  if (!trimmed || trimmed.length < 4) return false;
  return !PLACEHOLDER_ENV_VALS.has(trimmed.toUpperCase());
}

const systemSecretsStore = new Map<string, InternalSystemSecretRecord>();
for (const item of initialSecretCatalog) {
  systemSecretsStore.set(item.id, {
    id: item.id,
    key_name: item.key_name,
    category: item.category,
    label: item.label,
    description: item.description,
    encrypted_value: null,
    iv: null,
    auth_tag: null,
    masked_value: null,
    is_secret: true,
    is_configured: false,
    is_active: true,
    last_tested_at: null,
    last_test_status: 'untested',
    last_test_message: null,
    updated_by: null,
    updated_at: isoAgo(60),
  });
}

// --- OWNER ADMIN ROLE & BOOTSTRAP HELPERS ---

export function hasActiveOwnerAdmin(): boolean {
  for (const p of profilesStore.values()) {
    if (p.role === 'owner_admin' && !p.is_suspended) {
      return true;
    }
  }
  return false;
}

export function isProfileOwnerAdminByEmail(email?: string | null): boolean {
  if (!email) return false;
  const clean = email.trim().toLowerCase();
  for (const p of profilesStore.values()) {
    if (p.email.toLowerCase() === clean && p.role === 'owner_admin' && !p.is_suspended) {
      return true;
    }
  }
  return false;
}

export function claimInitialOwnerAdmin(params: {
  email: string;
  fullName?: string;
}): AdminProfileRecord {
  const cleanEmail = params.email.trim().toLowerCase();
  if (!cleanEmail) {
    throw new Error('กรุณาเข้าสู่ระบบด้วยอีเมลที่ถูกต้องก่อนยืนยันสิทธิ์ Owner Admin');
  }

  const isDesignatedOwner = cleanEmail === 'b.b.thodsawat@gmail.com';
  if (hasActiveOwnerAdmin() && !isDesignatedOwner) {
    throw new Error('ระบบมี Owner Admin อยู่แล้ว ไม่สามารถเคลมสิทธิ์ซ้ำได้');
  }

  let existing: AdminProfileRecord | undefined;
  for (const p of profilesStore.values()) {
    if (p.email.toLowerCase() === cleanEmail) {
      existing = p;
      break;
    }
  }

  const nowIso = new Date().toISOString();
  const updated: AdminProfileRecord = existing
    ? {
        ...existing,
        role: 'owner_admin',
        plan_id: 'founder_pass',
        plan_status: 'active',
        ai_credits: Math.max(existing.ai_credits, 9999),
        is_suspended: false,
        updated_at: nowIso,
      }
    : {
        id: `prof_${randomUUID().slice(0, 10)}`,
        email: cleanEmail,
        full_name: params.fullName?.trim() || 'Owner Admin',
        phone: null,
        avatar_url: null,
        role: 'owner_admin',
        plan_id: 'founder_pass',
        plan_status: 'active',
        ai_credits: 9999,
        is_suspended: false,
        created_at: nowIso,
        updated_at: nowIso,
      };

  profilesStore.set(updated.id, updated);
  logAdminAction({
    adminId: updated.id,
    adminEmail: updated.email,
    action: 'CLAIM_INITIAL_OWNER_ADMIN',
    targetTable: 'profiles',
    targetId: updated.id,
    afterData: { email: updated.email, role: 'owner_admin' },
  });
  return updated;
}

// --- 1. PROFILES CRUD ---

export function listAdminProfiles(): AdminProfileRecord[] {
  return Array.from(profilesStore.values()).sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );
}

export function createAdminProfile(params: {
  email: string;
  full_name: string;
  phone?: string | null;
  role?: ProfileRole;
  plan_id?: string;
  plan_status?: PlanStatus;
  ai_credits?: number;
  adminEmail: string;
}): AdminProfileRecord {
  const cleanEmail = params.email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('กรุณากรอกอีเมลผู้ใช้งานให้ถูกต้อง');
  }
  const nowIso = new Date().toISOString();
  const id = `prof_${randomUUID().slice(0, 10)}`;
  const record: AdminProfileRecord = {
    id,
    email: cleanEmail,
    full_name: params.full_name.trim() || cleanEmail.split('@')[0],
    phone: params.phone?.trim() || null,
    avatar_url: null,
    role: params.role ?? 'user',
    plan_id: params.plan_id ?? 'free',
    plan_status: params.plan_status ?? 'active',
    ai_credits: Math.max(0, Number(params.ai_credits ?? 15)),
    is_suspended: params.plan_status === 'suspended',
    created_at: nowIso,
    updated_at: nowIso,
  };
  profilesStore.set(id, record);
  logAdminAction({
    adminEmail: params.adminEmail,
    action: 'CREATE_USER',
    targetTable: 'profiles',
    targetId: id,
    afterData: { ...record },
  });
  return record;
}

export function updateAdminProfile(params: {
  id: string;
  patch: Partial<AdminProfileRecord>;
  adminEmail: string;
}): AdminProfileRecord {
  const existing = profilesStore.get(params.id);
  if (!existing) throw new Error('ไม่พบข้อมูลผู้ใช้งานที่ระบุ');

  const nowIso = new Date().toISOString();
  const nextSuspended =
    params.patch.is_suspended !== undefined
      ? Boolean(params.patch.is_suspended)
      : params.patch.plan_status === 'suspended'
        ? true
        : existing.is_suspended;

  const updated: AdminProfileRecord = {
    ...existing,
    ...params.patch,
    id: existing.id,
    ai_credits:
      params.patch.ai_credits !== undefined
        ? Math.max(0, Number(params.patch.ai_credits))
        : existing.ai_credits,
    is_suspended: nextSuspended,
    plan_status: nextSuspended
      ? 'suspended'
      : (params.patch.plan_status ?? (existing.plan_status === 'suspended' ? 'active' : existing.plan_status)),
    updated_at: nowIso,
  };

  profilesStore.set(existing.id, updated);
  logAdminAction({
    adminEmail: params.adminEmail,
    action: 'UPDATE_USER',
    targetTable: 'profiles',
    targetId: existing.id,
    beforeData: { ...existing },
    afterData: { ...updated },
  });
  return updated;
}

export function deleteAdminProfile(params: { id: string; adminEmail: string }): void {
  const existing = profilesStore.get(params.id);
  if (!existing) throw new Error('ไม่พบข้อมูลผู้ใช้งานที่ระบุ');
  if (existing.role === 'owner_admin' && existing.email === 'b.b.thodsawat@gmail.com') {
    throw new Error('ไม่สามารถลบบัญชี Owner Admin หลักของระบบได้');
  }
  profilesStore.delete(params.id);
  logAdminAction({
    adminEmail: params.adminEmail,
    action: 'DELETE_USER',
    targetTable: 'profiles',
    targetId: params.id,
    beforeData: { ...existing },
  });
}

// --- 2. PLANS CRUD ---

export function listAdminPlans(): AdminPlanRecord[] {
  const stats = getFounderPassStats();
  const fp = plansStore.get('founder_pass');
  if (fp && fp.seats_claimed !== stats.approvedSeats) {
    plansStore.set('founder_pass', { ...fp, seats_claimed: stats.approvedSeats });
  }
  return Array.from(plansStore.values());
}

export function createAdminPlan(params: {
  id: string;
  name: string;
  price_thb: number;
  billing_cycle: AdminPlanRecord['billing_cycle'];
  max_seats: number | null;
  ai_credits_monthly: number;
  max_posts_monthly: number;
  features: string[];
  is_active?: boolean;
  adminEmail: string;
}): AdminPlanRecord {
  const cleanId = params.id.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  if (!cleanId) throw new Error('กรุณาระบุรหัสแพ็กเกจ (Plan ID)');
  const nowIso = new Date().toISOString();
  const record: AdminPlanRecord = {
    id: cleanId,
    name: params.name.trim() || cleanId,
    price_thb: Math.max(0, Number(params.price_thb ?? 0)),
    billing_cycle: params.billing_cycle ?? 'monthly',
    max_seats: params.max_seats ?? null,
    seats_claimed: 0,
    ai_credits_monthly: Math.max(0, Number(params.ai_credits_monthly ?? 100)),
    max_posts_monthly: Math.max(0, Number(params.max_posts_monthly ?? 100)),
    features: Array.isArray(params.features) ? params.features : [],
    is_active: params.is_active !== false,
    created_at: nowIso,
    updated_at: nowIso,
  };
  plansStore.set(cleanId, record);
  logAdminAction({
    adminEmail: params.adminEmail,
    action: 'CREATE_PLAN',
    targetTable: 'plans',
    targetId: cleanId,
    afterData: { ...record },
  });
  return record;
}

export function updateAdminPlan(params: {
  id: string;
  patch: Partial<AdminPlanRecord>;
  adminEmail: string;
}): AdminPlanRecord {
  const existing = plansStore.get(params.id);
  if (!existing) throw new Error('ไม่พบแพ็กเกจที่ระบุ');
  const nowIso = new Date().toISOString();
  const updated: AdminPlanRecord = {
    ...existing,
    ...params.patch,
    id: existing.id,
    price_thb:
      params.patch.price_thb !== undefined
        ? Math.max(0, Number(params.patch.price_thb))
        : existing.price_thb,
    updated_at: nowIso,
  };
  plansStore.set(existing.id, updated);
  if (existing.id === 'founder_pass' && params.patch.seats_claimed !== undefined) {
    setFounderPassApprovedSeats(Number(params.patch.seats_claimed));
  }
  logAdminAction({
    adminEmail: params.adminEmail,
    action: 'UPDATE_PLAN',
    targetTable: 'plans',
    targetId: existing.id,
    beforeData: { ...existing },
    afterData: { ...updated },
  });
  return updated;
}

export function deleteAdminPlan(params: { id: string; adminEmail: string }): void {
  const existing = plansStore.get(params.id);
  if (!existing) throw new Error('ไม่พบแพ็กเกจที่ต้องการลบ');
  if (existing.id === 'free' || existing.id === 'founder_pass') {
    throw new Error('ไม่สามารถลบแพ็กเกจหลัก (Free / Founder Pass) ได้');
  }
  for (const p of profilesStore.values()) {
    if (p.plan_id === existing.id) {
      throw new Error('ไม่สามารถลบแพ็กเกจที่มีผู้ใช้งานผูกอยู่ได้ กรุณาใช้สวิตช์ปิดการขายแทน');
    }
  }
  plansStore.delete(params.id);
  logAdminAction({
    adminEmail: params.adminEmail,
    action: 'DELETE_PLAN',
    targetTable: 'plans',
    targetId: params.id,
    beforeData: { ...existing },
  });
}

// --- 3. PROMO CODES CRUD ---

export function listAdminPromoCodes(): AdminPromoCodeRecord[] {
  return Array.from(promoCodesStore.values());
}

export function createAdminPromoCode(params: {
  code: string;
  discount_type: 'percent' | 'fixed';
  discount_value: number;
  max_uses?: number | null;
  expires_at?: string | null;
  is_active?: boolean;
  adminEmail: string;
}): AdminPromoCodeRecord {
  const cleanCode = params.code.trim().toUpperCase();
  if (!cleanCode) throw new Error('กรุณาระบุรหัสโค้ดส่วนลด');
  const id = `promo_${randomUUID().slice(0, 8)}`;
  const record: AdminPromoCodeRecord = {
    id,
    code: cleanCode,
    discount_type: params.discount_type,
    discount_value: Math.max(1, Number(params.discount_value ?? 10)),
    max_uses: params.max_uses ?? null,
    used_count: 0,
    expires_at: params.expires_at ?? null,
    is_active: params.is_active !== false,
    created_at: new Date().toISOString(),
  };
  promoCodesStore.set(id, record);
  logAdminAction({
    adminEmail: params.adminEmail,
    action: 'CREATE_PROMO',
    targetTable: 'promo_codes',
    targetId: id,
    afterData: { ...record },
  });
  return record;
}

export function updateAdminPromoCode(params: {
  id: string;
  patch: Partial<AdminPromoCodeRecord>;
  adminEmail: string;
}): AdminPromoCodeRecord {
  const existing = promoCodesStore.get(params.id);
  if (!existing) throw new Error('ไม่พบโค้ดส่วนลดที่ระบุ');
  const updated: AdminPromoCodeRecord = {
    ...existing,
    ...params.patch,
    id: existing.id,
    code: params.patch.code ? params.patch.code.trim().toUpperCase() : existing.code,
  };
  promoCodesStore.set(existing.id, updated);
  logAdminAction({
    adminEmail: params.adminEmail,
    action: 'UPDATE_PROMO',
    targetTable: 'promo_codes',
    targetId: existing.id,
    beforeData: { ...existing },
    afterData: { ...updated },
  });
  return updated;
}

export function deleteAdminPromoCode(params: { id: string; adminEmail: string }): void {
  const existing = promoCodesStore.get(params.id);
  if (!existing) throw new Error('ไม่พบโค้ดส่วนลดที่ต้องการลบ');
  promoCodesStore.delete(params.id);
  logAdminAction({
    adminEmail: params.adminEmail,
    action: 'DELETE_PROMO',
    targetTable: 'promo_codes',
    targetId: params.id,
    beforeData: { ...existing },
  });
}

// --- 4. POST JOBS QUEUE CRUD ---

export function listAdminPostJobs(): AdminPostJobRecord[] {
  return Array.from(postJobsStore.values()).sort(
    (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
  );
}

export function recordPublishedPostToAdminQueue(params: {
  userEmail?: string;
  userName?: string;
  contentText: string;
  mediaUrls: string[];
  platforms: string[];
  status: PostJobStatus;
  scheduledAt?: string | null;
  errorMessage?: string | null;
  inngestRunId?: string | null;
  retryCount?: number;
}): AdminPostJobRecord {
  const nowIso = new Date().toISOString();
  const id = `job_${randomUUID().slice(0, 10)}`;
  const inngestRunId = params.inngestRunId || `inngest_run_${randomUUID().slice(0, 12)}`;
  const record: AdminPostJobRecord = {
    id,
    user_id: 'demo_owner_1',
    user_email: params.userEmail || 'contact@baanbotanica.th',
    user_name: params.userName || 'ร้าน Baan Botanica TH',
    content_text: params.contentText,
    media_urls: params.mediaUrls,
    platforms: params.platforms,
    status: params.status,
    scheduled_at: params.scheduledAt ?? nowIso,
    published_at: params.status === 'published' ? nowIso : null,
    error_message: params.errorMessage ?? null,
    retry_count: params.retryCount ?? 0,
    inngest_run_id: inngestRunId,
    created_at: nowIso,
    updated_at: nowIso,
  };
  postJobsStore.set(id, record);
  if (params.status === 'failed' && params.errorMessage) {
    logAdminAction({
      adminEmail: params.userEmail || 'inngest-worker@postdiao.app',
      action: 'INNGEST_POST_JOB_FAILED',
      targetTable: 'post_jobs',
      targetId: id,
      afterData: {
        inngest_run_id: inngestRunId,
        platforms: params.platforms,
        status: params.status,
        error_message: params.errorMessage,
        retry_count: record.retry_count,
      },
    });
  }
  return record;
}

export function createAdminPostJob(params: {
  user_id?: string;
  content_text: string;
  media_urls?: string[];
  platforms: string[];
  status?: PostJobStatus;
  scheduled_at?: string | null;
  adminEmail: string;
}): AdminPostJobRecord {
  const nowIso = new Date().toISOString();
  const id = `job_${randomUUID().slice(0, 10)}`;
  const record: AdminPostJobRecord = {
    id,
    user_id: params.user_id || 'demo_owner_1',
    user_email: 'contact@baanbotanica.th',
    user_name: 'ร้าน Baan Botanica TH',
    content_text: params.content_text.trim(),
    media_urls: params.media_urls ?? [],
    platforms: params.platforms.length > 0 ? params.platforms : ['facebook'],
    status: params.status ?? 'scheduled',
    scheduled_at: params.scheduled_at ?? nowIso,
    published_at: params.status === 'published' ? nowIso : null,
    error_message: null,
    retry_count: 0,
    created_at: nowIso,
    updated_at: nowIso,
  };
  postJobsStore.set(id, record);
  logAdminAction({
    adminEmail: params.adminEmail,
    action: 'CREATE_POST_JOB',
    targetTable: 'post_jobs',
    targetId: id,
    afterData: { ...record },
  });
  return record;
}

export function updateAdminPostJob(params: {
  id: string;
  patch: Partial<AdminPostJobRecord>;
  adminEmail: string;
}): AdminPostJobRecord {
  const existing = postJobsStore.get(params.id);
  if (!existing) throw new Error('ไม่พบคิวโพสต์ที่ระบุ');
  const nowIso = new Date().toISOString();
  const updated: AdminPostJobRecord = {
    ...existing,
    ...params.patch,
    id: existing.id,
    updated_at: nowIso,
  };
  postJobsStore.set(existing.id, updated);
  logAdminAction({
    adminEmail: params.adminEmail,
    action: 'UPDATE_POST_JOB',
    targetTable: 'post_jobs',
    targetId: existing.id,
    beforeData: { status: existing.status, content_text: existing.content_text },
    afterData: { status: updated.status, content_text: updated.content_text },
  });
  return updated;
}

export function retryAdminPostJob(params: { id: string; adminEmail: string }): AdminPostJobRecord {
  const existing = postJobsStore.get(params.id);
  if (!existing) throw new Error('ไม่พบคิวโพสต์ที่ระบุ');
  const nowIso = new Date().toISOString();
  const updated: AdminPostJobRecord = {
    ...existing,
    status: 'scheduled',
    error_message: null,
    retry_count: existing.retry_count + 1,
    scheduled_at: nowIso,
    updated_at: nowIso,
  };
  postJobsStore.set(existing.id, updated);
  logAdminAction({
    adminEmail: params.adminEmail,
    action: 'RETRY_POST_JOB',
    targetTable: 'post_jobs',
    targetId: existing.id,
    beforeData: { status: existing.status, retry_count: existing.retry_count },
    afterData: { status: updated.status, retry_count: updated.retry_count },
  });
  return updated;
}

export function cancelAdminPostJob(params: { id: string; adminEmail: string }): AdminPostJobRecord {
  const existing = postJobsStore.get(params.id);
  if (!existing) throw new Error('ไม่พบคิวโพสต์ที่ระบุ');
  const nowIso = new Date().toISOString();
  const updated: AdminPostJobRecord = {
    ...existing,
    status: 'cancelled',
    updated_at: nowIso,
  };
  postJobsStore.set(existing.id, updated);
  logAdminAction({
    adminEmail: params.adminEmail,
    action: 'CANCEL_POST_JOB',
    targetTable: 'post_jobs',
    targetId: existing.id,
    beforeData: { status: existing.status },
    afterData: { status: 'cancelled' },
  });
  return updated;
}

export function deleteAdminPostJob(params: { id: string; adminEmail: string }): void {
  const existing = postJobsStore.get(params.id);
  if (!existing) throw new Error('ไม่พบคิวโพสต์ที่ต้องการลบ');
  postJobsStore.delete(params.id);
  logAdminAction({
    adminEmail: params.adminEmail,
    action: 'DELETE_POST_JOB',
    targetTable: 'post_jobs',
    targetId: params.id,
    beforeData: { status: existing.status },
  });
}

// --- 5. AI PROMPT TEMPLATES CRUD ---

export function listAdminAiPrompts(): AdminAiPromptRecord[] {
  return Array.from(aiPromptsStore.values());
}

export function createAdminAiPrompt(params: {
  slug: string;
  name: string;
  platform?: AdminAiPromptRecord['platform'];
  system_prompt: string;
  model_primary?: string;
  model_fallback?: string;
  temperature?: number;
  max_tokens?: number;
  is_active?: boolean;
  adminEmail: string;
}): AdminAiPromptRecord {
  const id = `tpl_${randomUUID().slice(0, 8)}`;
  const record: AdminAiPromptRecord = {
    id,
    slug: params.slug.trim() || id,
    name: params.name.trim() || 'AI Prompt Template',
    platform: params.platform ?? 'all',
    system_prompt: params.system_prompt.trim(),
    model_primary: params.model_primary?.trim() || 'gemini-2.5-flash',
    model_fallback: params.model_fallback?.trim() || 'gpt-4o-mini',
    temperature: Number(params.temperature ?? 0.7),
    max_tokens: Number(params.max_tokens ?? 1024),
    is_active: params.is_active !== false,
    updated_at: new Date().toISOString(),
  };
  aiPromptsStore.set(id, record);
  logAdminAction({
    adminEmail: params.adminEmail,
    action: 'CREATE_AI_PROMPT',
    targetTable: 'ai_prompt_templates',
    targetId: id,
    afterData: { ...record },
  });
  return record;
}

export function updateAdminAiPrompt(params: {
  id: string;
  patch: Partial<AdminAiPromptRecord>;
  adminEmail: string;
}): AdminAiPromptRecord {
  const existing = aiPromptsStore.get(params.id);
  if (!existing) throw new Error('ไม่พบ AI Prompt ที่ระบุ');
  const updated: AdminAiPromptRecord = {
    ...existing,
    ...params.patch,
    id: existing.id,
    updated_at: new Date().toISOString(),
  };
  aiPromptsStore.set(existing.id, updated);
  logAdminAction({
    adminEmail: params.adminEmail,
    action: 'UPDATE_AI_PROMPT',
    targetTable: 'ai_prompt_templates',
    targetId: existing.id,
    beforeData: { ...existing },
    afterData: { ...updated },
  });
  return updated;
}

export function deleteAdminAiPrompt(params: { id: string; adminEmail: string }): void {
  const existing = aiPromptsStore.get(params.id);
  if (!existing) throw new Error('ไม่พบ AI Prompt ที่ต้องการลบ');
  aiPromptsStore.delete(params.id);
  logAdminAction({
    adminEmail: params.adminEmail,
    action: 'DELETE_AI_PROMPT',
    targetTable: 'ai_prompt_templates',
    targetId: params.id,
    beforeData: { name: existing.name },
  });
}

// --- 6. SYSTEM SETTINGS CRUD ---

export function listAdminSystemSettings(): AdminSystemSettingRecord[] {
  return Array.from(systemSettingsStore.values());
}

export function getSystemSettingValue<T = Record<string, unknown>>(
  key: string,
  fallback?: T
): T {
  const record = systemSettingsStore.get(key);
  if (!record) return (fallback ?? ({} as T)) as T;
  return record.value as T;
}

export function updateAdminSystemSetting(params: {
  key: string;
  value: Record<string, unknown>;
  description?: string;
  adminEmail: string;
}): AdminSystemSettingRecord {
  const existing = systemSettingsStore.get(params.key);
  const updated: AdminSystemSettingRecord = {
    key: params.key,
    value: params.value,
    description: params.description ?? existing?.description ?? '',
    updated_at: new Date().toISOString(),
  };
  systemSettingsStore.set(params.key, updated);
  logAdminAction({
    adminEmail: params.adminEmail,
    action: 'UPDATE_SYSTEM_SETTING',
    targetTable: 'system_settings',
    targetId: params.key,
    beforeData: existing ? { ...existing.value } : null,
    afterData: { ...updated.value },
  });
  return updated;
}

// --- 7. SYSTEM SECRETS VAULT CRUD (AES-256-GCM) ---

function toPublicSecret(record: InternalSystemSecretRecord): AdminSystemSecretPublic {
  const envVal = process.env[record.key_name];
  const envPresent = isRealEnvValue(envVal);
  return {
    id: record.id,
    key_name: record.key_name,
    category: record.category,
    label: record.label,
    description: record.description,
    masked_value:
      record.is_configured && record.masked_value
        ? record.masked_value
        : envPresent
          ? maskSecret(envVal!)
          : null,
    is_secret: record.is_secret,
    is_configured: record.is_configured,
    is_active: record.is_active,
    env_fallback_present: envPresent,
    last_tested_at: record.last_tested_at,
    last_test_status: record.last_test_status,
    last_test_message: record.last_test_message,
    updated_at: record.updated_at,
  };
}

export function listAdminSystemSecrets(): AdminSystemSecretPublic[] {
  return Array.from(systemSecretsStore.values()).map(toPublicSecret);
}

export function getInternalSecretByKeyName(keyName: string): InternalSystemSecretRecord | null {
  const clean = keyName.trim().toUpperCase();
  for (const sec of systemSecretsStore.values()) {
    if (sec.key_name.toUpperCase() === clean) {
      return sec;
    }
  }
  return null;
}

export function getInternalSecretById(id: string): InternalSystemSecretRecord | null {
  return systemSecretsStore.get(id) ?? null;
}

export function createAdminSystemSecret(params: {
  key_name: string;
  category?: AdminSecretCategory;
  label: string;
  description?: string;
  plaintext_value?: string;
  is_secret?: boolean;
  is_active?: boolean;
  adminEmail: string;
}): AdminSystemSecretPublic {
  const cleanKey = params.key_name.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
  if (!cleanKey) throw new Error('กรุณาระบุชื่อตัวแปร KEY_NAME');

  const existing = getInternalSecretByKeyName(cleanKey);
  if (existing) {
    return updateAdminSystemSecret({
      id: existing.id,
      plaintext_value: params.plaintext_value,
      label: params.label,
      description: params.description,
      category: params.category,
      is_active: params.is_active,
      is_secret: params.is_secret,
      adminEmail: params.adminEmail,
    });
  }

  let encryptedValue: string | null = null;
  let iv: string | null = null;
  let authTag: string | null = null;
  let maskedValue: string | null = null;
  let isConfigured = false;

  if (params.plaintext_value && params.plaintext_value.trim()) {
    const enc = encryptSecret(params.plaintext_value.trim());
    encryptedValue = enc.encryptedValue;
    iv = enc.iv;
    authTag = enc.authTag;
    maskedValue = enc.maskedValue;
    isConfigured = true;
  }

  const id = `sec_${randomUUID().slice(0, 8)}`;
  const record: InternalSystemSecretRecord = {
    id,
    key_name: cleanKey,
    category: params.category ?? 'other',
    label: params.label.trim() || cleanKey,
    description: (params.description ?? '').trim(),
    encrypted_value: encryptedValue,
    iv,
    auth_tag: authTag,
    masked_value: maskedValue,
    is_secret: params.is_secret !== false,
    is_configured: isConfigured,
    is_active: params.is_active !== false,
    last_tested_at: null,
    last_test_status: 'untested',
    last_test_message: null,
    updated_by: params.adminEmail,
    updated_at: new Date().toISOString(),
  };

  systemSecretsStore.set(id, record);
  logAdminAction({
    adminEmail: params.adminEmail,
    action: 'CREATE_SECRET',
    targetTable: 'system_secrets',
    targetId: cleanKey,
    afterData: {
      key_name: cleanKey,
      masked_value: maskedValue,
      is_configured: isConfigured,
    },
  });
  return toPublicSecret(record);
}

export function updateAdminSystemSecret(params: {
  id: string;
  plaintext_value?: string;
  label?: string;
  description?: string;
  category?: AdminSecretCategory;
  is_active?: boolean;
  is_secret?: boolean;
  adminEmail: string;
}): AdminSystemSecretPublic {
  const existing = systemSecretsStore.get(params.id);
  if (!existing) throw new Error('ไม่พบรายการ Secret ที่ระบุ');

  let encryptedValue = existing.encrypted_value;
  let iv = existing.iv;
  let authTag = existing.auth_tag;
  let maskedValue = existing.masked_value;
  let isConfigured = existing.is_configured;

  if (typeof params.plaintext_value === 'string' && params.plaintext_value.trim().length > 0) {
    const enc = encryptSecret(params.plaintext_value.trim());
    encryptedValue = enc.encryptedValue;
    iv = enc.iv;
    authTag = enc.authTag;
    maskedValue = enc.maskedValue;
    isConfigured = true;
  }

  const updated: InternalSystemSecretRecord = {
    ...existing,
    label: params.label !== undefined ? params.label.trim() : existing.label,
    description:
      params.description !== undefined ? params.description.trim() : existing.description,
    category: params.category ?? existing.category,
    encrypted_value: encryptedValue,
    iv,
    auth_tag: authTag,
    masked_value: maskedValue,
    is_configured: isConfigured,
    is_active: params.is_active !== undefined ? params.is_active : existing.is_active,
    is_secret: params.is_secret !== undefined ? params.is_secret : existing.is_secret,
    updated_by: params.adminEmail,
    updated_at: new Date().toISOString(),
  };

  systemSecretsStore.set(existing.id, updated);
  logAdminAction({
    adminEmail: params.adminEmail,
    action: 'UPDATE_SECRET',
    targetTable: 'system_secrets',
    targetId: existing.key_name,
    beforeData: {
      key_name: existing.key_name,
      masked_value: existing.masked_value,
      is_active: existing.is_active,
    },
    afterData: {
      key_name: updated.key_name,
      masked_value: updated.masked_value,
      is_active: updated.is_active,
    },
  });
  return toPublicSecret(updated);
}

export function revealSystemSecretPlaintext(params: {
  id: string;
  adminEmail: string;
}): { id: string; key_name: string; plaintext: string } {
  const existing = systemSecretsStore.get(params.id);
  if (!existing) throw new Error('ไม่พบรายการ Secret ที่ระบุ');

  let plaintext = '';
  if (existing.is_configured && existing.encrypted_value && existing.iv && existing.auth_tag) {
    plaintext = decryptSecret({
      encryptedValue: existing.encrypted_value,
      iv: existing.iv,
      authTag: existing.auth_tag,
    });
  } else if (isRealEnvValue(process.env[existing.key_name])) {
    plaintext = process.env[existing.key_name]!.trim();
  } else {
    throw new Error(`ยังไม่ได้ตั้งค่า ${existing.key_name}`);
  }

  logAdminAction({
    adminEmail: params.adminEmail,
    action: 'REVEAL_SECRET',
    targetTable: 'system_secrets',
    targetId: existing.key_name,
    metadata: { revealed_at: new Date().toISOString() },
  });

  return {
    id: existing.id,
    key_name: existing.key_name,
    plaintext,
  };
}

export function clearOrDeleteSystemSecret(params: {
  id: string;
  mode?: 'clear' | 'delete';
  adminEmail: string;
}): { deleted: boolean; cleared: boolean; secret?: AdminSystemSecretPublic } {
  const existing = systemSecretsStore.get(params.id);
  if (!existing) throw new Error('ไม่พบรายการ Secret ที่ระบุ');

  const isSeededKey = initialSecretCatalog.some((c) => c.key_name === existing.key_name);
  if (params.mode === 'delete' && !isSeededKey) {
    systemSecretsStore.delete(params.id);
    logAdminAction({
      adminEmail: params.adminEmail,
      action: 'DELETE_SECRET',
      targetTable: 'system_secrets',
      targetId: existing.key_name,
    });
    return { deleted: true, cleared: false };
  }

  const cleared: InternalSystemSecretRecord = {
    ...existing,
    encrypted_value: null,
    iv: null,
    auth_tag: null,
    masked_value: null,
    is_configured: false,
    last_test_status: 'untested',
    last_tested_at: null,
    last_test_message: null,
    updated_at: new Date().toISOString(),
  };
  systemSecretsStore.set(params.id, cleared);
  logAdminAction({
    adminEmail: params.adminEmail,
    action: 'CLEAR_SECRET',
    targetTable: 'system_secrets',
    targetId: existing.key_name,
  });
  return { deleted: false, cleared: true, secret: toPublicSecret(cleared) };
}

export function recordSecretTestResult(params: {
  id: string;
  status: 'passed' | 'failed';
  message: string;
  adminEmail: string;
}): AdminSystemSecretPublic {
  const existing = systemSecretsStore.get(params.id);
  if (!existing) throw new Error('ไม่พบรายการ Secret ที่ระบุ');
  const nowIso = new Date().toISOString();
  const updated: InternalSystemSecretRecord = {
    ...existing,
    last_tested_at: nowIso,
    last_test_status: params.status,
    last_test_message: params.message,
    updated_at: nowIso,
  };
  systemSecretsStore.set(params.id, updated);
  logAdminAction({
    adminEmail: params.adminEmail,
    action: 'TEST_SECRET_CONNECTION',
    targetTable: 'system_secrets',
    targetId: existing.key_name,
    afterData: { status: params.status, message: params.message },
  });
  return toPublicSecret(updated);
}

// --- 8. PAYMENT SLIPS & ATOMIC RPC (`approve_payment_slip`) ---

export function listAdminPaymentSlips(): AdminPaymentSlipRecord[] {
  const rawSlips = listAllPaymentSlips({ demoOnly: false });
  return rawSlips.map((s) => {
    const plan = plansStore.get(s.planCode);
    const prof =
      profilesStore.get(s.ownerId) ||
      Array.from(profilesStore.values()).find(
        (p) => p.email.toLowerCase() === (s.submitterEmail || '').toLowerCase()
      );
    return {
      id: s.id,
      user_id: prof?.id || s.ownerId,
      user_email: s.submitterEmail || prof?.email || 'customer@postdiao.app',
      user_name: s.workspaceName || prof?.full_name || 'ลูกค้า PostDiao',
      plan_id: s.planCode,
      plan_name: plan?.name || s.planCode,
      amount_thb: s.amountThb,
      slip_image_url: s.slipImageUrl,
      transfer_ref: s.slipRef,
      note: s.note,
      status: s.status,
      rejection_reason: s.status === 'rejected' ? s.note : null,
      reviewed_by: s.reviewedBy,
      reviewed_at: s.reviewedAt,
      created_at: s.createdAt,
    };
  });
}

export function approveAdminPaymentSlipAtomic(params: {
  slipId: string;
  adminEmail: string;
  slipRef?: string;
}): {
  slip: AdminPaymentSlipRecord;
  profile: AdminProfileRecord;
  plan: AdminPlanRecord;
} {
  const reviewed = reviewPaymentSlipRecord({
    slipId: params.slipId,
    action: 'approve',
    reviewerEmail: params.adminEmail,
    slipRef: params.slipRef,
    demoOnly: false,
  });

  if (!reviewed.ok) {
    throw new Error(reviewed.error);
  }

  const plan =
    plansStore.get(reviewed.slip.planCode) ||
    plansStore.get('founder_pass')!;

  if (plan.id === 'founder_pass') {
    plansStore.set('founder_pass', {
      ...plan,
      seats_claimed: reviewed.founderPass.approvedSeats,
      updated_at: new Date().toISOString(),
    });
  }

  let targetProfile =
    profilesStore.get(reviewed.slip.ownerId) ||
    Array.from(profilesStore.values()).find(
      (p) => p.email.toLowerCase() === (reviewed.slip.submitterEmail || '').toLowerCase()
    );

  const nowIso = new Date().toISOString();
  if (targetProfile) {
    targetProfile = {
      ...targetProfile,
      plan_id: plan.id,
      plan_status: 'active',
      ai_credits: targetProfile.ai_credits + plan.ai_credits_monthly,
      updated_at: nowIso,
    };
    profilesStore.set(targetProfile.id, targetProfile);
  } else {
    targetProfile = {
      id: reviewed.slip.ownerId || `prof_${randomUUID().slice(0, 8)}`,
      email: reviewed.slip.submitterEmail || 'customer@postdiao.app',
      full_name: reviewed.slip.workspaceName || 'ลูกค้า PostDiao',
      phone: null,
      avatar_url: null,
      role: 'user',
      plan_id: plan.id,
      plan_status: 'active',
      ai_credits: plan.ai_credits_monthly,
      is_suspended: false,
      created_at: nowIso,
      updated_at: nowIso,
    };
    profilesStore.set(targetProfile.id, targetProfile);
  }

  logAdminAction({
    adminEmail: params.adminEmail,
    action: 'APPROVE_PAYMENT_SLIP',
    targetTable: 'payment_slips',
    targetId: params.slipId,
    afterData: {
      user_id: targetProfile.id,
      plan_id: plan.id,
      amount_thb: reviewed.slip.amountThb,
      credits_added: plan.ai_credits_monthly,
    },
  });

  const mappedSlip = listAdminPaymentSlips().find((s) => s.id === params.slipId)!;
  return {
    slip: mappedSlip,
    profile: targetProfile,
    plan: plansStore.get(plan.id) || plan,
  };
}

export function rejectAdminPaymentSlip(params: {
  slipId: string;
  reason: string;
  adminEmail: string;
}): AdminPaymentSlipRecord {
  const reviewed = reviewPaymentSlipRecord({
    slipId: params.slipId,
    action: 'reject',
    reviewerEmail: params.adminEmail,
    note: params.reason,
    demoOnly: false,
  });

  if (!reviewed.ok) {
    throw new Error(reviewed.error);
  }

  logAdminAction({
    adminEmail: params.adminEmail,
    action: 'REJECT_PAYMENT_SLIP',
    targetTable: 'payment_slips',
    targetId: params.slipId,
    afterData: { status: 'rejected', reason: params.reason },
  });

  return listAdminPaymentSlips().find((s) => s.id === params.slipId)!;
}

// --- 9. DASHBOARD KPI STATS ---

export function getAdminDashboardStats() {
  const slips = listAdminPaymentSlips();
  const now = new Date();
  const startOfTodayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

  const salesTodayThb = slips
    .filter((s) => {
      if (s.status !== 'approved') return false;
      const ts = new Date(s.reviewed_at || s.created_at).getTime();
      return ts >= startOfTodayMs;
    })
    .reduce((sum, s) => sum + s.amount_thb, 0);

  const pendingSlipsCount = slips.filter((s) => s.status === 'pending').length;
  const failedJobsCount = listAdminPostJobs().filter((j) => j.status === 'failed').length;
  const fpStats = getFounderPassStats();

  return {
    salesTodayThb,
    pendingSlipsCount,
    failedJobsCount,
    founderSeatsClaimed: fpStats.approvedSeats,
    founderMaxSeats: fpStats.maxSeats,
    totalUsersCount: profilesStore.size,
  };
}
