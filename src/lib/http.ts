import { ApiHttpError, emitGeminiApiError, isGeminiApiUrl } from './ai/api-error';

function extractRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  if (typeof Request !== 'undefined' && input instanceof Request) return input.url;
  return '';
}

/**
 * Safe wrapper around `fetch` that observes 4xx/5xx responses (and network/timeout failures)
 * on Gemini API endpoints and reports them to the centralized `APIErrorToast` bus without
 * mutating `window.fetch` (which may be a read-only getter in sandboxed iframe runtimes).
 */
export async function apiFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = extractRequestUrl(input);
  const isGeminiRequest = isGeminiApiUrl(url);

  try {
    const response = await fetch(input, init);

    if (isGeminiRequest && response.status >= 400) {
      void response
        .clone()
        .text()
        .then((raw) => {
          let serverMessage: string | undefined;
          let code: string | undefined;
          try {
            const parsed = JSON.parse(raw) as { error?: unknown; code?: unknown };
            if (typeof parsed.error === 'string' && parsed.error.trim()) {
              serverMessage = parsed.error.trim();
            }
            if (typeof parsed.code === 'string' && parsed.code.trim()) {
              code = parsed.code.trim();
            }
          } catch {
            // Non-JSON body will be formatted cleanly by formatGeminiApiError
          }

          emitGeminiApiError({
            status: response.status,
            code,
            serverMessage,
            endpoint: url,
          });
        })
        .catch(() => {
          emitGeminiApiError({
            status: response.status,
            endpoint: url,
          });
        });
    }

    return response;
  } catch (err) {
    if (isGeminiRequest) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      const silentStatusAbort =
        Boolean(init?.signal?.aborted) && isAbort && url.includes('/api/ai/status');
      if (!silentStatusAbort) {
        emitGeminiApiError({
          status: isAbort ? 504 : 503,
          code: isAbort ? 'gemini_timeout' : 'gemini_network_error',
          serverMessage: isAbort
            ? 'การเชื่อมต่อ Gemini AI ใช้เวลานานเกินกำหนด กรุณากดลองใหม่อีกครั้ง'
            : 'ไม่สามารถเชื่อมต่อกับเซิร์ฟเวอร์ Gemini AI ได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่',
          endpoint: url,
        });
      }
    }
    throw err;
  }
}

export async function parseApiJsonResponse<T extends { error?: string; code?: string }>(
  res: Response,
  fallbackError: string
): Promise<T> {
  const rawText = await res.text();
  const trimmed = rawText.trim();
  const status = typeof res.status === 'number' ? res.status : 500;
  const endpoint = res.url || undefined;

  const makeHttpError = (message: string, errStatus: number, code?: string): ApiHttpError => {
    if (isGeminiApiUrl(endpoint) && errStatus >= 400) {
      emitGeminiApiError({
        status: errStatus,
        code,
        serverMessage: message,
        endpoint,
      });
    }
    return new ApiHttpError(message, errStatus, code, endpoint);
  };

  if (!trimmed) {
    if (!res.ok) {
      throw makeHttpError(fallbackError, status);
    }
    throw makeHttpError('เซิร์ฟเวอร์ตอบกลับว่างเปล่า กรุณาลองใหม่อีกครั้ง', status);
  }

  const looksLikeHtml =
    trimmed.startsWith('<!') ||
    /^<html[\s>]/i.test(trimmed) ||
    /^<head[\s>]/i.test(trimmed) ||
    /^<body[\s>]/i.test(trimmed);

  if (looksLikeHtml) {
    throw makeHttpError(
      'การเชื่อมต่อกับเซิร์ฟเวอร์ขัดข้องชั่วคราว กรุณารีเฟรชหน้าเว็บแล้วลองใหม่อีกครั้ง',
      res.ok ? 502 : status,
      'invalid_html_response'
    );
  }

  let parsed: T;
  try {
    parsed = JSON.parse(trimmed) as T;
  } catch {
    throw makeHttpError(
      res.ok
        ? 'ไม่สามารถอ่านข้อมูลตอบกลับจากเซิร์ฟเวอร์ได้ กรุณาลองใหม่อีกครั้ง'
        : fallbackError,
      res.ok ? 502 : status,
      'invalid_json_response'
    );
  }

  if (!res.ok) {
    const serverErr =
      typeof parsed?.error === 'string' && parsed.error.trim().length > 0
        ? parsed.error.trim()
        : fallbackError;
    const code =
      typeof parsed?.code === 'string' && parsed.code.trim() ? parsed.code.trim() : undefined;
    throw makeHttpError(serverErr, status, code);
  }

  return parsed;
}
