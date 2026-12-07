import test from 'node:test';
import assert from 'node:assert/strict';
import { encryptToken } from '../crypto';
import {
  AdLaunchIdempotencyRegistry,
  aggregatePostStatusFromTargets,
  executeInngestPublishingJob,
  filterRetryablePostTargets,
  resolveAdLaunchIdempotencyKey,
  sanitizeWorkflowErrorMessage,
  type PlatformPublisherAdapters,
} from './workflow-integrity';
import { listAdminPostJobs, recordPublishedPostToAdminQueue } from '../admin/store';
import { listAdminAuditLogs } from '../admin/audit';

const TEST_TOKEN_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

test('1. Sequential integrity: Meta token encryption -> decryption -> API auth -> target status transitions (completed)', async () => {
  const fbPlainToken = 'EAABsbCS1iHgBO7validFacebookPageAccessToken998877';
  const igPlainToken = 'EAABsbCS1iHgBO7validInstagramAccessToken112233';

  const tokenVault = new Map<string, string>([
    ['facebook:10492819201', encryptToken(fbPlainToken, TEST_TOKEN_KEY)],
    ['instagram:17841400991', encryptToken(igPlainToken, TEST_TOKEN_KEY)],
  ]);

  const receivedTokens: Record<string, string> = {};
  const adapters: PlatformPublisherAdapters = {
    facebook: async ({ platformAccountId, accessToken }) => {
      receivedTokens[`facebook:${platformAccountId}`] = accessToken;
      return { platformPostId: `${platformAccountId}_99112233` };
    },
    instagram: async ({ platformAccountId, accessToken }) => {
      receivedTokens[`instagram:${platformAccountId}`] = accessToken;
      return { platformPostId: `179988776655` };
    },
    line: async () => ({ platformPostId: 'line_req_123' }),
  };

  const report = await executeInngestPublishingJob({
    inngestRunId: 'inngest_run_seq_001',
    idempotencyKey: 'idem_post_seq_001',
    attempt: 1,
    mode: 'now',
    baseCaption: 'เปิดตัวเซรั่มบำรุงผิวสูตรเข้มข้น',
    media: [{ url: 'https://example.com/serum.jpg', type: 'image' }],
    targets: [
      {
        socialAccountId: 'acc_fb_1',
        platform: 'facebook',
        platformAccountId: '10492819201',
        customCaption: 'เปิดตัวเซรั่มบำรุงผิวสูตรเข้มข้นบน Facebook',
      },
      {
        socialAccountId: 'acc_ig_1',
        platform: 'instagram',
        platformAccountId: '17841400991',
        customCaption: 'เปิดตัวเซรั่มบำรุงผิวสูตรเข้มข้นบน IG',
      },
    ],
    tokenVault,
    adapters,
  });

  // 1. Verify exact decrypted tokens reached API authentication & platform publishers
  assert.equal(receivedTokens['facebook:10492819201'], fbPlainToken);
  assert.equal(receivedTokens['instagram:17841400991'], igPlainToken);

  // 2. Verify sequential target status lifecycle: pending -> publishing -> published
  assert.equal(report.status, 'completed');
  assert.equal(report.jobQueueStatus, 'published');
  assert.equal(report.errorMessage, null);
  assert.equal(report.results.length, 2);

  for (const res of report.results) {
    assert.equal(res.status, 'published');
    assert.deepEqual(res.statusHistory, ['pending', 'publishing', 'published']);
    assert.equal(res.tokenVerified, true);
    assert.equal(res.failedStage, null);
    assert.ok(res.platformPostId.length > 0);
    assert.ok(res.publishedAt.length > 0);
  }

  // 3. Verify sequential stage order in Inngest logs per target
  const fbLogs = report.logs.filter((l) => l.targetSocialAccountId === 'acc_fb_1');
  assert.deepEqual(
    fbLogs.map((l) => l.stage),
    ['token_lookup', 'token_decryption', 'api_authentication', 'db_status_update']
  );
});

