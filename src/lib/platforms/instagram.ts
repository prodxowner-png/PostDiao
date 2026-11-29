import type { PublishPayload, PublishResult } from './facebook';

const GRAPH_BASE = 'https://graph.facebook.com/v21.0';
const POLL_INTERVAL_MS = 3000;
const MAX_POLL_ATTEMPTS = 20;
const IG_FETCH_TIMEOUT_MS = 20_000;

interface MetaErrorResponse {
  error?: { message?: string; code?: number; error_user_msg?: string };
}

function isPublicHttpsUrl(url: string): boolean {
  return /^https:\/\/.+/i.test(url.trim());
}

async function parseIgJson<T>(res: Response): Promise<T & MetaErrorResponse> {
  const raw = await res.text();
  try {
    return JSON.parse(raw) as T & MetaErrorResponse;
  } catch {
    throw new Error(`Instagram Graph API ตอบกลับผิดรูปแบบ (${res.status})`);
  }
}

async function igPost<T>(
  path: string,
  params: Record<string, string>,
  accessToken: string
): Promise<T> {
  const body = new URLSearchParams({ ...params, access_token: accessToken });
  const res = await fetch(`${GRAPH_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    signal: AbortSignal.timeout(IG_FETCH_TIMEOUT_MS),
  });

  const data = await parseIgJson<T>(res);
  if (!res.ok || data.error) {
    throw new Error(
      `Instagram Graph API Error (${res.status}): ${
        data.error?.error_user_msg ?? data.error?.message ?? 'Unknown error'
      }`
    );
  }
  return data;
}

async function waitForContainerReady(creationId: string, accessToken: string): Promise<void> {
  for (let attempt = 0; attempt < MAX_POLL_ATTEMPTS; attempt++) {
    const url = new URL(`${GRAPH_BASE}/${creationId}`);
    url.searchParams.set('fields', 'status_code,status');
    url.searchParams.set('access_token', accessToken);

    const res = await fetch(url.toString(), {
      signal: AbortSignal.timeout(IG_FETCH_TIMEOUT_MS),
    });
    const data = await parseIgJson<{
      status_code?: string;
      status?: string;
    }>(res);

    if (!res.ok || data.error) {
      throw new Error(`Instagram Container Poll Error: ${data.error?.message ?? res.statusText}`);
    }

    if (data.status_code === 'FINISHED' || data.status_code === 'PUBLISHED') {
      return;
    }

    if (data.status_code === 'ERROR' || data.status_code === 'EXPIRED') {
      throw new Error(
        `Instagram ประมวลผลไฟล์สื่อไม่สำเร็จ (${data.status_code}): ${data.status ?? 'ไม่ทราบสาเหตุ'}`
      );
    }

    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }

  throw new Error('Instagram ใช้เวลาประมวลผลสื่อเกินกำหนด (Timeout)');
}

export async function publishToInstagramBusiness(payload: PublishPayload): Promise<PublishResult> {
  const { platformAccountId: igUserId, accessToken, caption, media } = payload;

  if (media.length === 0) {
    throw new Error('Instagram จำเป็นต้องมีรูปภาพหรือวิดีโออย่างน้อย 1 ไฟล์');
  }

  const invalidMedia = media.find((item) => !isPublicHttpsUrl(item.url));
  if (invalidMedia) {
    throw new Error(
      'การเผยแพร่จริงไปยัง Instagram Business ต้องใช้ลิงก์รูปภาพหรือวิดีโอสาธารณะที่ขึ้นต้นด้วย https://'
    );
  }

  let finalCreationId: string;

  if (media.length === 1) {
    const item = media[0];
    const params: Record<string, string> =
      item.type === 'video'
        ? { media_type: 'REELS', video_url: item.url, caption }
        : { image_url: item.url, caption };

    const container = await igPost<{ id: string }>(`/${igUserId}/media`, params, accessToken);
    await waitForContainerReady(container.id, accessToken);
    finalCreationId = container.id;
  } else {
    const carouselItems = media.slice(0, 10);
    const childIds: string[] = [];

    for (const item of carouselItems) {
      const childParams: Record<string, string> =
        item.type === 'video'
          ? { media_type: 'VIDEO', video_url: item.url, is_carousel_item: 'true' }
          : { image_url: item.url, is_carousel_item: 'true' };

      const child = await igPost<{ id: string }>(`/${igUserId}/media`, childParams, accessToken);
      await waitForContainerReady(child.id, accessToken);
      childIds.push(child.id);
    }

    const parent = await igPost<{ id: string }>(
      `/${igUserId}/media`,
      { media_type: 'CAROUSEL', children: childIds.join(','), caption },
      accessToken
    );
    await waitForContainerReady(parent.id, accessToken);
    finalCreationId = parent.id;
  }

  const published = await igPost<{ id: string }>(
    `/${igUserId}/media_publish`,
    { creation_id: finalCreationId },
    accessToken
  );

  return { platformPostId: published.id, raw: published };
}
