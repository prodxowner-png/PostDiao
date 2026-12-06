import "server-only";

import { z } from "zod";

import { createSupabaseAdminClient } from "./admin";
import { createSupabaseServerClient } from "./server";

const uuidSchema = z.string().uuid();

export interface AdCampaignRecord {
  id: string;
  workspace_id: string;
  post_id: string | null;
  campaign_name: string;
  objective: string;
  daily_budget: number;
  currency: string;
  status: "draft" | "active" | "paused" | "completed" | "error";
  ad_account_id: string;
  preset_key: string | null;
  start_time: string | null;
  end_time: string | null;
  triggered_by_rule_id: string | null;
  idempotency_key: string;
  created_by: string | null;
  launch_error: string | null;
  launch_reservation_expires_at: string | null;
  platform_campaign_id: string | null;
  platform_adset_id: string | null;
  platform_creative_id: string | null;
  platform_ad_id: string | null;
  created_at: string;
  updated_at: string;
}

export class AdsPersistenceError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = "AdsPersistenceError";
  }
}

function sanitizeAdError(value: string | null | undefined): string | null {
  if (!value) return null;

  return value
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[REDACTED_JWT]")
    .replace(/\bsb_secret_[A-Za-z0-9_-]+\b/g, "[REDACTED_SUPABASE_KEY]")
    .replace(/(access[_-]?token|refresh[_-]?token|api[_-]?key|client[_-]?secret|authorization)\s*[:=]\s*[^&\s,;]+/gi, "$1=[REDACTED]")
    .replace(/Bearer\s+[A-Za-z0-9._~+\/-]+=*/gi, "Bearer [REDACTED]")
    .slice(0, 1000);
}

function mapAdDatabaseError(error: { code?: string; message?: string }): AdsPersistenceError {
  if (error.code === "42501") {
    return new AdsPersistenceError("ไม่มีสิทธิ์จองงบโฆษณาใน Workspace นี้", 403, "ad_permission_denied");
  }
  if (error.code === "22023") {
    return new AdsPersistenceError("ข้อมูลแคมเปญไม่ถูกต้อง", 400, "invalid_ad_campaign");
  }
  if (error.code === "23505") {
    return new AdsPersistenceError("Idempotency key นี้ถูกใช้แล้ว", 409, "duplicate_ad_idempotency_key");
  }
  if (error.code === "P0001" && error.message?.includes("ad_account_not_active")) {
    return new AdsPersistenceError("บัญชีโฆษณานี้ถูกปิดใช้งานหรือ Meta ระบุว่าไม่ Active", 409, "ad_account_not_active");
  }
  if (error.code === "P0001" && error.message?.includes("daily_spend_cap_exceeded")) {
    return new AdsPersistenceError("งบแคมเปญเกิน Daily Spend Cap ของบัญชีโฆษณา", 409, "daily_spend_cap_exceeded");
  }
  if (error.code === "P0001" && error.message?.includes("reservation expired")) {
    return new AdsPersistenceError("การจองงบโฆษณาหมดอายุ กรุณาสร้างคำขอใหม่", 409, "ad_reservation_expired");
  }
  return new AdsPersistenceError("ไม่สามารถบันทึกสถานะแคมเปญได้", 500, "ad_persistence_error");
}

