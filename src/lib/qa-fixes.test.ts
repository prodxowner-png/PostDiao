import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_GEMINI_MODEL,
  GeminiCaptionError,
  generateCaptionsInputSchema,
  getGeminiRuntimeStatus,
  isGeminiApiKeyConfigured,
  isTransientGeminiError,
  mapGeminiErrorToThai,
  resolveGeminiModelName,
} from './ai/caption-generator';
import { parseApiJsonResponse } from './http';
import {
  createPostRequestSchema,
  PLATFORM_CHAR_LIMITS,
} from './posts/validation';

test('Gemini error mapping translates 503/429/401/404/raw JSON to clean Thai and stays idempotent on double-mapping', () => {
  const highDemandErr = new Error(
    '{"error":{"code":503,"message":"This model is currently experiencing high demand.","status":"UNAVAILABLE"}}'
  );
  assert.equal(isTransientGeminiError(highDemandErr), true);
  const mapped503 = mapGeminiErrorToThai(highDemandErr);
  assert.equal(
    mapped503,
    'ระบบ Gemini AI กำลังมีผู้ใช้งานหนาแน่นชั่วคราว กรุณากดลองใหม่อีกครั้งในอีกสักครู่'
  );
  assert.equal(mapped503.includes('{'), false);
  // Re-mapping an already translated Thai message must preserve it intact
  assert.equal(mapGeminiErrorToThai(new Error(mapped503)), mapped503);

  const quotaErr = new Error('429 RESOURCE_EXHAUSTED: quota exceeded');
  assert.equal(isTransientGeminiError(quotaErr), true);
  const mapped429 = mapGeminiErrorToThai(quotaErr);
  assert.ok(mapped429.includes('โควตา'));
  assert.equal(mapped429.includes('RESOURCE_EXHAUSTED'), false);
  assert.equal(mapGeminiErrorToThai(new Error(mapped429)), mapped429);

  const authErr = new Error('401 API_KEY_INVALID');
  assert.equal(isTransientGeminiError(authErr), false);
  const mapped401 = mapGeminiErrorToThai(authErr);
  assert.ok(mapped401.includes('คีย์เชื่อมต่อ'));
  assert.equal(mapGeminiErrorToThai(new Error(mapped401)), mapped401);

  const typedErr = new GeminiCaptionError('ไม่พบโมเดล Gemini AI ที่กำหนดไว้', 503, 'gemini_model_not_found');
  assert.equal(mapGeminiErrorToThai(typedErr), 'ไม่พบโมเดล Gemini AI ที่กำหนดไว้');

  const unknownRawErr = new Error('Unexpected fetch failure ECONNRESET');
  const mappedUnknown = mapGeminiErrorToThai(unknownRawErr);
  assert.equal(mappedUnknown.includes('ECONNRESET'), false);
  assert.ok(/[\u0E00-\u0E7F]/.test(mappedUnknown));
});

test('resolveGeminiModelName normalizes aliases and routes paid-only/legacy/invalid values safely to gemini-4-hydrogen', () => {
  assert.equal(DEFAULT_GEMINI_MODEL, 'gemini-4-hydrogen');
  assert.equal(resolveGeminiModelName(undefined), 'gemini-4-hydrogen');
  assert.equal(resolveGeminiModelName(''), 'gemini-4-hydrogen');
  assert.equal(resolveGeminiModelName('Gemini 4 neon'), 'gemini-4-hydrogen');
  assert.equal(resolveGeminiModelName('gemini-4-neon'), 'gemini-4-hydrogen');
  assert.equal(resolveGeminiModelName('Gemini 4 Hydrogen'), 'gemini-4-hydrogen');
  assert.equal(resolveGeminiModelName('models/gemini-4-hydrogen'), 'gemini-4-hydrogen');
  assert.equal(resolveGeminiModelName('invalid model with spaces'), 'gemini-4-hydrogen');
  assert.equal(resolveGeminiModelName('gemini-3.8-flash'), 'gemini-4-hydrogen');
  assert.equal(resolveGeminiModelName('gemini-2.0-flash'), 'gemini-4-hydrogen');
  assert.equal(resolveGeminiModelName('gemini-1.5-pro'), 'gemini-4-hydrogen');
  assert.equal(resolveGeminiModelName('gemini-4-hydrogen'), 'gemini-4-hydrogen');
  assert.equal(resolveGeminiModelName('gemini-3.1-flash-lite'), 'gemini-3.1-flash-lite');
});

