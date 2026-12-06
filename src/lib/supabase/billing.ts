import "server-only";

import { randomUUID } from "node:crypto";
import { z } from "zod";

import { getServerEnv } from "../env.server";
import { createSupabaseAdminClient } from "./admin";
import { createSupabaseServerClient } from "./server";

const workspaceIdSchema = z.string().uuid();
const paymentSlipStatusSchema = z.enum(["pending", "approved", "rejected"]);
const paymentSlipActionSchema = z.enum(["approve", "reject"]);
const paidPlanCodeSchema = z.enum([
  "starter_monthly",
  "starter_yearly",
  "pro_monthly",
  "pro_yearly",
  "founder_pass",
]);

const fileTypes = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
} as const;

export type PaymentSlipStatus = z.infer<typeof paymentSlipStatusSchema>;
export type PaymentSlipAction = z.infer<typeof paymentSlipActionSchema>;
export type PaidPlanCode = z.infer<typeof paidPlanCodeSchema>;

export interface WorkspaceSubscriptionRecord {
  workspace_id: string;
  plan_code: string;
  status: "trialing" | "active" | "expired";
  expires_at: string | null;
  ai_quota_limit: number;
  ai_quota_used: number;
  quota_reset_at: string;
  bot_rules_limit: number;
  created_at: string;
  updated_at: string;
}

export interface BillingPlanRecord {
  code: PaidPlanCode | "trial";
  name: string;
  thai_name: string;
  tagline: string;
  savings_badge: string | null;
  billing_cycle: "trial" | "monthly" | "yearly" | "lifetime";
  price_thb: number;
  duration_days: number | null;
  shops_limit: number;
  ai_quota_limit: number;
  bot_rules_limit: number;
  features: string[];
  sort_order: number;
  is_active: boolean;
}

export interface PaymentSlipRecord {
  id: string;
  workspace_id: string;
  submitted_by: string;
  plan_code: PaidPlanCode;
  amount_thb: number;
  slip_object_path: string;
  transfer_ref: string | null;
  status: PaymentSlipStatus;
  note: string;
  rejection_reason: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface PaymentSlipWithImage extends PaymentSlipRecord {
  slip_image_url: string | null;
}

export interface WorkspaceBillingSnapshot {
  subscription: WorkspaceSubscriptionRecord;
  payment_slips: PaymentSlipWithImage[];
}

export interface PaymentSlipReviewResult {
  slip: PaymentSlipRecord;
  subscription: WorkspaceSubscriptionRecord | null;
  founder_pass: {
    id: "founder_pass";
    approved_seats: number;
    max_seats: number;
    updated_at: string;
  } | null;
}

export class BillingError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = "BillingError";
  }
}

function mapDatabaseError(error: { code?: string; message?: string }): BillingError {
  if (error.code === "P0001") {
    if (error.message?.includes("ai_quota_exceeded")) {
      return new BillingError("ใช้โควตา AI ของรอบนี้ครบแล้ว", 429, "ai_quota_exceeded");
    }
    if (error.message?.includes("founder_pass_sold_out")) {
      return new BillingError("Founder Pass ครบจำนวนสิทธิ์แล้ว", 409, "founder_pass_sold_out");
    }
    if (error.message?.includes("workspace already has Founder Pass")) {
      return new BillingError("Workspace นี้ได้รับ Founder Pass แล้ว", 409, "founder_pass_already_active");
    }
    if (error.message?.includes("already reviewed")) {
      return new BillingError("รายการนี้ถูกตรวจสอบไปแล้ว", 409, "payment_already_reviewed");
    }
  }

  switch (error.code) {
    case "23505":
      return new BillingError("รายการโอนหรือไฟล์สลิปนี้ถูกส่งแล้ว", 409, "duplicate_payment_reference");
    case "42501":
      return new BillingError("ไม่มีสิทธิ์ดำเนินการกับ Workspace นี้", 403, "permission_denied");
    case "22023":
      return new BillingError("ข้อมูลการชำระเงินไม่ถูกต้อง", 400, "invalid_payment_request");
    case "P0001":
      return new BillingError("รายการนี้ถูกตรวจสอบแล้วหรือไม่สามารถดำเนินการได้", 409, "payment_state_conflict");
    default:
      return new BillingError("ไม่สามารถดำเนินการกับระบบ Billing ได้", 500, "billing_storage_error");
  }
}

