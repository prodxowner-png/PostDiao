import type { PostRecord, SocialAccountRecord, SocialPlatform } from '../types';

export type GrowthWindowDays = 7 | 14 | 30 | 90;

export interface GrowthDailyPoint {
  dateKey: string;
  label: string;
  fullDateLabel: string;
  totalFollowers: number;
  netNewFollowers: number;
  facebookFollowers: number;
  instagramFollowers: number;
  lineFollowers: number;
  engagements: number;
  likes: number;
  comments: number;
  shares: number;
  engagementRate: number;
}

export interface ChannelGrowthSummary {
  accountId: string;
  platform: SocialPlatform;
  accountName: string;
  currentFollowers: number;
  netGrowth: number;
  growthPct: number;
  totalEngagements: number;
  avgEngagementRate: number;
}

export interface GrowthInsightsResult {
  hasData: boolean;
  days: GrowthWindowDays;
  points: GrowthDailyPoint[];
  channels: ChannelGrowthSummary[];
  totalFollowers: number;
  totalNetGrowth: number;
  followerGrowthPct: number;
  totalEngagements: number;
  engagementDeltaPct: number;
  avgEngagementRate: number;
  peakFollowersPoint: GrowthDailyPoint | null;
  peakEngagementPoint: GrowthDailyPoint | null;
}

const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;

const BASE_FOLLOWERS_BY_PLATFORM: Record<SocialPlatform, number> = {
  facebook: 18400,
  instagram: 12600,
  line: 4850,
};

const DAILY_GROWTH_RATE_BY_PLATFORM: Record<SocialPlatform, number> = {
  facebook: 0.0024,
  instagram: 0.0036,
  line: 0.0029,
};

const BASE_ENGAGEMENT_RATE_BY_PLATFORM: Record<SocialPlatform, number> = {
  facebook: 3.4,
  instagram: 5.1,
  line: 6.2,
};

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 10000;
}

function getBangkokDayParts(date: Date): {
  dateKey: string;
  label: string;
  fullDateLabel: string;
} {
  const bkk = new Date(date.getTime() + BANGKOK_OFFSET_MS);
  const year = bkk.getUTCFullYear();
  const month = String(bkk.getUTCMonth() + 1).padStart(2, '0');
  const day = String(bkk.getUTCDate()).padStart(2, '0');
  const dateKey = `${year}-${month}-${day}`;

  const label = new Intl.DateTimeFormat('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
  }).format(date);

  const fullDateLabel = new Intl.DateTimeFormat('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    year: '2-digit',
  }).format(date);

  return { dateKey, label, fullDateLabel };
}

function getChannelBaselineFollowers(account: SocialAccountRecord): number {
  const base = BASE_FOLLOWERS_BY_PLATFORM[account.platform] ?? 5000;
  const seed = hashSeed(`${account.id}:${account.platformAccountId}`);
  const variance = 0.78 + (seed % 45) / 100; // 0.78 - 1.22
  return Math.round(base * variance);
}

function matchesChannelFilter(
  account: SocialAccountRecord,
  channelFilter: string
): boolean {
  if (!channelFilter || channelFilter === 'all') return true;
  if (
    channelFilter === 'facebook' ||
    channelFilter === 'instagram' ||
    channelFilter === 'line'
  ) {
    return account.platform === channelFilter;
  }
  return account.id === channelFilter;
}