test('2. Isolated error propagation & retry integrity: corrupted token fails at token_decryption while sibling succeeds (partial_failed -> completed on retry)', async () => {
  const validFbToken = 'EAABsbCS1iHgBO7validFacebookTokenForPartialTest';
  const corruptedIgCipher = '00112233445566778899aabb:00112233445566778899aabbccddeeff:deadbeef';

  const tokenVault = new Map<string, string>([
    ['facebook:10492819201', encryptToken(validFbToken, TEST_TOKEN_KEY)],
    ['instagram:17841400991', corruptedIgCipher],
  ]);

  let fbPublishCount = 0;
  let igPublishCount = 0;

  const adapters: PlatformPublisherAdapters = {
    facebook: async ({ platformAccountId }) => {
      fbPublishCount += 1;
      return { platformPostId: `${platformAccountId}_fb_ok` };
    },
    instagram: async () => {
      igPublishCount += 1;
      return { platformPostId: 'ig_published_after_fix' };
    },
    line: async () => ({ platformPostId: 'line_ok' }),
  };

  const initialReport = await executeInngestPublishingJob({
    inngestRunId: 'inngest_run_partial_01',
    idempotencyKey: 'idem_partial_01',
    attempt: 1,
    mode: 'now',
    baseCaption: 'โปรโมชันประจำเดือน',
    media: [{ url: 'https://example.com/promo.jpg', type: 'image' }],
    targets: [
      {
        socialAccountId: 'acc_fb_1',
        platform: 'facebook',
        platformAccountId: '10492819201',
        customCaption: '',
      },
      {
        socialAccountId: 'acc_ig_1',
        platform: 'instagram',
        platformAccountId: '17841400991',
        customCaption: '',
      },
    ],
    tokenVault,
    adapters,
  });

  // Facebook succeeded, Instagram failed at token_decryption stage
  assert.equal(initialReport.status, 'partial_failed');
  assert.equal(initialReport.jobQueueStatus, 'failed');
  assert.equal(fbPublishCount, 1);
  assert.equal(igPublishCount, 0);

  const fbTarget = initialReport.results.find((r) => r.socialAccountId === 'acc_fb_1')!;
  const igTarget = initialReport.results.find((r) => r.socialAccountId === 'acc_ig_1')!;

  assert.equal(fbTarget.status, 'published');
  assert.deepEqual(fbTarget.statusHistory, ['pending', 'publishing', 'published']);

  assert.equal(igTarget.status, 'failed');
  assert.equal(igTarget.failedStage, 'token_decryption');
  assert.deepEqual(igTarget.statusHistory, ['pending', 'publishing', 'failed']);
  assert.match(igTarget.errorMessage, /Token Decryption Failed/i);

  // Now simulate fixing the IG token in vault and retrying ONLY failed targets
  tokenVault.set(
    'instagram:17841400991',
    encryptToken('EAABsbCS1iHgBO7freshValidInstagramToken556677', TEST_TOKEN_KEY)
  );

  const retryTargets = filterRetryablePostTargets(initialReport.results).map((failed) => ({
    socialAccountId: failed.socialAccountId,
    platform: failed.platform,
    platformAccountId: failed.platformAccountId,
    customCaption: '',
  }));

  assert.equal(retryTargets.length, 1);
  assert.equal(retryTargets[0].socialAccountId, 'acc_ig_1');

  const retryReport = await executeInngestPublishingJob({
    inngestRunId: 'inngest_run_partial_02_retry',
    idempotencyKey: 'idem_partial_01_retry',
    attempt: 2,
    mode: 'now',
    baseCaption: 'โปรโมชันประจำเดือน',
    media: [{ url: 'https://example.com/promo.jpg', type: 'image' }],
    targets: retryTargets,
    tokenVault,
    adapters,
  });

  // Facebook was NOT called a second time; Instagram succeeded on attempt 2
  assert.equal(fbPublishCount, 1);
  assert.equal(igPublishCount, 1);
  assert.equal(retryReport.status, 'completed');

  const mergedTargets = initialReport.results.map((orig) => {
    const retried = retryReport.results.find((r) => r.socialAccountId === orig.socialAccountId);
    return retried ?? orig;
  });
  assert.equal(aggregatePostStatusFromTargets('now', mergedTargets), 'completed');
});

