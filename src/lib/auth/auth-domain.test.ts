import assert from 'node:assert/strict';
import test from 'node:test';
import { resolvePostDiaoAuthDomain } from './auth-domain';

test('production Firebase Hosting domains use same-origin auth handlers', () => {
  assert.equal(resolvePostDiaoAuthDomain('postdiao.web.app', 'configured.example.com'), 'postdiao.web.app');
  assert.equal(resolvePostDiaoAuthDomain('postdiao.firebaseapp.com', 'configured.example.com'), 'postdiao.firebaseapp.com');
});

test('Firebase Hosting preview channel domains use their own origin', () => {
  assert.equal(
    resolvePostDiaoAuthDomain('postdiao--pr-3-mfa-test-qsdbvtdt.web.app', 'postdiao.web.app'),
    'postdiao--pr-3-mfa-test-qsdbvtdt.web.app'
  );
});

test('unrecognized hosts retain the configured Firebase auth domain', () => {
  assert.equal(resolvePostDiaoAuthDomain('localhost', 'postdiao.web.app'), 'postdiao.web.app');
  assert.equal(resolvePostDiaoAuthDomain('evil-postdiao.web.app', 'postdiao.web.app'), 'postdiao.web.app');
});
