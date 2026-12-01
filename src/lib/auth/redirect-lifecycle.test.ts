import test from 'node:test';
import assert from 'node:assert/strict';
import { observeRedirectResult } from './redirect-lifecycle';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('redirect timeout releases the UI and ignores a late Firebase success', async () => {
  const pending = deferred<string>();
  const events: string[] = [];
  const stop = observeRedirectResult(pending.promise, {
    timeoutMs: 5,
    isCancelled: () => false,
    onTimeout: () => events.push('timeout'),
    onResult: () => events.push('result'),
    onError: () => events.push('error'),
    onSettled: () => events.push('settled'),
  });

  await new Promise((resolve) => setTimeout(resolve, 15));
  assert.deepEqual(events, ['timeout']);
  pending.resolve('late-user');
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(events, ['timeout']);
  stop();
});

test('redirect result before timeout is delivered and settles exactly once', async () => {
  const events: string[] = [];
  const stop = observeRedirectResult(Promise.resolve('user'), {
    timeoutMs: 100,
    isCancelled: () => false,
    onTimeout: () => events.push('timeout'),
    onResult: (value) => events.push(`result:${value}`),
    onError: () => events.push('error'),
    onSettled: () => events.push('settled'),
  });

  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(events, ['result:user', 'settled']);
  stop();
});

test('redirect cleanup suppresses callbacks after effect unmount', async () => {
  const pending = deferred<string>();
  const events: string[] = [];
  const stop = observeRedirectResult(pending.promise, {
    timeoutMs: 5,
    isCancelled: () => false,
    onTimeout: () => events.push('timeout'),
    onResult: () => events.push('result'),
    onError: () => events.push('error'),
    onSettled: () => events.push('settled'),
  });
  stop();
  pending.resolve('user');
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(events, []);
});

test('redirect rejection is reported and settled before timeout', async () => {
  const events: string[] = [];
  const stop = observeRedirectResult(Promise.reject(new Error('redirect failed')), {
    timeoutMs: 100,
    isCancelled: () => false,
    onTimeout: () => events.push('timeout'),
    onResult: () => events.push('result'),
    onError: (error) => events.push(error instanceof Error ? 'error' : 'unknown-error'),
    onSettled: () => events.push('settled'),
  });

  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(events, ['error', 'settled']);
  stop();
});

test('redirect timeout is suppressed after auth effect cancellation', async () => {
  let cancelled = false;
  const events: string[] = [];
  const stop = observeRedirectResult(new Promise<string>(() => undefined), {
    timeoutMs: 5,
    isCancelled: () => cancelled,
    onTimeout: () => events.push('timeout'),
    onResult: () => events.push('result'),
    onError: () => events.push('error'),
    onSettled: () => events.push('settled'),
  });
  cancelled = true;
  await new Promise((resolve) => setTimeout(resolve, 15));
  assert.deepEqual(events, []);
  stop();
});
