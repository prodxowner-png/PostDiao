import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ApiHttpError,
  emitGeminiApiError,
  formatGeminiApiError,
  isGeminiApiUrl,
  resetGeminiApiErrorDedupForTests,
  subscribeGeminiApiErrors,
  type GeminiErrorPresentation,
} from './api-error';
import { parseApiJsonResponse } from '../http';

test('isGeminiApiUrl matches Gemini endpoints and ignores unrelated endpoints', () => {
  assert.equal(isGeminiApiUrl('/api/ai/generate-captions'), true);
  assert.equal(isGeminiApiUrl('http://localhost:3000/api/ai/status'), true);
  assert.equal(isGeminiApiUrl('https://generativelanguage.googleapis.com/v1beta/models'), true);
  assert.equal(isGeminiApiUrl('/api/posts/publish'), false);
  assert.equal(isGeminiApiUrl('/api/ads/quick-boost'), false);
  assert.equal(isGeminiApiUrl(''), false);
});

test('formatGeminiApiError translates all 4xx and 5xx Gemini statuses into clean Thai guidance without leaking technical text', () => {
  const cases: Array<{
    status: number;
    code?: string;
    serverMessage?: string;
    expectedAction: 'retry' | 'billing' | 'dismiss';
    expectedRetryable: boolean;
  }> = [
    { status: 400, serverMessage: '{"error":"bad"}', expectedAction: 'dismiss', expectedRetryable: false },
    { status: 401, code: 'gemini_api_key_invalid', expectedAction: 'dismiss', expectedRetryable: false },
    { status: 402, code: 'subscription_expired', expectedAction: 'billing', expectedRetryable: false },
    { status: 403, expectedAction: 'dismiss', expectedRetryable: false },
    { status: 404, code: 'gemini_model_not_found', expectedAction: 'retry', expectedRetryable: true },
    { status: 408, code: 'gemini_timeout', expectedAction: 'retry', expectedRetryable: true },
    { status: 429, code: 'gemini_quota_exceeded', expectedAction: 'retry', expectedRetryable: true },
    { status: 500, serverMessage: '<!doctype html><html>500</html>', expectedAction: 'retry', expectedRetryable: true },
    { status: 502, expectedAction: 'retry', expectedRetryable: true },
    { status: 503, code: 'gemini_unavailable', expectedAction: 'retry', expectedRetryable: true },
    { status: 503, code: 'gemini_api_key_missing', expectedAction: 'dismiss', expectedRetryable: false },
    { status: 504, code: 'gemini_timeout', expectedAction: 'retry', expectedRetryable: true },
  ];

  for (const c of cases) {
    const out = formatGeminiApiError({
      status: c.status,
      code: c.code,
      serverMessage: c.serverMessage,
      endpoint: 'http://localhost:3000/api/ai/generate-captions',
    });

    assert.equal(out.status, c.status);
    assert.equal(out.endpoint, '/api/ai/generate-captions');
    assert.equal(out.actionType, c.expectedAction, `status ${c.status} code ${c.code}`);
    assert.equal(out.retryable, c.expectedRetryable, `retryable for ${c.status}`);
    assert.match(out.title, /[\u0E00-\u0E7F]/, 'title must be Thai');
    assert.match(out.message, /[\u0E00-\u0E7F]/, 'message must be Thai');
    assert.match(out.instruction, /[\u0E00-\u0E7F]/, 'instruction must be Thai');
    assert.ok(!out.message.includes('{') && !out.message.includes('<!doctype'), 'must not leak raw JSON/HTML');
  }
});

test('emitGeminiApiError deduplicates identical emissions without retry but allows enriched retry upgrade', () => {
  resetGeminiApiErrorDedupForTests();
  const received: GeminiErrorPresentation[] = [];
  const unsub = subscribeGeminiApiErrors((err) => received.push(err));

  emitGeminiApiError({
    status: 429,
    code: 'gemini_quota_exceeded',
    endpoint: '/api/ai/generate-captions',
  });
  // Immediate duplicate without onRetry should be suppressed
  emitGeminiApiError({
    status: 429,
    code: 'gemini_quota_exceeded',
    endpoint: 'http://localhost:3000/api/ai/generate-captions',
  });
  assert.equal(received.length, 1);

  // Enriched emission with onRetry should pass through to attach the Retry button
  let retried = false;
  emitGeminiApiError({
    status: 429,
    code: 'gemini_quota_exceeded',
    endpoint: 'http://localhost:3000/api/ai/generate-captions',
    onRetry: () => {
      retried = true;
    },
  });
  assert.equal(received.length, 2);
  received[1].onRetry?.();
  assert.equal(retried, true);

  unsub();
});

test('parseApiJsonResponse throws ApiHttpError preserving HTTP status and error code', async () => {
  const res = new Response(
    JSON.stringify({
      error: 'โควตาการเรียกใช้งาน Gemini AI เต็มชั่วคราว กรุณารอสักครู่แล้วลองใหม่อีกครั้ง',
      code: 'gemini_quota_exceeded',
    }),
    {
      status: 429,
      headers: { 'Content-Type': 'application/json' },
    }
  );

  await assert.rejects(
    () => parseApiJsonResponse(res, 'fallback'),
    (err: unknown) => {
      assert.ok(err instanceof ApiHttpError);
      assert.equal(err.status, 429);
      assert.equal(err.code, 'gemini_quota_exceeded');
      assert.match(err.message, /โควตาการเรียกใช้งาน Gemini AI เต็มชั่วคราว/);
      return true;
    }
  );
});