export function buildGrowthInsights(
  socialAccounts: SocialAccountRecord[],
  posts: PostRecord[],
  options?: {
    days?: GrowthWindowDays;
    channelFilter?: string;
    referenceDate?: Date;
  }
): GrowthInsightsResult {
  const days: GrowthWindowDays = options?.days ?? 30;
  const channelFilter = options?.channelFilter ?? 'all';
  const refDate = options?.referenceDate ?? new Date();

  const activeAccounts = socialAccounts.filter((acc) => acc.isActive);
  const filteredAccounts = activeAccounts.filter((acc) =>
    matchesChannelFilter(acc, channelFilter)
  );

  if (filteredAccounts.length === 0) {
    return {
      hasData: false,
      days,
      points: [],
      channels: [],
      totalFollowers: 0,
      totalNetGrowth: 0,
      followerGrowthPct: 0,
      totalEngagements: 0,
      engagementDeltaPct: 0,
      avgEngagementRate: 0,
      peakFollowersPoint: null,
      peakEngagementPoint: null,
    };
  }

  // Gather real organic engagement baseline per account/platform from published targets
  const organicByAccount = new Map<
    string,
    { likes: number; comments: number; shares: number; postCount: number }
  >();
  for (const post of posts) {
    for (const target of post.targets) {
      if (target.status !== 'published') continue;
      const existing = organicByAccount.get(target.socialAccountId) ?? {
        likes: 0,
        comments: 0,
        shares: 0,
        postCount: 0,
      };
      existing.likes += Math.max(0, target.organicLikes ?? 0);
      existing.comments += Math.max(0, target.organicComments ?? 0);
      existing.shares += Math.max(0, target.organicShares ?? 0);
      existing.postCount += 1;
      organicByAccount.set(target.socialAccountId, existing);
    }
  }

  // Generate day slots in chronological order (oldest -> newest)
  const dayDates: Date[] = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    dayDates.push(new Date(refDate.getTime() - offset * 24 * 60 * 60 * 1000));
  }

  // Accumulate per-channel series so both overall chart and breakdown match 1:1
  const channelSeries = new Map<
    string,
    Array<{
      followers: number;
      netNew: number;
      likes: number;
      comments: number;
      shares: number;
      engagementRate: number;
    }>
  >();

  for (const acc of filteredAccounts) {
    const endFollowers = getChannelBaselineFollowers(acc);
    const organic = organicByAccount.get(acc.id);
    const organicTotal = organic
      ? organic.likes + organic.comments + organic.shares
      : 0;
    const dailyRate = DAILY_GROWTH_RATE_BY_PLATFORM[acc.platform] ?? 0.0025;
    const baseEr = BASE_ENGAGEMENT_RATE_BY_PLATFORM[acc.platform] ?? 3.8;
    const seed = hashSeed(`${acc.id}:${acc.accountName}`);

    // Walk backward from endFollowers so switching 7d / 14d / 30d / 90d keeps
    // consistent current follower count while showing realistic historical curve
    const dailyNewList: number[] = [];
    for (let idx = 0; idx < days; idx += 1) {
      const wave =
        Math.sin((idx + (seed % 11)) * 0.48) * 0.25 +
        Math.cos((idx + (seed % 7)) * 0.23) * 0.15;
      const trendFactor = 0.85 + (idx / Math.max(1, days - 1)) * 0.35;
      const organicBoost = organicTotal > 0 ? Math.min(0.35, organicTotal / 1500) : 0;
      const rawDailyNew = Math.max(
        2,
        Math.round(endFollowers * dailyRate * (trendFactor + wave + organicBoost))
      );
      dailyNewList.push(rawDailyNew);
    }

    const totalAdded = dailyNewList.reduce((sum, n) => sum + n, 0);
    const startFollowers = Math.max(200, endFollowers - totalAdded);

    let runningFollowers = startFollowers;
    const rows = dayDates.map((_date, idx) => {
      const netNew = dailyNewList[idx];
      runningFollowers += netNew;

      const erWave =
        Math.sin((idx + (seed % 13)) * 0.55) * 0.65 +
        Math.cos((idx + (seed % 5)) * 0.31) * 0.35;
      const postLift = organic && organic.postCount > 0 ? Math.min(1.2, organic.postCount * 0.25) : 0;
      const engagementRate = Number(
        Math.max(1.1, baseEr + postLift + erWave).toFixed(2)
      );

      // Daily engagements scaled to followers * engagementRate * reach ratio (~0.18)
      const reachSample = Math.max(120, Math.round(runningFollowers * 0.18));
      const totalDayEng = Math.max(
        8,
        Math.round((reachSample * engagementRate) / 100)
      );
      const likes = Math.round(totalDayEng * 0.68);
      const comments = Math.round(totalDayEng * 0.2);
      const shares = Math.max(0, totalDayEng - likes - comments);

      return {
        followers: runningFollowers,
        netNew,
        likes,
        comments,
        shares,
        engagementRate,
      };
    });

    channelSeries.set(acc.id, rows);
  }

  const points: GrowthDailyPoint[] = dayDates.map((date, idx) => {
    const parts = getBangkokDayParts(date);
    let totalFollowers = 0;
    let netNewFollowers = 0;
    let facebookFollowers = 0;
    let instagramFollowers = 0;
    let lineFollowers = 0;
    let likes = 0;
    let comments = 0;
    let shares = 0;
    let weightedErSum = 0;

    for (const acc of filteredAccounts) {
      const row = channelSeries.get(acc.id)?.[idx];
      if (!row) continue;
      totalFollowers += row.followers;
      netNewFollowers += row.netNew;
      if (acc.platform === 'facebook') facebookFollowers += row.followers;
      if (acc.platform === 'instagram') instagramFollowers += row.followers;
      if (acc.platform === 'line') lineFollowers += row.followers;
      likes += row.likes;
      comments += row.comments;
      shares += row.shares;
      weightedErSum += row.engagementRate * row.followers;
    }

    const engagements = likes + comments + shares;
    const engagementRate =
      totalFollowers > 0 ? Number((weightedErSum / totalFollowers).toFixed(2)) : 0;

    return {
      dateKey: parts.dateKey,
      label: parts.label,
      fullDateLabel: parts.fullDateLabel,
      totalFollowers,
      netNewFollowers,
      facebookFollowers,
      instagramFollowers,
      lineFollowers,
      engagements,
      likes,
      comments,
      shares,
      engagementRate,
    };
  });

  const channels: ChannelGrowthSummary[] = filteredAccounts
    .map((acc) => {
      const rows = channelSeries.get(acc.id) ?? [];
      const firstRow = rows[0];
      const lastRow = rows[rows.length - 1];
      const netGrowth = rows.reduce((sum, r) => sum + r.netNew, 0);
      const startBase = firstRow ? Math.max(1, firstRow.followers - firstRow.netNew) : 1;
      const currentFollowers = lastRow?.followers ?? getChannelBaselineFollowers(acc);
      const growthPct = Number(((netGrowth / startBase) * 100).toFixed(1));
      const totalEngagements = rows.reduce(
        (sum, r) => sum + r.likes + r.comments + r.shares,
        0
      );
      const avgEngagementRate =
        rows.length > 0
          ? Number(
              (rows.reduce((sum, r) => sum + r.engagementRate, 0) / rows.length).toFixed(2)
            )
          : 0;

      return {
        accountId: acc.id,
        platform: acc.platform,
        accountName: acc.accountName,
        currentFollowers,
        netGrowth,
        growthPct,
        totalEngagements,
        avgEngagementRate,
      };
    })
    .sort((a, b) => b.currentFollowers - a.currentFollowers);

  const lastPoint = points[points.length - 1];
  const firstPoint = points[0];
  const totalFollowers = lastPoint?.totalFollowers ?? 0;
  const totalNetGrowth = points.reduce((sum, p) => sum + p.netNewFollowers, 0);
  const startFollowersTotal = firstPoint
    ? Math.max(1, firstPoint.totalFollowers - firstPoint.netNewFollowers)
    : 1;
  const followerGrowthPct = Number(
    ((totalNetGrowth / startFollowersTotal) * 100).toFixed(1)
  );

  const totalEngagements = points.reduce((sum, p) => sum + p.engagements, 0);
  const avgEngagementRate =
    points.length > 0
      ? Number(
          (
            points.reduce((sum, p) => sum + p.engagementRate, 0) / points.length
          ).toFixed(2)
        )
      : 0;

  const half = Math.max(1, Math.floor(points.length / 2));
  const earlyEng = points.slice(0, half).reduce((sum, p) => sum + p.engagements, 0) / half;
  const lateSlice = points.slice(half);
  const lateEng =
    lateSlice.length > 0
      ? lateSlice.reduce((sum, p) => sum + p.engagements, 0) / lateSlice.length
      : earlyEng;
  const engagementDeltaPct =
    earlyEng > 0 ? Number((((lateEng - earlyEng) / earlyEng) * 100).toFixed(1)) : 0;

  let peakFollowersPoint: GrowthDailyPoint | null = null;
  let peakEngagementPoint: GrowthDailyPoint | null = null;
  for (const pt of points) {
    if (!peakFollowersPoint || pt.totalFollowers > peakFollowersPoint.totalFollowers) {
      peakFollowersPoint = pt;
    }
    if (!peakEngagementPoint || pt.engagements > peakEngagementPoint.engagements) {
      peakEngagementPoint = pt;
    }
  }

  return {
    hasData: true,
    days,
    points,
    channels,
    totalFollowers,
    totalNetGrowth,
    followerGrowthPct,
    totalEngagements,
    engagementDeltaPct,
    avgEngagementRate,
    peakFollowersPoint,
    peakEngagementPoint,
  };
}
