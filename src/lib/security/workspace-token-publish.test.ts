import assert from 'node:assert/strict';
import testCase from 'node:test';
import { executeInngestPublishingJob, type PlatformPublisherAdapters } from '../audit/workflow-integrity';

testCase('authenticated publish execution fails instead of simulating success when scoped token is missing', async () => {
  const adapters: PlatformPublisherAdapters = {
    facebook: async () => {
      throw new Error('publisher must not be called without a token');
    },
    instagram: async () => {
      throw new Error('publisher must not be called without a token');
    },
    line: async () => {
      throw new Error('publisher must not be called without a token');
    },
  };

  const report = await executeInngestPublishingJob({
    inngestRunId: 'inngest_missing_workspace_token',
    idempotencyKey: 'workspace_missing_token_case',
    mode: 'now',
    baseCaption: 'test',
    media: [],
    targets: [{
      socialAccountId: 'social_1',
      platform: 'facebook',
      platformAccountId: 'page_1',
      customCaption: '',
    }],
    tokenVault: new Map(),
    adapters,
  });

  assert.equal(report.status, 'failed');
  assert.equal(report.jobQueueStatus, 'failed');
  assert.equal(report.results[0]?.status, 'failed');
  assert.match(report.results[0]?.errorMessage ?? '', /Workspace-scoped provider token is unavailable/);
  assert.equal(report.results[0]?.tokenVerified, false);
});
