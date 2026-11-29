import { randomUUID } from 'node:crypto';
import type { PublishPayload, PublishResult } from './facebook';

const LINE_API_BASE = 'https://api.line.me/v2/bot';
const LINE_FETCH_TIMEOUT_MS = 20_000;

interface LineMessageObject {
  type: 'text' | 'image';
  text?: string;
  originalContentUrl?: string;
  previewImageUrl?: string;
}

export interface LineAccountQuotaInfo {
  userId: string;
  basicId?: string;
  displayName: string;
  pictureUrl?: string;
  quotaType: 'none' | 'limited';
  quotaLimit: number;
  quotaUsed: number;
  quotaRemaining: number;
}

export async function fetchLineAccountAndQuota(
  channelAccessToken: string
): Promise<LineAccountQuotaInfo> {
  const headers = { Authorization: `Bearer ${channelAccessToken}` };

  const [infoRes, quotaRes, consumptionRes] = await Promise.all([
    fetch(`${LINE_API_BASE}/info`, { headers, signal: AbortSignal.timeout(LINE_FETCH_TIMEOUT_MS) }),
    fetch(`${LINE_API_BASE}/message/quota`, {
      headers,
      signal: AbortSignal.timeout(LINE_FETCH_TIMEOUT_MS),
    }),
    fetch(`${LINE_API_BASE}/message/quota/consumption`, {
      headers,
      signal: AbortSignal.timeout(LINE_FETCH_TIMEOUT_MS),
    }),
  ]);

  if (!infoRes.ok) {
    throw new Error('Channel Access Token ของ LINE OA ไม่ถูกต้องหรือหมดอายุ');
  }

  const info = (await infoRes.json()) as {
    userId: string;
    basicId?: string;
    displayName: string;
    pictureUrl?: string;
  };

  const quota = quotaRes.ok
    ? ((await quotaRes.json()) as { type: 'none' | 'limited'; value?: number })
    : { type: 'none' as const };

  const consumption = consumptionRes.ok
    ? ((await consumptionRes.json()) as { totalUsage: number })
    : { totalUsage: 0 };

  const quotaLimit = quota.type === 'limited' ? (quota.value ?? 1000) : 0;
  const quotaUsed = consumption.totalUsage ?? 0;
  const quotaRemaining = quotaLimit > 0 ? Math.max(0, quotaLimit - quotaUsed) : 0;

  return {
    userId: info.userId,
    basicId: info.basicId,
    displayName: info.displayName,
    pictureUrl: info.pictureUrl,
    quotaType: quota.type,
    quotaLimit,
    quotaUsed,
    quotaRemaining,
  };
}

export async function publishToLineBroadcast(payload: PublishPayload): Promise<PublishResult> {
  const { accessToken, caption, media } = payload;
  const messages: LineMessageObject[] = [];

  const images = media.filter((m) => m.type === 'image' && m.url.startsWith('https://')).slice(0, 4);
  for (const img of images) {
    messages.push({
      type: 'image',
      originalContentUrl: img.url,
      previewImageUrl: img.url,
    });
  }

  const trimmedText = caption.trim();
  if (trimmedText.length > 0) {
    messages.push({
      type: 'text',
      text: trimmedText.slice(0, 5000),
    });
  }

  if (messages.length === 0) {
    throw new Error('LINE OA Broadcast ต้องมีข้อความหรือรูปภาพ HTTPS อย่างน้อย 1 รายการ');
  }

  const retryKey = randomUUID();
  const res = await fetch(`${LINE_API_BASE}/message/broadcast`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
      'X-Line-Retry-Key': retryKey,
    },
    body: JSON.stringify({ messages: messages.slice(0, 5) }),
    signal: AbortSignal.timeout(LINE_FETCH_TIMEOUT_MS),
  });

  if (!res.ok) {
    let reason = `HTTP ${res.status}`;
    try {
      const errJson = (await res.json()) as { message?: string };
      if (errJson?.message) reason = errJson.message;
    } catch {
      const errBody = await res.text().catch(() => '');
      if (errBody) reason = errBody.slice(0, 200);
    }
    throw new Error(`ส่ง LINE OA Broadcast ไม่สำเร็จ (${res.status}): ${reason}`);
  }

  const requestId = res.headers.get('x-line-request-id') ?? `line_${retryKey}`;
  return { platformPostId: requestId, raw: { retryKey, requestId } };
}
