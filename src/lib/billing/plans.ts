export type PlanCode =
  | 'trial'
  | 'starter_monthly'
  | 'starter_yearly'
  | 'pro_monthly'
  | 'pro_yearly'
  | 'founder_pass';

export type PaidPlanCode = Exclude<PlanCode, 'trial'>;

export type SubscriptionStatus = 'trialing' | 'active' | 'expired';

export type PaymentSlipStatus = 'pending' | 'approved' | 'rejected';

export interface BillingPlan {
  code: PlanCode;
  name: string;
  thaiName: string;
  tagline: string;
  billingCycle: 'trial' | 'monthly' | 'yearly' | 'lifetime';
  priceThb: number;
  durationDays: number | null; // null = lifetime (founder_pass)
  shopsLimit: number;
  aiQuotaLimit: number;
  botRulesLimit: number; // -1 = unlimited
  savingsBadge?: string;
  features: string[];
}

export const FOUNDER_PASS_MAX_SEATS = 50;

export const BILLING_PLANS: Record<PlanCode, BillingPlan> = {
  trial: {
    code: 'trial',
    name: 'Free Trial',
    thaiName: 'ทดลองใช้งานฟรี 7 วัน',
    tagline: 'เริ่มต้นใช้งานครบทุกฟีเจอร์หลักฟรี 7 วัน',
    billingCycle: 'trial',
    priceThb: 0,
    durationDays: 7,
    shopsLimit: 1,
    aiQuotaLimit: 15,
    botRulesLimit: 2,
    features: [
      'เชื่อมต่อได้ 1 ร้านค้า (FB, IG, LINE OA)',
      'สร้างแคปชัน Gemini AI ได้ 15 ครั้ง',
      'กฎบอทอัตโนมัติสูงสุด 2 กฎ',
    ],
  },
  starter_monthly: {
    code: 'starter_monthly',
    name: 'Starter',
    thaiName: 'Starter รายเดือน',
    tagline: 'เหมาะสำหรับร้านค้าออนไลน์เดี่ยวที่ต้องการโพสต์ไวและคุมแอดง่าย',
    billingCycle: 'monthly',
    priceThb: 390,
    durationDays: 30,
    shopsLimit: 1,
    aiQuotaLimit: 60,
    botRulesLimit: 2,
    features: [
      'ดูแลได้ 1 ร้านค้าครบทุกช่องทาง',
      'โควตาแคปชัน Gemini AI 60 ครั้ง/เดือน',
      'กฎบอท Auto-Boost & Stop-Loss 2 กฎ',
      'ตั้งเวลาโพสต์ล่วงหน้าและดูสถิติแอดครบถ้วน',
    ],
  },
  starter_yearly: {
    code: 'starter_yearly',
    name: 'Starter Yearly',
    thaiName: 'Starter รายปี',
    tagline: 'ประหยัด 2 เดือนเต็ม คุ้มค่าสำหรับร้านค้าที่ขายประจำทุกวัน',
    billingCycle: 'yearly',
    priceThb: 3900,
    durationDays: 365,
    shopsLimit: 1,
    aiQuotaLimit: 60,
    botRulesLimit: 2,
    savingsBadge: 'ประหยัด 2 เดือน',
    features: [
      'ดูแลได้ 1 ร้านค้าครบทุกช่องทาง',
      'โควตาแคปชัน Gemini AI 60 ครั้ง/เดือน',
      'กฎบอท Auto-Boost & Stop-Loss 2 กฎ',
      'เฉลี่ยเพียง ฿325/เดือน ตลอดทั้งปี',
    ],
  },
  pro_monthly: {
    code: 'pro_monthly',
    name: 'Pro',
    thaiName: 'Pro รายเดือน',
    tagline: 'สำหรับแบรนด์และทีมแอดมินที่ต้องการสเกลยอดขายเต็มกำลัง',
    billingCycle: 'monthly',
    priceThb: 790,
    durationDays: 30,
    shopsLimit: 3,
    aiQuotaLimit: 250,
    botRulesLimit: -1,
    features: [
      'ดูแลได้สูงสุด 3 ร้านค้าในบัญชีเดียว',
      'โควตาแคปชัน Gemini AI 250 ครั้ง/เดือน',
      'กฎบอทอัตโนมัติไม่จำกัดจำนวน',
      'สิทธิ์วิเคราะห์ประสิทธิภาพโฆษณารายวันครบทุกแคมเปญ',
    ],
  },
  pro_yearly: {
    code: 'pro_yearly',
    name: 'Pro Yearly',
    thaiName: 'Pro รายปี',
    tagline: 'คุ้มที่สุดสำหรับทีมการตลาดและแบรนด์ที่รันโฆษณาต่อเนื่อง',
    billingCycle: 'yearly',
    priceThb: 7900,
    durationDays: 365,
    shopsLimit: 3,
    aiQuotaLimit: 250,
    botRulesLimit: -1,
    savingsBadge: 'ประหยัด 2 เดือน',
    features: [
      'ดูแลได้สูงสุด 3 ร้านค้าในบัญชีเดียว',
      'โควตาแคปชัน Gemini AI 250 ครั้ง/เดือน',
      'กฎบอทอัตโนมัติไม่จำกัดจำนวน',
      'เฉลี่ยเพียง ฿658/เดือน ประหยัด ฿1,580/ปี',
    ],
  },
  founder_pass: {
    code: 'founder_pass',
    name: 'Founder Pass',
    thaiName: 'Founder Pass (ตลอดชีพ)',
    tagline: 'จ่ายครั้งเดียวจบ ใช้งานตลอดชีพ จำกัดเพียง 50 สิทธิ์แรกเท่านั้น',
    billingCycle: 'lifetime',
    priceThb: 3990,
    durationDays: null,
    shopsLimit: 1,
    aiQuotaLimit: 100,
    botRulesLimit: 3,
    savingsBadge: 'สิทธิ์ผู้ก่อตั้ง · จำกัด 50 ที่นั่ง',
    features: [
      'จ่ายครั้งเดียว ฿3,990 ไม่มีค่าบริการรายเดือนตลอดชีพ',
      'ดูแลได้ 1 ร้านค้าครบทุกช่องทางโซเชียลและยิงแอด',
      'โควตาแคปชัน Gemini AI 100 ครั้ง/เดือน (รีเซ็ตทุกเดือน)',
      'กฎบอท Auto-Boost & Stop-Loss สูงสุด 3 กฎ',
    ],
  },
};

export const PAID_PLAN_CODES: PaidPlanCode[] = [
  'starter_monthly',
  'starter_yearly',
  'pro_monthly',
  'pro_yearly',
  'founder_pass',
];

export function isPaidPlanCode(code: string): code is PaidPlanCode {
  return (PAID_PLAN_CODES as string[]).includes(code);
}

export function getBillingPlan(code: PlanCode): BillingPlan {
  return BILLING_PLANS[code];
}

export function formatBotRulesLimit(limit: number): string {
  return limit < 0 ? 'ไม่จำกัด' : `${limit} กฎ`;
}

export function getRemainingFounderSeats(approvedSeats: number): number {
  return Math.max(0, FOUNDER_PASS_MAX_SEATS - Math.max(0, approvedSeats));
}
