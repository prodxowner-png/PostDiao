import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  ImagePlus,
  Link2,
  Loader2,
  Save,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { apiFetch, parseApiJsonResponse } from '../../lib/http';
import { ApiHttpError, emitGeminiApiError } from '../../lib/ai/api-error';
import { SAMPLE_MEDIA_GALLERY } from '../../lib/seed';
import { createPostRequestSchema, PLATFORM_CHAR_LIMITS } from '../../lib/posts/validation';
import type {
  AppView,
  GeneratedCaptionsResult,
  MediaItem,
  SocialPlatform,
} from '../../lib/types';

interface ComposerViewProps {
  onNavigate: (view: AppView) => void;
}

const PLATFORM_LABEL: Record<SocialPlatform, string> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  line: 'LINE OA',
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

function formatScheduleDisplay(raw: string): string {
  if (!raw) return 'เลือกวันและเวลา (เวลาไทย)';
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

export function ComposerView({ onNavigate }: ComposerViewProps) {
  const { workspace, socialAccounts, publishPost, showToast, checkAccess, recordAiQuotaUsage } =
    useWorkspace();

  const activeAccounts = useMemo(
    () => socialAccounts.filter((a) => a.isActive),
    [socialAccounts]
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

  // AI Caption Adapter state
  const [productInfo, setProductInfo] = useState('');
  const [tone, setTone] = useState<'friendly' | 'professional' | 'urgent_promo' | 'storytelling'>(
    'friendly'
  );
  const [targetAudience, setTargetAudience] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiConfigWarning, setAiConfigWarning] = useState<string | null>(null);
  const [lineButtonLabel, setLineButtonLabel] = useState<string | null>(null);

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
        // Silent on abort or transient network error; request button handles errors directly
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

  function toggleAccount(id: string) {
    setSelectedAccountIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  async function handleGenerateAiCaptions() {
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

      setCaptions({
        facebook: fbFull,
        instagram: igFull,
        line: data.line_oa.message,
      });
      setLineButtonLabel(data.line_oa.button_label);
      await recordAiQuotaUsage();
      showToast('success', 'Gemini AI สร้างแคปชันแยกสไตล์ครบทั้ง 3 ช่องทางแล้ว');
    } catch (err) {
      const retryAction = () => {
        void handleGenerateAiCaptions();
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
    }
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
      captions.facebook.trim() || captions.instagram.trim() || captions.line.trim() || productInfo.trim();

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
    <div className="w-full max-w-full min-w-0 overflow-x-hidden space-y-4 sm:space-y-6 pb-4">
      <div className="min-w-0">
        <h1 className="text-lg sm:text-2xl font-semibold tracking-tight text-slate-900">
          สร้างโพสต์ใหม่
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 mt-0.5 leading-relaxed">
          เขียนครั้งเดียว ปรับสไตล์แยกแพลตฟอร์มด้วย AI และเผยแพร่ได้พร้อมกัน
        </p>
      </div>

      {/* 1. Target Account Selector — Full-width uniform rows */}
      <section className="w-full max-w-full min-w-0 bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] p-3.5 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <h2 className="text-sm font-semibold text-slate-900">1. ช่องทางเผยแพร่</h2>
          <span className="text-xs text-slate-500 font-sans tabular-nums">
            เลือกแล้ว {selectedAccounts.length} / {activeAccounts.length} ช่องทาง
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-2.5">
          {activeAccounts.map((acc) => {
            const selected = selectedAccountIds.includes(acc.id);
            return (
              <button
                key={acc.id}
                type="button"
                aria-pressed={selected}
                onClick={() => toggleAccount(acc.id)}
                className={`w-full min-w-0 min-h-[48px] flex items-center justify-between gap-2.5 px-3 sm:px-3.5 py-2.5 sm:py-3 rounded-xl border text-left transition-colors cursor-pointer ${
                  selected
                    ? 'border-indigo-300 bg-indigo-50/70 text-slate-900'
                    : 'border-slate-200/80 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-900 leading-tight truncate">
                    {PLATFORM_LABEL[acc.platform]}
                  </p>
                  <p className="text-xs text-slate-500 truncate mt-0.5">{acc.accountName}</p>
                </div>
                <span
                  className={`h-5 w-5 rounded-md flex items-center justify-center border shrink-0 transition-colors ${
                    selected
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'border-slate-300 bg-white'
                  }`}
                >
                  {selected && <Check strokeWidth={2.25} className="h-3.5 w-3.5" />}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-start min-w-0">
        {/* Left Column: 2. Media -> 3. Gemini AI */}
        <div className="lg:col-span-5 min-w-0 space-y-4 sm:space-y-6">
          {/* 2. Media Uploader */}
          <section className="w-full max-w-full min-w-0 bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] p-3.5 sm:p-5 space-y-3.5 sm:space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
              <h2 className="text-sm font-semibold text-slate-900 font-sans tabular-nums">
                2. สื่อและรูปภาพ ({media.length}/10)
              </h2>
              {includesInstagram && media.length === 0 && (
                <span className="text-[11px] font-medium text-amber-700">
                  IG ต้องแนบสื่อ 1 ไฟล์
                </span>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-2 min-w-0">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,video/mp4"
                multiple
                onChange={handleFileUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200/90 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0 whitespace-nowrap"
              >
                <ImagePlus strokeWidth={1.75} className="h-4 w-4 text-slate-600 shrink-0" />
                อัปโหลดไฟล์
              </button>

              <div className="w-full sm:flex-1 flex gap-1.5 min-w-0">
                <input
                  type="url"
                  aria-label="เพิ่มลิงก์รูปภาพหรือวิดีโอ"
                  value={mediaUrlInput}
                  onChange={(e) => setMediaUrlInput(e.target.value)}
                  placeholder="หรือวางลิงก์รูปภาพ (https://...)"
                  className="flex-1 w-full min-w-0 min-h-[44px] px-3 py-2 rounded-xl border border-slate-200/90 text-base sm:text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <button
                  type="button"
                  onClick={handleAddMediaUrl}
                  aria-label="เพิ่มลิงก์สื่อ"
                  className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-slate-200/90 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center justify-center cursor-pointer shrink-0"
                >
                  <Link2 strokeWidth={1.75} className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Quick-pick Studio Product Photos */}
            <div className="space-y-1.5 min-w-0">
              <p className="text-xs text-slate-500">เลือกจากคลังภาพสินค้าของร้าน</p>
              <div className="grid grid-cols-3 gap-2">
                {SAMPLE_MEDIA_GALLERY.map((sample) => (
                  <button
                    key={sample.url}
                    type="button"
                    onClick={() => {
                      setMedia((prev) =>
                        prev.some((m) => m.url === sample.url)
                          ? prev
                          : [...prev.slice(0, 9), { url: sample.url, type: sample.type }]
                      );
                      setFormError(null);
                    }}
                    className="group relative min-w-0 rounded-xl overflow-hidden border border-slate-200/80 hover:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer text-left"
                  >
                    <img
                      src={sample.url}
                      alt={sample.label}
                      referrerPolicy="no-referrer"
                      className="h-14 sm:h-16 w-full object-cover"
                    />
                    <span className="block px-1.5 py-1 text-[10px] text-slate-700 truncate bg-white">
                      {sample.label}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {media.length > 0 && (
              <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-100">
                {media.map((item, index) => (
                  <div
                    key={`${item.url}-${index}`}
                    className="relative min-w-0 rounded-xl overflow-hidden border border-slate-200/80 bg-slate-100"
                  >
                    <img
                      src={item.url}
                      alt={`สื่อที่แนบ ${index + 1}`}
                      referrerPolicy="no-referrer"
                      className="h-16 sm:h-20 w-full object-cover"
                    />
                    <button
                      type="button"
                      aria-label={`ลบสื่อที่ ${index + 1}`}
                      onClick={() => setMedia((prev) => prev.filter((_, i) => i !== index))}
                      className="absolute top-1 right-1 h-7 w-7 rounded-lg bg-slate-900/75 text-white flex items-center justify-center hover:bg-rose-600 cursor-pointer"
                    >
                      <Trash2 strokeWidth={1.75} className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 3. Gemini AI Caption Adapter Card (2% Signature AI Accent reserved here) */}
          <section className="w-full max-w-full min-w-0 rounded-2xl border border-indigo-200/70 bg-gradient-to-b from-indigo-50/40 to-white shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] p-3.5 sm:p-5 space-y-3.5 sm:space-y-4">
            <div className="space-y-0.5 min-w-0">
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Sparkles strokeWidth={1.75} className="h-4 w-4 text-[#7C3AED] shrink-0" />
                <span className="truncate">3. ช่วยเขียนด้วย Gemini AI</span>
              </h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                ระบุรายละเอียดสินค้าจริง ระบบจะปรับสไตล์แยกให้ทั้ง 3 ช่องทางโดยไม่แต่งราคาเพิ่ม
              </p>
            </div>

            <div className="space-y-3 min-w-0">
              <div className="space-y-1.5 min-w-0">
                <label htmlFor="ai-product-info" className="block text-xs font-medium text-slate-700">
                  รายละเอียดสินค้า / จุดเด่น / ราคาจริง
                </label>
                <textarea
                  id="ai-product-info"
                  rows={3}
                  value={productInfo}
                  onChange={(e) => setProductInfo(e.target.value)}
                  placeholder="เช่น เซรั่มยูคาลิปตัสและโสม 30ml ราคา 690 บาท ซึมไว เหมาะกับผิวแพ้ง่าย ส่งฟรีทั่วไทย..."
                  className="w-full max-w-full min-w-0 rounded-xl border border-slate-200/90 bg-white px-3 sm:px-3.5 py-2 sm:py-2.5 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3 min-w-0">
                <div className="space-y-1.5 min-w-0">
                  <label htmlFor="ai-tone" className="block text-xs font-medium text-slate-700">
                    โทนภาษา
                  </label>
                  <select
                    id="ai-tone"
                    value={tone}
                    onChange={(e) =>
                      setTone(
                        e.target.value as
                          | 'friendly'
                          | 'professional'
                          | 'urgent_promo'
                          | 'storytelling'
                      )
                    }
                    className="w-full max-w-full min-w-0 min-h-[44px] rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {TONE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5 min-w-0">
                  <label htmlFor="ai-audience" className="block text-xs font-medium text-slate-700">
                    กลุ่มเป้าหมาย (ไม่บังคับ)
                  </label>
                  <input
                    id="ai-audience"
                    type="text"
                    value={targetAudience}
                    onChange={(e) => setTargetAudience(e.target.value)}
                    placeholder="เช่น วัยทำงาน 25-38 ปี"
                    className="w-full max-w-full min-w-0 min-h-[44px] rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              {aiConfigWarning && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-amber-200/90 bg-amber-50/80 px-3 py-2.5 text-xs text-amber-800 break-words"
                >
                  <AlertTriangle strokeWidth={1.75} className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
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
                onClick={() => void handleGenerateAiCaptions()}
                disabled={aiLoading || Boolean(aiConfigWarning)}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-3.5 sm:px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold text-white bg-gradient-to-r from-[#1D4ED8] via-[#4F46E5] to-[#7C3AED] hover:opacity-95 transition-opacity cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap"
              >
                {aiLoading ? (
                  <>
                    <Loader2 strokeWidth={1.75} className="h-4 w-4 animate-spin shrink-0" />
                    <span className="truncate">กำลังให้ Gemini AI ปรับแคปชัน...</span>
                  </>
                ) : (
                  <>
                    <Sparkles strokeWidth={1.75} className="h-4 w-4 shrink-0" />
                    <span className="truncate">สร้างแคปชันด้วย Gemini AI</span>
                  </>
                )}
              </button>
            </div>
          </section>
        </div>

        {/* Right Column: 4. Per-Platform Caption Editor & Schedule/Action Bar */}
        <div className="lg:col-span-7 min-w-0 space-y-4 sm:space-y-5">
          <section className="w-full max-w-full min-w-0 bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] overflow-hidden">
            <div className="px-3.5 sm:px-5 pt-3.5 sm:pt-4 pb-3 sm:pb-3.5 border-b border-slate-100 space-y-2.5 sm:space-y-3 min-w-0">
              <h2 className="text-sm font-semibold text-slate-900">
                4. แคปชันรายแพลตฟอร์ม
              </h2>

              {/* Full-width 3-column segmented control */}
              <div
                role="tablist"
                aria-label="แท็บแคปชันแต่ละแพลตฟอร์ม"
                className="grid grid-cols-3 bg-slate-100/80 p-1 rounded-xl gap-1 min-w-0"
              >
                {(['facebook', 'instagram', 'line'] as const).map((plat) => {
                  const active = activeTab === plat;
                  return (
                    <button
                      key={plat}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveTab(plat)}
                      className={`min-h-[40px] sm:min-h-[36px] min-w-0 px-1.5 sm:px-2 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap truncate cursor-pointer ${
                        active
                          ? 'bg-white text-slate-900 shadow-xs font-semibold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {PLATFORM_LABEL[plat]}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="p-3.5 sm:p-5 space-y-3.5 sm:space-y-4 min-w-0">
              <div className="space-y-2 min-w-0">
                <label
                  htmlFor="platform-caption-textarea"
                  className="flex flex-wrap items-center justify-between gap-1 text-xs text-slate-500 min-w-0"
                >
                  <span className="truncate">ข้อความสำหรับ {PLATFORM_LABEL[activeTab]}</span>
                  <span
                    data-testid="caption-char-counter"
                    className={`font-sans tabular-nums tracking-tight shrink-0 ${
                      isOverLimit ? 'text-rose-600 font-semibold' : 'text-slate-600'
                    }`}
                  >
                    {activeCaption.length.toLocaleString()} / {maxChars.toLocaleString()} ตัวอักษร
                  </span>
                </label>

                <textarea
                  id="platform-caption-textarea"
                  rows={7}
                  value={activeCaption}
                  onChange={(e) =>
                    setCaptions((prev) => ({ ...prev, [activeTab]: e.target.value }))
                  }
                  placeholder={`พิมพ์หรือกดให้ Gemini AI ช่วยสร้างแคปชันสำหรับ ${PLATFORM_LABEL[activeTab]}...`}
                  className="w-full max-w-full min-w-0 rounded-xl border border-slate-200/90 px-3 sm:px-4 py-2.5 sm:py-3 text-base sm:text-sm text-slate-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />

                {activeTab === 'line' && lineButtonLabel && (
                  <p className="text-xs text-[#7C3AED] break-words">
                    ปุ่มแนะนำสำหรับ LINE OA: <span className="font-semibold">{lineButtonLabel}</span>
                  </p>
                )}
              </div>

              {/* Custom-styled Schedule Date/Time Container (never renders empty box on mobile) */}
              <div className="pt-3 border-t border-slate-100 space-y-1.5 min-w-0">
                <label
                  htmlFor="schedule-datetime"
                  className="block text-xs font-medium text-slate-700"
                >
                  ตั้งเวลาโพสต์ล่วงหน้า
                </label>
                <div className="relative flex items-center min-h-[44px] min-w-0 px-3 sm:px-3.5 rounded-xl border border-slate-200/90 bg-white focus-within:ring-2 focus-within:ring-indigo-500">
                  <CalendarClock
                    strokeWidth={1.75}
                    className="h-4 w-4 text-slate-500 shrink-0 mr-2 sm:mr-2.5 pointer-events-none"
                  />
                  <span
                    aria-hidden="true"
                    className={`text-xs sm:text-sm font-sans tabular-nums truncate flex-1 min-w-0 pointer-events-none ${
                      scheduleDateTime ? 'text-slate-900 font-medium' : 'text-slate-400'
                    }`}
                  >
                    {formatScheduleDisplay(scheduleDateTime)}
                  </span>
                  <input
                    id="schedule-datetime"
                    type="datetime-local"
                    value={scheduleDateTime}
                    onChange={(e) => setScheduleDateTime(e.target.value)}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  />
                </div>
              </div>

              {formError && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3 sm:px-4 py-2.5 sm:py-3 text-xs text-rose-700 flex items-start gap-2 break-words"
                >
                  <AlertTriangle strokeWidth={1.75} className="h-4 w-4 shrink-0 mt-0.5" />
                  <span className="min-w-0 flex-1">{formError}</span>
                </div>
              )}

              {/* Balanced Footer Actions: Row 1 (2-col Draft + Schedule), Row 2 (Full-width Obsidian Primary) */}
              <div className="pt-1 space-y-2 sm:space-y-2.5 min-w-0">
                <div className="grid grid-cols-2 gap-2 sm:gap-2.5 min-w-0">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleRequestSubmit('draft')}
                    className="min-h-[44px] min-w-0 inline-flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-200/90 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    <Save strokeWidth={1.75} className="h-4 w-4 text-slate-500 shrink-0" />
                    <span className="truncate">บันทึกฉบับร่าง</span>
                  </button>

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleRequestSubmit('schedule')}
                    className="min-h-[44px] min-w-0 inline-flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-medium text-indigo-700 bg-indigo-50/80 border border-indigo-200/70 hover:bg-indigo-100/70 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    <CalendarClock strokeWidth={1.75} className="h-4 w-4 shrink-0" />
                    <span className="truncate">ตั้งเวลาโพสต์</span>
                  </button>
                </div>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleRequestSubmit('now')}
                  className="w-full h-12 min-w-0 inline-flex items-center justify-center gap-2 px-4 sm:px-5 rounded-xl text-xs sm:text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-60 font-sans tabular-nums whitespace-nowrap"
                >
                  {submitting ? (
                    <Loader2 strokeWidth={1.75} className="h-4 w-4 animate-spin shrink-0" />
                  ) : (
                    <Send strokeWidth={1.75} className="h-4 w-4 shrink-0" />
                  )}
                  <span className="truncate">โพสต์ทันที ({selectedAccounts.length} ช่องทาง)</span>
                </button>
              </div>
            </div>
          </section>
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
                  <h3 id="line-confirm-title" className="text-sm sm:text-base font-semibold text-slate-900">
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
                className="min-h-[44px] inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                {submitting && <Loader2 strokeWidth={1.75} className="h-4 w-4 animate-spin shrink-0" />}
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
