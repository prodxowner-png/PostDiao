import type { GeneratedCaptionsResult, SocialPlatform } from '../types';

export interface AiCaptionSection {
  key: 'caption' | 'hashtags' | 'message' | 'button_label';
  label: string;
  copyButtonLabel: string;
  text: string;
  items?: string[];
}

export interface PlatformAiSectionsView {
  platform: SocialPlatform;
  platformLabel: string;
  sections: AiCaptionSection[];
  fullText: string;
}

const PLATFORM_NAMES: Record<SocialPlatform, string> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  line: 'LINE OA',
};

export function getAiCaptionSections(
  result: GeneratedCaptionsResult,
  platform: SocialPlatform
): PlatformAiSectionsView {
  if (platform === 'facebook') {
    const caption = result.facebook.caption.trim();
    const hashtags = result.facebook.hashtags.map((h) => h.trim()).filter(Boolean);
    const hashtagsText = hashtags.join(' ');
    const fullText = [caption, hashtagsText].filter(Boolean).join('\n\n');

    return {
      platform,
      platformLabel: PLATFORM_NAMES.facebook,
      sections: [
        {
          key: 'caption',
          label: 'เนื้อหาแคปชัน',
          copyButtonLabel: 'คัดลอกแคปชัน',
          text: caption,
        },
        {
          key: 'hashtags',
          label: `แฮชแท็ก (${hashtags.length})`,
          copyButtonLabel: 'คัดลอกแฮชแท็ก',
          text: hashtagsText,
          items: hashtags,
        },
      ],
      fullText,
    };
  }

  if (platform === 'instagram') {
    const caption = result.instagram.caption.trim();
    const hashtags = result.instagram.hashtags.map((h) => h.trim()).filter(Boolean);
    const hashtagsText = hashtags.join(' ');
    const fullText = [caption, hashtagsText].filter(Boolean).join('\n\n');

    return {
      platform,
      platformLabel: PLATFORM_NAMES.instagram,
      sections: [
        {
          key: 'caption',
          label: 'เนื้อหาแคปชัน',
          copyButtonLabel: 'คัดลอกแคปชัน',
          text: caption,
        },
        {
          key: 'hashtags',
          label: `แฮชแท็ก (${hashtags.length})`,
          copyButtonLabel: 'คัดลอกแฮชแท็ก',
          text: hashtagsText,
          items: hashtags,
        },
      ],
      fullText,
    };
  }

  const message = result.line_oa.message.trim();
  const buttonLabel = result.line_oa.button_label.trim();
  const fullText = [message, buttonLabel ? `ปุ่มแนะนำ: ${buttonLabel}` : '']
    .filter(Boolean)
    .join('\n\n');

  return {
    platform,
    platformLabel: PLATFORM_NAMES.line,
    sections: [
      {
        key: 'message',
        label: 'ข้อความบรอดแคสต์ LINE OA',
        copyButtonLabel: 'คัดลอกข้อความ',
        text: message,
      },
      {
        key: 'button_label',
        label: 'ข้อความบนปุ่ม CTA แนะนำ',
        copyButtonLabel: 'คัดลอกชื่อปุ่ม',
        text: buttonLabel,
      },
    ],
    fullText,
  };
}

export function mergeGeneratedPlatformResult(
  prev: GeneratedCaptionsResult | null,
  incoming: GeneratedCaptionsResult,
  targetPlatform: 'all' | SocialPlatform
): GeneratedCaptionsResult {
  if (!prev || targetPlatform === 'all') {
    return incoming;
  }
  if (targetPlatform === 'facebook') {
    return { ...prev, facebook: incoming.facebook };
  }
  if (targetPlatform === 'instagram') {
    return { ...prev, instagram: incoming.instagram };
  }
  return { ...prev, line_oa: incoming.line_oa };
}

export function extractExistingHashtags(caption: string): Set<string> {
  const matches = caption.match(/#[\p{L}\p{M}\p{N}_]+/gu) ?? [];
  return new Set(matches.map((tag) => tag.toLowerCase()));
}

export function appendHashtagsToCaption(
  currentCaption: string,
  hashtags: string[],
  maxChars?: number
): {
  nextCaption: string;
  addedTags: string[];
  skippedDuplicates: number;
} {
  const existing = extractExistingHashtags(currentCaption);
  const seenIncoming = new Set<string>();
  const uniqueToAdd: string[] = [];
  let skippedDuplicates = 0;

  for (const raw of hashtags) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const formatted = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
    const key = formatted.toLowerCase();
    if (existing.has(key) || seenIncoming.has(key)) {
      skippedDuplicates += 1;
      continue;
    }
    seenIncoming.add(key);
    uniqueToAdd.push(formatted);
  }

  if (uniqueToAdd.length === 0) {
    return {
      nextCaption: currentCaption,
      addedTags: [],
      skippedDuplicates,
    };
  }

  const trimmedBase = currentCaption.trimEnd();
  const lines = trimmedBase ? trimmedBase.split('\n') : [];
  const lastLine = lines[lines.length - 1]?.trim() ?? '';
  const separator = !trimmedBase ? '' : lastLine.startsWith('#') ? ' ' : '\n\n';

  let nextCaption = trimmedBase;
  const addedTags: string[] = [];

  for (const tag of uniqueToAdd) {
    const joiner = addedTags.length === 0 ? separator : ' ';
    const candidate = `${nextCaption}${joiner}${tag}`;
    if (typeof maxChars === 'number' && maxChars > 0 && candidate.length > maxChars) {
      break;
    }
    nextCaption = candidate;
    addedTags.push(tag);
  }

  return {
    nextCaption,
    addedTags,
    skippedDuplicates,
  };
}
