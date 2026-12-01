import test from 'node:test';
import assert from 'node:assert/strict';
import { initializeAuthWithFallback } from './auth-initialization';

test('already-initialized Auth uses the existing instance', () => {
  const existing = { id: 'existing' };
  let fallbackCalls = 0;
  const result = initializeAuthWithFallback(
    () => { throw Object.assign(new Error('duplicate'), { code: 'auth/already-initialized' }); },
    () => { fallbackCalls += 1; return existing; }
  );
  assert.equal(result, existing);
  assert.equal(fallbackCalls, 1);
});

test('unexpected Auth initialization errors are rethrown without fallback', () => {
  const failure = Object.assign(new Error('invalid persistence configuration'), { code: 'auth/invalid-persistence' });
  let fallbackCalls = 0;
  assert.throws(
    () => initializeAuthWithFallback(
      () => { throw failure; },
      () => { fallbackCalls += 1; return { id: 'fallback' }; }
    ),
    (error) => error === failure
  );
  assert.equal(fallbackCalls, 0);
});