test('isGeminiApiKeyConfigured and getGeminiRuntimeStatus detect missing/placeholder keys and model adjustments', () => {
  assert.equal(isGeminiApiKeyConfigured(undefined), false);
  assert.equal(isGeminiApiKeyConfigured(''), false);
  assert.equal(isGeminiApiKeyConfigured('MY_GEMINI_API_KEY'), false);
  assert.equal(isGeminiApiKeyConfigured('short'), false);
  assert.equal(isGeminiApiKeyConfigured('AIzaSyFakeTestKey1234567890'), true);

  const missingStatus = getGeminiRuntimeStatus({ GEMINI_API_KEY: '', GEMINI_MODEL: 'Gemini 4 neon' });
  assert.equal(missingStatus.apiKeyConfigured, false);
  assert.equal(missingStatus.resolvedModel, 'gemini-4-hydrogen');
  assert.equal(missingStatus.modelAdjusted, true);
  assert.ok(missingStatus.missingKeyMessage?.includes('GEMINI_API_KEY'));

  const readyStatus = getGeminiRuntimeStatus({
    GEMINI_API_KEY: 'AIzaSyFakeTestKey1234567890',
    GEMINI_MODEL: 'gemini-4-hydrogen',
  });
  assert.equal(readyStatus.apiKeyConfigured, true);
  assert.equal(readyStatus.resolvedModel, 'gemini-4-hydrogen');
  assert.equal(readyStatus.modelAdjusted, false);
  assert.equal(readyStatus.missingKeyMessage, null);
});

test('parseApiJsonResponse converts HTML <!doctype html> responses into clean Thai errors without SyntaxError leak', async () => {
  const htmlResponse = new Response('<!doctype html><html><body>Proxy Error</body></html>', {
    status: 502,
    headers: { 'Content-Type': 'text/html' },
  });
  await assert.rejects(
    () => parseApiJsonResponse(htmlResponse, 'fallback'),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.equal(err.message.includes('<!doctype'), false);
      assert.equal(err.message.includes('Unexpected token'), false);
      assert.ok(/[\u0E00-\u0E7F]/.test(err.message));
      return true;
    }
  );

  const jsonErrorResponse = new Response(
    JSON.stringify({ error: 'โควตาการเรียกใช้งาน Gemini AI เต็มชั่วคราว' }),
    { status: 429, headers: { 'Content-Type': 'application/json' } }
  );
  await assert.rejects(
    () => parseApiJsonResponse(jsonErrorResponse, 'fallback'),
    /โควตาการเรียกใช้งาน Gemini AI เต็มชั่วคราว/
  );

  const okResponse = new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
  const data = await parseApiJsonResponse<{ ok: boolean; error?: string }>(okResponse, 'fallback');
  assert.equal(data.ok, true);
});

test('Per-platform character limits enforce IG 2200, LINE OA 5000, and Facebook 10000', () => {
  assert.equal(PLATFORM_CHAR_LIMITS.instagram, 2200);
  assert.equal(PLATFORM_CHAR_LIMITS.line, 5000);
  assert.equal(PLATFORM_CHAR_LIMITS.facebook, 10000);

  // Facebook 9,500 chars should pass
  const fbOk = createPostRequestSchema.safeParse({
    baseCaption: 'ก'.repeat(9500),
    media: [],
    mode: 'now',
    scheduledAt: null,
    targets: [
      {
        socialAccountId: 'fb1',
        platform: 'facebook',
        accountName: 'Page',
        platformAccountId: '123',
        customCaption: 'ก'.repeat(9500),
      },
    ],
  });
  assert.equal(fbOk.success, true);

  // Instagram 2,201 chars should fail
  const igOver = createPostRequestSchema.safeParse({
    baseCaption: 'hello',
    media: [{ url: '/src/assets/images/test.jpg', type: 'image' }],
    mode: 'now',
    scheduledAt: null,
    targets: [
      {
        socialAccountId: 'ig1',
        platform: 'instagram',
        accountName: '@shop',
        platformAccountId: '456',
        customCaption: 'ข'.repeat(2201),
      },
    ],
  });
  assert.equal(igOver.success, false);

  // LINE OA 5,001 chars should fail
  const lineOver = createPostRequestSchema.safeParse({
    baseCaption: 'hello',
    media: [],
    mode: 'now',
    scheduledAt: null,
    targets: [
      {
        socialAccountId: 'line1',
        platform: 'line',
        accountName: 'LINE OA',
        platformAccountId: 'U123',
        customCaption: 'ค'.repeat(5001),
      },
    ],
  });
  assert.equal(lineOver.success, false);
});

test('generateCaptionsInputSchema supports optional targetPlatform for per-platform or multi-platform generation', () => {
  const defaultParsed = generateCaptionsInputSchema.safeParse({
    productInfo: 'เซรั่มบำรุงผิว 30ml ราคา 690 บาท',
    tone: 'friendly',
  });
  assert.equal(defaultParsed.success, true);
  if (defaultParsed.success) {
    assert.equal(defaultParsed.data.targetPlatform, 'all');
  }

  for (const plat of ['facebook', 'instagram', 'line'] as const) {
    const platParsed = generateCaptionsInputSchema.safeParse({
      productInfo: 'เซรั่มบำรุงผิว 30ml ราคา 690 บาท',
      tone: 'urgent_promo',
      targetPlatform: plat,
    });
    assert.equal(platParsed.success, true);
    if (platParsed.success) {
      assert.equal(platParsed.data.targetPlatform, plat);
    }
  }

  const invalidPlat = generateCaptionsInputSchema.safeParse({
    productInfo: 'เซรั่มบำรุงผิว 30ml',
    tone: 'friendly',
    targetPlatform: 'tiktok',
  });
  assert.equal(invalidPlat.success, false);
});
