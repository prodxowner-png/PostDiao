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
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Input } from '../ui/input';
import { Textarea } from '../ui/textarea';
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
        className={`${boxClass} bg-[#ECFDF5] border border-[#A7F3D0]/70 text-[#047857] flex items-center justify-center shrink-0`}
      >
        <MessageCircle strokeWidth={1.75} className={iconClass} />
      </span>
    );
  }
  if (platform === 'instagram') {
    return (
      <span
        className={`${boxClass} bg-[#FEF2F2] border border-[#FECDD3]/70 text-[#BE123C] flex items-center justify-center shrink-0`}
      >
        <Camera strokeWidth={1.75} className={iconClass} />
      </span>
    );
  }
  return (
    <span
      className={`${boxClass} bg-[#F0F9FF] border border-[#BAE6FD]/70 text-[#0369A1] flex items-center justify-center shrink-0`}
    >
      <Share2 strokeWidth={1.75} className={iconClass} />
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
    getAuthHeaders,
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
      const authHeaders = await getAuthHeaders();
      const res = await apiFetch('/api/ai/generate-captions', {
        method: 'POST',
        credentials: 'same-origin',
        signal: controller.signal,
        headers: {
          ...authHeaders,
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
      const authHeaders = await getAuthHeaders();
      const res = await apiFetch('/api/ai/generate-hashtags', {
        method: 'POST',
        credentials: 'same-origin',
        signal: controller.signal,
        headers: {
          ...authHeaders,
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
    <div className="w-full max-w-full min-w-0 overflow-x-hidden space-y-4 pb-40 lg:pb-10">
      {/* =====================================================================
          1. COMPACT SINGLE-ROW PAGE HEADER (NO PROMO CLUTTER)
      ===================================================================== */}
      <div className="flex items-center justify-between pt-0.5 pb-0.5">
        <h1 className="text-xl sm:text-2xl font-semibold tracking-[-0.02em] text-[#0F172A]">
          สร้างโพสต์ใหม่
        </h1>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => {
            if (draftPosts.length > 0) {
              setDraftDrawerOpen((prev) => !prev);
            } else {
              handleRequestSubmit('draft');
            }
          }}
        >
          <FileClock strokeWidth={1.75} className="h-3.5 w-3.5 text-[#7C3AED]" />
          <span>ฉบับร่าง</span>
          {draftPosts.length > 0 && (
            <Badge variant="primary" className="px-1.5 py-0 text-[10px] tabular-nums">
              {draftPosts.length}
            </Badge>
          )}
        </Button>
      </div>

      {/* Optional Quick Drafts Tray (When user taps ฉบับร่าง and drafts exist) */}
      <AnimatePresence>
        {draftDrawerOpen && draftPosts.length > 0 && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <Card className="border-[#7C3AED]/30 p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-[#0F172A]">
                  เลือกฉบับร่างที่บันทึกไว้ ({draftPosts.length} รายการ)
                </p>
                <button
                  type="button"
                  onClick={() => setDraftDrawerOpen(false)}
                  className="h-8 w-8 -mr-1 rounded-lg flex items-center justify-center text-[#64748B] hover:text-[#0F172A] hover:bg-[#EFF1F4] cursor-pointer"
                >
                  <X strokeWidth={1.75} className="h-4 w-4" />
                </button>
              </div>
              <div className="divide-y divide-[#EDF2F7] max-h-44 overflow-y-auto">
                {draftPosts.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => handleLoadDraft(d)}
                    className="w-full min-h-[40px] py-2 text-left flex items-center justify-between gap-2 hover:bg-[#EFF1F4]/70 px-2.5 rounded-lg transition-colors cursor-pointer"
                  >
                    <span className="text-xs text-[#0F172A] truncate">
                      {d.baseCaption || '(ฉบับร่างไม่มีข้อความ)'}
                    </span>
                    <span className="text-xs font-semibold text-[#7C3AED] shrink-0">
                      โหลด →
                    </span>
                  </button>
                ))}
              </div>
            </Card>
          </motion.div>
        )}
      </AnimatePresence>

      {/* =====================================================================
          STEP 1: ช่องทางเผยแพร่ (Compact 2-Column Account Grid)
      ===================================================================== */}
      <Card
        aria-label="ขั้นตอนที่ 1 ช่องทางเผยแพร่"
        data-testid="step1-channels-card"
        className="p-4 sm:p-5 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="h-5 w-5 rounded-md bg-[#7C3AED]/[0.08] text-[#7C3AED] text-[11px] font-semibold inline-flex items-center justify-center shrink-0 tabular-nums">
              1
            </span>
            <h2 className="text-sm font-semibold text-[#0F172A] truncate">ช่องทางเผยแพร่</h2>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <Badge variant="primary" className="text-[11px] font-semibold tabular-nums">
              {selectedAccounts.length}/{activeAccounts.length} ช่องทาง
            </Badge>
            <button
              type="button"
              onClick={handleToggleSelectAllAccounts}
              className="min-h-[32px] px-1 text-xs font-medium text-[#7C3AED] hover:text-[#6D28D9] cursor-pointer"
            >
              {allAccountsSelected ? 'ล้าง' : 'เลือกทั้งหมด'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
          {activeAccounts.map((acc) => {
            const selected = selectedAccountIds.includes(acc.id);
            return (
              <button
                key={acc.id}
                type="button"
                aria-pressed={selected}
                onClick={() => toggleAccount(acc.id)}
                className={`min-h-[56px] rounded-lg p-2.5 border transition-all duration-150 flex items-center gap-2.5 text-left active:scale-[0.985] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED]/25 ${
                  selected
                    ? 'bg-[#7C3AED]/[0.06] border-[#7C3AED] ring-1 ring-[#7C3AED]/20 shadow-[0_1px_2px_rgba(124,58,237,0.08)]'
                    : 'bg-white border-[#E7EAF0] hover:border-[#CBD5E1] hover:bg-[#F7F8FA]/50'
                }`}
              >
                <PlatformBadgeIcon platform={acc.platform} size="md" />

                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[#0F172A] truncate">
                    {acc.accountName}
                  </p>
                  <p className="text-[11px] text-[#64748B] truncate mt-0.5">
                    {PLATFORM_LABEL[acc.platform]}
                  </p>
                </div>

                <span
                  className={`h-[18px] w-[18px] rounded-full flex items-center justify-center shrink-0 transition-colors ${
                    selected
                      ? 'bg-[#7C3AED] text-white'
                      : 'border border-[#CBD5E1] bg-white'
                  }`}
                >
                  {selected && <Check strokeWidth={2.5} className="h-3 w-3" />}
                </span>
              </button>
            );
          })}
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start min-w-0">
        {/* Left Column: STEP 2 (Media) + STEP 3 (Collapsible Gemini AI) */}
        <div className="lg:col-span-5 min-w-0 space-y-4">
          {/* =================================================================
              STEP 2: สื่อและรูปภาพ (Unified 3-Mode Media Picker)
          ================================================================= */}
          <Card
            aria-label="ขั้นตอนที่ 2 สื่อและรูปภาพ"
            data-testid="step2-media-card"
            className="p-4 sm:p-5 space-y-3"
          >
            {/* Header Row */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="h-5 w-5 rounded-md bg-[#7C3AED]/[0.08] text-[#7C3AED] text-[11px] font-semibold inline-flex items-center justify-center shrink-0 tabular-nums">
                  2
                </span>
                <h2 className="text-sm font-semibold text-[#0F172A]">สื่อและรูปภาพ</h2>
                <span className="text-xs text-[#64748B] font-medium tabular-nums">
                  ({media.length}/10)
                </span>
              </div>

              {includesInstagram && (
                <Badge
                  variant={media.length === 0 ? 'warning' : 'success'}
                  className="text-[11px] shrink-0"
                >
                  {media.length === 0 ? 'IG ต้องแนบสื่อ 1 ไฟล์' : '✓ พร้อมสำหรับ IG'}
                </Badge>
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
              className="bg-[#EFF1F4] p-1 rounded-lg grid grid-cols-3 gap-1 border border-[#E7EAF0]/70"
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
                    className={`min-h-[36px] px-2 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-all duration-150 cursor-pointer ${
                      isSelected
                        ? 'bg-white text-[#0F172A] shadow-[0_1px_2px_rgba(10,37,64,0.06)]'
                        : 'text-[#334155] hover:text-[#0F172A]'
                    }`}
                  >
                    <Icon strokeWidth={1.75} className={`h-3.5 w-3.5 shrink-0 ${isSelected ? 'text-[#7C3AED]' : 'text-[#64748B]'}`} />
                    <span className="whitespace-nowrap">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Mode 1: อัปโหลด (Default — #EFF1F4 Dashed Dropzone) */}
            {mediaSourceTab === 'upload' && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full min-h-[76px] rounded-xl border border-dashed border-[#CBD5E1] hover:border-[#7C3AED] bg-[#EFF1F4]/75 hover:bg-[#7C3AED]/[0.04] text-[#0F172A] px-4 py-4 text-xs font-medium flex items-center justify-center gap-2.5 active:scale-[0.99] transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED]/25"
              >
                <span className="h-9 w-9 rounded-lg bg-white border border-[#E7EAF0] shadow-[0_1px_2px_rgba(10,37,64,0.04)] flex items-center justify-center text-[#7C3AED] shrink-0">
                  <ImagePlus strokeWidth={1.75} className="h-4 w-4" />
                </span>
                <span className="text-left">แตะเพื่อเลือกรูปภาพหรือวิดีโอ (สูงสุด 10 ไฟล์)</span>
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
                      className={`group relative w-24 shrink-0 rounded-lg overflow-hidden border text-left transition-all cursor-pointer ${
                        alreadyAdded
                          ? 'border-[#7C3AED] ring-2 ring-[#7C3AED]/25'
                          : 'border-[#E7EAF0] hover:border-[#CBD5E1]'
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
                          <span className="absolute inset-0 bg-[#0F172A]/35 flex items-center justify-center">
                            <span className="h-6 w-6 rounded-full bg-[#7C3AED] text-white flex items-center justify-center shadow-xs">
                              <Check strokeWidth={2.5} className="h-3.5 w-3.5" />
                            </span>
                          </span>
                        )}
                      </div>
                      <span className="block px-1.5 py-1 text-[10px] font-medium text-[#0F172A] truncate bg-white">
                        {sample.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Mode 3: ลิงก์รูป */}
            {mediaSourceTab === 'url' && (
              <div className="flex items-center gap-2">
                <Input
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
                  className="flex-1 min-w-0"
                />
                <Button type="button" onClick={handleAddMediaUrl} className="shrink-0">
                  เพิ่ม
                </Button>
              </div>
            )}

            {/* Attached Media Strip (Visible when media.length > 0) */}
            {media.length > 0 && (
              <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar pt-3 border-t border-[#EDF2F7]">
                {media.map((item, index) => (
                  <div
                    key={`${item.url}-${index}`}
                    className="relative h-16 w-16 rounded-lg overflow-hidden border border-[#E7EAF0] bg-[#EFF1F4] shrink-0"
                  >
                    <img
                      src={item.url}
                      alt={`สื่อที่แนบ ${index + 1}`}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                    <span className="absolute bottom-1 left-1 h-4 min-w-[16px] px-1 rounded bg-[#0F172A]/80 text-white text-[10px] font-semibold flex items-center justify-center tabular-nums">
                      {index + 1}
                    </span>
                    <button
                      type="button"
                      aria-label={`ลบสื่อที่ ${index + 1}`}
                      onClick={() => setMedia((prev) => prev.filter((_, i) => i !== index))}
                      className="absolute top-1 right-1 h-5 w-5 rounded-full bg-[#0F172A]/80 text-white flex items-center justify-center hover:bg-[#DF1B41] transition-colors cursor-pointer"
                    >
                      <X strokeWidth={2.2} className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* =================================================================
              STEP 3: ผู้ช่วย Gemini AI (Collapsible Stripe Indigo Accent Card)
          ================================================================= */}
          <Card
            highlighted={aiPanelOpen || Boolean(aiResult)}
            aria-label="ขั้นตอนที่ 3 ให้ Gemini AI ช่วยเขียนแคปชัน"
            data-testid="step3-ai-card"
            className="overflow-hidden"
          >
            {/* Collapsed / Toggle Header */}
            <button
              type="button"
              onClick={() => setAiPanelOpen((prev) => !prev)}
              aria-expanded={aiPanelOpen}
              className="w-full min-h-[64px] p-4 flex items-center justify-between gap-2 text-left hover:bg-[#7C3AED]/[0.02] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="h-9 w-9 rounded-lg bg-[#7C3AED] text-white shadow-[0_1px_2px_rgba(124,58,237,0.28)] flex items-center justify-center shrink-0">
                  <Sparkles strokeWidth={1.75} className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="h-5 w-5 rounded-md bg-[#7C3AED]/[0.08] text-[#7C3AED] text-[11px] font-semibold inline-flex items-center justify-center shrink-0 tabular-nums">
                      3
                    </span>
                    <h2 className="text-[13.5px] sm:text-sm font-semibold text-[#0F172A] whitespace-nowrap">
                      ให้ Gemini AI ช่วยเขียนแคปชัน
                    </h2>
                  </div>
                  <p className="text-[11px] text-[#64748B] truncate mt-0.5">
                    ปรับสไตล์แยกให้ทุกแพลตฟอร์มอัตโนมัติ ไม่แต่งราคาเพิ่ม
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {aiResult && (
                  <Badge
                    variant="success"
                    data-testid="step3-ai-ready-badge"
                    className="hidden sm:inline-flex text-[10.5px] px-2 py-0.5"
                  >
                    <Check strokeWidth={2} className="h-3 w-3 shrink-0" />
                    <span>ครบ 3 ช่องทาง</span>
                  </Badge>
                )}
                <Badge variant="primary" className="text-[11px] px-2 py-0.5">
                  <span>{aiPanelOpen ? 'พับเก็บ' : 'เปิดใช้'}</span>
                  <ChevronDown
                    strokeWidth={1.75}
                    className={`h-3 w-3 transition-transform duration-150 ${
                      aiPanelOpen ? 'rotate-180' : ''
                    }`}
                  />
                </Badge>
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
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <div className="px-4 pb-4 pt-3 border-t border-[#EDF2F7] space-y-3.5 bg-[#F7F8FA]/30">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="ai-product-info"
                        className="block text-xs font-medium text-[#334155]"
                      >
                        รายละเอียดสินค้า / จุดเด่น / ราคาจริง
                      </label>
                      <Textarea
                        id="ai-product-info"
                        rows={3}
                        value={productInfo}
                        onChange={(e) => {
                          setProductInfo(e.target.value);
                          if (aiError) setAiError(null);
                        }}
                        placeholder="เช่น เซรั่มยูคาลิปตัสและโสม 30ml ราคา 690 บาท ซึมไว เหมาะกับผิวแพ้ง่าย ส่งฟรีทั่วไทย..."
                        className="min-h-[88px]"
                      />
                    </div>

                    {/* Tone Chips */}
                    <div className="space-y-1.5">
                      <span className="block text-xs font-medium text-[#334155]">โทนภาษา</span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {TONE_OPTIONS.map((opt) => {
                          const isSelected = tone === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              aria-pressed={isSelected}
                              onClick={() => setTone(opt.value)}
                              className={`min-h-[36px] px-3 rounded-lg text-xs font-medium whitespace-nowrap transition-all duration-150 cursor-pointer ${
                                isSelected
                                  ? 'bg-[#7C3AED] text-white shadow-[0_1px_2px_rgba(124,58,237,0.28)]'
                                  : 'bg-white border border-[#E7EAF0] text-[#334155] hover:border-[#CBD5E1] hover:text-[#0F172A]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="ai-audience"
                        className="block text-xs font-medium text-[#334155]"
                      >
                        กลุ่มเป้าหมาย (ไม่บังคับ)
                      </label>
                      <Input
                        id="ai-audience"
                        type="text"
                        value={targetAudience}
                        onChange={(e) => setTargetAudience(e.target.value)}
                        placeholder="เช่น วัยทำงาน 25-38 ปี"
                      />
                    </div>

                    {aiConfigWarning && (
                      <div
                        role="alert"
                        className="flex items-start gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs text-[#B45309] break-words"
                      >
                        <AlertTriangle
                          strokeWidth={1.75}
                          className="h-4 w-4 text-[#B45309] shrink-0 mt-0.5"
                        />
                        <span className="min-w-0 flex-1">{aiConfigWarning}</span>
                      </div>
                    )}

                    {aiError && aiError !== aiConfigWarning && (
                      <p role="alert" className="text-xs text-[#BE123C] break-words">
                        {aiError}
                      </p>
                    )}

                    {/* Shimmer Loading Skeleton while Gemini AI generates */}
                    {aiLoading && (
                      <div
                        aria-hidden="true"
                        className="rounded-lg bg-white border border-[#E7EAF0] p-3 space-y-2 animate-pulse"
                      >
                        <div className="h-3 w-1/3 rounded bg-[#EFF1F4]" />
                        <div className="h-3 w-full rounded bg-[#EFF1F4]" />
                        <div className="h-3 w-5/6 rounded bg-[#EFF1F4]" />
                      </div>
                    )}

                    <Button
                      type="button"
                      data-testid="step3-ai-generate-all"
                      onClick={() => void handleGenerateAiCaptions('all')}
                      disabled={aiLoading || Boolean(aiConfigWarning)}
                      className="w-full font-semibold"
                    >
                      {aiLoading ? (
                        <>
                          <Loader2 strokeWidth={1.75} className="h-4 w-4 animate-spin shrink-0" />
                          <span>กำลังสร้างแคปชันให้ทุกแพลตฟอร์ม...</span>
                        </>
                      ) : (
                        <>
                          <Sparkles strokeWidth={1.75} className="h-4 w-4 shrink-0" />
                          <span>สร้างแคปชันทั้ง 3 แพลตฟอร์มพร้อมกัน</span>
                        </>
                      )}
                    </Button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </Card>
        </div>

        {/* Right Column: STEP 4 (Platform Caption Editor) + STEP 5 (Schedule & Sticky Action Bar) */}
        <div className="lg:col-span-7 min-w-0 space-y-4">
          {/* =================================================================
              STEP 4: แคปชันและเนื้อหา (Structured Editor with Status Dots)
          ================================================================= */}
          <section
            ref={step4CardRef}
            aria-label="ขั้นตอนที่ 4 แคปชันและเนื้อหา"
            data-testid="step4-captions-card"
            className="stripe-card p-4 sm:p-5 space-y-3.5"
          >
            {/* Header Row */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="h-5 w-5 rounded-md bg-[#7C3AED]/[0.08] text-[#7C3AED] text-[11px] font-semibold inline-flex items-center justify-center shrink-0 tabular-nums">
                  4
                </span>
                <h2 className="text-sm font-semibold text-[#0F172A] truncate">
                  แคปชันและเนื้อหา
                </h2>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="step4-ai-toggle"
                  aria-expanded={step4AiOpen}
                  onClick={() => setStep4AiOpen((prev) => !prev)}
                  className={`min-h-[34px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border transition-all duration-150 active:scale-[0.985] cursor-pointer ${
                    step4AiOpen
                      ? 'bg-[#7C3AED] text-white border-[#7C3AED] shadow-[0_1px_2px_rgba(124,58,237,0.28)]'
                      : 'bg-[#7C3AED]/[0.08] text-[#7C3AED] border-[#7C3AED]/20 hover:bg-[#7C3AED]/[0.14]'
                  }`}
                >
                  <Sparkles strokeWidth={1.75} className="h-3.5 w-3.5 shrink-0" />
                  <span>AI สร้างแคปชัน</span>
                </button>

                <button
                  type="button"
                  onClick={handleCopyCaptionToAllPlatforms}
                  className="min-h-[34px] px-2 rounded-lg text-xs text-[#7C3AED] hover:bg-[#7C3AED]/[0.08] font-medium inline-flex items-center gap-1 shrink-0 active:scale-[0.985] transition-all cursor-pointer"
                >
                  <Copy strokeWidth={1.75} className="h-3.5 w-3.5" />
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
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <div className="rounded-xl bg-[#7C3AED]/[0.04] border border-[#7C3AED]/25 p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-[#0F172A] flex items-center gap-1.5">
                        <Sparkles strokeWidth={1.75} className="h-3.5 w-3.5 text-[#7C3AED] shrink-0" />
                        <span>ให้ Gemini AI ร่างแคปชันตามสไตล์แพลตฟอร์ม</span>
                      </p>
                      <button
                        type="button"
                        aria-label="ปิดแถบ AI สร้างแคปชัน"
                        onClick={() => setStep4AiOpen(false)}
                        className="h-7 w-7 rounded-lg flex items-center justify-center text-[#64748B] hover:text-[#0F172A] hover:bg-white cursor-pointer"
                      >
                        <X strokeWidth={1.75} className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="step4-ai-topic"
                        className="block text-[11px] font-medium text-[#334155]"
                      >
                        หัวข้อสินค้า / จุดเด่นที่ต้องการสื่อสาร
                      </label>
                      <Input
                        id="step4-ai-topic"
                        type="text"
                        value={productInfo}
                        onChange={(e) => {
                          setProductInfo(e.target.value);
                          if (aiError) setAiError(null);
                        }}
                        placeholder="เช่น เซรั่มบำรุงผิว 30ml ซึมไว ราคา 690 บาท ส่งฟรี..."
                      />
                    </div>

                    <div className="space-y-1.5">
                      <span className="block text-[11px] font-medium text-[#334155]">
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
                              className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-medium whitespace-nowrap transition-all duration-150 cursor-pointer shrink-0 ${
                                isSelected
                                  ? 'bg-[#7C3AED] text-white shadow-[0_1px_2px_rgba(124,58,237,0.28)]'
                                  : 'bg-white border border-[#E7EAF0] text-[#334155] hover:border-[#CBD5E1]'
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
                        className="flex items-start gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-2 text-[11px] text-[#B45309] break-words"
                      >
                        <AlertTriangle
                          strokeWidth={1.75}
                          className="h-3.5 w-3.5 text-[#B45309] shrink-0 mt-0.5"
                        />
                        <span className="min-w-0 flex-1">{aiConfigWarning}</span>
                      </div>
                    )}

                    {aiError && aiError !== aiConfigWarning && (
                      <p role="alert" className="text-[11px] text-[#BE123C] break-words">
                        {aiError}
                      </p>
                    )}

                    {aiLoading && (
                      <div
                        aria-hidden="true"
                        className="rounded-lg bg-white border border-[#E7EAF0] p-3 space-y-2 animate-pulse"
                      >
                        <div className="h-2.5 w-1/3 rounded bg-[#EFF1F4]" />
                        <div className="h-2.5 w-full rounded bg-[#EFF1F4]" />
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        data-testid="step4-ai-generate-active"
                        disabled={aiLoading || Boolean(aiConfigWarning)}
                        onClick={() => void handleGenerateAiCaptions(activeTab)}
                        className="text-[#7C3AED] border-[#7C3AED]/30 hover:bg-[#7C3AED]/[0.06]"
                      >
                        {aiLoading && aiLoadingTarget === activeTab ? (
                          <Loader2 strokeWidth={1.75} className="h-3.5 w-3.5 animate-spin shrink-0" />
                        ) : (
                          <Sparkles strokeWidth={1.75} className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span className="truncate">
                          สร้างเฉพาะ {PLATFORM_LABEL[activeTab]}
                        </span>
                      </Button>

                      <Button
                        type="button"
                        size="sm"
                        data-testid="step4-ai-generate-all"
                        disabled={aiLoading || Boolean(aiConfigWarning)}
                        onClick={() => void handleGenerateAiCaptions('all')}
                      >
                        {aiLoading && aiLoadingTarget === 'all' ? (
                          <Loader2 strokeWidth={1.75} className="h-3.5 w-3.5 animate-spin shrink-0" />
                        ) : (
                          <Sparkles strokeWidth={1.75} className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span className="truncate">สร้างแยกทั้ง 3 แพลตฟอร์ม</span>
                      </Button>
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
                    transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                    className="overflow-hidden"
                  >
                    <div className="rounded-xl bg-[#7C3AED]/[0.04] border border-[#7C3AED]/25 p-3.5 space-y-3">
                      {/* Showcase Header */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Sparkles strokeWidth={1.75} className="h-3.5 w-3.5 text-[#7C3AED] shrink-0" />
                          <p className="text-xs font-semibold text-[#0F172A] truncate">
                            ผลลัพธ์แคปชันจาก Gemini AI
                          </p>
                          <Badge variant="primary" className="hidden sm:inline-flex text-[10px] px-2 py-0 shrink-0">
                            แยกตามแพลตฟอร์ม
                          </Badge>
                        </div>

                        <button
                          type="button"
                          aria-label="ซ่อนผลลัพธ์แคปชันจาก AI"
                          onClick={() => setAiResult(null)}
                          className="h-7 w-7 rounded-lg flex items-center justify-center text-[#64748B] hover:text-[#0F172A] hover:bg-white cursor-pointer shrink-0"
                        >
                          <X strokeWidth={1.75} className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {/* Platform Tabs for AI Generated Captions */}
                      <div
                        role="tablist"
                        aria-label="แท็บผลลัพธ์แคปชัน AI ตามแพลตฟอร์ม"
                        className="bg-[#EFF1F4] p-1 rounded-lg grid grid-cols-3 gap-1 border border-[#E7EAF0]/70"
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
                              className={`min-h-[34px] px-1.5 sm:px-2 rounded-md text-[11px] sm:text-xs font-medium flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                                selected
                                  ? 'bg-white text-[#0F172A] font-semibold shadow-[0_1px_2px_rgba(10,37,64,0.06)]'
                                  : 'text-[#334155] hover:text-[#0F172A]'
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
                              className="rounded-lg bg-white border border-[#E7EAF0] p-3 space-y-2"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-semibold text-[#334155] truncate">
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
                                  className={`min-h-[30px] px-2.5 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 border transition-all duration-150 active:scale-[0.985] shrink-0 cursor-pointer ${
                                    isCopied
                                      ? 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]'
                                      : 'bg-[#EFF1F4]/70 text-[#334155] border-[#E7EAF0] hover:bg-[#7C3AED]/[0.08] hover:text-[#7C3AED] hover:border-[#7C3AED]/25'
                                  }`}
                                >
                                  {isCopied ? (
                                    <>
                                      <Check strokeWidth={1.75} className="h-3 w-3 shrink-0" />
                                      <span>คัดลอกแล้ว</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy strokeWidth={1.75} className="h-3 w-3 shrink-0" />
                                      <span>{section.copyButtonLabel}</span>
                                    </>
                                  )}
                                </button>
                              </div>

                              {section.items ? (
                                <div className="flex flex-wrap gap-1.5">
                                  {section.items.map((tag, idx) => (
                                    <Badge key={`${tag}-${idx}`} variant="primary" className="text-xs px-2 py-0.5">
                                      {tag}
                                    </Badge>
                                  ))}
                                </div>
                              ) : section.key === 'button_label' ? (
                                <Badge variant="success" className="px-3 py-1 text-xs font-semibold">
                                  {section.text}
                                </Badge>
                              ) : (
                                <p className="text-xs sm:text-[13px] leading-relaxed text-[#0F172A] whitespace-pre-wrap break-words">
                                  {section.text}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {/* Footer Actions: Copy Full Platform Bundle or Apply to Editor */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          data-testid={`copy-ai-full-${aiResultTab}`}
                          onClick={() =>
                            void handleCopyAiSection(
                              fullCopyKey,
                              activeAiView.fullText,
                              `ทั้งหมดของ ${activeAiView.platformLabel}`
                            )
                          }
                          className={
                            isFullCopied
                              ? 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0] hover:bg-[#ECFDF5]'
                              : ''
                          }
                        >
                          {isFullCopied ? (
                            <>
                              <Check strokeWidth={1.75} className="h-3.5 w-3.5 shrink-0" />
                              <span>คัดลอกทั้งชุดแล้ว</span>
                            </>
                          ) : (
                            <>
                              <Copy strokeWidth={1.75} className="h-3.5 w-3.5 shrink-0" />
                              <span>คัดลอกทั้งชุด ({activeAiView.platformLabel})</span>
                            </>
                          )}
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          data-testid={`apply-ai-to-editor-${aiResultTab}`}
                          onClick={() => handleApplyAiPlatformToEditor(aiResultTab)}
                        >
                          <Check strokeWidth={1.75} className="h-3.5 w-3.5 shrink-0" />
                          <span>ใส่ลงช่องแก้ไข {activeAiView.platformLabel}</span>
                        </Button>
                      </div>
                    </div>
                  </motion.div>
                );
              })()}
            </AnimatePresence>

            {/* Connected Tab Control (Facebook, Instagram, LINE OA) + Per-Platform Corner Copy Button */}
            <div className="rounded-xl border border-[#E7EAF0] bg-white overflow-hidden">
              <div
                role="tablist"
                aria-label="แท็บแคปชันแต่ละแพลตฟอร์ม"
                className="bg-[#EFF1F4] border-b border-[#E7EAF0] px-1.5 pt-1.5 grid grid-cols-3 gap-1"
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
                      className={`relative min-h-[38px] px-1.5 sm:px-2 rounded-t-lg text-[11.5px] sm:text-xs flex items-center justify-center gap-1 sm:gap-1.5 transition-all cursor-pointer ${
                        active
                          ? 'bg-white text-[#0F172A] font-semibold border border-b-0 border-[#E7EAF0] shadow-[0_-1px_3px_rgba(10,37,64,0.04)]'
                          : 'text-[#334155] font-medium hover:text-[#0F172A] hover:bg-white/60'
                      }`}
                    >
                      <PlatformBadgeIcon platform={plat} size="sm" />
                      <span className="whitespace-nowrap">{PLATFORM_LABEL[plat]}</span>
                      {hasContent && (
                        <span
                          aria-label="มีข้อความแล้ว"
                          data-testid={`caption-tab-dot-${plat}`}
                          className="h-1.5 w-1.5 rounded-full bg-[#10B981] shrink-0"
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
                    className="relative p-3.5 space-y-3 bg-white"
                  >
                    {/* Top Corner Bar of the Active Tab Panel */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <PlatformBadgeIcon platform={activeTab} size="sm" />
                        <span className="text-xs font-semibold text-[#0F172A] truncate">
                          <span className="hidden sm:inline">แคปชัน </span>
                          {PLATFORM_LABEL[activeTab]}
                        </span>
                        <Badge
                          variant={hasActiveText ? 'success' : 'default'}
                          className="px-1.5 py-0 text-[10px] shrink-0"
                        >
                          {hasActiveText ? 'พร้อมใช้' : 'ว่าง'}
                        </Badge>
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
                          className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 border transition-all duration-150 active:scale-[0.985] shrink-0 cursor-pointer ${
                            emojiPickerOpen
                              ? 'bg-[#7C3AED] text-white border-[#7C3AED] shadow-[0_1px_2px_rgba(124,58,237,0.28)]'
                              : 'bg-[#EFF1F4]/70 text-[#334155] border-[#E7EAF0] hover:bg-[#7C3AED]/[0.08] hover:text-[#7C3AED] hover:border-[#7C3AED]/25'
                          }`}
                        >
                          <Smile strokeWidth={1.75} className="h-3.5 w-3.5 shrink-0" />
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
                          className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 border transition-all duration-150 active:scale-[0.985] shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                            isEditorCopied
                              ? 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]'
                              : 'bg-[#EFF1F4]/70 text-[#334155] border-[#E7EAF0] hover:bg-[#7C3AED]/[0.08] hover:text-[#7C3AED] hover:border-[#7C3AED]/25'
                          }`}
                        >
                          {isEditorCopied ? (
                            <>
                              <Check strokeWidth={1.75} className="h-3.5 w-3.5 shrink-0" />
                              <span>คัดลอกแล้ว</span>
                            </>
                          ) : (
                            <>
                              <Copy strokeWidth={1.75} className="h-3.5 w-3.5 shrink-0" />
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
                          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                          className="absolute right-3 top-12 z-30 w-[calc(100%-1.5rem)] sm:w-[328px] max-w-full stripe-popover p-3.5 space-y-2.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <PlatformBadgeIcon platform={activeTab} size="sm" />
                                <p className="text-xs font-semibold text-[#0F172A] truncate">
                                  อีโมจิสำหรับ {PLATFORM_LABEL[activeTab]}
                                </p>
                              </div>
                              <p className="text-[10.5px] text-[#64748B] truncate mt-0.5">
                                {PLATFORM_EMOJI_HINT[activeTab]}
                              </p>
                            </div>
                            <button
                              type="button"
                              aria-label="ปิดหน้าต่างอีโมจิ"
                              data-testid="emoji-picker-close"
                              onClick={() => setEmojiPickerOpen(false)}
                              className="h-7 w-7 rounded-lg flex items-center justify-center text-[#64748B] hover:text-[#0F172A] hover:bg-[#EFF1F4] shrink-0 cursor-pointer"
                            >
                              <X strokeWidth={1.75} className="h-3.5 w-3.5" />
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
                                  className={`min-h-[28px] px-2.5 rounded-md text-[11px] font-medium whitespace-nowrap transition-all cursor-pointer ${
                                    selected
                                      ? 'bg-[#7C3AED] text-white'
                                      : 'bg-[#EFF1F4] text-[#334155] hover:bg-[#7C3AED]/[0.08] hover:text-[#7C3AED]'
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
                                className="h-9 rounded-lg text-lg flex items-center justify-center hover:bg-[#EFF1F4] active:scale-90 transition-all cursor-pointer"
                              >
                                {emoji}
                              </button>
                            ))}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    {/* Refined Caption Textarea */}
                    <Textarea
                      ref={captionTextareaRef}
                      id="platform-caption-textarea"
                      aria-label={`ข้อความสำหรับ ${PLATFORM_LABEL[activeTab]}`}
                      rows={6}
                      value={activeCaption}
                      onChange={(e) =>
                        setCaptions((prev) => ({ ...prev, [activeTab]: e.target.value }))
                      }
                      placeholder={`เขียนแคปชันสำหรับ ${PLATFORM_LABEL[activeTab]} หรือกดปุ่ม "AI สร้างแคปชัน" ด้านบนเพื่อร่างแยกแพลตฟอร์มทันที...`}
                      className="min-h-[140px]"
                    />

                    {activeTab === 'line' && lineButtonLabel && (
                      <p className="text-xs text-[#7C3AED] bg-[#7C3AED]/[0.06] border border-[#7C3AED]/15 px-3 py-2 rounded-lg">
                        ปุ่มแนะนำสำหรับ LINE OA:{' '}
                        <span className="font-semibold">{lineButtonLabel}</span>
                      </p>
                    )}

                    {/* Footer Row: Platform Tip on Left + Tabular Character Counter on Right */}
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-[#64748B] truncate">{PLATFORM_TIP[activeTab]}</span>
                      <span
                        data-testid="caption-char-counter"
                        className={`font-sans tabular-nums shrink-0 ${
                          isOverLimit ? 'text-[#BE123C] font-semibold' : 'text-[#64748B] font-medium'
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
                          className="pt-3 mt-1 border-t border-[#EDF2F7] space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="h-5 w-5 rounded-md bg-[#7C3AED]/[0.08] text-[#7C3AED] flex items-center justify-center shrink-0">
                                <Hash strokeWidth={1.75} className="h-3 w-3" />
                              </span>
                              <span className="text-xs font-semibold text-[#0F172A] truncate">
                                แฮชแท็กกำลังมาแรง
                              </span>
                              {trendingHashtags.length > 0 && (
                                <Badge variant="primary" className="px-1.5 py-0 text-[10px] tabular-nums shrink-0">
                                  {trendingHashtags.length} คำ
                                </Badge>
                              )}
                            </div>

                            <button
                              type="button"
                              data-testid="generate-trending-hashtags-btn"
                              disabled={hashtagsLoading || Boolean(aiConfigWarning)}
                              onClick={() => void handleGenerateTrendingHashtags()}
                              className="min-h-[32px] px-2.5 rounded-lg bg-[#7C3AED]/[0.08] hover:bg-[#7C3AED]/[0.14] text-[#7C3AED] border border-[#7C3AED]/20 text-[11px] font-semibold inline-flex items-center gap-1.5 active:scale-[0.985] transition-all cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed shrink-0"
                            >
                              {hashtagsLoading ? (
                                <Loader2 strokeWidth={1.75} className="h-3.5 w-3.5 animate-spin shrink-0" />
                              ) : (
                                <Sparkles strokeWidth={1.75} className="h-3.5 w-3.5 shrink-0" />
                              )}
                              <span>
                                {trendingHashtags.length > 0 ? 'สร้างชุดใหม่' : 'สร้างแฮชแท็กฮิต'}
                              </span>
                            </button>
                          </div>

                          {/* Quick inline product topic field when Step 3 productInfo is still empty */}
                          {productInfo.trim().length < 2 && trendingHashtags.length === 0 && (
                            <div className="flex items-center gap-1.5">
                              <Input
                                id="trending-hashtag-topic"
                                type="text"
                                surface="subtle"
                                value={productInfo}
                                onChange={(e) => {
                                  setProductInfo(e.target.value);
                                  if (hashtagsError) setHashtagsError(null);
                                }}
                                placeholder="ระบุสินค้าสั้นๆ เช่น เซรั่มผิวใส 30ml หรือ กาแฟดริปคั่วกลาง..."
                                className="h-9 text-xs"
                              />
                            </div>
                          )}

                          {hashtagsError && (
                            <p role="alert" className="text-[11px] text-[#BE123C] break-words">
                              {hashtagsError}
                            </p>
                          )}

                          {trendingHashtags.length > 0 && (
                            <div className="space-y-2.5">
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
                                      className={`min-h-[30px] px-2.5 rounded-md text-[11px] font-medium inline-flex items-center gap-1 border transition-all duration-150 active:scale-[0.985] cursor-pointer ${
                                        alreadyAdded
                                          ? 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]'
                                          : 'bg-[#EFF1F4]/70 text-[#334155] border-[#E7EAF0] hover:bg-[#7C3AED]/[0.08] hover:text-[#7C3AED] hover:border-[#7C3AED]/25'
                                      }`}
                                    >
                                      {alreadyAdded ? (
                                        <Check strokeWidth={2} className="h-3 w-3 shrink-0" />
                                      ) : (
                                        <Plus strokeWidth={2} className="h-3 w-3 shrink-0 text-[#7C3AED]" />
                                      )}
                                      <span>{item.tag}</span>
                                    </button>
                                  );
                                })}
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-[11px] text-[#64748B]">
                                  แตะแต่ละแท็กเพื่อเพิ่มทีละคำ หรือเพิ่มทั้งชุดลงแท็บที่เลือก
                                </span>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant={allTrendingAdded ? 'secondary' : 'default'}
                                  data-testid="append-all-trending-hashtags-btn"
                                  disabled={allTrendingAdded}
                                  onClick={() =>
                                    handleAppendTrendingHashtags(
                                      trendingHashtags.map((item) => item.tag)
                                    )
                                  }
                                  className={
                                    allTrendingAdded
                                      ? 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0] opacity-100'
                                      : ''
                                  }
                                >
                                  {allTrendingAdded ? (
                                    <>
                                      <Check strokeWidth={1.75} className="h-3.5 w-3.5 shrink-0" />
                                      <span>เพิ่มครบลงแท็บ {PLATFORM_LABEL[activeTab]} แล้ว</span>
                                    </>
                                  ) : (
                                    <>
                                      <Plus strokeWidth={1.75} className="h-3.5 w-3.5 shrink-0" />
                                      <span className="tabular-nums">
                                        เพิ่มทั้งหมดลงแท็บ {PLATFORM_LABEL[activeTab]} (
                                        {remainingTags.length})
                                      </span>
                                    </>
                                  )}
                                </Button>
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
          <Card
            aria-label="โหมดการเผยแพร่โพสต์"
            data-testid="step5-schedule-card"
            className="p-4 sm:p-5 space-y-3"
          >
            {/* 2-Way Segmented Switch: โพสต์ทันที vs ตั้งเวลาล่วงหน้า */}
            <div
              role="tablist"
              aria-label="เลือกโหมดเวลาเผยแพร่"
              className="bg-[#EFF1F4] p-1 rounded-lg grid grid-cols-2 gap-1 border border-[#E7EAF0]/70"
            >
              <button
                type="button"
                role="tab"
                aria-selected={publishMode === 'immediate'}
                onClick={() => setPublishMode('immediate')}
                className={`min-h-[38px] px-3 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-all duration-150 cursor-pointer ${
                  publishMode === 'immediate'
                    ? 'bg-white text-[#0F172A] shadow-[0_1px_2px_rgba(10,37,64,0.06)]'
                    : 'text-[#334155] hover:text-[#0F172A]'
                }`}
              >
                <Send strokeWidth={1.75} className={`h-3.5 w-3.5 shrink-0 ${publishMode === 'immediate' ? 'text-[#7C3AED]' : 'text-[#64748B]'}`} />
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
                className={`min-h-[38px] px-3 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-all duration-150 cursor-pointer ${
                  publishMode === 'schedule'
                    ? 'bg-white text-[#0F172A] shadow-[0_1px_2px_rgba(10,37,64,0.06)]'
                    : 'text-[#334155] hover:text-[#0F172A]'
                }`}
              >
                <CalendarClock strokeWidth={1.75} className={`h-3.5 w-3.5 shrink-0 ${publishMode === 'schedule' ? 'text-[#7C3AED]' : 'text-[#64748B]'}`} />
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
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <div className="pt-1 space-y-2.5">
                    <div className="relative flex items-center min-h-[44px] px-3.5 rounded-lg border border-[#7C3AED]/30 bg-[#7C3AED]/[0.04] focus-within:border-[#7C3AED] focus-within:ring-2 focus-within:ring-[#7C3AED]/20 transition-all">
                      <CalendarClock
                        strokeWidth={1.75}
                        className="h-4 w-4 text-[#7C3AED] shrink-0 mr-2.5 pointer-events-none"
                      />
                      <span
                        aria-hidden="true"
                        className={`text-xs sm:text-sm font-sans tabular-nums truncate flex-1 min-w-0 pointer-events-none ${
                          scheduleDateTime ? 'text-[#0F172A] font-semibold' : 'text-[#64748B]'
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
                      <span className="text-[11px] text-[#64748B] mr-1">เวลาไทย UTC+7:</span>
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
                          className="min-h-[30px] px-2.5 rounded-md bg-[#EFF1F4] hover:bg-[#7C3AED]/[0.08] text-[#334155] hover:text-[#7C3AED] text-[11px] font-medium transition-colors cursor-pointer tabular-nums"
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
                className="rounded-lg border border-[#FECDD3] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#BE123C] flex items-start gap-2 break-words"
              >
                <AlertTriangle strokeWidth={1.75} className="h-4 w-4 shrink-0 mt-0.5" />
                <span className="min-w-0 flex-1">{formError}</span>
              </div>
            )}
          </Card>

          {/* =================================================================
              STICKY BOTTOM ACTION BAR (Floating cleanly above Mobile Bottom Nav)
          ================================================================= */}
          <div
            data-testid="composer-sticky-action-bar"
            className="fixed bottom-16 inset-x-0 z-30 bg-[#F7F8FA]/92 backdrop-blur-md border-t border-[#E7EAF0] px-4 py-2.5 lg:static lg:bg-transparent lg:backdrop-blur-none lg:border-0 lg:p-0"
          >
            <div className="flex items-center gap-2.5 max-w-5xl mx-auto">
              {/* Secondary Draft Button */}
              <Button
                type="button"
                variant="secondary"
                disabled={submitting}
                onClick={() => handleRequestSubmit('draft')}
                className="shrink-0 text-xs font-semibold"
              >
                <Save strokeWidth={1.75} className="h-4 w-4 text-[#334155] shrink-0" />
                <span>ฉบับร่าง</span>
              </Button>

              {/* Single Adaptive Primary CTA */}
              <Button
                type="button"
                disabled={submitting || selectedAccounts.length === 0}
                onClick={() =>
                  handleRequestSubmit(publishMode === 'schedule' ? 'schedule' : 'now')
                }
                className="flex-1 font-semibold"
              >
                {submitting ? (
                  <Loader2 strokeWidth={1.75} className="h-4 w-4 animate-spin shrink-0" />
                ) : publishMode === 'schedule' ? (
                  <CalendarClock strokeWidth={1.75} className="h-4 w-4 shrink-0" />
                ) : (
                  <Send strokeWidth={1.75} className="h-4 w-4 shrink-0" />
                )}
                <span className="truncate tabular-nums">
                  {publishMode === 'schedule'
                    ? `ยืนยันตั้งเวลา (${selectedAccounts.length} ช่องทาง)`
                    : `โพสต์ทันที (${selectedAccounts.length} ช่องทาง)`}
                </span>
              </Button>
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
          className="fixed inset-0 z-50 bg-[#0F172A]/40 backdrop-blur-[3px] flex items-center justify-center p-3 sm:p-4"
        >
          <div className="max-w-md w-full max-h-[90dvh] overflow-y-auto stripe-popover p-5 sm:p-6 space-y-4 sm:space-y-5">
            <div className="flex items-start justify-between gap-2.5">
              <div className="flex items-start gap-3 min-w-0">
                <div className="h-10 w-10 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] text-[#B45309] flex items-center justify-center shrink-0">
                  <AlertTriangle strokeWidth={1.75} className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h3
                    id="line-confirm-title"
                    className="text-sm sm:text-base font-semibold text-[#0F172A]"
                  >
                    ยืนยันการส่งข้อความ LINE OA Broadcast
                  </h3>
                  <p className="text-xs sm:text-sm text-[#334155] mt-1 leading-relaxed break-words">
                    โพสต์นี้จะส่งไปยัง{' '}
                    <span className="font-semibold text-[#0F172A]">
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
                className="h-9 w-9 -mr-1.5 -mt-1 rounded-lg flex items-center justify-center text-[#64748B] hover:text-[#0F172A] hover:bg-[#EFF1F4] cursor-pointer shrink-0"
              >
                <X strokeWidth={1.75} className="h-4 w-4" />
              </button>
            </div>

            {lineAccount && lineAccount.quotaLimit > 0 && (
              <div className="rounded-lg bg-[#EFF1F4] border border-[#E7EAF0] px-3.5 py-2.5 text-xs text-[#334155] flex flex-wrap items-center justify-between gap-2">
                <span>โควต้า LINE OA คงเหลือปัจจุบัน</span>
                <span className="font-sans tabular-nums font-semibold text-[#0F172A]">
                  {Math.max(0, lineAccount.quotaLimit - lineAccount.quotaUsed).toLocaleString()} /{' '}
                  {lineAccount.quotaLimit.toLocaleString()} ข้อความ
                </span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setPendingLineConfirmMode(null)}
              >
                ยกเลิก
              </Button>
              <Button
                type="button"
                disabled={submitting}
                onClick={() => void executeSubmit(pendingLineConfirmMode)}
                className="font-semibold"
              >
                {submitting && (
                  <Loader2 strokeWidth={1.75} className="h-4 w-4 animate-spin shrink-0" />
                )}
                <span className="truncate">
                  ยืนยัน{pendingLineConfirmMode === 'schedule' ? 'ตั้งเวลาโพสต์' : 'โพสต์และส่ง LINE'}
                </span>
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