test('3. Inngest error propagation, secret redaction, and admin post_jobs + audit log persistence', async () => {
  const rawLeakyError =
    'Meta Graph API rejected token EAABsbCS1iHgBO998877665544332211 and Authorization: Bearer secret_jwt_token_123';
  const sanitized = sanitizeWorkflowErrorMessage(rawLeakyError);

  assert.ok(!sanitized.includes('EAABsbCS1iHgBO998877665544332211'));
  assert.ok(!sanitized.includes('secret_jwt_token_123'));
  assert.ok(sanitized.includes('EAA***REDACTED***'));
  assert.ok(sanitized.includes('Bearer ***REDACTED***'));

  const jobRecord = recordPublishedPostToAdminQueue({
    userEmail: 'owner@matchacraft.th',
    userName: 'ร้าน Matcha Craft BKK',
    contentText: '测试โพสต์ล้มเหลวจาก Token หมดอายุ',
    mediaUrls: [],
    platforms: ['facebook'],
    status: 'failed',
    errorMessage: sanitized,
    inngestRunId: 'inngest_run_err_audit_99',
    retryCount: 2,
  });

  assert.equal(jobRecord.inngest_run_id, 'inngest_run_err_audit_99');
  assert.equal(jobRecord.retry_count, 2);
  assert.equal(jobRecord.status, 'failed');
  assert.equal(jobRecord.error_message, sanitized);

  const jobs = listAdminPostJobs();
  assert.ok(jobs.some((j) => j.id === jobRecord.id && j.inngest_run_id === 'inngest_run_err_audit_99'));

  const auditLogs = listAdminAuditLogs(20);
  const matchingAudit = auditLogs.find(
    (log) => log.action === 'INNGEST_POST_JOB_FAILED' && log.target_id === jobRecord.id
  );
  assert.ok(matchingAudit, 'Expected INNGEST_POST_JOB_FAILED in admin_audit_logs');
});

