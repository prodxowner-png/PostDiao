import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_GEMINI_MODEL,
  ensureUniquePlatformCaptions,
  GeminiCaptionError,
  generateCaptionsInputSchema,
  generateTrendingHashtagsInputSchema,
  getGeminiRuntimeStatus,
  isGeminiApiKeyConfigured,
  isTransientGeminiError,
  mapGeminiErrorToThai,
  normalizeTrendingHashtags,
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

test('ensureUniquePlatformCaptions preserves distinct variations and differentiates identical fallback strings', () => {
  const distinctInput = {
    facebook: {
      caption: 'เซรั่มโสม 30ml ราคา 690 บาท ซึมไวไม่เหนอะหนะ ทักแชทสอบถามได้เลยค่ะ',
      hashtags: ['#เซรั่มโสม', '#สกินแคร์'],
    },
    instagram: {
      caption: 'ผิวใสดูอิ่มฟูทุกเช้า ✨ เซรั่มโสม 30ml ราคา 690 บาท เนื้อบางเบา',
      hashtags: ['#SkincareTH', '#Serum'],
    },
    line_oa: {
      message: 'เซรั่มโสม 30ml 690.- ซึมไว ทักสั่งได้ทันที',
      button_label: 'สั่งซื้อเลย',
    },
  };

  const preserved = ensureUniquePlatformCaptions(distinctInput, 'storytelling');
  assert.equal(preserved.facebook.caption, distinctInput.facebook.caption);
  assert.equal(preserved.instagram.caption, distinctInput.instagram.caption);
  assert.equal(preserved.line_oa.message, distinctInput.line_oa.message);

  const duplicateInput = {
    facebook: {
      caption: 'เซรั่มโสม 30ml ราคา 690 บาท ส่งฟรี',
      hashtags: ['เซรั่มโสม', '#เซรั่มโสม'],
    },
    instagram: {
      caption: 'เซรั่มโสม 30ml ราคา 690 บาท ส่งฟรี',
      hashtags: ['#ของดีบอกต่อ'],
    },
    line_oa: {
      message: 'เซรั่มโสม 30ml ราคา 690 บาท ส่งฟรี',
      button_label: 'สั่งซื้อเลย',
    },
  };

  const differentiated = ensureUniquePlatformCaptions(duplicateInput, 'friendly');
  assert.notEqual(differentiated.instagram.caption, differentiated.facebook.caption);
  assert.notEqual(differentiated.line_oa.message, differentiated.facebook.caption);
  assert.notEqual(differentiated.line_oa.message, differentiated.instagram.caption);
  assert.ok(differentiated.instagram.caption.includes('690 บาท'));
  assert.ok(differentiated.line_oa.message.length <= 300);
  assert.deepEqual(differentiated.facebook.hashtags, ['#เซรั่มโสม']);
});

test('generateTrendingHashtagsInputSchema and normalizeTrendingHashtags sanitize and deduplicate tags cleanly', () => {
  const valid = generateTrendingHashtagsInputSchema.safeParse({
    productInfo: 'กาแฟดริปอาราบิก้าคั่วกลาง เชียงใหม่ 250g',
    platform: 'instagram',
  });
  assert.equal(valid.success, true);

  const tooShort = generateTrendingHashtagsInputSchema.safeParse({
    productInfo: 'ก',
  });
  assert.equal(tooShort.success, false);

  const normalized = normalizeTrendingHashtags([
    { tag: 'กาแฟ ดริป', category: 'trending' },
    { tag: '#กาแฟดริป', category: 'niche' },
    { tag: '##CoffeeLover!', category: 'niche' },
    { tag: 'ของดีเชียงใหม่', category: 'branded' },
    { tag: 'a', category: 'trending' },
  ]);
  assert.deepEqual(normalized, [
    { tag: '#กาแฟดริป', category: 'trending' },
    { tag: '#CoffeeLover', category: 'niche' },
    { tag: '#ของดีเชียงใหม่', category: 'branded' },
  ]);
});
