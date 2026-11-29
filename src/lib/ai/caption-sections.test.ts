import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendHashtagsToCaption,
  extractExistingHashtags,
  getAiCaptionSections,
  mergeGeneratedPlatformResult,
} from './caption-sections';
import type { GeneratedCaptionsResult } from '../types';

const SAMPLE_RESULT: GeneratedCaptionsResult = {
  facebook: {
    caption: 'เซรั่มบำรุงผิว 30ml ซึมไว ไม่เหนอะหนะ',
    hashtags: ['#เซรั่มบำรุงผิว', '#พร้อมส่ง', '#สกินแคร์'],
  },
  instagram: {
    caption: 'ผิวใสฉ่ำวาวใน 14 วัน ✨',
    hashtags: ['#SkincareTH', '#GlowSkin', '#Serum', '#ของดีบอกต่อ'],
  },
  line_oa: {
    message: 'เซรั่ม 30ml ราคา 690 บาท ส่งฟรีวันนี้ ทักแชทรับสิทธิ์ได้เลยค่ะ',
    button_label: 'สั่งซื้อเลย',
  },
};

test('getAiCaptionSections extracts distinct copyable sections per platform', () => {
  const fb = getAiCaptionSections(SAMPLE_RESULT, 'facebook');
  assert.equal(fb.sections.length, 2);
  assert.equal(fb.sections[0].key, 'caption');
  assert.equal(fb.sections[0].text, 'เซรั่มบำรุงผิว 30ml ซึมไว ไม่เหนอะหนะ');
  assert.equal(fb.sections[1].key, 'hashtags');
  assert.equal(fb.sections[1].text, '#เซรั่มบำรุงผิว #พร้อมส่ง #สกินแคร์');
  assert.deepEqual(fb.sections[1].items, ['#เซรั่มบำรุงผิว', '#พร้อมส่ง', '#สกินแคร์']);
  assert.equal(
    fb.fullText,
    'เซรั่มบำรุงผิว 30ml ซึมไว ไม่เหนอะหนะ\n\n#เซรั่มบำรุงผิว #พร้อมส่ง #สกินแคร์'
  );

  const ig = getAiCaptionSections(SAMPLE_RESULT, 'instagram');
  assert.equal(ig.sections.length, 2);
  assert.equal(ig.sections[1].items?.length, 4);

  const line = getAiCaptionSections(SAMPLE_RESULT, 'line');
  assert.equal(line.sections.length, 2);
  assert.equal(line.sections[0].key, 'message');
  assert.equal(line.sections[0].copyButtonLabel, 'คัดลอกข้อความ');
  assert.equal(line.sections[1].key, 'button_label');
  assert.equal(line.sections[1].text, 'สั่งซื้อเลย');
  assert.equal(line.sections[1].copyButtonLabel, 'คัดลอกชื่อปุ่ม');
});

test('mergeGeneratedPlatformResult preserves untouched platforms when regenerating a single platform', () => {
  const updatedIncoming: GeneratedCaptionsResult = {
    facebook: { caption: 'FB ใหม่', hashtags: ['#ใหม่'] },
    instagram: { caption: 'IG ใหม่ที่ยังไม่ใช้', hashtags: ['#IG'] },
    line_oa: { message: 'LINE ใหม่', button_label: 'ทักเลย' },
  };

  const mergedIgOnly = mergeGeneratedPlatformResult(SAMPLE_RESULT, updatedIncoming, 'instagram');
  assert.deepEqual(mergedIgOnly.facebook, SAMPLE_RESULT.facebook);
  assert.deepEqual(mergedIgOnly.line_oa, SAMPLE_RESULT.line_oa);
  assert.deepEqual(mergedIgOnly.instagram, updatedIncoming.instagram);

  const replacedAll = mergeGeneratedPlatformResult(SAMPLE_RESULT, updatedIncoming, 'all');
  assert.deepEqual(replacedAll, updatedIncoming);
});

test('appendHashtagsToCaption appends cleanly, skips case-insensitive duplicates, and respects maxChars', () => {
  const emptyRes = appendHashtagsToCaption('', ['#SkincareTH', 'ของดีบอกต่อ']);
  assert.equal(emptyRes.nextCaption, '#SkincareTH #ของดีบอกต่อ');
  assert.deepEqual(emptyRes.addedTags, ['#SkincareTH', '#ของดีบอกต่อ']);
  assert.equal(emptyRes.skippedDuplicates, 0);

  const bodyRes = appendHashtagsToCaption('เซรั่มผิวใส 30ml', ['#SkincareTH', '#Serum']);
  assert.equal(bodyRes.nextCaption, 'เซรั่มผิวใส 30ml\n\n#SkincareTH #Serum');
  assert.equal(bodyRes.addedTags.length, 2);

  const dedupeRes = appendHashtagsToCaption(
    'เซรั่มผิวใส 30ml\n\n#skincareth #ของดีบอกต่อ',
    ['#SkincareTH', '#ของดีบอกต่อ', '#GlowSkin', '#glowskin']
  );
  assert.equal(dedupeRes.nextCaption, 'เซรั่มผิวใส 30ml\n\n#skincareth #ของดีบอกต่อ #GlowSkin');
  assert.deepEqual(dedupeRes.addedTags, ['#GlowSkin']);
  assert.equal(dedupeRes.skippedDuplicates, 3);

  const limitedRes = appendHashtagsToCaption('ข้อความ', ['#One', '#VeryLongHashtagHere'], 15);
  assert.equal(limitedRes.nextCaption, 'ข้อความ\n\n#One');
  assert.deepEqual(limitedRes.addedTags, ['#One']);
  assert.equal(extractExistingHashtags(limitedRes.nextCaption).has('#one'), true);
  assert.equal(extractExistingHashtags('รีวิว #กาแฟดริป #ของดีเชียงใหม่').has('#ของดีเชียงใหม่'), true);
});
