import test from 'node:test';
import assert from 'node:assert/strict';
import { isAvailableAppView } from './feature-availability';

test('only verified core workspace views are available', () => {
  for (const view of ['overview', 'composer', 'calendar', 'account_settings'] as const) {
    assert.equal(isAvailableAppView(view), true, `${view} should remain available`);
  }
});

test('backend-dependent views remain unavailable', () => {
  for (const view of ['insights', 'ads', 'boost', 'rules', 'connections', 'billing', 'admin_console', 'admin_payments'] as const) {
    assert.equal(isAvailableAppView(view), false, `${view} should stay disabled`);
  }
});