export async function reserveAdCampaign(input: {
  workspaceId: string;
  adAccountId: string;
  campaignName: string;
  objective: string;
  dailyBudget: number;
  idempotencyKey: string;
  postId?: string | null;
  presetKey?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  triggeredByRuleId?: string | null;
}): Promise<AdCampaignRecord> {
  const parsed = z
    .object({
      workspaceId: uuidSchema,
      adAccountId: uuidSchema,
      campaignName: z.string().trim().min(2).max(160),
      objective: z.string().trim().min(2).max(100),
      dailyBudget: z.number().finite().min(50),
      idempotencyKey: z.string().trim().min(1).max(200),
      postId: uuidSchema.nullable().optional(),
      presetKey: z.string().trim().max(100).nullable().optional(),
      startTime: z.string().datetime().nullable().optional(),
      endTime: z.string().datetime().nullable().optional(),
      triggeredByRuleId: uuidSchema.nullable().optional(),
    })
    .safeParse(input);

  if (!parsed.success) {
    throw new AdsPersistenceError("ข้อมูลแคมเปญไม่ถูกต้อง", 400, "invalid_ad_campaign");
  }

  const userClient = await createSupabaseServerClient();
  const { data: authData, error: authError } = await userClient.auth.getUser();
  const user = authData.user;

  if (authError || !user) {
    throw new AdsPersistenceError("กรุณาเข้าสู่ระบบก่อนจองงบโฆษณา", 401, "unauthenticated");
  }
  if (!user.email_confirmed_at) {
    throw new AdsPersistenceError("กรุณายืนยันอีเมลก่อนจองงบโฆษณา", 403, "verified_email_required");
  }

  const { data: membership, error: membershipError } = await userClient
    .from("workspace_members")
    .select("role")
    .eq("workspace_id", parsed.data.workspaceId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (membershipError) throw mapAdDatabaseError(membershipError);
  if (!membership || !["owner", "manager", "marketer"].includes(String(membership.role))) {
    throw new AdsPersistenceError("เฉพาะ Owner, Manager หรือ Marketer เท่านั้นที่จองงบได้", 403, "workspace_ad_role_required");
  }

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc("reserve_ad_campaign", {
    p_workspace_id: parsed.data.workspaceId,
    p_ad_account_id: parsed.data.adAccountId,
    p_campaign_name: parsed.data.campaignName,
    p_objective: parsed.data.objective,
    p_daily_budget: parsed.data.dailyBudget,
    p_idempotency_key: parsed.data.idempotencyKey,
    p_actor_id: user.id,
    p_post_id: parsed.data.postId ?? null,
    p_preset_key: parsed.data.presetKey ?? null,
    p_start_time: parsed.data.startTime ?? null,
    p_end_time: parsed.data.endTime ?? null,
    p_triggered_by_rule_id: parsed.data.triggeredByRuleId ?? null,
  });

  if (error || !data) throw mapAdDatabaseError(error ?? { code: "P0001" });
  return data as AdCampaignRecord;
}

export async function finalizeAdCampaignLaunch(input: {
  workspaceId: string;
  campaignId: string;
  status: "active" | "paused" | "error";
  platformCampaignId?: string | null;
  platformAdsetId?: string | null;
  platformCreativeId?: string | null;
  platformAdId?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  error?: string | null;
}): Promise<AdCampaignRecord> {
  const parsed = z
    .object({
      workspaceId: uuidSchema,
      campaignId: uuidSchema,
      status: z.enum(["active", "paused", "error"]),
      platformCampaignId: z.string().trim().max(200).nullable().optional(),
      platformAdsetId: z.string().trim().max(200).nullable().optional(),
      platformCreativeId: z.string().trim().max(200).nullable().optional(),
      platformAdId: z.string().trim().max(200).nullable().optional(),
      startTime: z.string().datetime().nullable().optional(),
      endTime: z.string().datetime().nullable().optional(),
      error: z.string().max(1000).nullable().optional(),
    })
    .safeParse(input);

  if (!parsed.success) {
    throw new AdsPersistenceError("ข้อมูลสถานะแคมเปญไม่ถูกต้อง", 400, "invalid_ad_final_state");
  }

  if (parsed.data.status !== "error") {
    const platformIds = [
      parsed.data.platformCampaignId,
      parsed.data.platformAdsetId,
      parsed.data.platformCreativeId,
      parsed.data.platformAdId,
    ];
    if (platformIds.some((value) => !value?.trim())) {
      throw new AdsPersistenceError("ต้องมี Meta object ID ครบทั้ง 4 รายการก่อนเปลี่ยนสถานะ", 400, "meta_object_ids_required");
    }
  }

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc("finalize_ad_campaign_launch", {
    p_workspace_id: parsed.data.workspaceId,
    p_campaign_id: parsed.data.campaignId,
    p_status: parsed.data.status,
    p_platform_campaign_id: parsed.data.platformCampaignId ?? null,
    p_platform_adset_id: parsed.data.platformAdsetId ?? null,
    p_platform_creative_id: parsed.data.platformCreativeId ?? null,
    p_platform_ad_id: parsed.data.platformAdId ?? null,
    p_start_time: parsed.data.startTime ?? null,
    p_end_time: parsed.data.endTime ?? null,
    p_error: sanitizeAdError(parsed.data.error),
  });

  if (error || !data) throw mapAdDatabaseError(error ?? { code: "P0001" });
  return data as AdCampaignRecord;
}