async function requireAuthenticatedUser() {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();

  if (error || !data.user) {
    throw new BillingError("กรุณาเข้าสู่ระบบก่อนดำเนินการ", 401, "unauthenticated");
  }

  return { supabase, user: data.user };
}

function isPlatformAdmin(user: { email?: string; app_metadata?: Record<string, unknown> }): boolean {
  const metadataRole = user.app_metadata?.platform_role;
  if (metadataRole === "owner_admin" || metadataRole === "finance_admin") {
    return true;
  }

  const env = getServerEnv();
  const email = user.email?.trim().toLowerCase();
  if (!email) return false;

  const allowlist = [env.OWNER_EMAIL, ...env.ADMIN_EMAILS.split(",")]
    .map((value) => value?.trim().toLowerCase())
    .filter((value): value is string => Boolean(value));

  return allowlist.includes(email);
}

async function requirePlatformAdmin() {
  const { user } = await requireAuthenticatedUser();

  if (!user.email_confirmed_at) {
    throw new BillingError("บัญชีผู้ดูแลต้องยืนยันอีเมลก่อน", 403, "verified_email_required");
  }

  if (!isPlatformAdmin(user)) {
    throw new BillingError("ไม่มีสิทธิ์สำหรับงาน Platform Admin", 403, "platform_admin_required");
  }

  return user;
}

function parseWorkspaceId(value: string): string {
  const parsed = workspaceIdSchema.safeParse(value);
  if (!parsed.success) {
    throw new BillingError("Workspace ID ไม่ถูกต้อง", 400, "invalid_workspace_id");
  }
  return parsed.data;
}

export async function getBillingPlans(): Promise<BillingPlanRecord[]> {
  const { supabase } = await requireAuthenticatedUser();
  const { data, error } = await supabase
    .from("plans")
    .select(
      "code,name,thai_name,tagline,savings_badge,billing_cycle,price_thb,duration_days,shops_limit,ai_quota_limit,bot_rules_limit,features,sort_order,is_active",
    )
    .eq("is_active", true)
    .order("sort_order", { ascending: true });

  if (error) throw mapDatabaseError(error);
  return (data ?? []) as BillingPlanRecord[];
}

export async function getWorkspaceBilling(workspaceIdInput: string): Promise<WorkspaceBillingSnapshot> {
  const workspaceId = parseWorkspaceId(workspaceIdInput);
  const { supabase } = await requireAuthenticatedUser();

  const { data: subscription, error: subscriptionError } = await supabase.rpc(
    "get_or_create_workspace_subscription",
    { p_workspace_id: workspaceId },
  );

  if (subscriptionError || !subscription) {
    throw mapDatabaseError(subscriptionError ?? { code: "P0001" });
  }

  const { data: slips, error: slipsError } = await supabase
    .from("payment_slips")
    .select(
      "id,workspace_id,submitted_by,plan_code,amount_thb,slip_object_path,transfer_ref,status,note,rejection_reason,reviewed_by,reviewed_at,created_at",
    )
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false })
    .limit(20);

  if (slipsError) throw mapDatabaseError(slipsError);

  const paymentSlips = await Promise.all(
    ((slips ?? []) as PaymentSlipRecord[]).map(async (slip) => {
      const { data } = await supabase.storage
        .from("payment-slips")
        .createSignedUrl(slip.slip_object_path, 60);

      return { ...slip, slip_image_url: data?.signedUrl ?? null };
    }),
  );

  return {
    subscription: subscription as WorkspaceSubscriptionRecord,
    payment_slips: paymentSlips,
  };
}

export async function incrementWorkspaceAiQuota(workspaceIdInput: string) {
  const workspaceId = parseWorkspaceId(workspaceIdInput);
  const { supabase } = await requireAuthenticatedUser();
  const { data, error } = await supabase.rpc("increment_workspace_ai_quota", {
    p_workspace_id: workspaceId,
  });

  if (error || !data) throw mapDatabaseError(error ?? { code: "P0001" });
  return data as WorkspaceSubscriptionRecord;
}

