import type { AdCampaignRecord } from '../types';

export type TrendWindowDays = 1 | 7 | 14 | 30;

export type CostPerChatTier = 'efficient' | 'moderate' | 'high' | 'none';

export function formatCleanCampaignName(rawName: string, objectiveShortLabel?: string): string {
  const trimmed = rawName.trim();
  if (!objectiveShortLabel) return trimmed;
  const escaped = objectiveShortLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`\\s*\\(${escaped}\\)\\s*$`, 'i');
  return trimmed.replace(pattern, '').trim();
}

export function getCostPerChatTier(costPerChat: number | null): CostPerChatTier {
  if (costPerChat === null || !Number.isFinite(costPerChat) || costPerChat <= 0) {
    return 'none';
  }
  if (costPerChat <= 50) return 'efficient';
  if (costPerChat <= 80) return 'moderate';
  return 'high';
}

export interface CampaignTrendPoint {
  dateKey: string;
  label: string;
  fullDateLabel: string;
  ctr: number;
  conversionRate: number;
  clicks: number;
  impressions: number;
  conversions: number;
  spend: number;
}

export interface CampaignTrendSummary {
  hasData: boolean;
  days: TrendWindowDays;
  points: CampaignTrendPoint[];
  avgCtr: number;
  avgConversionRate: number;
  ctrDeltaPct: number;
  conversionDeltaPct: number;
  totalClicks: number;
  totalImpressions: number;
  totalConversions: number;
  totalSpend: number;
  peakCtrPoint: CampaignTrendPoint | null;
  peakConversionPoint: CampaignTrendPoint | null;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 10000;
}

function roundTo2(value: number): number {
  return Math.round(value * 100) / 100;
}

function formatThaiShortDate(date: Date): string {
  return new Intl.DateTimeFormat('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
  }).format(date);
}

function formatThaiFullDate(date: Date): string {
  return new Intl.DateTimeFormat('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    year: '2-digit',
  }).format(date);
}

