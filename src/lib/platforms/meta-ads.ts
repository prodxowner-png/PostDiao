import { getAdPreset } from '../ads/presets';
import type { AdPresetKey } from '../types';

const GRAPH_BASE = 'https://graph.facebook.com/v21.0';
const ZERO_DECIMAL_CURRENCIES = new Set(['JPY', 'KRW', 'VND', 'IDR']);
const META_ADS_TIMEOUT_MS = 20_000;

interface MetaApiError {
  error?: {
    message?: string;
    code?: number;
    error_user_msg?: string;
  };
}

/**
 * Converts major currency amount to Meta Marketing API minor units (e.g., THB -> satang * 100).
 */
export function toMinorCurrencyUnit(amount: number, currency = 'THB'): number {
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('งบประมาณต้องเป็นตัวเลขที่มากกว่า 0');
  }
  const normalized = currency.toUpperCase();
  if (ZERO_DECIMAL_CURRENCIES.has(normalized)) {
    return Math.round(amount);
  }
  return Math.round(amount * 100);
}

/**
 * Ensures object_story_id always conforms to `{pageId}_{postId}`.
 */
export function normalizeObjectStoryId(pageId: string, platformPostId: string): string {
  const cleanPage = pageId.trim();
  const cleanPost = platformPostId.trim();
  if (!cleanPage || !cleanPost) {
    throw new Error('ข้อมูล Page ID หรือ Platform Post ID ไม่ครบถ้วน');
  }
  if (cleanPost.includes('_')) {
    return cleanPost;
  }
  return `${cleanPage}_${cleanPost}`;
}

async function metaAdsRequest<T>(
  path: string,
  method: 'GET' | 'POST',
  accessToken: string,
  body?: Record<string, unknown>
): Promise<T> {
  const url = new URL(`${GRAPH_BASE}${path}`);
  const init: RequestInit = {
    method,
    signal: AbortSignal.timeout(META_ADS_TIMEOUT_MS),
  };

  if (method === 'GET') {
    url.searchParams.set('access_token', accessToken);
  } else {
    init.headers = { 'Content-Type': 'application/json' };
    init.body = JSON.stringify({ ...body, access_token: accessToken });
  }

  const res = await fetch(url.toString(), init);
  const rawText = await res.text();
  let data: T & MetaApiError;
  try {
    data = JSON.parse(rawText) as T & MetaApiError;
  } catch {
    throw new Error(`Meta Marketing API ตอบกลับผิดรูปแบบ (${res.status})`);
  }

  if (!res.ok || data.error) {
    throw new Error(
      `Meta Marketing API Error (${res.status}): ${
        data.error?.error_user_msg ?? data.error?.message ?? 'Unknown error'
      }`
    );
  }
  return data;
}

export interface MetaConnectedPage {
  id: string;
  name: string;
  accessToken: string;
  avatarUrl: string;
  instagramBusinessAccount?: {
    id: string;
    name: string;
    avatarUrl: string;
  };
}

export interface MetaConnectedAdAccount {
  id: string; // e.g., act_123456
  name: string;
  currency: string;
  accountStatus: number;
}

/**
 * Fetches Facebook Pages (with their separate Page Access Tokens), linked Instagram Business
 * accounts, and Meta Ad Accounts from Graph API v21.0 after OAuth login.
 */
export async function fetchMetaConnectedAssets(userAccessToken: string): Promise<{
  pages: MetaConnectedPage[];
  adAccounts: MetaConnectedAdAccount[];
}> {
  const pageFields =
    'id,name,access_token,picture{url},instagram_business_account{id,username,name,profile_picture_url}';
  const adFields = 'id,account_id,name,currency,account_status';

  const [pagesRes, adAccountsRes] = await Promise.all([
    metaAdsRequest<{
      data?: Array<{
        id: string;
        name: string;
        access_token?: string;
        picture?: { data?: { url?: string } };
        instagram_business_account?: {
          id: string;
          username?: string;
          name?: string;
          profile_picture_url?: string;
        };
      }>;
    }>(`/me/accounts?fields=${encodeURIComponent(pageFields)}&limit=25`, 'GET', userAccessToken),
    metaAdsRequest<{
      data?: Array<{
        id: string;
        account_id?: string;
        name?: string;
        currency?: string;
        account_status?: number;
      }>;
    }>(`/me/adaccounts?fields=${encodeURIComponent(adFields)}&limit=25`, 'GET', userAccessToken),
  ]);

  const pages: MetaConnectedPage[] = (pagesRes.data ?? [])
    .filter((p) => p.id && p.access_token)
    .map((p) => ({
      id: p.id,
      name: p.name || `Facebook Page ${p.id}`,
      accessToken: p.access_token!,
      avatarUrl: p.picture?.data?.url ?? '',
      ...(p.instagram_business_account?.id
        ? {
            instagramBusinessAccount: {
              id: p.instagram_business_account.id,
              name:
                p.instagram_business_account.username
                  ? `@${p.instagram_business_account.username}`
                  : p.instagram_business_account.name || `IG ${p.instagram_business_account.id}`,
              avatarUrl: p.instagram_business_account.profile_picture_url ?? '',
            },
          }
        : {}),
    }));

  const adAccounts: MetaConnectedAdAccount[] = (adAccountsRes.data ?? [])
    .filter((a) => a.id)
    .map((a) => ({
      id: a.id.startsWith('act_') ? a.id : `act_${a.account_id || a.id}`,
      name: a.name || a.id,
      currency: (a.currency || 'THB').toUpperCase(),
      accountStatus: Number(a.account_status ?? 1),
    }));

  return { pages, adAccounts };
}

