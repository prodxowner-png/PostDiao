export type SocialPlatform = 'facebook' | 'instagram' | 'line';
export type PostStatus = 'draft' | 'scheduled' | 'processing' | 'completed' | 'partial_failed' | 'failed';
export type TargetStatus = 'pending' | 'publishing' | 'published' | 'failed';
export type AdStatus = 'draft' | 'active' | 'paused' | 'completed' | 'error';
export type RuleType = 'auto_boost' | 'stop_loss';
export type ActorType = 'user' | 'system';
export type AdPresetKey = 'messages' | 'engagement' | 'local_awareness';
export type AppView =
  | 'overview'
  | 'composer'
  | 'calendar'
  | 'insights'
  | 'ads'
  | 'boost'
  | 'rules'
  | 'connections'
  | 'account_settings'
  | 'billing'
  | 'admin_payments'
  | 'admin_console';

export interface MediaItem {
  url: string;
  type: 'image' | 'video';
  mimeType?: string;
}

export interface WorkspaceRecord {
  id: string;
  ownerId: string;
  name: string;
  planTier: 'free' | 'pro' | 'agency';
  createdAt: string;
  updatedAt: string;
}

export interface SocialAccountRecord {
  id: string;
  ownerId: string;
  workspaceId: string;
  platform: SocialPlatform;
  platformAccountId: string;
  accountName: string;
  avatarUrl: string;
  isActive: boolean;
  quotaLimit: number;
  quotaUsed: number;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AdAccountRecord {
  id: string;
  ownerId: string;
  workspaceId: string;
  platform: 'facebook';
  platformAdAccountId: string;
  accountName: string;
  currency: string;
  accountStatus: number;
  dailySpendCap: number;
  tokenExpiresAt: string;
  isActive: boolean;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PostTargetItem {
  id: string;
  socialAccountId: string;
  platform: SocialPlatform;
  accountName: string;
  platformAccountId: string;
  customCaption: string;
  status: TargetStatus;
  platformPostId: string;
  errorMessage: string;
  publishedAt: string;
  organicLikes?: number;
  organicComments?: number;
  organicShares?: number;
}

export interface PostRecord {
  id: string;
  ownerId: string;
  workspaceId: string;
  baseCaption: string;
  mediaUrls: MediaItem[];
  scheduledAt: string;
  status: PostStatus;
  idempotencyKey: string;
  targets: PostTargetItem[];
  createdAt: string;
  updatedAt: string;
}

export interface AdCampaignRecord {
  id: string;
  ownerId: string;
  workspaceId: string;
  adAccountId: string;
  postId: string;
  postTargetId: string;
  platform: 'facebook';
  platformCampaignId: string;
  name: string;
  objective: string;
  presetKey: AdPresetKey;
  dailyBudget: number;
  currency: string;
  status: AdStatus;
  startTime: string;
  endTime: string;
  triggeredByRuleId: string;
  idempotencyKey: string;
  spend: number;
  impressions: number;
  reach: number;
  clicks: number;
  ctr: number;
  cpc: number;
  postEngagements: number;
  messagingConversationsStarted: number;
  costPerMessage: number;
  createdAt: string;
  updatedAt: string;
}

export interface AutoBoostConditions {
  metric: 'likes' | 'comments' | 'total_engagement';
  operator: 'gte';
  threshold: number;
  lookback_hours: number;
}

export interface AutoBoostAction {
  ad_account_id: string;
  preset_key: AdPresetKey;
  daily_budget: number;
  duration_days: number;
}

export interface StopLossConditions {
  metric: 'cost_per_message' | 'cpc' | 'spend';
  operator: 'gt' | 'gte';
  threshold: number;
  min_spend: number;
}

export interface StopLossAction {
  type: 'pause_ad';
}

export interface AutomationRuleRecord {
  id: string;
  ownerId: string;
  workspaceId: string;
  name: string;
  ruleType: RuleType;
  conditions: AutoBoostConditions | StopLossConditions;
  action: AutoBoostAction | StopLossAction;
  isActive: boolean;
  lastTriggeredAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogRecord {
  id: string;
  ownerId: string;
  workspaceId: string;
  actorType: ActorType;
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  metadata?: Record<string, string | number | boolean>;
  createdAt: string;
}

export interface GeneratedCaptionsResult {
  facebook: {
    caption: string;
    hashtags: string[];
  };
  instagram: {
    caption: string;
    hashtags: string[];
  };
  line_oa: {
    message: string;
    button_label: string;
  };
}
