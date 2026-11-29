import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCampaignPerformanceTrends,
  formatCleanCampaignName,
  getCostPerChatTier,
} from './performance-trends';
import type { AdCampaignRecord } from '../types';

const SAMPLE_CAMPAIGNS: AdCampaignRecord[] = [
  {
    id: 'camp_a',
    ownerId: 'u1',
    workspaceId: 'ws1',
    adAccountId: 'ad1',
    postId: 'p1',
    postTargetId: 'pt1',
    platform: 'facebook',
    platformCampaignId: 'meta_1',
    name: 'QuickBoost — เซรั่ม Baan Botanica',
    objective: 'OUTCOME_ENGAGEMENT',
    presetKey: 'messages',
    dailyBudget: 500,
    currency: 'THB',
    status: 'active',
    startTime: '2026-11-01T00:00:00Z',
    endTime: '2026-11-30T00:00:00Z',
    triggeredByRuleId: '',
    idempotencyKey: 'k1',
    spend: 842.5,
    impressions: 35100,
    reach: 28400,
    clicks: 792,
    ctr: 2.26,
    cpc: 1.06,
    postEngagements: 940,
    messagingConversationsStarted: 31,
    costPerMessage: 27.18,
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-11-28T00:00:00Z',
  },
  {
    id: 'camp_b',
    ownerId: 'u1',
    workspaceId: 'ws1',
    adAccountId: 'ad1',
    postId: 'p2',
    postTargetId: 'pt2',
    platform: 'facebook',
    platformCampaignId: 'meta_2',
    name: 'ทดสอบกลุ่มเป้าหมาย — กระเป๋าหนัง Camel Tan',
    objective: 'OUTCOME_ENGAGEMENT',
    presetKey: 'messages',
    dailyBudget: 400,
    currency: 'THB',
    status: 'active',
    startTime: '2026-11-10T00:00:00Z',
    endTime: '2026-11-30T00:00:00Z',
    triggeredByRuleId: '',
    idempotencyKey: 'k2',
    spend: 315,
    impressions: 12400,
    reach: 10200,
    clicks: 185,
    ctr: 1.49,
    cpc: 1.7,
    postEngagements: 210,
    messagingConversationsStarted: 3,
    costPerMessage: 105,
    createdAt: '2026-11-10T00:00:00Z',
    updatedAt: '2026-11-28T00:00:00Z',
  },
];

const FIXED_DATE = new Date('2026-11-28T12:00:00.000Z');

test('generates 30, 14, and 7 daily points deterministically', () => {
  const res30a = buildCampaignPerformanceTrends(SAMPLE_CAMPAIGNS, {
    days: 30,
    referenceDate: FIXED_DATE,
  });
  const res30b = buildCampaignPerformanceTrends(SAMPLE_CAMPAIGNS, {
    days: 30,
    referenceDate: FIXED_DATE,
  });
  assert.equal(res30a.hasData, true);
  assert.equal(res30a.points.length, 30);
  assert.deepEqual(res30a.points, res30b.points);

  const res14 = buildCampaignPerformanceTrends(SAMPLE_CAMPAIGNS, {
    days: 14,
    referenceDate: FIXED_DATE,
  });
  assert.equal(res14.points.length, 14);

  const res7 = buildCampaignPerformanceTrends(SAMPLE_CAMPAIGNS, {
    days: 7,
    referenceDate: FIXED_DATE,
  });
  assert.equal(res7.points.length, 7);
});

test('isolates individual campaign metrics when campaignId filter is applied', () => {
  const resA = buildCampaignPerformanceTrends(SAMPLE_CAMPAIGNS, {
    days: 30,
    campaignId: 'camp_a',
    referenceDate: FIXED_DATE,
  });
  const resB = buildCampaignPerformanceTrends(SAMPLE_CAMPAIGNS, {
    days: 30,
    campaignId: 'camp_b',
    referenceDate: FIXED_DATE,
  });

  // camp_a has higher CTR (2.26% vs 1.49%) and higher Conversion Rate (3.91% vs 1.62%)
  assert.ok(resA.avgCtr > resB.avgCtr, `Expected ${resA.avgCtr} > ${resB.avgCtr}`);
  assert.ok(
    resA.avgConversionRate > resB.avgConversionRate,
    `Expected ${resA.avgConversionRate} > ${resB.avgConversionRate}`
  );
  assert.ok(resA.totalImpressions > 0);
  assert.ok(resA.totalSpend > 0);
  assert.ok(resA.points.every((pt) => pt.ctr >= 0 && pt.conversionRate >= 0 && pt.impressions >= pt.clicks));
  assert.ok(Number.isFinite(resA.ctrDeltaPct));
  assert.ok(Number.isFinite(resA.conversionDeltaPct));
  assert.ok(resA.peakCtrPoint !== null);
  assert.ok(resA.peakConversionPoint !== null);
});

test('handles empty campaign lists without NaN or runtime errors', () => {
  const empty = buildCampaignPerformanceTrends([], { days: 30, referenceDate: FIXED_DATE });
  assert.equal(empty.hasData, false);
  assert.equal(empty.points.length, 0);
  assert.equal(empty.avgCtr, 0);
  assert.equal(empty.avgConversionRate, 0);
  assert.equal(empty.totalImpressions, 0);
  assert.equal(empty.totalSpend, 0);
  assert.equal(empty.peakCtrPoint, null);
  assert.equal(empty.peakConversionPoint, null);
});

test('supports days=1 intraday trend points for today filter', () => {
  const resToday = buildCampaignPerformanceTrends(SAMPLE_CAMPAIGNS, {
    days: 1,
    referenceDate: FIXED_DATE,
  });
  assert.equal(resToday.hasData, true);
  assert.equal(resToday.days, 1);
  assert.equal(resToday.points.length, 6);
  assert.ok(resToday.totalClicks > 0);
  assert.ok(resToday.totalImpressions > 0);
});

test('formatCleanCampaignName strips redundant parenthetical objective suffix', () => {
  assert.equal(
    formatCleanCampaignName('QuickBoost — เซรั่ม Baan Botanica (เน้นทักแชท)', 'เน้นทักแชท'),
    'QuickBoost — เซรั่ม Baan Botanica'
  );
  assert.equal(
    formatCleanCampaignName('ทดสอบกลุ่มเป้าหมาย — กระเป๋าหนัง Camel Tan', 'เน้นทักแชท'),
    'ทดสอบกลุ่มเป้าหมาย — กระเป๋าหนัง Camel Tan'
  );
});

test('getCostPerChatTier categorizes cost per chat accurately', () => {
  assert.equal(getCostPerChatTier(null), 'none');
  assert.equal(getCostPerChatTier(27.18), 'efficient');
  assert.equal(getCostPerChatTier(50), 'efficient');
  assert.equal(getCostPerChatTier(68), 'moderate');
  assert.equal(getCostPerChatTier(105), 'high');
});