export interface QuickBoostLaunchParams {
  platformAdAccountId: string;
  userAccessToken: string;
  pageId: string;
  platformPostId: string;
  campaignName: string;
  presetKey: AdPresetKey;
  dailyBudget: number;
  currency: string;
  durationDays: number;
  geoLocation?: {
    lat: number;
    lng: number;
    radiusKm: number;
  };
}

export interface QuickBoostLaunchResult {
  platformCampaignId: string;
  platformAdSetId: string;
  platformCreativeId: string;
  platformAdId: string;
  objective: string;
  startTime: string;
  endTime: string;
}

/**
 * Atomic 4-Step Safe Launch (`PAUSED`-First):
 * 1. Create Campaign (PAUSED)
 * 2. Create AdSet (PAUSED) using minor currency units
 * 3. Create AdCreative referencing object_story_id
 * 4. Create Ad (PAUSED)
 * 5. Activate Campaign -> AdSet -> Ad sequentially only after steps 1-4 succeed
 */
export async function createQuickBoostCampaign(
  params: QuickBoostLaunchParams
): Promise<QuickBoostLaunchResult> {
  if (params.dailyBudget < 50) {
    throw new Error('งบประมาณโฆษณาขั้นต่ำคือ 50 บาทต่อวัน');
  }

  const actId = params.platformAdAccountId.startsWith('act_')
    ? params.platformAdAccountId
    : `act_${params.platformAdAccountId}`;

  const preset = getAdPreset(params.presetKey);
  const dailyBudgetMinor = toMinorCurrencyUnit(params.dailyBudget, params.currency);
  const objectStoryId = normalizeObjectStoryId(params.pageId, params.platformPostId);

  const now = new Date();
  const startTime = now.toISOString();
  const endTime = new Date(
    now.getTime() + params.durationDays * 24 * 60 * 60 * 1000
  ).toISOString();

  const campaign = await metaAdsRequest<{ id: string }>(
    `/${actId}/campaigns`,
    'POST',
    params.userAccessToken,
    {
      name: params.campaignName,
      objective: preset.objective,
      status: 'PAUSED',
      special_ad_categories: [],
    }
  );

  const targeting: Record<string, unknown> =
    preset.supportsGeoRadius && params.geoLocation
      ? {
          geo_locations: {
            custom_locations: [
              {
                latitude: params.geoLocation.lat,
                longitude: params.geoLocation.lng,
                radius: params.geoLocation.radiusKm,
                distance_unit: 'kilometer',
              },
            ],
          },
          age_min: 18,
          age_max: 65,
        }
      : {
          geo_locations: { countries: ['TH'] },
          age_min: 18,
          age_max: 65,
        };

  const adSetBody: Record<string, unknown> = {
    name: `${params.campaignName} — AdSet`,
    campaign_id: campaign.id,
    daily_budget: dailyBudgetMinor,
    billing_event: preset.billingEvent,
    optimization_goal: preset.optimizationGoal,
    bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
    targeting,
    start_time: startTime,
    end_time: endTime,
    status: 'PAUSED',
    promoted_object: { page_id: params.pageId },
  };
  if (preset.destinationType) {
    adSetBody.destination_type = preset.destinationType;
  }

  const adSet = await metaAdsRequest<{ id: string }>(
    `/${actId}/adsets`,
    'POST',
    params.userAccessToken,
    adSetBody
  );

  const creative = await metaAdsRequest<{ id: string }>(
    `/${actId}/adcreatives`,
    'POST',
    params.userAccessToken,
    {
      name: `${params.campaignName} — Creative`,
      object_story_id: objectStoryId,
    }
  );

  const ad = await metaAdsRequest<{ id: string }>(
    `/${actId}/ads`,
    'POST',
    params.userAccessToken,
    {
      name: `${params.campaignName} — Ad`,
      adset_id: adSet.id,
      creative: { creative_id: creative.id },
      status: 'PAUSED',
    }
  );

  // Activate top-down sequentially to avoid Meta Graph API parent-paused race conditions
  await metaAdsRequest(`/${campaign.id}`, 'POST', params.userAccessToken, { status: 'ACTIVE' });
  await metaAdsRequest(`/${adSet.id}`, 'POST', params.userAccessToken, { status: 'ACTIVE' });
  await metaAdsRequest(`/${ad.id}`, 'POST', params.userAccessToken, { status: 'ACTIVE' });

  return {
    platformCampaignId: campaign.id,
    platformAdSetId: adSet.id,
    platformCreativeId: creative.id,
    platformAdId: ad.id,
    objective: preset.objective,
    startTime,
    endTime,
  };
}

