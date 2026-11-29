import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGrowthInsights } from './growth-insights';
import type { PostRecord, SocialAccountRecord } from '../types';

const SAMPLE_ACCOUNTS: SocialAccountRecord[] = [
  {
    id: 'acc_fb',
    ownerId: 'u1',
    workspaceId: 'ws1',
    platform: 'facebook',
    platformAccountId: 'fb_101',
    accountName: 'ร้านคุณแอน แฟชั่น (FB)',
    avatarUrl: '',
    isActive: true,
    quotaLimit: 0,
    quotaUsed: 0,
    isDemo: true,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'acc_ig',
    ownerId: 'u1',
    workspaceId: 'ws1',
    platform: 'instagram',
    platformAccountId: 'ig_202',
    accountName: '@khunann.fashion',
    avatarUrl: '',
    isActive: true,
    quotaLimit: 0,
    quotaUsed: 0,
    isDemo: true,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'acc_line',
    ownerId: 'u1',
    workspaceId: 'ws1',
    platform: 'line',
    platformAccountId: 'line_303',
    accountName: 'LINE OA ร้านคุณแอน',
    avatarUrl: '',
    isActive: true,
    quotaLimit: 1000,
    quotaUsed: 120,
    isDemo: true,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
];

const SAMPLE_POSTS: PostRecord[] = [
  {
    id: 'post_1',
    ownerId: 'u1',
    workspaceId: 'ws1',
    baseCaption: 'คอลเลกชันใหม่พร้อมส่ง',
    mediaUrls: [],
    scheduledAt: '',
    status: 'completed',
    idempotencyKey: 'k1',
    createdAt: '2026-10-10T10:00:00Z',
    updatedAt: '2026-10-10T10:00:00Z',
    targets: [
      {
        id: 't1',
        socialAccountId: 'acc_fb',
        platform: 'facebook',
        accountName: 'ร้านคุณแอน แฟชั่น (FB)',
        platformAccountId: 'fb_101',
        customCaption: 'คอลเลกชันใหม่',
        status: 'published',
        platformPostId: 'p1',
        errorMessage: '',
        publishedAt: '2026-10-10T10:01:00Z',
        organicLikes: 180,
        organicComments: 24,
        organicShares: 12,
      },
      {
        id: 't2',
        socialAccountId: 'acc_ig',
        platform: 'instagram',
        accountName: '@khunann.fashion',
        platformAccountId: 'ig_202',
        customCaption: 'New drop!',
        status: 'published',
        platformPostId: 'p2',
        errorMessage: '',
        publishedAt: '2026-10-10T10:01:00Z',
        organicLikes: 240,
        organicComments: 19,
        organicShares: 8,
      },
    ],
  },
];

test('buildGrowthInsights returns deterministic series matching requested 7/14/30/90 day windows', () => {
  const ref = new Date('2026-11-28T10:00:00Z');
  const r7 = buildGrowthInsights(SAMPLE_ACCOUNTS, SAMPLE_POSTS, { days: 7, referenceDate: ref });
  const r30 = buildGrowthInsights(SAMPLE_ACCOUNTS, SAMPLE_POSTS, { days: 30, referenceDate: ref });
  const r90 = buildGrowthInsights(SAMPLE_ACCOUNTS, SAMPLE_POSTS, { days: 90, referenceDate: ref });

  assert.equal(r7.hasData, true);
  assert.equal(r7.points.length, 7);
  assert.equal(r30.points.length, 30);
  assert.equal(r90.points.length, 90);

  // Current follower total stays anchored consistently across date windows
  assert.equal(r7.totalFollowers, r30.totalFollowers);
  assert.equal(r30.totalFollowers, r90.totalFollowers);

  // Longer window accumulates higher net growth and engagements
  assert.ok(r30.totalNetGrowth > r7.totalNetGrowth);
  assert.ok(r90.totalNetGrowth > r30.totalNetGrowth);
  assert.ok(r30.totalEngagements > r7.totalEngagements);

  // Deterministic across repeated calls
  const r30Repeat = buildGrowthInsights(SAMPLE_ACCOUNTS, SAMPLE_POSTS, {
    days: 30,
    referenceDate: ref,
  });
  assert.deepEqual(r30, r30Repeat);
});

test('buildGrowthInsights respects channelFilter and keeps per-channel sums aligned with total', () => {
  const ref = new Date('2026-11-28T10:00:00Z');
  const all = buildGrowthInsights(SAMPLE_ACCOUNTS, SAMPLE_POSTS, {
    days: 14,
    channelFilter: 'all',
    referenceDate: ref,
  });
  const igOnly = buildGrowthInsights(SAMPLE_ACCOUNTS, SAMPLE_POSTS, {
    days: 14,
    channelFilter: 'instagram',
    referenceDate: ref,
  });

  assert.equal(all.channels.length, 3);
  const channelFollowerSum = all.channels.reduce((sum, c) => sum + c.currentFollowers, 0);
  assert.equal(channelFollowerSum, all.totalFollowers);

  assert.equal(igOnly.channels.length, 1);
  assert.equal(igOnly.channels[0].platform, 'instagram');
  assert.equal(igOnly.totalFollowers, igOnly.channels[0].currentFollowers);
  for (const pt of igOnly.points) {
    assert.equal(pt.facebookFollowers, 0);
    assert.equal(pt.lineFollowers, 0);
    assert.equal(pt.instagramFollowers, pt.totalFollowers);
  }
});

test('buildGrowthInsights handles empty/inactive accounts gracefully with zero NaNs', () => {
  const inactiveOnly = SAMPLE_ACCOUNTS.map((a) => ({ ...a, isActive: false }));
  const emptyResult = buildGrowthInsights(inactiveOnly, [], { days: 30 });

  assert.equal(emptyResult.hasData, false);
  assert.equal(emptyResult.points.length, 0);
  assert.equal(emptyResult.channels.length, 0);
  assert.equal(emptyResult.totalFollowers, 0);
  assert.equal(emptyResult.avgEngagementRate, 0);
  assert.equal(Number.isNaN(emptyResult.followerGrowthPct), false);
  assert.equal(Number.isNaN(emptyResult.engagementDeltaPct), false);
});
