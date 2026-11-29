import type { MediaItem } from '../types';

const GRAPH_BASE = 'https://graph.facebook.com/v21.0';
const META_FETCH_TIMEOUT_MS = 20_000;

export interface PublishPayload {
  platformAccountId: string;
  accessToken: string;
  caption: string;
  media: MediaItem[];
}

export interface PublishResult {
  platformPostId: string;
  raw?: unknown;
}

interface MetaErrorResponse {
  error?: { message?: string; code?: number; error_user_msg?: string };
}

function isPublicHttpsUrl(url: string): boolean {
  return /^https:\/\/.+/i.test(url.trim());
}

function parseDataImageUrl(dataUrl: string): { mimeType: string; buffer: Buffer } | null {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return null;
  return {
    mimeType: match[1],
    buffer: Buffer.from(match[2], 'base64'),
  };
}

async function parseMetaJson<T>(res: Response): Promise<T & MetaErrorResponse> {
  const raw = await res.text();
  try {
    return JSON.parse(raw) as T & MetaErrorResponse;
  } catch {
    throw new Error(`Facebook Graph API ตอบกลับผิดรูปแบบ (${res.status})`);
  }
}

async function metaGraphPost<T>(
  path: string,
  body: Record<string, unknown>,
  accessToken: string
): Promise<T> {
  const res = await fetch(`${GRAPH_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, access_token: accessToken }),
    signal: AbortSignal.timeout(META_FETCH_TIMEOUT_MS),
  });

  const data = await parseMetaJson<T>(res);
  if (!res.ok || data.error) {
    throw new Error(
      `Facebook Graph API Error (${res.status}): ${
        data.error?.error_user_msg ?? data.error?.message ?? 'Unknown error'
      }`
    );
  }
  return data;
}

async function uploadFacebookPhotoBinary(
  pageId: string,
  dataUrl: string,
  caption: string,
  published: boolean,
  accessToken: string
): Promise<{ id: string; post_id?: string }> {
  const parsed = parseDataImageUrl(dataUrl);
  if (!parsed) {
    throw new Error('ไฟล์รูปภาพที่อัปโหลดสำหรับ Facebook ไม่รองรับ กรุณาใช้ไฟล์ JPG/PNG หรือลิงก์ https://');
  }
  const ext = parsed.mimeType.split('/')[1] || 'jpg';
  const formData = new FormData();
  formData.append('access_token', accessToken);
  formData.append('published', String(published));
  if (published && caption) {
    formData.append('caption', caption);
  }
  formData.append(
    'source',
    new Blob([new Uint8Array(parsed.buffer)], { type: parsed.mimeType }),
    `postdiao.${ext}`
  );

  const res = await fetch(`${GRAPH_BASE}/${pageId}/photos`, {
    method: 'POST',
    body: formData,
    signal: AbortSignal.timeout(META_FETCH_TIMEOUT_MS),
  });

  const data = await parseMetaJson<{ id: string; post_id?: string }>(res);
  if (!res.ok || data.error) {
    throw new Error(
      `Facebook Photo Upload Error (${res.status}): ${
        data.error?.error_user_msg ?? data.error?.message ?? 'Unknown error'
      }`
    );
  }
  return data;
}

export async function publishToFacebookPage(payload: PublishPayload): Promise<PublishResult> {
  const { platformAccountId: pageId, accessToken, caption, media } = payload;

  if (media.length === 0) {
    const res = await metaGraphPost<{ id: string }>(
      `/${pageId}/feed`,
      { message: caption },
      accessToken
    );
    return { platformPostId: res.id, raw: res };
  }

  const firstMedia = media[0];
  if (media.length === 1 && firstMedia.type === 'video') {
    if (!isPublicHttpsUrl(firstMedia.url)) {
      throw new Error('การโพสต์วิดีโอบน Facebook Page จริงต้องใช้ลิงก์วิดีโอสาธารณะที่ขึ้นต้นด้วย https://');
    }
    const res = await metaGraphPost<{ id: string }>(
      `/${pageId}/videos`,
      { file_url: firstMedia.url, description: caption },
      accessToken
    );
    return { platformPostId: res.id, raw: res };
  }

  const images = media.filter((m) => m.type === 'image').slice(0, 10);
  if (images.length === 0) {
    throw new Error('Facebook Page รองรับการอัปโหลดรูปภาพ 1-10 รูป หรือวิดีโอ 1 ไฟล์ต่อโพสต์');
  }

  if (images.length === 1) {
    const imgUrl = images[0].url;
    if (imgUrl.startsWith('data:image/')) {
      const uploaded = await uploadFacebookPhotoBinary(pageId, imgUrl, caption, true, accessToken);
      return { platformPostId: uploaded.post_id ?? uploaded.id, raw: uploaded };
    }
    if (!isPublicHttpsUrl(imgUrl)) {
      throw new Error('การโพสต์รูปภาพบน Facebook Page จริงต้องอัปโหลดไฟล์หรือใช้ลิงก์สาธารณะ https://');
    }
    const res = await metaGraphPost<{ id: string; post_id?: string }>(
      `/${pageId}/photos`,
      { url: imgUrl, caption, published: true },
      accessToken
    );
    return { platformPostId: res.post_id ?? res.id, raw: res };
  }

  const uploadedIds = await Promise.all(
    images.map(async (img) => {
      if (img.url.startsWith('data:image/')) {
        const photoRes = await uploadFacebookPhotoBinary(pageId, img.url, '', false, accessToken);
        return photoRes.id;
      }
      if (!isPublicHttpsUrl(img.url)) {
        throw new Error('การโพสต์อัลบั้มบน Facebook Page จริงต้องอัปโหลดไฟล์หรือใช้ลิงก์สาธารณะ https://');
      }
      const photoRes = await metaGraphPost<{ id: string }>(
        `/${pageId}/photos`,
        { url: img.url, published: false },
        accessToken
      );
      return photoRes.id;
    })
  );

  const feedRes = await metaGraphPost<{ id: string }>(
    `/${pageId}/feed`,
    {
      message: caption,
      attached_media: uploadedIds.map((mediaFbid) => ({ media_fbid: mediaFbid })),
    },
    accessToken
  );

  return { platformPostId: feedRes.id, raw: feedRes };
}
