import { z } from 'zod';
import { META_AD_PRESETS } from './presets';

export const autoBoostRuleSchema = z.object({
  name: z.string().trim().min(2, 'กรุณาระบุชื่อกฎอย่างน้อย 2 ตัวอักษร').max(120),
  rule_type: z.literal('auto_boost'),
  is_active: z.boolean().default(true),
  conditions: z.object({
    metric: z.enum(['likes', 'comments', 'total_engagement']),
    operator: z.literal('gte'),
    threshold: z.number().int().min(1, 'เกณฑ์ต้องมากกว่าหรือเท่ากับ 1'),
    lookback_hours: z.number().int().min(1).max(168).default(24),
  }),
  action: z.object({
    ad_account_id: z.string().min(1, 'กรุณาเลือกบัญชีโฆษณา'),
    preset_key: z.enum(['messages', 'engagement', 'local_awareness']),
    daily_budget: z.number().min(50, 'งบประมาณขั้นต่ำ 50 บาทต่อวัน'),
    duration_days: z.number().int().min(1).max(30).default(3),
  }),
});

export const stopLossRuleSchema = z.object({
  name: z.string().trim().min(2, 'กรุณาระบุชื่อกฎอย่างน้อย 2 ตัวอักษร').max(120),
  rule_type: z.literal('stop_loss'),
  is_active: z.boolean().default(true),
  conditions: z.object({
    metric: z.enum(['cost_per_message', 'cpc', 'spend']),
    operator: z.enum(['gt', 'gte']),
    threshold: z.number().positive('เกณฑ์ Stop-Loss ต้องมากกว่า 0'),
    min_spend: z
      .number()
      .min(100, 'ยอดใช้จ่ายขั้นต่ำก่อนหยุดแอดต้องไม่น้อยกว่า 100 บาท')
      .default(100),
  }),
  action: z.object({
    type: z.literal('pause_ad'),
  }),
});

export const automationRuleInputSchema = z.discriminatedUnion('rule_type', [
  autoBoostRuleSchema,
  stopLossRuleSchema,
]);

export type AutoBoostRuleInput = z.infer<typeof autoBoostRuleSchema>;
export type StopLossRuleInput = z.infer<typeof stopLossRuleSchema>;
export type AutomationRuleInput = z.infer<typeof automationRuleInputSchema>;

export interface CampaignMetricsForStopLoss {
  spend: number;
  cpc: number;
  cost_per_message: number | null;
}

/**
 * Evaluates Stop-Loss conditions strictly behind the `min_spend` gate.
 */
export function evaluateStopLossRule(
  conditions: StopLossRuleInput['conditions'],
  metrics: CampaignMetricsForStopLoss
): { triggered: boolean; observedValue: number | null; reason: string } {
  if (metrics.spend < conditions.min_spend) {
    return {
      triggered: false,
      observedValue: null,
      reason: `ยอดใช้จ่ายปัจจุบัน (${metrics.spend.toFixed(2)} บาท) ยังไม่ถึงเกณฑ์ขั้นต่ำ (${conditions.min_spend} บาท)`,
    };
  }

  let observed: number | null = null;
  if (conditions.metric === 'spend') {
    observed = metrics.spend;
  } else if (conditions.metric === 'cpc') {
    observed = metrics.cpc;
  } else if (conditions.metric === 'cost_per_message') {
    observed = metrics.cost_per_message ?? metrics.spend;
  }

  if (observed === null) {
    return { triggered: false, observedValue: null, reason: 'ไม่มีข้อมูลตัวชี้วัด' };
  }

  const triggered =
    conditions.operator === 'gt'
      ? observed > conditions.threshold
      : observed >= conditions.threshold;

  return {
    triggered,
    observedValue: observed,
    reason: triggered
      ? `ค่า ${conditions.metric} (${observed.toFixed(2)} บาท) เกินเพดานที่กำหนด (${conditions.threshold} บาท)`
      : `ค่า ${conditions.metric} (${observed.toFixed(2)} บาท) ยังอยู่ในเกณฑ์ปกติ`,
  };
}

/**
 * Hard financial guardrail: active daily budgets + new daily budget <= daily_spend_cap
 */
export function checkDailySpendCap(params: {
  currentActiveDailyBudget: number;
  newDailyBudget: number;
  dailySpendCap: number;
}): { allowed: boolean; projectedTotal: number; remaining: number } {
  const projectedTotal = Number(
    (params.currentActiveDailyBudget + params.newDailyBudget).toFixed(2)
  );
  const remaining = Math.max(
    0,
    Number((params.dailySpendCap - params.currentActiveDailyBudget).toFixed(2))
  );
  return {
    allowed: projectedTotal <= params.dailySpendCap,
    projectedTotal,
    remaining,
  };
}

const AUTO_BOOST_METRIC_TH: Record<AutoBoostRuleInput['conditions']['metric'], string> = {
  likes: 'ยอดถูกใจ (Likes)',
  comments: 'ยอดคอมเมนต์',
  total_engagement: 'การมีส่วนร่วมรวม',
};

const STOP_LOSS_METRIC_TH: Record<StopLossRuleInput['conditions']['metric'], string> = {
  cost_per_message: 'ต้นทุนต่อแชท',
  cpc: 'ต้นทุนต่อคลิก (CPC)',
  spend: 'ยอดใช้จ่ายรายวัน',
};

/**
 * Generates a natural plain-Thai summary sentence describing a rule before saving.
 */
export function formatRuleSummaryTh(rule: AutomationRuleInput): string {
  if (rule.rule_type === 'auto_boost') {
    const presetLabel = META_AD_PRESETS[rule.action.preset_key].shortLabelTh;
    return `ถ้าโพสต์ Facebook ภายใน ${rule.conditions.lookback_hours} ชม. มี${AUTO_BOOST_METRIC_TH[rule.conditions.metric]}ถึง ${rule.conditions.threshold.toLocaleString()} ครั้งขึ้นไป ให้ยิงแอดแบบ "${presetLabel}" วันละ ${rule.action.daily_budget.toLocaleString()} บาท เป็นเวลา ${rule.action.duration_days} วันอัตโนมัติ`;
  }
  const opText = rule.conditions.operator === 'gt' ? 'มากกว่า' : 'ตั้งแต่';
  return `ถ้าแคมเปญใช้งบไปแล้วอย่างน้อย ${rule.conditions.min_spend.toLocaleString()} บาท และ${STOP_LOSS_METRIC_TH[rule.conditions.metric]} ${opText} ${rule.conditions.threshold.toLocaleString()} บาท ให้หยุดโฆษณาทันทีเพื่อคุมงบ`;
}
