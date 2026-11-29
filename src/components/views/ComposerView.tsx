import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  CalendarClock,
  Camera,
  Check,
  ChevronDown,
  Copy,
  FileClock,
  Hash,
  ImagePlus,
  Link2,
  Loader2,
  MessageCircle,
  Plus,
  Save,
  Send,
  Share2,
  Smile,
  Sparkles,
  Store,
  X,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { apiFetch, parseApiJsonResponse } from '../../lib/http';
import { ApiHttpError, emitGeminiApiError } from '../../lib/ai/api-error';
import {
  appendHashtagsToCaption,
  extractExistingHashtags,
  getAiCaptionSections,
  mergeGeneratedPlatformResult,
} from '../../lib/ai/caption-sections';
import {
  EMOJI_CATEGORIES,
  insertEmojiAtCursor,
  PLATFORM_EMOJI_HINT,
  PLATFORM_EMOJI_SETS,
  type EmojiCategoryId,
} from '../../lib/posts/platform-emojis';
import { SAMPLE_MEDIA_GALLERY } from '../../lib/seed';
import { createPostRequestSchema, PLATFORM_CHAR_LIMITS } from '../../lib/posts/validation';
import type {
  AppView,
  GeneratedCaptionsResult,
  MediaItem,
  PostRecord,
  SocialPlatform,
} from '../../lib/types';

interface ComposerViewProps {
  onNavigate: (view: AppView) => void;
}

type MediaSourceTab = 'upload' | 'library' | 'url';
type PublishScheduleMode = 'immediate' | 'schedule';

const PLATFORM_LABEL: Record<SocialPlatform, string> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  line: 'LINE OA',
};

const PLATFORM_TIP: Record<SocialPlatform, string> = {
  facebook: 'เหมาะกับแคปชันเล่าจุดเด่นสินค้า พร้อมแฮชแท็กและลิงก์ทักแชท',
  instagram: 'เน้นแคปชันกระชับ ชวนดูภาพสินค้า พร้อมแฮชแท็ก 5–10 คำ',
  line: 'ข้อความบรอดแคสต์สั้น กระชับ ชวนกดปุ่มทักแชททันที',
};

const TONE_OPTIONS: Array<{
  value: 'friendly' | 'professional' | 'urgent_promo' | 'storytelling';
  label: string;
}> = [
  { value: 'friendly', label: 'เป็นกันเอง อบอุ่น' },
  { value: 'professional', label: 'มืออาชีพ น่าเชื่อถือ' },
  { value: 'urgent_promo', label: 'กระตุ้นปิดการขาย' },
  { value: 'storytelling', label: 'เล่าเรื่องชวนติดตาม' },
];

function toBangkokDatetimeLocalValue(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  const hour = get('hour') === '24' ? '00' : get('hour');
  return `${get('year')}-${get('month')}-${get('day')}T${hour}:${get('minute')}`;
}

function computePresetBangkokValue(preset: 'plus_1h' | 'tomorrow_09' | 'tomorrow_18'): string {
  const now = new Date();
  if (preset === 'plus_1h') {
    return toBangkokDatetimeLocalValue(new Date(now.getTime() + 60 * 60 * 1000));
  }
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const datePart = toBangkokDatetimeLocalValue(tomorrow).split('T')[0];
  return preset === 'tomorrow_09' ? `${datePart}T09:00` : `${datePart}T18:00`;
}

