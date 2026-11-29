import type { SocialPlatform } from '../types';

export type EmojiCategoryId = 'recommended' | 'promo' | 'emotion' | 'lifestyle';

export interface EmojiCategoryMeta {
  id: EmojiCategoryId;
  label: string;
}

export const EMOJI_CATEGORIES: EmojiCategoryMeta[] = [
  { id: 'recommended', label: 'แนะนำ' },
  { id: 'promo', label: 'โปร & คลิก' },
  { id: 'emotion', label: 'อารมณ์' },
  { id: 'lifestyle', label: 'สินค้า' },
];

export const PLATFORM_EMOJI_SETS: Record<
  SocialPlatform,
  Record<EmojiCategoryId, string[]>
> = {
  facebook: {
    recommended: ['📣', '🔥', '✨', '👇', '💬', '🛒', '📦', '🎁', '✅', '❤️', '👍', '💡'],
    promo: ['💥', '⚡', '🏷️', '🛒', '📦', '🚚', '👇', '👉', '✅', '⏰', '🎉', '💯'],
    emotion: ['❤️', '😍', '🥰', '🤩', '😊', '🙌', '👏', '🙏', '🔥', '💖', '👍', '✨'],
    lifestyle: ['📌', '💡', '📣', '💬', '⭐', '🏆', '☕', '🌿', '🎁', '🛍️', '💎', '🚀'],
  },
  instagram: {
    recommended: ['✨', '🌿', '📸', '🤍', '🪄', '🌸', '☀️', '🫶', '💫', '🫧', '🛍️', '💖'],
    promo: ['⚡', '🛍️', '🎀', '✨', '🔥', '💫', '👇', '💌', '🎁', '🏷️', '💎', '🚀'],
    emotion: ['🤍', '🫶', '💖', '😍', '🥹', '✨', '🌸', '🌈', '🥂', '🥰', '💫', '🔥'],
    lifestyle: ['🌿', '📸', '☀️', '🫧', '☕', '🍓', '🎬', '🪞', '🪷', '🧸', '🌊', '🎧'],
  },
  line: {
    recommended: ['💬', '💚', '🎁', '🎟️', '⚡', '📲', '✅', '🔔', '🏷️', '🛒', '👇', '🙏'],
    promo: ['🎟️', '🎁', '🏷️', '⚡', '🚚', '⏰', '✅', '🛒', '👇', '👉', '💥', '💯'],
    emotion: ['💚', '🙏', '😊', '🥰', '🎉', '✨', '👍', '💖', '🤝', '🌟', '👏', '💬'],
    lifestyle: ['📲', '🔔', '📦', '💎', '⭐', '🌿', '☕', '🛍️', '📌', '💡', '🏆', '🚀'],
  },
};

export const PLATFORM_EMOJI_HINT: Record<SocialPlatform, string> = {
  facebook: 'เหมาะกับโพสต์ชวนคุย คอมเมนต์ และทักอินบ็อกซ์',
  instagram: 'โทนมินิมอล สวยสะดุดตา เหมาะกับ Feed & Reels',
  line: 'เด่นเรื่องบรอดแคสต์ แจ้งโปร และปุ่มกดทักแชทไว',
};

export function insertEmojiAtCursor(
  currentText: string,
  emoji: string,
  selectionStart?: number | null,
  selectionEnd?: number | null,
  maxChars?: number
): {
  nextText: string;
  nextCaretPos: number;
  inserted: boolean;
} {
  const len = currentText.length;
  const start =
    typeof selectionStart === 'number' && selectionStart >= 0 && selectionStart <= len
      ? selectionStart
      : len;
  const end =
    typeof selectionEnd === 'number' && selectionEnd >= start && selectionEnd <= len
      ? selectionEnd
      : start;

  const before = currentText.slice(0, start);
  const after = currentText.slice(end);
  const candidate = `${before}${emoji}${after}`;

  if (typeof maxChars === 'number' && maxChars > 0 && candidate.length > maxChars) {
    return {
      nextText: currentText,
      nextCaretPos: start,
      inserted: false,
    };
  }

  return {
    nextText: candidate,
    nextCaretPos: start + emoji.length,
    inserted: true,
  };
}
