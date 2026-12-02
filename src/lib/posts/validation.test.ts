import test from 'node:test';
import assert from 'node:assert/strict';
import { createPostRequestSchema } from './validation';

const instagramTarget = {
  socialAccountId: 'demo_instagram',
  platform: 'instagram' as const,
  accountName: '@sample',
  platformAccountId: 'sample-account',
  customCaption: 'Draft caption',
};

test('drafts may be saved before Instagram media is attached', () => {
  const result = createPostRequestSchema.safeParse({
    baseCaption: 'Draft caption',
    media: [],
    mode: 'draft',
    targets: [instagramTarget],
  });
  assert.equal(result.success, true);
});

test('live publishing still requires Instagram media', () => {
  const result = createPostRequestSchema.safeParse({
    baseCaption: 'Caption for publishing',
    media: [],
    mode: 'now',
    targets: [instagramTarget],
  });
  assert.equal(result.success, false);
});