export async function submitPaymentSlip(input: {
  workspaceId: string;
  planCode: string;
  file: File;
  transferRef?: string | null;
  note?: string;
}): Promise<PaymentSlipRecord> {
  const parsed = z
    .object({
      workspaceId: workspaceIdSchema,
      planCode: paidPlanCodeSchema,
      transferRef: z.string().trim().max(160).nullable().optional(),
      note: z.string().max(500).optional().default(""),
    })
    .safeParse(input);

  if (!parsed.success) {
    throw new BillingError("ข้อมูลการชำระเงินไม่ถูกต้อง", 400, "invalid_payment_request");
  }

  const extension = fileTypes[input.file.type as keyof typeof fileTypes];
  if (!extension || input.file.size <= 0 || input.file.size > 5 * 1024 * 1024) {
    throw new BillingError("ไฟล์สลิปต้องเป็น JPG, PNG หรือ WebP และมีขนาดไม่เกิน 5 MB", 400, "invalid_slip_file");
  }

  const { supabase, user } = await requireAuthenticatedUser();
  if (!user.email_confirmed_at) {
    throw new BillingError("กรุณายืนยันอีเมลก่อนส่งหลักฐานการชำระเงิน", 403, "verified_email_required");
  }

  const { data: membership, error: membershipError } = await supabase
    .from("workspace_members")
    .select("role")
    .eq("workspace_id", parsed.data.workspaceId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (membershipError) throw mapDatabaseError(membershipError);
  if (!membership || !["owner", "manager"].includes(String(membership.role))) {
    throw new BillingError("เฉพาะ Owner หรือ Manager เท่านั้นที่ส่งสลิปได้", 403, "workspace_billing_role_required");
  }

  const objectPath = `${parsed.data.workspaceId}/${randomUUID()}.${extension}`;
  const { error: uploadError } = await supabase.storage
    .from("payment-slips")
    .upload(objectPath, input.file, {
      contentType: input.file.type,
      cacheControl: "0",
      upsert: false,
    });

  if (uploadError) {
    throw new BillingError("อัปโหลดสลิปไม่สำเร็จ", 502, "slip_upload_failed");
  }

  const { data, error } = await supabase.rpc("submit_payment_slip", {
    p_workspace_id: parsed.data.workspaceId,
    p_plan_code: parsed.data.planCode,
    p_slip_object_path: objectPath,
    p_transfer_ref: parsed.data.transferRef ?? null,
    p_note: parsed.data.note,
  });

  if (error || !data) {
    // The storage DELETE policy permits cleanup only while the object is not linked to a slip row.
    await supabase.storage.from("payment-slips").remove([objectPath]);
    throw mapDatabaseError(error ?? { code: "P0001" });
  }

  return data as PaymentSlipRecord;
}

export async function listAdminPaymentSlips(statusInput: string = "pending"): Promise<PaymentSlipWithImage[]> {
  const parsedStatus = paymentSlipStatusSchema.safeParse(statusInput);
  if (!parsedStatus.success) {
    throw new BillingError("สถานะสลิปไม่ถูกต้อง", 400, "invalid_payment_slip_status");
  }
  const status = parsedStatus.data;
  await requirePlatformAdmin();

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("payment_slips")
    .select(
      "id,workspace_id,submitted_by,plan_code,amount_thb,slip_object_path,transfer_ref,status,note,rejection_reason,reviewed_by,reviewed_at,created_at",
    )
    .eq("status", status)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) throw mapDatabaseError(error);

  return Promise.all(
    ((data ?? []) as PaymentSlipRecord[]).map(async (slip) => {
      const { data: signedUrl } = await admin.storage
        .from("payment-slips")
        .createSignedUrl(slip.slip_object_path, 60);

      return { ...slip, slip_image_url: signedUrl?.signedUrl ?? null };
    }),
  );
}

export async function reviewPaymentSlip(input: {
  slipId: string;
  action: string;
  reason?: string;
}): Promise<PaymentSlipReviewResult> {
  const parsed = z
    .object({
      slipId: z.string().uuid(),
      action: paymentSlipActionSchema,
      reason: z.string().trim().max(500).optional(),
    })
    .safeParse(input);

  if (!parsed.success) {
    throw new BillingError("ข้อมูลการตรวจสลิปไม่ถูกต้อง", 400, "invalid_review_request");
  }

  const reviewer = await requirePlatformAdmin();
  if (parsed.data.action === "reject" && !parsed.data.reason) {
    throw new BillingError("กรุณาระบุเหตุผลในการปฏิเสธสลิป", 400, "rejection_reason_required");
  }

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc("review_payment_slip", {
    p_slip_id: parsed.data.slipId,
    p_action: parsed.data.action,
    p_reviewer_id: reviewer.id,
    p_reason: parsed.data.reason ?? null,
  });

  if (error || !data) throw mapDatabaseError(error ?? { code: "P0001" });
  return data as PaymentSlipReviewResult;
}
