import test from 'node:test';
import assert from 'node:assert/strict';
import { formatSecretTestFailure } from './secret-test-errors';

test('secret test failures never include raw provider error details', () => {
  const marker = 'sk-live-DO_NOT_LOG_THIS_SECRET';
  const error = new Error(`401 Unauthorized: invalid_api_key ${marker} request body echoed`);
  const cases = [
    ['Gemini', 'เชื่อมต่อ Gemini API ไม่สำเร็จ กรุณาตรวจสอบ Secret และสิทธิ์การใช้งาน'],
    ['OpenAI', 'ทดสอบ OpenAI API ไม่ผ่าน กรุณาตรวจสอบ Secret และสิทธิ์การใช้งาน'],
    ['LINE Messaging API', 'เชื่อมต่อ LINE Messaging API ไม่สำเร็จ กรุณาตรวจสอบ Secret และสิทธิ์การใช้งาน'],
  ] as const;

  for (const [provider, expected] of cases) {
    const message = formatSecretTestFailure(provider, error);
    assert.equal(message, expected);
    assert.equal(message.includes(marker), false);
    assert.equal(message.includes('401'), false);
    assert.equal(message.includes('invalid_api_key'), false);
  }
});

test('secret test failure messages ignore arbitrary provider error objects', () => {
  const message = formatSecretTestFailure('OpenAI', {
    message: 'Authorization: Bearer token-value',
    response: { body: 'private response payload' },
  });
  assert.equal(message, 'ทดสอบ OpenAI API ไม่ผ่าน กรุณาตรวจสอบ Secret และสิทธิ์การใช้งาน');
  assert.equal(message.includes('token-value'), false);
  assert.equal(message.includes('private response payload'), false);
});