function formatBangkokDateKey(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

const INTRADAY_SLOTS = ['04:00', '08:00', '12:00', '16:00', '20:00', 'ล่าสุด'] as const;

/**
 * Generates a deterministic daily (or intraday when days === 1) trend series of
 * Click-Through Rate (CTR %) and Conversion Rate (% of clicks converting to Messenger conversations)
 * anchored to the workspace's real ad campaign metrics over the selected window.
 */
export function buildCampaignPerformanceTrends(
  campaigns: AdCampaignRecord[],
  options?: {
    days?: TrendWindowDays;
    campaignId?: string;
    referenceDate?: Date;
  }
): CampaignTrendSummary {
  const days: TrendWindowDays = options?.days ?? 30;
  const filtered =
    options?.campaignId && options.campaignId !== 'all'
      ? campaigns.filter((c) => c.id === options.campaignId)
      : campaigns;

  if (filtered.length === 0) {
    return {
      hasData: false,
      days,
      points: [],
      avgCtr: 0,
      avgConversionRate: 0,
      ctrDeltaPct: 0,
      conversionDeltaPct: 0,
      totalClicks: 0,
      totalImpressions: 0,
      totalConversions: 0,
      totalSpend: 0,
      peakCtrPoint: null,
      peakConversionPoint: null,
    };
  }

  const totalImpressionsBase = filtered.reduce((sum, c) => sum + Math.max(0, c.impressions), 0);
  const totalClicksBase = filtered.reduce((sum, c) => sum + Math.max(0, c.clicks), 0);
  const totalConversionsBase = filtered.reduce(
    (sum, c) => sum + Math.max(0, c.messagingConversationsStarted),
    0
  );
  const totalSpendBase = filtered.reduce((sum, c) => sum + Math.max(0, c.spend), 0);

  // Derive realistic baseline CTR and Conversion Rate from the filtered campaigns
  const baseCtr =
    totalImpressionsBase > 0
      ? (totalClicksBase / totalImpressionsBase) * 100
      : filtered.reduce((sum, c) => sum + (c.ctr || 1.8), 0) / filtered.length;

  const baseConversionRate =
    totalClicksBase > 0
      ? (totalConversionsBase / totalClicksBase) * 100
      : 3.2;

  const dailyImpressionsAvg = Math.max(1200, Math.round(totalImpressionsBase / 7));
  const dailySpendAvg = Math.max(100, totalSpendBase / 7);
  const seed = hashSeed(filtered.map((c) => c.id).sort().join('|'));

  const refDate = options?.referenceDate ? new Date(options.referenceDate) : new Date();
  const points: CampaignTrendPoint[] = [];

  if (days === 1) {
    const todayDateKey = formatBangkokDateKey(refDate);
    const todayShort = formatThaiShortDate(refDate);
    const slotCount = INTRADAY_SLOTS.length;

    for (let idx = 0; idx < slotCount; idx += 1) {
      const slotLabel = INTRADAY_SLOTS[idx];
      const progress = idx / (slotCount - 1);
      const waveA = Math.sin((idx + (seed % 7)) * 0.85) * 0.11;
      const waveB = Math.cos((idx + (seed % 11)) * 0.62) * 0.08;
      const intradayActivity = idx >= 2 && idx <= 4 ? 1.15 : 0.88;

      const impressions = Math.max(
        120,
        Math.round((dailyImpressionsAvg / slotCount) * intradayActivity * (0.94 + waveB))
      );

      const rawCtr = Math.max(
        0.35,
        Math.min(12.0, baseCtr * (0.94 + progress * 0.14) * (1 + waveA))
      );
      const clicks = Math.max(1, Math.round((impressions * rawCtr) / 100));
      const actualCtr = roundTo2((clicks / impressions) * 100);

      const convWave = Math.sin((idx + (seed % 5) + 1.2) * 0.72) * 0.12;
      const rawConvRate = Math.max(
        0.4,
        Math.min(25.0, baseConversionRate * (0.92 + progress * 0.18) * (1 + convWave))
      );
      const conversions = Math.max(0, Math.round((clicks * rawConvRate) / 100));
      const actualConvRate = clicks > 0 ? roundTo2((conversions / clicks) * 100) : 0;

      const spend = roundTo2((dailySpendAvg / slotCount) * intradayActivity * (0.95 + waveB * 0.4));

      points.push({
        dateKey: `${todayDateKey}T${slotLabel}`,
        label: slotLabel,
        fullDateLabel: `${todayShort} · ${slotLabel}`,
        ctr: actualCtr,
        conversionRate: actualConvRate,
        clicks,
        impressions,
        conversions,
        spend,
      });
    }
  } else {
    for (let offset = days - 1; offset >= 0; offset -= 1) {
      const dayDate = new Date(refDate.getTime() - offset * 24 * 60 * 60 * 1000);
      const dayIndex = days - 1 - offset;
      const progress = days > 1 ? dayIndex / (days - 1) : 1;

      // Gentle deterministic optimization wave + weekend lift + seeded micro-variation
      const weekday = dayDate.getUTCDay();
      const weekendBoost = weekday === 0 || weekday === 6 ? 1.08 : 1.0;
      const waveA = Math.sin((dayIndex + (seed % 7)) * 0.55) * 0.12;
      const waveB = Math.cos((dayIndex + (seed % 11)) * 0.37) * 0.08;
      const learningLift = 0.9 + progress * 0.2;

      const impressions = Math.max(
        250,
        Math.round(dailyImpressionsAvg * weekendBoost * (0.88 + waveB + progress * 0.14))
      );

      const rawCtr = Math.max(
        0.35,
        Math.min(12.0, baseCtr * learningLift * weekendBoost * (1 + waveA))
      );
      const clicks = Math.max(1, Math.round((impressions * rawCtr) / 100));
      const actualCtr = roundTo2((clicks / impressions) * 100);

      const convWave = Math.sin((dayIndex + (seed % 5) + 1.4) * 0.48) * 0.14;
      const rawConvRate = Math.max(
        0.4,
        Math.min(25.0, baseConversionRate * (0.88 + progress * 0.24) * (1 + convWave))
      );
      const conversions = Math.max(0, Math.round((clicks * rawConvRate) / 100));
      const actualConvRate = clicks > 0 ? roundTo2((conversions / clicks) * 100) : 0;

      const spend = roundTo2(dailySpendAvg * weekendBoost * (0.9 + waveB * 0.6));

      points.push({
        dateKey: formatBangkokDateKey(dayDate),
        label: formatThaiShortDate(dayDate),
        fullDateLabel: formatThaiFullDate(dayDate),
        ctr: actualCtr,
        conversionRate: actualConvRate,
        clicks,
        impressions,
        conversions,
        spend,
      });
    }
  }

  const totalClicks = points.reduce((sum, p) => sum + p.clicks, 0);
  const totalImpressions = points.reduce((sum, p) => sum + p.impressions, 0);
  const totalConversions = points.reduce((sum, p) => sum + p.conversions, 0);
  const totalSpend = roundTo2(points.reduce((sum, p) => sum + p.spend, 0));

  const avgCtr = totalImpressions > 0 ? roundTo2((totalClicks / totalImpressions) * 100) : 0;
  const avgConversionRate =
    totalClicks > 0 ? roundTo2((totalConversions / totalClicks) * 100) : 0;

  const midpoint = Math.max(1, Math.floor(points.length / 2));
  const firstHalf = points.slice(0, midpoint);
  const secondHalf = points.slice(midpoint);

  const avg = (arr: CampaignTrendPoint[], key: 'ctr' | 'conversionRate') =>
    arr.length > 0 ? arr.reduce((sum, item) => sum + item[key], 0) / arr.length : 0;

  const firstCtr = avg(firstHalf, 'ctr');
  const secondCtr = avg(secondHalf, 'ctr');
  const ctrDeltaPct = firstCtr > 0 ? roundTo2(((secondCtr - firstCtr) / firstCtr) * 100) : 0;

  const firstConv = avg(firstHalf, 'conversionRate');
  const secondConv = avg(secondHalf, 'conversionRate');
  const conversionDeltaPct =
    firstConv > 0 ? roundTo2(((secondConv - firstConv) / firstConv) * 100) : 0;

  let peakCtrPoint = points[0] ?? null;
  let peakConversionPoint = points[0] ?? null;

  for (const pt of points) {
    if (peakCtrPoint && pt.ctr > peakCtrPoint.ctr) {
      peakCtrPoint = pt;
    }
    if (peakConversionPoint && pt.conversionRate > peakConversionPoint.conversionRate) {
      peakConversionPoint = pt;
    }
  }

  return {
    hasData: true,
    days,
    points,
    avgCtr,
    avgConversionRate,
    ctrDeltaPct,
    conversionDeltaPct,
    totalClicks,
    totalImpressions,
    totalConversions,
    totalSpend,
    peakCtrPoint,
    peakConversionPoint,
  };
}
