import { createHash, randomUUID } from 'node:crypto';

type RpcName =
  | 'billing_get_status'
  | 'billing_submit_slip'
  | 'billing_review_slip'
  | 'billing_list_slips'
  | 'billing_founder_pass_stats'
  | 'billing_reserve_ai_quota'
  | 'billing_finalize_ai_quota';

function getConfig() {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) {
    throw new Error('Supabase billing is not configured on the server');
  }
  return { url, key };
}

async function rpc<T>(name: RpcName, args: Record<string, unknown>): Promise<T> {
  const { url, key } = getConfig();
  const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(args),
  });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    const safeBody = body.slice(0, 500);
    throw new Error(`Supabase billing RPC ${name} failed (${response.status}): ${safeBody}`);
  }
  return (await response.json()) as T;
}

export interface FirebaseBillingIdentity {
  firebaseWorkspaceId: string;
  firebaseOwnerUid: string;
  workspaceName: string;
}

export interface BillingSlipInput extends FirebaseBillingIdentity {
  planCode: string;
  slipImageDataUrl: string;
  idempotencyKey: string;
  transferRef?: string | null;
  note?: string;
}

export async function getFirebaseBillingStatus(identity: FirebaseBillingIdentity) {
  return rpc<Record<string, unknown>>('billing_get_status', {
    p_firebase_workspace_id: identity.firebaseWorkspaceId,
    p_firebase_owner_uid: identity.firebaseOwnerUid,
    p_workspace_name: identity.workspaceName,
  });
}

async function uploadPaymentSlip(workspaceUuid: string, dataUrl: string, idempotencyKey: string): Promise<string> {
  const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/i.exec(dataUrl);
  if (!match) throw new Error('รองรับเฉพาะรูปสลิป PNG, JPG หรือ WebP');
  const mime = `image/${match[1].toLowerCase() === 'jpg' ? 'jpeg' : match[1].toLowerCase()}`;
  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.byteLength === 0 || bytes.byteLength > 5 * 1024 * 1024) {
    throw new Error('ไฟล์สลิปต้องมีขนาดไม่เกิน 5 MB');
  }

  const extension = mime === 'image/jpeg' ? 'jpg' : mime.split('/')[1];
  const objectHash = createHash('sha256').update(idempotencyKey).digest('hex').slice(0, 40);\n  const objectPath = `${workspaceUuid}/${objectHash}.${extension}`;
  const { url, key } = getConfig();
  const response = await fetch(
    `${url}/storage/v1/object/payment-slips/${objectPath.split('/').map(encodeURIComponent).join('/')}`,
    {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': mime,
        'x-upsert': 'false',
      },
      body: bytes,
    },
  );
  if (!response.ok) {
    if (response.status === 409) {
      const existing = await fetch(
        `${url}/storage/v1/object/payment-slips/${objectPath.split('/').map(encodeURIComponent).join('/')}`,
        { method: 'HEAD', headers: { apikey: key, Authorization: `Bearer ${key}` } },
      );
      if (existing.ok) return objectPath;
    }
    const body = await response.text().catch(() => '');
    throw new Error(`ไม่สามารถจัดเก็บสลิปใน Supabase Storage ได้ (${response.status}): ${body.slice(0, 300)}`);
  }
  return objectPath;
}

export async function submitFirebasePaymentSlip(input: BillingSlipInput) {
  const status = await getFirebaseBillingStatus(input);
  const subscription = status.subscription as Record<string, unknown> | undefined;
  const workspaceUuid = String(subscription?.workspace_id ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(workspaceUuid)) {
    throw new Error('ไม่สามารถระบุ Workspace UUID สำหรับจัดเก็บสลิปได้');
  }
  const objectPath = await uploadPaymentSlip(workspaceUuid, input.slipImageDataUrl, input.idempotencyKey);
  try {
    return await rpc<Record<string, unknown>>('billing_submit_slip', {
      p_firebase_workspace_id: input.firebaseWorkspaceId,
      p_firebase_owner_uid: input.firebaseOwnerUid,
      p_workspace_name: input.workspaceName,
      p_plan_code: input.planCode,
      p_slip_object_path: objectPath,
      p_idempotency_key: input.idempotencyKey,
      p_transfer_ref: input.transferRef ?? null,
      p_note: input.note ?? '',
    });
  } catch (error) {
    // Keep the uploaded object for investigation/retry; never delete payment evidence automatically.
    throw error;
  }
}

export async function reviewFirebasePaymentSlip(input: {
  slipId: string;
  action: 'approve' | 'reject';
  reviewerFirebaseUid: string;
  rejectionReason?: string;
  transferRef?: string;
}) {
  return rpc<Record<string, unknown>>('billing_review_slip', {
    p_slip_id: input.slipId,
    p_action: input.action,
    p_reviewer_firebase_uid: input.reviewerFirebaseUid,
    p_rejection_reason: input.rejectionReason ?? null,
    p_transfer_ref: input.transferRef ?? null,
  });
}

export async function getFirebaseFounderPassStats() {
  return rpc<{ approvedSeats: number; remainingSeats: number; maxSeats: number }>('billing_founder_pass_stats', {});
}

export async function listFirebasePaymentSlips(status?: 'pending' | 'approved' | 'rejected') {
  return rpc<Array<Record<string, unknown>>>('billing_list_slips', {
    p_status: status ?? null,
  });
}


export async function createPaymentSlipSignedUrl(objectPath: string): Promise<string> {
  const { url, key } = getConfig();
  const response = await fetch(
    `${url}/storage/v1/object/sign/payment-slips/${objectPath.split('/').map(encodeURIComponent).join('/')}`,
    {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ expiresIn: 3600 }),
    },
  );
  if (!response.ok) throw new Error(`Unable to sign payment slip URL (${response.status})`);
  const result = (await response.json()) as { signedURL?: string };
  if (!result.signedURL) throw new Error('Supabase Storage did not return a signed URL');
  return result.signedURL.startsWith('http') ? result.signedURL : `${url}/storage/v1${result.signedURL}`;
}

export async function reserveFirebaseAiQuota(input: FirebaseBillingIdentity & { requestKey: string }) {
  return rpc<Record<string, unknown>>('billing_reserve_ai_quota', {
    p_firebase_workspace_id: input.firebaseWorkspaceId,
    p_firebase_owner_uid: input.firebaseOwnerUid,
    p_workspace_name: input.workspaceName,
    p_request_key: input.requestKey,
  });
}

export async function finalizeFirebaseAiQuota(reservationId: string, action: 'consume' | 'release') {
  return rpc<Record<string, unknown>>('billing_finalize_ai_quota', {
    p_reservation_id: reservationId,
    p_action: action,
  });
}

export function createBillingIdempotencyKey(): string {
  return randomUUID();
}
