import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EMOJI_CATEGORIES,
  insertEmojiAtCursor,
  PLATFORM_EMOJI_SETS,
} from './platform-emojis';

test('PLATFORM_EMOJI_SETS provides distinct platform-appropriate emojis across all 3 channels and categories', () => {
  for (const platform of ['facebook', 'instagram', 'line'] as const) {
    for (const category of EMOJI_CATEGORIES) {
      const items = PLATFORM_EMOJI_SETS[platform][category.id];
      assert.ok(items.length >= 12, `${platform}.${category.id} should have at least 12 emojis`);
    }
  }

  assert.notDeepEqual(
    PLATFORM_EMOJI_SETS.facebook.recommended,
    PLATFORM_EMOJI_SETS.instagram.recommended
  );
  assert.notDeepEqual(
    PLATFORM_EMOJI_SETS.instagram.recommended,
    PLATFORM_EMOJI_SETS.line.recommended
  );
  assert.ok(PLATFORM_EMOJI_SETS.line.recommended.includes('💚'));
  assert.ok(PLATFORM_EMOJI_SETS.instagram.recommended.includes('🌿'));
  assert.ok(PLATFORM_EMOJI_SETS.facebook.recommended.includes('📣'));
});

test('insertEmojiAtCursor inserts at caret position, replaces selection, and enforces maxChars', () => {
  const midInsert = insertEmojiAtCursor('สวัสดีครับ ลูกค้า', '✨ ', 11, 11);
  assert.equal(midInsert.inserted, true);
  assert.equal(midInsert.nextText, 'สวัสดีครับ ✨ ลูกค้า');
  assert.equal(midInsert.nextCaretPos, 11 + '✨ '.length);

  const endAppend = insertEmojiAtCursor('พร้อมส่งวันนี้', '🔥');
  assert.equal(endAppend.inserted, true);
  assert.equal(endAppend.nextText, 'พร้อมส่งวันนี้🔥');

  const blockedByLimit = insertEmojiAtCursor('12345', '🔥', 5, 5, 6);
  assert.equal(blockedByLimit.inserted, false);
  assert.equal(blockedByLimit.nextText, '12345');
});