test('4. idempotency_key prevents duplicate ad launches on sequential & concurrent retries, while allowing retry after transient failure', async () => {
  const registry = new AdLaunchIdempotencyRegistry();

  const key = resolveAdLaunchIdempotencyKey({
    idempotency_key: 'autoboost_rule_viral_tgt_fb_101',
    workspaceId: 'ws_demo',
    platformAdAccountId: 'act_291827162',
    pageId: '10492819201',
    platformPostId: '10492819201_998811',
    presetKey: 'engagement',
    dailyBudget: 250,
    durationDays: 5,
  });
  assert.equal(key, 'autoboost_rule_viral_tgt_fb_101');

  let metaApiLaunchCalls = 0;

  const launchFn = async () => {
    metaApiLaunchCalls += 1;
    await new Promise((r) => setTimeout(r, 15));
    return {
      platformCampaignId: `23850000000${metaApiLaunchCalls}`,
      platformAdSetId: `23860000000${metaApiLaunchCalls}`,
      platformCreativeId: `23870000000${metaApiLaunchCalls}`,
      platformAdId: `23880000000${metaApiLaunchCalls}`,
      objective: 'OUTCOME_ENGAGEMENT',
      startTime: '2026-11-28T00:00:00.000Z',
      endTime: '2026-12-03T00:00:00.000Z',
      dailyBudgetMinor: 25000,
      objectStoryId: '10492819201_998811',
      mode: 'live' as const,
    };
  };

  // 4A. Concurrent duplicate requests with the same idempotency_key coalesce into 1 launch
  const [firstResult, concurrentRetryResult] = await Promise.all([
    registry.executeIdempotentLaunch({
      idempotencyKey: key,
      inngestRunId: 'inngest_ad_run_1',
      launcher: launchFn,
    }),
    registry.executeIdempotentLaunch({
      idempotencyKey: key,
      inngestRunId: 'inngest_ad_run_1',
      launcher: launchFn,
    }),
  ]);

  assert.equal(metaApiLaunchCalls, 1, 'Meta Marketing API must only be called once');
  assert.equal(firstResult.platformCampaignId, '238500000001');
  assert.equal(firstResult.deduplicated, false);
  assert.equal(concurrentRetryResult.platformCampaignId, '238500000001');
  assert.equal(concurrentRetryResult.deduplicated, true);

  // 4B. Subsequent sequential retry with the same idempotency_key returns cached result without calling Meta API
  const sequentialRetryResult = await registry.executeIdempotentLaunch({
    idempotencyKey: key,
    inngestRunId: 'inngest_ad_run_1_retry',
    launcher: launchFn,
  });

  assert.equal(metaApiLaunchCalls, 1, 'Retry must not create a second campaign');
  assert.equal(sequentialRetryResult.platformCampaignId, '238500000001');
  assert.equal(sequentialRetryResult.deduplicated, true);
  assert.equal(sequentialRetryResult.idempotency_key, key);
  assert.equal(sequentialRetryResult.idempotencyKey, key);

  // 4C. Transient failure on first attempt allows retry with same idempotency_key to succeed on attempt 2
  const retryableKey = 'quickboost_transient_failure_key_01';
  let transientAttempts = 0;

  await assert.rejects(
    async () => {
      await registry.executeIdempotentLaunch({
        idempotencyKey: retryableKey,
        inngestRunId: 'inngest_ad_transient_1',
        launcher: async () => {
          transientAttempts += 1;
          throw new Error('Meta API HTTP 503 Service Temporarily Unavailable');
        },
      });
    },
    /503 Service Temporarily Unavailable/
  );

  assert.equal(transientAttempts, 1);
  assert.equal(registry.hasSucceeded(retryableKey), false);
  assert.equal(registry.getEntryMetadata(retryableKey)?.status, 'failed');
  assert.equal(registry.getEntryMetadata(retryableKey)?.attemptCount, 1);

  // Retry with the same idempotency_key now succeeds
  const recoveredLaunch = await registry.executeIdempotentLaunch({
    idempotencyKey: retryableKey,
    inngestRunId: 'inngest_ad_transient_2',
    launcher: async () => {
      transientAttempts += 1;
      return {
        platformCampaignId: '238599999992',
        platformAdSetId: '238699999992',
        platformCreativeId: '238799999992',
        platformAdId: '238899999992',
        objective: 'OUTCOME_ENGAGEMENT',
        startTime: '2026-11-28T00:00:00.000Z',
        endTime: '2026-12-01T00:00:00.000Z',
        dailyBudgetMinor: 15000,
        objectStoryId: '10492819201_777',
        mode: 'live',
      };
    },
  });

  assert.equal(transientAttempts, 2);
  assert.equal(recoveredLaunch.deduplicated, false);
  assert.equal(recoveredLaunch.attemptCount, 2);
  assert.equal(recoveredLaunch.platformCampaignId, '238599999992');

  // Third retry after recovery is deduplicated
  const postRecoveryRetry = await registry.executeIdempotentLaunch({
    idempotencyKey: retryableKey,
    launcher: async () => {
      transientAttempts += 1;
      throw new Error('Should not be called');
    },
  });

  assert.equal(transientAttempts, 2);
  assert.equal(postRecoveryRetry.deduplicated, true);
  assert.equal(postRecoveryRetry.platformCampaignId, '238599999992');
});