function formatScheduleDisplay(raw: string): string {
  if (!raw) return 'เลือกวันและเวลา (เวลาไทย UTC+7)';
  const d = new Date(`${raw}:00+07:00`);
  if (Number.isNaN(d.getTime())) return raw;
  return new Intl.DateTimeFormat('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

function PlatformBadgeIcon({
  platform,
  size = 'md',
}: {
  platform: SocialPlatform;
  size?: 'sm' | 'md';
}) {
  const boxClass = size === 'sm' ? 'h-4 w-4 rounded' : 'h-8 w-8 rounded-lg';
  const iconClass = size === 'sm' ? 'h-2.5 w-2.5' : 'h-4 w-4';

  if (platform === 'line') {
    return (
      <span
        className={`${boxClass} bg-[#06C755]/12 text-[#059640] flex items-center justify-center shrink-0`}
      >
        <MessageCircle strokeWidth={2} className={iconClass} />
      </span>
    );
  }
  if (platform === 'instagram') {
    return (
      <span
        className={`${boxClass} bg-gradient-to-tr from-amber-50 via-pink-50 to-purple-50 text-pink-600 flex items-center justify-center shrink-0`}
      >
        <Camera strokeWidth={2} className={iconClass} />
      </span>
    );
  }
  return (
    <span
      className={`${boxClass} bg-blue-50 text-blue-600 flex items-center justify-center shrink-0`}
    >
      <Share2 strokeWidth={2} className={iconClass} />
    </span>
  );
}

export function ComposerView({ onNavigate }: ComposerViewProps) {
  const {
    workspace,
    posts,
    socialAccounts,
    publishPost,
    showToast,
    checkAccess,
    recordAiQuotaUsage,
  } = useWorkspace();

  const activeAccounts = useMemo(
    () => socialAccounts.filter((a) => a.isActive),
    [socialAccounts]
  );

  const draftPosts = useMemo(
    () => posts.filter((p) => p.status === 'draft'),
    [posts]
  );

  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>(() =>
    activeAccounts.map((a) => a.id)
  );
  const selectionInitializedRef = useRef(activeAccounts.length > 0);
  useEffect(() => {
    if (!selectionInitializedRef.current && activeAccounts.length > 0) {
      selectionInitializedRef.current = true;
      setSelectedAccountIds(activeAccounts.map((a) => a.id));
    }
  }, [activeAccounts]);

  const [activeTab, setActiveTab] = useState<SocialPlatform>('facebook');
  const [mediaSourceTab, setMediaSourceTab] = useState<MediaSourceTab>('upload');
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [step4AiOpen, setStep4AiOpen] = useState(false);
  const [draftDrawerOpen, setDraftDrawerOpen] = useState(false);
  const [publishMode, setPublishMode] = useState<PublishScheduleMode>('immediate');

  // AI Caption Adapter state
  const [productInfo, setProductInfo] = useState('');
  const [tone, setTone] = useState<'friendly' | 'professional' | 'urgent_promo' | 'storytelling'>(
    'friendly'
  );
  const [targetAudience, setTargetAudience] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiLoadingTarget, setAiLoadingTarget] = useState<'all' | SocialPlatform | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiConfigWarning, setAiConfigWarning] = useState<string | null>(null);
  const [lineButtonLabel, setLineButtonLabel] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<GeneratedCaptionsResult | null>(null);
  const [aiResultTab, setAiResultTab] = useState<SocialPlatform>('facebook');
  const [copiedSectionKey, setCopiedSectionKey] = useState<string | null>(null);
  const copyResetTimerRef = useRef<number | null>(null);
  const step4CardRef = useRef<HTMLElement | null>(null);
  const [trendingHashtags, setTrendingHashtags] = useState<
    Array<{ tag: string; category: 'trending' | 'niche' | 'branded' }>
  >([]);
  const [hashtagsLoading, setHashtagsLoading] = useState(false);
  const [hashtagsError, setHashtagsError] = useState<string | null>(null);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [emojiCategory, setEmojiCategory] = useState<EmojiCategoryId>('recommended');
  const captionTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const emojiPickerRef = useRef<HTMLDivElement | null>(null);
  const emojiToggleBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    return () => {
      if (copyResetTimerRef.current) {
        window.clearTimeout(copyResetTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setEmojiCategory('recommended');
  }, [activeTab]);

  useEffect(() => {
    if (!emojiPickerOpen) return;
    function handleOutsideOrEscape(e: MouseEvent | KeyboardEvent) {
      if (e instanceof KeyboardEvent) {
        if (e.key === 'Escape') {
          setEmojiPickerOpen(false);
          emojiToggleBtnRef.current?.focus();
        }
        return;
      }
      const target = e.target as Node | null;
      if (
        target &&
        !emojiPickerRef.current?.contains(target) &&
        !emojiToggleBtnRef.current?.contains(target)
      ) {
        setEmojiPickerOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideOrEscape);
    document.addEventListener('keydown', handleOutsideOrEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideOrEscape);
      document.removeEventListener('keydown', handleOutsideOrEscape);
    };
  }, [emojiPickerOpen]);

  useEffect(() => {
    const controller = new AbortController();
    apiFetch('/api/ai/status', {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { configured?: boolean; message?: string | null } | null) => {
        if (data && data.configured === false) {
          setAiConfigWarning(
            data.message ||
              'ยังไม่ได้ตั้งค่า GEMINI_API_KEY ในสภาพแวดล้อมปัจจุบัน กรุณาตรวจสอบใน Settings > Secrets'
          );
        } else {
          setAiConfigWarning(null);
        }
      })
      .catch(() => {
        // Silent on abort or transient network error
      });
    return () => controller.abort();
  }, []);

  // Per-platform captions
  const [captions, setCaptions] = useState<Record<SocialPlatform, string>>({
    facebook: '',
    instagram: '',
    line: '',
  });

  // Media items
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [mediaUrlInput, setMediaUrlInput] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Schedule & submission
  const [scheduleDateTime, setScheduleDateTime] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pendingLineConfirmMode, setPendingLineConfirmMode] = useState<'now' | 'schedule' | null>(
    null
  );

  const selectedAccounts = useMemo(
    () => activeAccounts.filter((a) => selectedAccountIds.includes(a.id)),
    [activeAccounts, selectedAccountIds]
  );

  const includesLine = selectedAccounts.some((a) => a.platform === 'line');
  const includesInstagram = selectedAccounts.some((a) => a.platform === 'instagram');
  const lineAccount = selectedAccounts.find((a) => a.platform === 'line');
  const allAccountsSelected =
    activeAccounts.length > 0 && selectedAccounts.length === activeAccounts.length;

  function toggleAccount(id: string) {
    setSelectedAccountIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function handleToggleSelectAllAccounts() {
    if (allAccountsSelected) {
      setSelectedAccountIds([]);
    } else {
      setSelectedAccountIds(activeAccounts.map((a) => a.id));
    }
  }

  function handleLoadDraft(draft: PostRecord) {
    const nextCaptions: Record<SocialPlatform, string> = {
      facebook: draft.baseCaption || '',
      instagram: draft.baseCaption || '',
      line: draft.baseCaption || '',
    };
    for (const target of draft.targets) {
      if (target.customCaption) {
        nextCaptions[target.platform] = target.customCaption;
      }
    }
    setCaptions(nextCaptions);
    if (draft.mediaUrls?.length) {
      setMedia(draft.mediaUrls);
    }
    if (draft.targets?.length) {
      setSelectedAccountIds(draft.targets.map((t) => t.socialAccountId));
    }
    setDraftDrawerOpen(false);
    showToast('info', 'โหลดข้อมูลจากฉบับร่างเข้าสู่หน้าสร้างโพสต์แล้ว');
  }

  function handleCopyCaptionToAllPlatforms() {
    const sourceText = captions[activeTab].trim();
    if (!sourceText) {
      showToast('info', `กรุณาพิมพ์แคปชันในแท็บ ${PLATFORM_LABEL[activeTab]} ก่อนคัดลอก`);
      return;
    }
    setCaptions({
      facebook: sourceText,
      instagram: sourceText,
      line: sourceText,
    });
    showToast('success', `คัดลอกแคปชันไปยังครบทั้ง 3 แพลตฟอร์มแล้ว`);
  }

  async function handleCopyAiSection(copyKey: string, text: string, label: string) {
    if (!text) return;
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        copied = document.execCommand('copy');
      } catch {
        copied = false;
      } finally {
        document.body.removeChild(textarea);
      }
    }
    if (copied) {
      setCopiedSectionKey(copyKey);
      if (copyResetTimerRef.current) {
        window.clearTimeout(copyResetTimerRef.current);
      }
      copyResetTimerRef.current = window.setTimeout(() => {
        setCopiedSectionKey(null);
      }, 1800);
      showToast('success', `คัดลอก${label}แล้ว`);
    } else {
      showToast('error', 'ไม่สามารถคัดลอกข้อความได้ กรุณาเลือกข้อความเพื่อคัดลอก');
    }
  }

  function handleApplyAiPlatformToEditor(platform: SocialPlatform) {
    if (!aiResult) return;
    const view = getAiCaptionSections(aiResult, platform);
    const nextCaption = platform === 'line' ? aiResult.line_oa.message.trim() : view.fullText;
    setCaptions((prev) => ({
      ...prev,
      [platform]: nextCaption,
    }));
    if (platform === 'line') {
      setLineButtonLabel(aiResult.line_oa.button_label);
    }
    setActiveTab(platform);
    showToast('success', `นำแคปชัน ${PLATFORM_LABEL[platform]} ลงในช่องแก้ไขแล้ว`);
  }

  async function handleGenerateAiCaptions(targetPlatform: 'all' | SocialPlatform = 'all') {
    setAiError(null);
    const access = checkAccess('ai_generation');
    if (!access.allowed) {
      const msg =
        access.message ??
        'โควตาสร้างแคปชัน Gemini AI เต็มแล้วหรือแพ็กเกจหมดอายุ กรุณาตรวจสอบแพ็กเกจ';
      setAiError(msg);
      showToast('error', msg);
      return;
    }

    if (aiConfigWarning) {
      setAiError(aiConfigWarning);
      return;
    }

    if (productInfo.trim().length < 2) {
      setAiError('กรุณากรอกรายละเอียดสินค้าอย่างน้อย 2 ตัวอักษรเพื่อให้ Gemini AI ปรับแคปชัน');
      return;
    }

    setAiLoading(true);
    setAiLoadingTarget(targetPlatform);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 30_000);
    try {
      const res = await apiFetch('/api/ai/generate-captions', {
        method: 'POST',
        credentials: 'same-origin',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          workspaceId: workspace?.id,
          productInfo: productInfo.trim(),
          tone,
          targetAudience: targetAudience.trim() || undefined,
          targetPlatform,
        }),
      });
      const data = await parseApiJsonResponse<GeneratedCaptionsResult & { error?: string }>(
        res,
        'ไม่สามารถสร้างแคปชันด้วย Gemini AI ได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง'
      );

      const fbFull = [data.facebook.caption, data.facebook.hashtags.join(' ')]
        .filter(Boolean)
        .join('\n\n');
      const igFull = [data.instagram.caption, data.instagram.hashtags.join(' ')]
        .filter(Boolean)
        .join('\n\n');

      setAiResult((prev) => mergeGeneratedPlatformResult(prev, data, targetPlatform));
      if (targetPlatform === 'all') {
        const shouldScrollToTabs = aiPanelOpen;
        setAiResultTab(activeTab);
        setCaptions({
          facebook: fbFull,
          instagram: igFull,
          line: data.line_oa.message,
        });
        setLineButtonLabel(data.line_oa.button_label);
        showToast('success', 'Gemini AI สร้างแคปชันแยกสไตล์ครบทั้ง 3 แพลตฟอร์มแล้ว');
        setAiPanelOpen(false);
        setStep4AiOpen(false);
        if (shouldScrollToTabs) {
          window.setTimeout(() => {
            step4CardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }, 120);
        }
      } else {
        setAiResultTab(targetPlatform);
        const nextText =
          targetPlatform === 'facebook'
            ? fbFull
            : targetPlatform === 'instagram'
              ? igFull
              : data.line_oa.message;
        setCaptions((prev) => ({
          ...prev,
          [targetPlatform]: nextText,
        }));
        if (targetPlatform === 'line') {
          setLineButtonLabel(data.line_oa.button_label);
        }
        showToast(
          'success',
          `Gemini AI สร้างแคปชันเฉพาะ ${PLATFORM_LABEL[targetPlatform]} แล้ว`
        );
      }

      await recordAiQuotaUsage();
    } catch (err) {
      const retryAction = () => {
        void handleGenerateAiCaptions(targetPlatform);
      };
      if (err instanceof DOMException && err.name === 'AbortError') {
        const timeoutMsg = 'การเชื่อมต่อ Gemini AI ใช้เวลานานเกินกำหนด กรุณากดลองใหม่อีกครั้ง';
        setAiError(timeoutMsg);
        emitGeminiApiError({
          status: 504,
          code: 'gemini_timeout',
          serverMessage: timeoutMsg,
          endpoint: '/api/ai/generate-captions',
          onRetry: retryAction,
        });
      } else if (err instanceof ApiHttpError) {
        setAiError(err.message);
        emitGeminiApiError({
          status: err.status,
          code: err.code,
          serverMessage: err.message,
          endpoint: err.endpoint ?? '/api/ai/generate-captions',
          onRetry: retryAction,
        });
      } else {
        const fallbackMsg =
          err instanceof Error ? err.message : 'เกิดข้อผิดพลาดระหว่างเรียก Gemini AI';
        setAiError(fallbackMsg);
        emitGeminiApiError({
          status: 503,
          code: 'gemini_error',
          serverMessage: fallbackMsg,
          endpoint: '/api/ai/generate-captions',
          onRetry: retryAction,
        });
      }
    } finally {
      window.clearTimeout(timeoutId);
      setAiLoading(false);
      setAiLoadingTarget(null);
    }
  }

  async function handleGenerateTrendingHashtags() {
    setHashtagsError(null);
    const access = checkAccess('ai_generation');
    if (!access.allowed) {
      const msg =
        access.message ??
        'โควตาใช้งาน Gemini AI เต็มแล้วหรือแพ็กเกจหมดอายุ กรุณาตรวจสอบแพ็กเกจ';
      setHashtagsError(msg);
      showToast('error', msg);
      return;
    }

    if (aiConfigWarning) {
      setHashtagsError(aiConfigWarning);
      return;
    }

    const sourceTopic = productInfo.trim() || captions[activeTab].trim();
    if (sourceTopic.length < 2) {
      setHashtagsError('กรุณากรอกรายละเอียดสินค้าอย่างน้อย 2 ตัวอักษรเพื่อสร้างแฮชแท็กกำลังมาแรง');
      return;
    }

    setHashtagsLoading(true);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 30_000);
    try {
      const res = await apiFetch('/api/ai/generate-hashtags', {
        method: 'POST',
        credentials: 'same-origin',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          workspaceId: workspace?.id,
          productInfo: sourceTopic,
          platform: activeTab,
        }),
      });
      const data = await parseApiJsonResponse<{
        hashtags: Array<{ tag: string; category: 'trending' | 'niche' | 'branded' }>;
        error?: string;
      }>(res, 'ไม่สามารถสร้างแฮชแท็กกำลังมาแรงได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง');

      const list = Array.isArray(data.hashtags) ? data.hashtags : [];
      setTrendingHashtags(list);
      showToast('success', `สร้างแฮชแท็กกำลังมาแรง ${list.length} คำแล้ว`);
      await recordAiQuotaUsage();
    } catch (err) {
      const retryAction = () => {
        void handleGenerateTrendingHashtags();
      };
      if (err instanceof DOMException && err.name === 'AbortError') {
        const timeoutMsg = 'การเชื่อมต่อ Gemini AI ใช้เวลานานเกินกำหนด กรุณากดลองใหม่อีกครั้ง';
        setHashtagsError(timeoutMsg);
        emitGeminiApiError({
          status: 504,
          code: 'gemini_timeout',
          serverMessage: timeoutMsg,
          endpoint: '/api/ai/generate-hashtags',
          onRetry: retryAction,
        });
      } else if (err instanceof ApiHttpError) {
        setHashtagsError(err.message);
        emitGeminiApiError({
          status: err.status,
          code: err.code,
          serverMessage: err.message,
          endpoint: err.endpoint ?? '/api/ai/generate-hashtags',
          onRetry: retryAction,
        });
      } else {
        const fallbackMsg =
          err instanceof Error ? err.message : 'ไม่สามารถสร้างแฮชแท็กด้วย Gemini AI ได้ในขณะนี้';
        setHashtagsError(fallbackMsg);
        emitGeminiApiError({
          status: 503,
          code: 'gemini_error',
          serverMessage: fallbackMsg,
          endpoint: '/api/ai/generate-hashtags',
          onRetry: retryAction,
        });
      }
    } finally {
      window.clearTimeout(timeoutId);
      setHashtagsLoading(false);
    }
  }

  function handleAppendTrendingHashtags(tagsToAppend: string[]) {
    const platformLimit = PLATFORM_CHAR_LIMITS[activeTab];
    const currentText = captions[activeTab];
    const { nextCaption, addedTags } = appendHashtagsToCaption(
      currentText,
      tagsToAppend,
      platformLimit
    );

    if (addedTags.length === 0) {
      showToast('info', `แฮชแท็กที่เลือกอยู่ในแท็บ ${PLATFORM_LABEL[activeTab]} ครบแล้ว`);
      return;
    }

    setCaptions((prev) => ({
      ...prev,
      [activeTab]: nextCaption,
    }));
    showToast(
      'success',
      `เพิ่ม ${addedTags.length} แฮชแท็กลงแท็บ ${PLATFORM_LABEL[activeTab]} แล้ว`
    );
  }

  function handleInsertEmoji(emoji: string) {
    const textarea = captionTextareaRef.current;
    const currentText = captions[activeTab];
    const maxLimit = PLATFORM_CHAR_LIMITS[activeTab];
    const { nextText, nextCaretPos, inserted } = insertEmojiAtCursor(
      currentText,
      emoji,
      textarea?.selectionStart,
      textarea?.selectionEnd,
      maxLimit
    );

    if (!inserted) {
      showToast('error', `ข้อความในแท็บ ${PLATFORM_LABEL[activeTab]} เต็มความยาวสูงสุดแล้ว`);
      return;
    }

    setCaptions((prev) => ({
      ...prev,
      [activeTab]: nextText,
    }));

    window.requestAnimationFrame(() => {
      const el = captionTextareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextCaretPos, nextCaretPos);
      }
    });
  }

  function handleAddMediaUrl() {
    const trimmed = mediaUrlInput.trim();
    if (!trimmed) return;
    if (!trimmed.startsWith('https://') && !trimmed.startsWith('http://')) {
      setFormError('กรุณากรอกลิงก์รูปภาพหรือวิดีโอที่ขึ้นต้นด้วย https://');
      return;
    }
    const isVideo = /\.(mp4|mov|webm)(\?|$)/i.test(trimmed);
    setMedia((prev) => [...prev.slice(0, 9), { url: trimmed, type: isVideo ? 'video' : 'image' }]);
    setMediaUrlInput('');
    setFormError(null);
  }

  function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    for (const file of files.slice(0, 10 - media.length)) {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setMedia((prev) => [
            ...prev.slice(0, 9),
            {
              url: reader.result as string,
              type: file.type.startsWith('video/') ? 'video' : 'image',
              mimeType: file.type,
            },
          ]);
        }
      };
      reader.readAsDataURL(file);
    }
    e.target.value = '';
    setFormError(null);
  }

  function buildPayload(mode: 'now' | 'schedule' | 'draft') {
    const baseCaption =
      captions.facebook.trim() ||
      captions.instagram.trim() ||
      captions.line.trim() ||
      productInfo.trim();

    let scheduledIso: string | null = null;
    if (mode === 'schedule' && scheduleDateTime) {
      scheduledIso = new Date(`${scheduleDateTime}:00+07:00`).toISOString();
    }

    return {
      baseCaption,
      media,
      mode,
      scheduledAt: scheduledIso,
      targets: selectedAccounts.map((acc) => ({
        socialAccountId: acc.id,
        platform: acc.platform,
        accountName: acc.accountName,
        platformAccountId: acc.platformAccountId,
        customCaption: captions[acc.platform].trim() || baseCaption,
      })),
    };
  }

  async function executeSubmit(mode: 'now' | 'schedule' | 'draft') {
    setFormError(null);
    const payload = buildPayload(mode);
    const validated = createPostRequestSchema.safeParse(payload);
    if (!validated.success) {
      setFormError(validated.error.issues[0]?.message ?? 'ข้อมูลโพสต์ยังไม่ครบถ้วน');
      return;
    }

    setSubmitting(true);
    try {
      await publishPost(payload);
      setPendingLineConfirmMode(null);
      onNavigate('calendar');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'ไม่สามารถส่งโพสต์ได้');
    } finally {
      setSubmitting(false);
    }
  }

  function handleRequestSubmit(mode: 'now' | 'schedule' | 'draft') {
    setFormError(null);
    const payload = buildPayload(mode);
    const validated = createPostRequestSchema.safeParse(payload);
    if (!validated.success) {
      setFormError(validated.error.issues[0]?.message ?? 'ข้อมูลโพสต์ยังไม่ครบถ้วน');
      return;
    }

    if (mode !== 'draft' && includesLine) {
      setPendingLineConfirmMode(mode);
      return;
    }

    void executeSubmit(mode);
  }

  const activeCaption = captions[activeTab];
  const maxChars = PLATFORM_CHAR_LIMITS[activeTab];
  const isOverLimit = activeCaption.length > maxChars;

  return (
    <div className="w-full max-w-full min-w-0 overflow-x-hidden space-y-3.5 pb-40 lg:pb-10">
      {/* =====================================================================
          1. COMPACT SINGLE-ROW PAGE HEADER (NO PROMO CLUTTER)
      ===================================================================== */}
      <div className="flex items-center justify-between pt-1 pb-1">
        <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
          สร้างโพสต์ใหม่
        </h1>

        <button
          type="button"
          onClick={() => {
            if (draftPosts.length > 0) {
              setDraftDrawerOpen((prev) => !prev);
            } else {
              handleRequestSubmit('draft');
            }
          }}
          className="h-8 px-3 rounded-full bg-white border border-slate-200/80 hover:border-violet-300 text-slate-700 hover:text-violet-700 text-xs font-medium inline-flex items-center gap-1.5 shadow-2xs active:scale-95 transition-all cursor-pointer"
        >
          <FileClock strokeWidth={1.8} className="h-3.5 w-3.5 text-violet-600" />
          <span>ฉบับร่าง</span>
          {draftPosts.length > 0 && (
            <span className="px-1.5 py-0.2 rounded-full bg-violet-100 text-violet-700 text-[10px] font-bold tabular-nums">
              {draftPosts.length}
            </span>
          )}
        </button>
      </div>

      {/* Optional Quick Drafts Tray (When user taps ฉบับร่าง and drafts exist) */}
      <AnimatePresence>
        {draftDrawerOpen && draftPosts.length > 0 && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="rounded-2xl bg-white border border-violet-200/80 p-3.5 shadow-sm space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-900">
                  เลือกฉบับร่างที่บันทึกไว้ ({draftPosts.length} รายการ)
                </p>
                <button
                  type="button"
                  onClick={() => setDraftDrawerOpen(false)}
                  className="text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="divide-y divide-slate-100 max-h-44 overflow-y-auto">
                {draftPosts.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => handleLoadDraft(d)}
                    className="w-full py-2 text-left flex items-center justify-between gap-2 hover:bg-violet-50/50 px-2 rounded-lg transition-colors cursor-pointer"
                  >
                    <span className="text-xs text-slate-700 truncate">
                      {d.baseCaption || '(ฉบับร่างไม่มีข้อความ)'}
                    </span>
                    <span className="text-[11px] font-semibold text-violet-600 shrink-0">
                      โหลด →
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* =====================================================================
          STEP 1: ช่องทางเผยแพร่ (Compact 2-Column Account Grid)
      ===================================================================== */}
      <section
        aria-label="ขั้นตอนที่ 1 ช่องทางเผยแพร่"
        data-testid="step1-channels-card"
        className="rounded-2xl bg-white border border-slate-200/75 p-3.5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="h-5 w-5 rounded-full bg-violet-100 text-violet-700 text-[11px] font-bold inline-flex items-center justify-center shrink-0">
              1
            </span>
            <h2 className="text-sm font-semibold text-slate-900 truncate">ช่องทางเผยแพร่</h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="px-2 py-0.5 rounded-full bg-violet-50 text-violet-700 border border-violet-200/60 text-[11px] font-semibold tabular-nums">
              {selectedAccounts.length}/{activeAccounts.length} ช่องทาง
            </span>
            <button
              type="button"
              onClick={handleToggleSelectAllAccounts}
              className="text-xs font-medium text-violet-600 hover:text-violet-700 cursor-pointer"
            >
              {allAccountsSelected ? 'ล้าง' : 'เลือกทั้งหมด'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
          {activeAccounts.map((acc) => {
            const selected = selectedAccountIds.includes(acc.id);
            return (
              <button
                key={acc.id}
                type="button"
                aria-pressed={selected}
                onClick={() => toggleAccount(acc.id)}
                className={`min-h-[54px] rounded-xl p-2.5 border transition-all flex items-center gap-2.5 text-left active:scale-[0.98] cursor-pointer ${
                  selected
                    ? 'bg-violet-50/70 border-violet-400/80 ring-1 ring-violet-400/30'
                    : 'bg-white border-slate-200/80 opacity-75 hover:opacity-100'
                }`}
              >
                <PlatformBadgeIcon platform={acc.platform} size="md" />

                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-slate-900 truncate">
                    {acc.accountName}
                  </p>
                  <p className="text-[10px] text-slate-500 truncate mt-0.5">
                    {PLATFORM_LABEL[acc.platform]}
                  </p>
                </div>

                <span
                  className={`h-[18px] w-[18px] rounded-full flex items-center justify-center shrink-0 transition-colors ${
                    selected
                      ? 'bg-violet-600 text-white'
                      : 'border border-slate-300 bg-white'
                  }`}
                >
                  {selected && <Check strokeWidth={2.5} className="h-3 w-3" />}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 sm:gap-5 items-start min-w-0">
        {/* Left Column: STEP 2 (Media) + STEP 3 (Collapsible Gemini AI) */}
        <div className="lg:col-span-5 min-w-0 space-y-3.5">
          {/* =================================================================
              STEP 2: สื่อและรูปภาพ (Unified 3-Mode Media Picker)
          ================================================================= */}
          <section
            aria-label="ขั้นตอนที่ 2 สื่อและรูปภาพ"
            data-testid="step2-media-card"
            className="rounded-2xl bg-white border border-slate-200/75 p-3.5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] space-y-3"
          >
            {/* Header Row */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="h-5 w-5 rounded-full bg-violet-100 text-violet-700 text-[11px] font-bold inline-flex items-center justify-center shrink-0">
                  2
                </span>
                <h2 className="text-sm font-semibold text-slate-900">สื่อและรูปภาพ</h2>
                <span className="text-xs text-slate-400 font-medium tabular-nums">
                  ({media.length}/10)
                </span>
              </div>

              {includesInstagram && (
                <span
                  className={`text-[11px] px-2 py-0.5 rounded-full font-medium shrink-0 ${
                    media.length === 0
                      ? 'bg-amber-50 text-amber-700 border border-amber-200/70'
                      : 'bg-emerald-50 text-emerald-700 border border-emerald-200/70'
                  }`}
                >
                  {media.length === 0 ? 'IG ต้องแนบสื่อ 1 ไฟล์' : '✓ พร้อมสำหรับ IG'}
                </span>
              )}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,video/mp4"
              multiple
              onChange={handleFileUpload}
              className="hidden"
            />

            {/* 3-Way Compact Source Switcher */}
            <div
              role="tablist"
              aria-label="เลือกแหล่งที่มาของสื่อ"
              className="bg-slate-100/90 p-1 rounded-xl grid grid-cols-3 gap-1"
            >
              {(
                [
                  { id: 'upload' as const, label: 'อัปโหลด', icon: ImagePlus },
                  { id: 'library' as const, label: 'คลังร้าน', icon: Store },
                  { id: 'url' as const, label: 'ลิงก์รูป', icon: Link2 },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const isSelected = mediaSourceTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setMediaSourceTab(tab.id)}
                    className={`h-8 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-white text-violet-700 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="whitespace-nowrap">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Mode 1: อัปโหลด (Default) */}
            {mediaSourceTab === 'upload' && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full h-14 rounded-xl border border-dashed border-violet-300/80 bg-violet-50/40 text-violet-700 text-xs font-medium flex items-center justify-center gap-2 hover:bg-violet-50 active:scale-[0.99] transition-all cursor-pointer"
              >
                <ImagePlus strokeWidth={1.8} className="h-4 w-4 text-violet-600 shrink-0" />
                <span>แตะเพื่อเลือกรูปภาพหรือวิดีโอ (สูงสุด 10 ไฟล์)</span>
              </button>
            )}

            {/* Mode 2: คลังร้าน (Horizontal Scrollable Rail) */}
            {mediaSourceTab === 'library' && (
              <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1">
                {SAMPLE_MEDIA_GALLERY.map((sample) => {
                  const alreadyAdded = media.some((m) => m.url === sample.url);
                  return (
                    <button
                      key={sample.url}
                      type="button"
                      onClick={() => {
                        setMedia((prev) =>
                          prev.some((m) => m.url === sample.url)
                            ? prev.filter((m) => m.url !== sample.url)
                            : [...prev.slice(0, 9), { url: sample.url, type: sample.type }]
                        );
                        setFormError(null);
                      }}
                      className={`group relative w-24 shrink-0 rounded-xl overflow-hidden border text-left transition-all cursor-pointer ${
                        alreadyAdded
                          ? 'border-violet-500 ring-2 ring-violet-500/25'
                          : 'border-slate-200/80 hover:border-violet-300'
                      }`}
                    >
                      <div className="relative h-16 w-24">
                        <img
                          src={sample.url}
                          alt={sample.label}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                        {alreadyAdded && (
                          <span className="absolute inset-0 bg-violet-900/35 flex items-center justify-center">
                            <span className="h-6 w-6 rounded-full bg-violet-600 text-white flex items-center justify-center shadow-xs">
                              <Check strokeWidth={2.5} className="h-3.5 w-3.5" />
                            </span>
                          </span>
                        )}
                      </div>
                      <span className="block px-1.5 py-1 text-[10px] font-medium text-slate-700 truncate bg-white">
                        {sample.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Mode 3: ลิงก์รูป (Hidden unless user taps ลิงก์รูป tab) */}
            {mediaSourceTab === 'url' && (
              <div className="flex items-center gap-2">
                <input
                  type="url"
                  aria-label="เพิ่มลิงก์รูปภาพหรือวิดีโอ"
                  value={mediaUrlInput}
                  onChange={(e) => setMediaUrlInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddMediaUrl();
                    }
                  }}
                  placeholder="วางลิงก์รูปภาพ https://..."
                  className="flex-1 min-w-0 h-10 px-3 rounded-xl border border-slate-200/90 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-500/15"
                />
                <button
                  type="button"
                  onClick={handleAddMediaUrl}
                  className="h-10 px-3.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-semibold shrink-0 active:scale-95 transition-all cursor-pointer"
                >
                  เพิ่ม
                </button>
              </div>
            )}

            {/* Attached Media Strip (Visible when media.length > 0) */}
            {media.length > 0 && (
              <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar pt-2.5 border-t border-slate-100">
                {media.map((item, index) => (
                  <div
                    key={`${item.url}-${index}`}
                    className="relative h-16 w-16 rounded-xl overflow-hidden border border-slate-200/80 bg-slate-100 shrink-0"
                  >
                    <img
                      src={item.url}
                      alt={`สื่อที่แนบ ${index + 1}`}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                    <span className="absolute bottom-1 left-1 h-4 min-w-[16px] px-1 rounded-md bg-slate-900/75 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {index + 1}
                    </span>
                    <button
                      type="button"
                      aria-label={`ลบสื่อที่ ${index + 1}`}
                      onClick={() => setMedia((prev) => prev.filter((_, i) => i !== index))}
                      className="absolute top-1 right-1 h-5 w-5 rounded-full bg-slate-900/80 text-white flex items-center justify-center hover:bg-rose-600 cursor-pointer"
                    >
                      <X strokeWidth={2.2} className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* =================================================================
              STEP 3: ผู้ช่วย Gemini AI (Collapsible Luxury Card)
          ================================================================= */}
          <section
            aria-label="ขั้นตอนที่ 3 ให้ Gemini AI ช่วยเขียนแคปชัน"
            data-testid="step3-ai-card"
            className="rounded-2xl bg-gradient-to-br from-violet-50/90 via-indigo-50/50 to-white border border-violet-200/70 overflow-hidden shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]"
          >
            {/* Collapsed / Toggle Header */}
            <button
              type="button"
              onClick={() => setAiPanelOpen((prev) => !prev)}
              aria-expanded={aiPanelOpen}
              className="w-full p-3.5 flex items-center justify-between gap-2 text-left cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="h-8 w-8 sm:h-9 sm:w-9 rounded-xl bg-gradient-to-br from-violet-600 to-indigo-600 text-white shadow-sm flex items-center justify-center shrink-0">
                  <Sparkles strokeWidth={1.85} className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="h-5 w-5 rounded-full bg-violet-100 text-violet-700 text-[11px] font-bold inline-flex items-center justify-center shrink-0">
                      3
                    </span>
                    <h2 className="text-[13px] sm:text-sm font-semibold text-slate-900 whitespace-nowrap">
                      ให้ Gemini AI ช่วยเขียนแคปชัน
                    </h2>
                  </div>
                  <p className="text-[11px] text-slate-500 truncate mt-0.5">
                    ปรับสไตล์แยกให้ทุกแพลตฟอร์มอัตโนมัติ ไม่แต่งราคาเพิ่ม
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {aiResult && (
                  <span
                    data-testid="step3-ai-ready-badge"
                    className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80 text-[10.5px] font-semibold"
                  >
                    <Check className="h-3 w-3 shrink-0" />
                    <span>ครบ 3 ช่องทาง</span>
                  </span>
                )}
                <span className="px-2 py-0.5 rounded-full bg-white/90 border border-violet-200/70 text-violet-700 text-[10.5px] font-semibold inline-flex items-center gap-0.5 shrink-0">
                  <span>{aiPanelOpen ? 'พับเก็บ' : 'เปิดใช้'}</span>
                  <ChevronDown
                    className={`h-3 w-3 transition-transform duration-200 ${
                      aiPanelOpen ? 'rotate-180' : ''
                    }`}
                  />
                </span>
              </div>
            </button>

            {/* Expandable Body */}
            <AnimatePresence initial={false}>
              {aiPanelOpen && (
                <motion.div
                  key="gemini-ai-panel-body"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.22 }}
                  className="overflow-hidden"
                >
                  <div className="px-3.5 pb-3.5 pt-1 border-t border-violet-100/80 space-y-3">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="ai-product-info"
                        className="block text-xs font-medium text-slate-700"
                      >
                        รายละเอียดสินค้า / จุดเด่น / ราคาจริง
                      </label>
                      <textarea
                        id="ai-product-info"
                        rows={3}
                        value={productInfo}
                        onChange={(e) => {
                          setProductInfo(e.target.value);
                          if (aiError) setAiError(null);
                        }}
                        placeholder="เช่น เซรั่มยูคาลิปตัสและโสม 30ml ราคา 690 บาท ซึมไว เหมาะกับผิวแพ้ง่าย ส่งฟรีทั่วไทย..."
                        className="w-full text-sm leading-relaxed text-slate-800 placeholder:text-slate-400 min-h-[84px] rounded-xl bg-white border border-slate-200 px-3 py-2 focus:outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-500/15"
                      />
                    </div>

                    {/* Tone Chips (wrap cleanly on mobile) */}
                    <div className="space-y-1.5">
                      <span className="block text-xs font-medium text-slate-700">โทนภาษา</span>
                      <div className="flex flex-wrap items-center gap-1.5 pb-0.5">
                        {TONE_OPTIONS.map((opt) => {
                          const isSelected = tone === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              aria-pressed={isSelected}
                              onClick={() => setTone(opt.value)}
                              className={`h-8 px-3 rounded-full text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
                                isSelected
                                  ? 'bg-violet-600 text-white shadow-2xs'
                                  : 'bg-white border border-slate-200/80 text-slate-600 hover:border-violet-300'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor="ai-audience"
                        className="block text-xs font-medium text-slate-700"
                      >
                        กลุ่มเป้าหมาย (ไม่บังคับ)
                      </label>
                      <input
                        id="ai-audience"
                        type="text"
                        value={targetAudience}
                        onChange={(e) => setTargetAudience(e.target.value)}
                        placeholder="เช่น วัยทำงาน 25-38 ปี"
                        className="w-full h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-violet-400"
                      />
                    </div>

                    {aiConfigWarning && (
                      <div
                        role="alert"
                        className="flex items-start gap-2 rounded-xl border border-amber-200/90 bg-amber-50/80 px-3 py-2 text-xs text-amber-800 break-words"
                      >
                        <AlertTriangle
                          strokeWidth={1.75}
                          className="h-4 w-4 text-amber-600 shrink-0 mt-0.5"
                        />
                        <span className="min-w-0 flex-1">{aiConfigWarning}</span>
                      </div>
                    )}

                    {aiError && aiError !== aiConfigWarning && (
                      <p role="alert" className="text-xs text-rose-600 break-words">
                        {aiError}
                      </p>
                    )}

                    <button
                      type="button"
                      data-testid="step3-ai-generate-all"
                      onClick={() => void handleGenerateAiCaptions('all')}
                      disabled={aiLoading || Boolean(aiConfigWarning)}
                      className="w-full h-10 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white text-xs sm:text-sm font-semibold shadow-sm shadow-indigo-500/20 inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {aiLoading ? (
                        <>
                          <Loader2 strokeWidth={1.8} className="h-4 w-4 animate-spin shrink-0" />
                          <span>กำลังสร้างแคปชันให้ทุกแพลตฟอร์ม...</span>
                        </>
                      ) : (
                        <>
                          <Sparkles strokeWidth={1.8} className="h-4 w-4 shrink-0" />
                          <span>สร้างแคปชันทั้ง 3 แพลตฟอร์มพร้อมกัน</span>
                        </>
                      )}
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </section>
        </div>

        {/* Right Column: STEP 4 (Platform Caption Editor) + STEP 5 (Schedule & Sticky Action Bar) */}
        <div className="lg:col-span-7 min-w-0 space-y-3.5">
          {/* =================================================================
              STEP 4: แคปชันและเนื้อหา (Structured Editor with Status Dots)
          ================================================================= */}
          <section
            ref={step4CardRef}
            aria-label="ขั้นตอนที่ 4 แคปชันและเนื้อหา"
            data-testid="step4-captions-card"
            className="rounded-2xl bg-white border border-slate-200/75 p-3.5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] space-y-3"
          >
            {/* Header Row */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="h-5 w-5 rounded-full bg-violet-100 text-violet-700 text-[11px] font-bold inline-flex items-center justify-center shrink-0">
                  4
                </span>
                <h2 className="text-sm font-semibold text-slate-900 truncate">
                  แคปชันและเนื้อหา
                </h2>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="step4-ai-toggle"
                  aria-expanded={step4AiOpen}
                  onClick={() => setStep4AiOpen((prev) => !prev)}
                  className={`h-7 px-2.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 border transition-all active:scale-95 cursor-pointer ${
                    step4AiOpen
                      ? 'bg-violet-600 text-white border-violet-600 shadow-xs'
                      : 'bg-violet-50 text-violet-700 border-violet-200/80 hover:bg-violet-100/80'
                  }`}
                >
                  <Sparkles className="h-3 w-3 shrink-0" />
                  <span>AI สร้างแคปชัน</span>
                </button>

                <button
                  type="button"
                  onClick={handleCopyCaptionToAllPlatforms}
                  className="text-xs text-violet-600 hover:text-violet-700 font-medium inline-flex items-center gap-1 shrink-0 active:scale-95 transition-transform cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">คัดลอกไปทุกแพลตฟอร์ม</span>
                  <span className="sm:hidden">คัดลอกทั้งหมด</span>
                </button>
              </div>
            </div>

            {/* Inline Step 4 Gemini AI Platform-Specific Caption Generator */}
            <AnimatePresence initial={false}>
              {step4AiOpen && (
                <motion.div
                  key="step4-ai-generator-bar"
                  data-testid="step4-ai-panel"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="overflow-hidden"
                >
                  <div className="rounded-xl bg-gradient-to-br from-violet-50/90 via-indigo-50/50 to-white border border-violet-200/80 p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-violet-950 flex items-center gap-1.5">
                        <Sparkles className="h-3.5 w-3.5 text-violet-600 shrink-0" />
                        <span>ให้ Gemini AI ร่างแคปชันตามสไตล์แพลตฟอร์ม</span>
                      </p>
                      <button
                        type="button"
                        aria-label="ปิดแถบ AI สร้างแคปชัน"
                        onClick={() => setStep4AiOpen(false)}
                        className="text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor="step4-ai-topic"
                        className="block text-[11px] font-medium text-slate-700"
                      >
                        หัวข้อสินค้า / จุดเด่นที่ต้องการสื่อสาร
                      </label>
                      <input
                        id="step4-ai-topic"
                        type="text"
                        value={productInfo}
                        onChange={(e) => {
                          setProductInfo(e.target.value);
                          if (aiError) setAiError(null);
                        }}
                        placeholder="เช่น เซรั่มบำรุงผิว 30ml ซึมไว ราคา 690 บาท ส่งฟรี..."
                        className="w-full h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-500/15"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <span className="block text-[11px] font-medium text-slate-700">
                        โทนภาษา
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {TONE_OPTIONS.map((opt) => {
                          const isSelected = tone === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              aria-pressed={isSelected}
                              onClick={() => setTone(opt.value)}
                              className={`h-7 px-2.5 rounded-full text-[11px] font-medium whitespace-nowrap transition-all cursor-pointer shrink-0 ${
                                isSelected
                                  ? 'bg-violet-600 text-white shadow-2xs'
                                  : 'bg-white border border-slate-200/80 text-slate-600 hover:border-violet-300'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {aiConfigWarning && (
                      <div
                        role="alert"
                        className="flex items-start gap-2 rounded-lg border border-amber-200/90 bg-amber-50/90 px-2.5 py-1.5 text-[11px] text-amber-800 break-words"
                      >
                        <AlertTriangle
                          strokeWidth={1.75}
                          className="h-3.5 w-3.5 text-amber-600 shrink-0 mt-0.5"
                        />
                        <span className="min-w-0 flex-1">{aiConfigWarning}</span>
                      </div>
                    )}

                    {aiError && aiError !== aiConfigWarning && (
                      <p role="alert" className="text-[11px] text-rose-600 break-words">
                        {aiError}
                      </p>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5">
                      <button
                        type="button"
                        data-testid="step4-ai-generate-active"
                        disabled={aiLoading || Boolean(aiConfigWarning)}
                        onClick={() => void handleGenerateAiCaptions(activeTab)}
                        className="h-9 px-3 rounded-xl bg-white border border-violet-300 text-violet-700 hover:bg-violet-50 text-xs font-semibold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        {aiLoading && aiLoadingTarget === activeTab ? (
                          <Loader2 strokeWidth={1.8} className="h-3.5 w-3.5 animate-spin shrink-0" />
                        ) : (
                          <Sparkles strokeWidth={1.8} className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span className="truncate">
                          สร้างเฉพาะ {PLATFORM_LABEL[activeTab]}
                        </span>
                      </button>

                      <button
                        type="button"
                        data-testid="step4-ai-generate-all"
                        disabled={aiLoading || Boolean(aiConfigWarning)}
                        onClick={() => void handleGenerateAiCaptions('all')}
                        className="h-9 px-3 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white text-xs font-semibold shadow-sm shadow-indigo-500/20 inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        {aiLoading && aiLoadingTarget === 'all' ? (
                          <Loader2 strokeWidth={1.8} className="h-3.5 w-3.5 animate-spin shrink-0" />
                        ) : (
                          <Sparkles strokeWidth={1.8} className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span className="truncate">สร้างแยกทั้ง 3 แพลตฟอร์ม</span>
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Structured AI Caption Results in Platform-Separated Tabs with Per-Section Copy */}
            <AnimatePresence initial={false}>
              {aiResult && (() => {
                const activeAiView = getAiCaptionSections(aiResult, aiResultTab);
                const fullCopyKey = `${aiResultTab}-all`;
                const isFullCopied = copiedSectionKey === fullCopyKey;

                return (
                  <motion.div
                    key="ai-result-showcase"
                    data-testid="ai-result-showcase"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.2 }}
                    className="overflow-hidden"
                  >
                    <div className="rounded-xl bg-gradient-to-br from-indigo-50/75 via-violet-50/55 to-white border border-indigo-200/80 p-3 space-y-2.5">
                      {/* Showcase Header */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Sparkles className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                          <p className="text-xs font-semibold text-slate-900 truncate">
                            ผลลัพธ์แคปชันจาก Gemini AI
                          </p>
                          <span className="hidden sm:inline-flex px-2 py-0.5 rounded-full bg-white text-indigo-700 border border-indigo-200/70 text-[10px] font-semibold shrink-0">
                            แยกตามแพลตฟอร์ม
                          </span>
                        </div>

                        <button
                          type="button"
                          aria-label="ซ่อนผลลัพธ์แคปชันจาก AI"
                          onClick={() => setAiResult(null)}
                          className="h-6 w-6 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-white/80 cursor-pointer shrink-0"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {/* Platform Tabs for AI Generated Captions */}
                      <div
                        role="tablist"
                        aria-label="แท็บผลลัพธ์แคปชัน AI ตามแพลตฟอร์ม"
                        className="bg-slate-200/70 p-1 rounded-lg grid grid-cols-3 gap-1"
                      >
                        {(['facebook', 'instagram', 'line'] as const).map((plat) => {
                          const selected = aiResultTab === plat;
                          return (
                            <button
                              key={plat}
                              type="button"
                              role="tab"
                              data-testid={`ai-result-tab-${plat}`}
                              aria-selected={selected}
                              onClick={() => setAiResultTab(plat)}
                              className={`h-8 px-1.5 sm:px-2 rounded-md text-[11px] sm:text-xs font-medium flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                                selected
                                  ? 'bg-white text-indigo-700 font-semibold shadow-2xs ring-1 ring-indigo-200/60'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              <PlatformBadgeIcon platform={plat} size="sm" />
                              <span className="whitespace-nowrap">{PLATFORM_LABEL[plat]}</span>
                            </button>
                          );
                        })}
                      </div>

                      {/* Per-Section Content + Individual Copy Buttons */}
                      <div
                        role="tabpanel"
                        aria-label={`ผลลัพธ์ AI สำหรับ ${activeAiView.platformLabel}`}
                        className="space-y-2"
                      >
                        {activeAiView.sections.map((section) => {
                          const copyKey = `${aiResultTab}-${section.key}`;
                          const isCopied = copiedSectionKey === copyKey;
                          return (
                            <div
                              key={copyKey}
                              data-testid={`ai-section-${aiResultTab}-${section.key}`}
                              className="rounded-lg bg-white border border-slate-200/80 p-2.5 space-y-2"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-semibold text-slate-600 truncate">
                                  {section.label}
                                </span>
                                <button
                                  type="button"
                                  data-testid={`copy-ai-section-${aiResultTab}-${section.key}`}
                                  onClick={() =>
                                    void handleCopyAiSection(
                                      copyKey,
                                      section.text,
                                      section.label
                                    )
                                  }
                                  className={`h-7 px-2.5 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 border transition-all active:scale-95 shrink-0 cursor-pointer ${
                                    isCopied
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                      : 'bg-slate-50 text-slate-700 border-slate-200/80 hover:bg-violet-50 hover:text-violet-700 hover:border-violet-200'
                                  }`}
                                >
                                  {isCopied ? (
                                    <>
                                      <Check className="h-3 w-3 shrink-0" />
                                      <span>คัดลอกแล้ว</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="h-3 w-3 shrink-0" />
                                      <span>{section.copyButtonLabel}</span>
                                    </>
                                  )}
                                </button>
                              </div>

                              {section.items ? (
                                <div className="flex flex-wrap gap-1.5">
                                  {section.items.map((tag, idx) => (
                                    <span
                                      key={`${tag}-${idx}`}
                                      className="px-2 py-0.5 rounded-md bg-violet-50 text-violet-700 border border-violet-200/60 text-xs font-medium"
                                    >
                                      {tag}
                                    </span>
                                  ))}
                                </div>
                              ) : section.key === 'button_label' ? (
                                <span className="inline-flex items-center px-3 py-1 rounded-lg bg-[#06C755]/10 text-[#059640] border border-[#06C755]/25 text-xs font-semibold">
                                  {section.text}
                                </span>
                              ) : (
                                <p className="text-xs sm:text-[13px] leading-relaxed text-slate-800 whitespace-pre-wrap break-words">
                                  {section.text}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {/* Footer Actions: Copy Full Platform Bundle or Apply to Editor */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <button
                          type="button"
                          data-testid={`copy-ai-full-${aiResultTab}`}
                          onClick={() =>
                            void handleCopyAiSection(
                              fullCopyKey,
                              activeAiView.fullText,
                              `ทั้งหมดของ ${activeAiView.platformLabel}`
                            )
                          }
                          className={`h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border transition-all active:scale-95 cursor-pointer ${
                            isFullCopied
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-white text-slate-700 border-slate-200/90 hover:border-violet-300 hover:text-violet-700'
                          }`}
                        >
                          {isFullCopied ? (
                            <>
                              <Check className="h-3.5 w-3.5 shrink-0" />
                              <span>คัดลอกทั้งชุดแล้ว</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5 shrink-0" />
                              <span>คัดลอกทั้งชุด ({activeAiView.platformLabel})</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          data-testid={`apply-ai-to-editor-${aiResultTab}`}
                          onClick={() => handleApplyAiPlatformToEditor(aiResultTab)}
                          className="h-8 px-3 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-2xs active:scale-95 transition-all cursor-pointer"
                        >
                          <Check className="h-3.5 w-3.5 shrink-0" />
                          <span>ใส่ลงช่องแก้ไข {activeAiView.platformLabel}</span>
                        </button>
                      </div>
                    </div>
                  </motion.div>
                );
              })()}
            </AnimatePresence>

            {/* Connected Tab Control (Facebook, Instagram, LINE OA) + Per-Platform Corner Copy Button */}
            <div className="rounded-xl border border-slate-200/85 bg-white overflow-hidden">
              <div
                role="tablist"
                aria-label="แท็บแคปชันแต่ละแพลตฟอร์ม"
                className="bg-slate-100/90 border-b border-slate-200/75 px-1.5 pt-1.5 grid grid-cols-3 gap-1"
              >
                {(['facebook', 'instagram', 'line'] as const).map((plat) => {
                  const active = activeTab === plat;
                  const hasContent = captions[plat].trim().length > 0;
                  return (
                    <button
                      key={plat}
                      id={`composer-caption-tab-${plat}`}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      aria-controls={`composer-caption-panel-${plat}`}
                      onClick={() => setActiveTab(plat)}
                      className={`relative h-9 px-1.5 sm:px-2 rounded-t-lg text-[11.5px] sm:text-xs flex items-center justify-center gap-1 sm:gap-1.5 transition-all cursor-pointer ${
                        active
                          ? 'bg-white text-slate-900 font-semibold border border-b-0 border-slate-200/80 shadow-[0_-1px_4px_rgba(15,23,42,0.03)]'
                          : 'text-slate-600 font-medium hover:text-slate-900 hover:bg-white/50'
                      }`}
                    >
                      <PlatformBadgeIcon platform={plat} size="sm" />
                      <span className="whitespace-nowrap">{PLATFORM_LABEL[plat]}</span>
                      {hasContent && (
                        <span
                          aria-label="มีข้อความแล้ว"
                          data-testid={`caption-tab-dot-${plat}`}
                          className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0"
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Active Platform Tab Panel with Corner Copy Button */}
              {(() => {
                const editorCopyKey = `editor-${activeTab}`;
                const isEditorCopied = copiedSectionKey === editorCopyKey;
                const hasActiveText = activeCaption.trim().length > 0;

                return (
                  <div
                    id={`composer-caption-panel-${activeTab}`}
                    role="tabpanel"
                    aria-labelledby={`composer-caption-tab-${activeTab}`}
                    className="relative p-3 space-y-2.5 bg-white"
                  >
                    {/* Top Corner Bar of the Active Tab Panel */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <PlatformBadgeIcon platform={activeTab} size="sm" />
                        <span className="text-xs font-semibold text-slate-700 truncate">
                          <span className="hidden sm:inline">แคปชัน </span>
                          {PLATFORM_LABEL[activeTab]}
                        </span>
                        <span
                          className={`px-1.5 py-0.2 rounded-full text-[10px] font-semibold shrink-0 ${
                            hasActiveText
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/70'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {hasActiveText ? 'พร้อมใช้' : 'ว่าง'}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          ref={emojiToggleBtnRef}
                          type="button"
                          data-testid={`emoji-picker-toggle-${activeTab}`}
                          aria-label={`เปิดหน้าต่างอีโมจิสำหรับ ${PLATFORM_LABEL[activeTab]}`}
                          aria-expanded={emojiPickerOpen}
                          aria-haspopup="dialog"
                          onClick={() => setEmojiPickerOpen((prev) => !prev)}
                          className={`h-7 px-2 sm:px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 border transition-all active:scale-95 shrink-0 cursor-pointer ${
                            emojiPickerOpen
                              ? 'bg-violet-600 text-white border-violet-600 shadow-2xs'
                              : 'bg-slate-50 text-slate-700 border-slate-200/90 hover:bg-violet-50 hover:text-violet-700 hover:border-violet-200'
                          }`}
                        >
                          <Smile className="h-3 w-3 shrink-0" />
                          <span>อีโมจิ</span>
                        </button>

                        <button
                          type="button"
                          data-testid={`copy-platform-caption-${activeTab}`}
                          aria-label={`คัดลอกข้อความ ${PLATFORM_LABEL[activeTab]}`}
                          disabled={!hasActiveText}
                          onClick={() =>
                            void handleCopyAiSection(
                              editorCopyKey,
                              activeCaption.trim(),
                              `ข้อความ ${PLATFORM_LABEL[activeTab]}`
                            )
                          }
                          className={`h-7 px-2 sm:px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 border transition-all active:scale-95 shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                            isEditorCopied
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-slate-50 text-slate-700 border-slate-200/90 hover:bg-violet-50 hover:text-violet-700 hover:border-violet-200'
                          }`}
                        >
                          {isEditorCopied ? (
                            <>
                              <Check className="h-3 w-3 shrink-0" />
                              <span>คัดลอกแล้ว</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3 shrink-0" />
                              <span>
                                คัดลอก<span className="hidden sm:inline">ข้อความ</span>
                              </span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Floating Emoji Picker Overlay */}
                    <AnimatePresence>
                      {emojiPickerOpen && (
                        <motion.div
                          ref={emojiPickerRef}
                          key="emoji-picker-overlay"
                          role="dialog"
                          aria-label={`เลือกอีโมจิสำหรับ ${PLATFORM_LABEL[activeTab]}`}
                          data-testid="emoji-picker-overlay"
                          initial={{ opacity: 0, y: -6, scale: 0.98 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: -6, scale: 0.98 }}
                          transition={{ duration: 0.16 }}
                          className="absolute right-3 top-11 z-30 w-[calc(100%-1.5rem)] sm:w-[328px] max-w-full rounded-2xl bg-white border border-slate-200/90 shadow-xl shadow-slate-900/12 p-3 space-y-2.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <PlatformBadgeIcon platform={activeTab} size="sm" />
                                <p className="text-xs font-semibold text-slate-900 truncate">
                                  อีโมจิสำหรับ {PLATFORM_LABEL[activeTab]}
                                </p>
                              </div>
                              <p className="text-[10.5px] text-slate-500 truncate mt-0.5">
                                {PLATFORM_EMOJI_HINT[activeTab]}
                              </p>
                            </div>
                            <button
                              type="button"
                              aria-label="ปิดหน้าต่างอีโมจิ"
                              data-testid="emoji-picker-close"
                              onClick={() => setEmojiPickerOpen(false)}
                              className="h-6 w-6 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 shrink-0 cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          {/* Category Pills */}
                          <div className="flex flex-wrap items-center gap-1">
                            {EMOJI_CATEGORIES.map((cat) => {
                              const selected = emojiCategory === cat.id;
                              return (
                                <button
                                  key={cat.id}
                                  type="button"
                                  data-testid={`emoji-category-${cat.id}`}
                                  aria-pressed={selected}
                                  onClick={() => setEmojiCategory(cat.id)}
                                  className={`h-6.5 px-2.5 rounded-full text-[11px] font-medium whitespace-nowrap transition-all cursor-pointer ${
                                    selected
                                      ? 'bg-violet-600 text-white shadow-2xs'
                                      : 'bg-slate-100 text-slate-600 hover:bg-violet-50 hover:text-violet-700'
                                  }`}
                                >
                                  {cat.label}
                                </button>
                              );
                            })}
                          </div>

                          {/* Emoji Grid */}
                          <div className="grid grid-cols-6 gap-1">
                            {PLATFORM_EMOJI_SETS[activeTab][emojiCategory].map((emoji, idx) => (
                              <button
                                key={`${emoji}-${idx}`}
                                type="button"
                                data-testid={`emoji-option-${idx}`}
                                aria-label={`แทรกอีโมจิ ${emoji}`}
                                onClick={() => handleInsertEmoji(emoji)}
                                className="h-9 rounded-lg text-lg flex items-center justify-center hover:bg-violet-50 active:scale-90 transition-all cursor-pointer"
                              >
                                {emoji}
                              </button>
                            ))}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    {/* Refined Caption Textarea */}
                    <textarea
                      ref={captionTextareaRef}
                      id="platform-caption-textarea"
                      aria-label={`ข้อความสำหรับ ${PLATFORM_LABEL[activeTab]}`}
                      rows={6}
                      value={activeCaption}
                      onChange={(e) =>
                        setCaptions((prev) => ({ ...prev, [activeTab]: e.target.value }))
                      }
                      placeholder={`เขียนแคปชันสำหรับ ${PLATFORM_LABEL[activeTab]} หรือกดปุ่ม "AI สร้างแคปชัน" ด้านบนเพื่อร่างแยกแพลตฟอร์มทันที...`}
                      className="w-full text-[14px] leading-relaxed text-slate-800 placeholder:text-[13.5px] placeholder:text-slate-400 min-h-[132px] rounded-xl border border-slate-200/90 p-3 focus:outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-500/15"
                    />

                    {activeTab === 'line' && lineButtonLabel && (
                      <p className="text-xs text-violet-700 bg-violet-50/70 px-2.5 py-1.5 rounded-lg">
                        ปุ่มแนะนำสำหรับ LINE OA:{' '}
                        <span className="font-semibold">{lineButtonLabel}</span>
                      </p>
                    )}

                    {/* Footer Row: Platform Tip on Left + Tabular Character Counter on Right */}
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-slate-500 truncate">{PLATFORM_TIP[activeTab]}</span>
                      <span
                        data-testid="caption-char-counter"
                        className={`font-sans tabular-nums shrink-0 ${
                          isOverLimit ? 'text-rose-600 font-semibold' : 'text-slate-500 font-medium'
                        }`}
                      >
                        {activeCaption.length.toLocaleString()} / {maxChars.toLocaleString()}
                      </span>
                    </div>

                    {/* Trending Hashtags Generator & One-Click Append Bar */}
                    {(() => {
                      const existingTagsInActive = extractExistingHashtags(activeCaption);
                      const remainingTags = trendingHashtags.filter(
                        (item) => !existingTagsInActive.has(item.tag.toLowerCase())
                      );
                      const allTrendingAdded =
                        trendingHashtags.length > 0 && remainingTags.length === 0;

                      return (
                        <div
                          data-testid="trending-hashtags-panel"
                          className="pt-2.5 mt-1 border-t border-slate-100 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="h-5 w-5 rounded-md bg-violet-50 text-violet-600 flex items-center justify-center shrink-0">
                                <Hash strokeWidth={2.1} className="h-3 w-3" />
                              </span>
                              <span className="text-xs font-semibold text-slate-800 truncate">
                                แฮชแท็กกำลังมาแรง
                              </span>
                              {trendingHashtags.length > 0 && (
                                <span className="px-1.5 py-0.5 rounded-full bg-violet-50 text-violet-700 border border-violet-200/70 text-[10px] font-semibold tabular-nums shrink-0">
                                  {trendingHashtags.length} คำ
                                </span>
                              )}
                            </div>

                            <button
                              type="button"
                              data-testid="generate-trending-hashtags-btn"
                              disabled={hashtagsLoading || Boolean(aiConfigWarning)}
                              onClick={() => void handleGenerateTrendingHashtags()}
                              className="h-7 px-2.5 rounded-lg bg-violet-50 hover:bg-violet-100/90 text-violet-700 border border-violet-200/80 text-[11px] font-semibold inline-flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed shrink-0"
                            >
                              {hashtagsLoading ? (
                                <Loader2 strokeWidth={2} className="h-3 w-3 animate-spin shrink-0" />
                              ) : (
                                <Sparkles strokeWidth={2} className="h-3 w-3 shrink-0" />
                              )}
                              <span>
                                {trendingHashtags.length > 0 ? 'สร้างชุดใหม่' : 'สร้างแฮชแท็กฮิต'}
                              </span>
                            </button>
                          </div>

                          {/* Quick inline product topic field when Step 3 productInfo is still empty */}
                          {productInfo.trim().length < 2 && trendingHashtags.length === 0 && (
                            <div className="flex items-center gap-1.5">
                              <input
                                id="trending-hashtag-topic"
                                type="text"
                                value={productInfo}
                                onChange={(e) => {
                                  setProductInfo(e.target.value);
                                  if (hashtagsError) setHashtagsError(null);
                                }}
                                placeholder="ระบุสินค้าสั้นๆ เช่น เซรั่มผิวใส 30ml หรือ กาแฟดริปคั่วกลาง..."
                                className="flex-1 min-w-0 h-8 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-violet-400 focus:ring-2 focus:ring-violet-500/15"
                              />
                            </div>
                          )}

                          {hashtagsError && (
                            <p role="alert" className="text-[11px] text-rose-600 break-words">
                              {hashtagsError}
                            </p>
                          )}

                          {trendingHashtags.length > 0 && (
                            <div className="space-y-2">
                              <div className="flex flex-wrap gap-1.5">
                                {trendingHashtags.map((item, idx) => {
                                  const alreadyAdded = existingTagsInActive.has(
                                    item.tag.toLowerCase()
                                  );
                                  return (
                                    <button
                                      key={`${item.tag}-${idx}`}
                                      type="button"
                                      data-testid={`trending-hashtag-chip-${idx}`}
                                      onClick={() => handleAppendTrendingHashtags([item.tag])}
                                      title={
                                        alreadyAdded
                                          ? `มี ${item.tag} ในแท็บ ${PLATFORM_LABEL[activeTab]} แล้ว`
                                          : `คลิกเพื่อเพิ่ม ${item.tag} ลงแท็บ ${PLATFORM_LABEL[activeTab]}`
                                      }
                                      className={`h-7 px-2 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 border transition-all active:scale-95 cursor-pointer ${
                                        alreadyAdded
                                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200/90'
                                          : 'bg-slate-50/80 text-slate-700 border-slate-200/80 hover:bg-violet-50 hover:text-violet-700 hover:border-violet-200'
                                      }`}
                                    >
                                      {alreadyAdded ? (
                                        <Check className="h-2.5 w-2.5 shrink-0" />
                                      ) : (
                                        <Plus className="h-2.5 w-2.5 shrink-0 text-violet-500" />
                                      )}
                                      <span>{item.tag}</span>
                                    </button>
                                  );
                                })}
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-[10.5px] text-slate-500">
                                  แตะแต่ละแท็กเพื่อเพิ่มทีละคำ หรือเพิ่มทั้งชุดลงแท็บที่เลือก
                                </span>
                                <button
                                  type="button"
                                  data-testid="append-all-trending-hashtags-btn"
                                  disabled={allTrendingAdded}
                                  onClick={() =>
                                    handleAppendTrendingHashtags(
                                      trendingHashtags.map((item) => item.tag)
                                    )
                                  }
                                  className={`h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-all active:scale-95 shrink-0 cursor-pointer disabled:cursor-not-allowed ${
                                    allTrendingAdded
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-2xs hover:opacity-95'
                                  }`}
                                >
                                  {allTrendingAdded ? (
                                    <>
                                      <Check className="h-3.5 w-3.5 shrink-0" />
                                      <span>เพิ่มครบลงแท็บ {PLATFORM_LABEL[activeTab]} แล้ว</span>
                                    </>
                                  ) : (
                                    <>
                                      <Plus className="h-3.5 w-3.5 shrink-0" />
                                      <span>
                                        เพิ่มทั้งหมดลงแท็บ {PLATFORM_LABEL[activeTab]} (
                                        {remainingTags.length})
                                      </span>
                                    </>
                                  )}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                );
              })()}
            </div>
          </section>

          {/* =================================================================
              STEP 5: การเผยแพร่ (Inline Schedule Mode Card)
          ================================================================= */}
          <section
            aria-label="โหมดการเผยแพร่โพสต์"
            data-testid="step5-schedule-card"
            className="rounded-2xl bg-white border border-slate-200/75 p-3.5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] space-y-3"
          >
            {/* 2-Way Segmented Switch: โพสต์ทันที vs ตั้งเวลาล่วงหน้า */}
            <div
              role="tablist"
              aria-label="เลือกโหมดเวลาเผยแพร่"
              className="bg-slate-100 p-1 rounded-xl grid grid-cols-2 gap-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={publishMode === 'immediate'}
                onClick={() => setPublishMode('immediate')}
                className={`h-9 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  publishMode === 'immediate'
                    ? 'bg-white text-violet-700 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Send className="h-3.5 w-3.5 shrink-0" />
                <span>โพสต์ทันที</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={publishMode === 'schedule'}
                onClick={() => {
                  setPublishMode('schedule');
                  if (!scheduleDateTime) {
                    setScheduleDateTime(computePresetBangkokValue('plus_1h'));
                  }
                }}
                className={`h-9 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  publishMode === 'schedule'
                    ? 'bg-white text-violet-700 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                <span>ตั้งเวลาล่วงหน้า</span>
              </button>
            </div>

            {/* Smoothly Reveal Date/Time Picker + Quick Presets Only When schedule mode is active */}
            <AnimatePresence initial={false}>
              {publishMode === 'schedule' && (
                <motion.div
                  key="schedule-datetime-drawer"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="overflow-hidden"
                >
                  <div className="pt-1 space-y-2.5">
                    <div className="relative flex items-center min-h-[42px] px-3 rounded-xl border border-violet-200/90 bg-violet-50/30 focus-within:ring-2 focus-within:ring-violet-500/20">
                      <CalendarClock
                        strokeWidth={1.8}
                        className="h-4 w-4 text-violet-600 shrink-0 mr-2 pointer-events-none"
                      />
                      <span
                        aria-hidden="true"
                        className={`text-xs sm:text-sm font-sans tabular-nums truncate flex-1 min-w-0 pointer-events-none ${
                          scheduleDateTime ? 'text-slate-900 font-semibold' : 'text-slate-400'
                        }`}
                      >
                        {formatScheduleDisplay(scheduleDateTime)}
                      </span>
                      <input
                        id="schedule-datetime"
                        aria-label="วันและเวลาที่ต้องการตั้งเวลาโพสต์"
                        type="datetime-local"
                        value={scheduleDateTime}
                        onChange={(e) => setScheduleDateTime(e.target.value)}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                      />
                    </div>

                    {/* Quick Preset Chips */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-slate-400 mr-1">เวลาไทย UTC+7:</span>
                      {(
                        [
                          { id: 'plus_1h' as const, label: '+1 ชม.' },
                          { id: 'tomorrow_09' as const, label: 'พรุ่งนี้ 09:00' },
                          { id: 'tomorrow_18' as const, label: 'พรุ่งนี้ 18:00' },
                        ] as const
                      ).map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() =>
                            setScheduleDateTime(computePresetBangkokValue(preset.id))
                          }
                          className="h-7 px-2.5 rounded-lg bg-slate-100 hover:bg-violet-50 text-slate-700 hover:text-violet-700 text-[11px] font-medium transition-colors cursor-pointer"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {formError && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700 flex items-start gap-2 break-words"
              >
                <AlertTriangle strokeWidth={1.75} className="h-4 w-4 shrink-0 mt-0.5" />
                <span className="min-w-0 flex-1">{formError}</span>
              </div>
            )}
          </section>

          {/* =================================================================
              STICKY BOTTOM ACTION BAR (Floating cleanly above Mobile Bottom Nav)
          ================================================================= */}
          <div
            data-testid="composer-sticky-action-bar"
            className="fixed bottom-16 inset-x-0 z-30 bg-white/92 backdrop-blur-xl border-t border-slate-200/80 px-3.5 py-2.5 lg:static lg:bg-transparent lg:border-0 lg:p-0"
          >
            <div className="flex items-center gap-2.5 max-w-5xl mx-auto">
              {/* Secondary Draft Button */}
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleRequestSubmit('draft')}
                className="h-11 px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200/80 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50"
              >
                <Save strokeWidth={1.8} className="h-4 w-4 text-slate-600 shrink-0" />
                <span>ฉบับร่าง</span>
              </button>

              {/* Single Adaptive Primary CTA */}
              <button
                type="button"
                disabled={submitting || selectedAccounts.length === 0}
                onClick={() =>
                  handleRequestSubmit(publishMode === 'schedule' ? 'schedule' : 'now')
                }
                className="flex-1 h-11 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white text-sm font-semibold shadow-md shadow-indigo-500/25 flex items-center justify-center gap-2 active:scale-[0.98] transition-all disabled:opacity-50 cursor-pointer"
              >
                {submitting ? (
                  <Loader2 strokeWidth={1.8} className="h-4 w-4 animate-spin shrink-0" />
                ) : publishMode === 'schedule' ? (
                  <CalendarClock strokeWidth={1.8} className="h-4 w-4 shrink-0" />
                ) : (
                  <Send strokeWidth={1.8} className="h-4 w-4 shrink-0" />
                )}
                <span className="truncate tabular-nums">
                  {publishMode === 'schedule'
                    ? `ยืนยันตั้งเวลา (${selectedAccounts.length} ช่องทาง)`
                    : `โพสต์ทันที (${selectedAccounts.length} ช่องทาง)`}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Mandatory LINE OA Broadcast Quota Confirmation Dialog */}
      {pendingLineConfirmMode && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="line-confirm-title"
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
        >
          <div className="max-w-md w-full max-h-[90vh] overflow-y-auto bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-6 space-y-4 sm:space-y-5 shadow-xl">
            <div className="flex items-start justify-between gap-2.5">
              <div className="flex items-start gap-2.5 sm:gap-3 min-w-0">
                <div className="h-9 w-9 sm:h-10 sm:w-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                  <AlertTriangle strokeWidth={1.75} className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h3
                    id="line-confirm-title"
                    className="text-sm sm:text-base font-semibold text-slate-900"
                  >
                    ยืนยันการส่งข้อความ LINE OA Broadcast
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed break-words">
                    โพสต์นี้จะส่งไปยัง{' '}
                    <span className="font-semibold text-slate-900">
                      {lineAccount?.accountName ?? 'LINE OA'}
                    </span>{' '}
                    และหักโควต้าข้อความรายเดือนของบัญชีคุณเมื่อเผยแพร่
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="ปิดหน้าต่างยืนยัน"
                onClick={() => setPendingLineConfirmMode(null)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400 hover:text-slate-600 cursor-pointer shrink-0"
              >
                <X strokeWidth={1.75} className="h-5 w-5" />
              </button>
            </div>

            {lineAccount && lineAccount.quotaLimit > 0 && (
              <div className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
                <span>โควต้า LINE OA คงเหลือปัจจุบัน</span>
                <span className="font-sans tabular-nums font-semibold text-slate-900">
                  {Math.max(0, lineAccount.quotaLimit - lineAccount.quotaUsed).toLocaleString()} /{' '}
                  {lineAccount.quotaLimit.toLocaleString()} ข้อความ
                </span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingLineConfirmMode(null)}
                className="min-h-[44px] px-3.5 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void executeSubmit(pendingLineConfirmMode)}
                className="min-h-[44px] inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-white bg-gradient-to-r from-violet-600 to-indigo-600 hover:opacity-95 cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                {submitting && (
                  <Loader2 strokeWidth={1.75} className="h-4 w-4 animate-spin shrink-0" />
                )}
                <span className="truncate">
                  ยืนยัน{pendingLineConfirmMode === 'schedule' ? 'ตั้งเวลาโพสต์' : 'โพสต์และส่ง LINE'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
