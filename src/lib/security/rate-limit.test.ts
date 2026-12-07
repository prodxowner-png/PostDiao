import assert from 'node:assert/strict';
import testCase from 'node:test';
import { createFixedWindowRateLimiter } from './rate-limit';

testCase('fixed-window limiter enforces the configured per-key limit', () => {
  const limiter = createFixedWindowRateLimiter({ limit: 2, windowMs: 60_000 });
  assert.equal(limiter.consume('user-a', 1_000), true);
  assert.equal(limiter.consume('user-a', 2_000), true);
  assert.equal(limiter.consume('user-a', 3_000), false);
  assert.equal(limiter.retryAfterSeconds('user-a', 3_000), 58);
});

testCase('fixed-window limiter isolates keys and resets after the window', () => {
  const limiter = createFixedWindowRateLimiter({ limit: 1, windowMs: 10_000 });
  assert.equal(limiter.consume('user-a', 1_000), true);
  assert.equal(limiter.consume('user-a', 2_000), false);
  assert.equal(limiter.consume('user-b', 2_000), true);
  assert.equal(limiter.consume('user-a', 11_000), true);
});

testCase('fixed-window limiter validates its configuration', () => {
  assert.throws(() => createFixedWindowRateLimiter({ limit: 0, windowMs: 1000 }));
  assert.throws(() => createFixedWindowRateLimiter({ limit: 1, windowMs: 0 }));
});