export async function updateCampaignStatus(
  platformCampaignId: string,
  status: 'ACTIVE' | 'PAUSED',
  userAccessToken: string
): Promise<void> {
  await metaAdsRequest(`/${platformCampaignId}`, 'POST', userAccessToken, { status });
}

export interface CampaignInsightsData {
  spend: number;
  impressions: number;
  reach: number;
  clicks: number;
  ctr: number;
  cpc: number;
  postEngagements: number;
  messagingConversationsStarted: number;
  costPerMessage: number | null;
}

export async function getCampaignInsights(
  platformCampaignId: string,
  userAccessToken: string,
  datePreset: 'today' | 'maximum' = 'today'
): Promise<CampaignInsightsData> {
  const fields = 'spend,impressions,reach,clicks,ctr,cpc,actions';
  const res = await metaAdsRequest<{
    data?: Array<{
      spend?: string;
      impressions?: string;
      reach?: string;
      clicks?: string;
      ctr?: string;
      cpc?: string;
      actions?: Array<{ action_type: string; value: string }>;
    }>;
  }>(
    `/${platformCampaignId}/insights?fields=${fields}&date_preset=${datePreset}`,
    'GET',
    userAccessToken
  );

  const row = res.data?.[0];
  if (!row) {
    return {
      spend: 0,
      impressions: 0,
      reach: 0,
      clicks: 0,
      ctr: 0,
      cpc: 0,
      postEngagements: 0,
      messagingConversationsStarted: 0,
      costPerMessage: null,
    };
  }

  const spend = Number.parseFloat(row.spend ?? '0') || 0;
  const impressions = Number.parseInt(row.impressions ?? '0', 10) || 0;
  const reach = Number.parseInt(row.reach ?? '0', 10) || 0;
  const clicks = Number.parseInt(row.clicks ?? '0', 10) || 0;
  const ctr = Number.parseFloat(row.ctr ?? '0') || 0;
  const cpc = Number.parseFloat(row.cpc ?? '0') || 0;
  const actions = row.actions ?? [];

  const getActionCount = (types: string[]): number => {
    for (const type of types) {
      const found = actions.find((a) => a.action_type === type);
      if (found) return Number.parseInt(found.value, 10) || 0;
    }
    return 0;
  };

  const postEngagements = getActionCount(['post_engagement']);
  const messagingConversationsStarted = getActionCount([
    'onsite_conversion.messaging_conversation_started_7d',
    'onsite_conversion.messaging_first_reply',
  ]);
  const costPerMessage =
    messagingConversationsStarted > 0
      ? Number((spend / messagingConversationsStarted).toFixed(2))
      : null;

  return {
    spend,
    impressions,
    reach,
    clicks,
    ctr,
    cpc,
    postEngagements,
    messagingConversationsStarted,
    costPerMessage,
  };
}

export async function getOrganicPostEngagement(
  objectStoryId: string,
  pageAccessToken: string
): Promise<{ likes: number; comments: number; shares: number; totalEngagement: number }> {
  const fields = 'reactions.summary(total_count),comments.summary(total_count),shares';
  const res = await metaAdsRequest<{
    reactions?: { summary?: { total_count?: number } };
    comments?: { summary?: { total_count?: number } };
    shares?: { count?: number };
  }>(`/${objectStoryId}?fields=${encodeURIComponent(fields)}`, 'GET', pageAccessToken);

  const likes = res.reactions?.summary?.total_count ?? 0;
  const comments = res.comments?.summary?.total_count ?? 0;
  const shares = res.shares?.count ?? 0;

  return { likes, comments, shares, totalEngagement: likes + comments + shares };
}
