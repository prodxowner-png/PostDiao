import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeLineQuotaStatus,
  computeSpendCapProgress,
  isBudgetCapDirty,
  truncatePlatformId,
} from './formatters';

test('truncatePlatformId shortens long LINE, Facebook, and Ad Account IDs cleanly', () => {
  assert.equal(
    truncatePlatformId('Ua26e18526f20f6e0ad0aee31668a2016', 5, 4),
    'Ua26e...2016'
  );
  assert.equal(truncatePlatformId('100088412093', 4, 4), '1000...2093');
  assert.equal(truncatePlatformId('act_4920184712'), 'act_4920...712');
  assert.equal(truncatePlatformId('short123', 5, 4), 'short123');
});

test('computeSpendCapProgress returns brand, warning, and danger tones accurately', () => {
  const normal = computeSpendCapProgress(400, 2500);
  assert.equal(normal.pct, 16);
  assert.equal(normal.tone, 'brand');

  const high = computeSpendCapProgress(1300, 1500);
  assert.equal(high.pct, 87);
  assert.equal(high.tone, 'warning');

  const maxed = computeSpendCapProgress(1600, 1500);
  assert.equal(maxed.pct, 100);
  assert.equal(maxed.tone, 'danger');
});

test('computeLineQuotaStatus returns line, warning, and danger tones at 80% and 95% thresholds', () => {
  assert.deepEqual(computeLineQuotaStatus(342, 1000), { pct: 34, tone: 'line' });
  assert.deepEqual(computeLineQuotaStatus(820, 1000), { pct: 82, tone: 'warning' });
  assert.deepEqual(computeLineQuotaStatus(960, 1000), { pct: 96, tone: 'danger' });
});

test('isBudgetCapDirty detects clean vs modified numeric budget cap inputs', () => {
  assert.equal(isBudgetCapDirty(undefined, 2500), false);
  assert.equal(isBudgetCapDirty('2500', 2500), false);
  assert.equal(isBudgetCapDirty(' 2500 ', 2500), false);
  assert.equal(isBudgetCapDirty('', 2500), false);
  assert.equal(isBudgetCapDirty('3000', 2500), true);
});
