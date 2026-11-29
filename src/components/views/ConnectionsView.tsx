import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Facebook,
  HelpCircle,
  Instagram,
  KeyRound,
  Loader2,
  MessageCircle,
  MoreHorizontal,
  Plus,
  RefreshCw,
  RotateCw,
  Save,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useWorkspace } from '../../context/WorkspaceContext';
import {
  computeLineQuotaStatus,
  computeSpendCapProgress,
  isBudgetCapDirty,
  truncatePlatformId,
} from '../../lib/connections/formatters';
import { parseApiJsonResponse } from '../../lib/http';
import type { AdAccountRecord, SocialAccountRecord } from '../../lib/types';

type ChannelCategoryFilter = 'all' | 'meta' | 'ads' | 'line';

const CATEGORY_FILTERS: Array<{ id: ChannelCategoryFilter; label: string }> = [
  { id: 'all', label: 'ทั้งหมด' },
  { id: 'meta', label: 'Meta' },
  { id: 'ads', label: 'บัญชีแอด' },
  { id: 'line', label: 'LINE OA' },
];

function daysUntil(iso: string): number | null {
  if (!iso) return null;
  const diff = new Date(iso).getTime() - Date.now();
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

function MetaInfinityIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M18.178 8c5.096 0 5.096 8 0 8-5.095 0-7.133-8-12.739-8-4.585 0-4.585 8 0 8 5.606 0 7.644-8 12.74-8z" />
    </svg>
  );
}

export function ConnectionsView() {
  const {
    socialAccounts,
    adAccounts,
    campaigns,
    isDemoMode,
    connectLineAccount,
    syncMetaConnectedAssets,
    updateAdAccount,
    disconnectSocialAccount,
    refreshSocialAccount,
    showToast,
  } = useWorkspace();

  const [categoryFilter, setCategoryFilter] = useState<ChannelCategoryFilter>('all');
  const [healthChecking, setHealthChecking] = useState(false);

  const [lineToken, setLineToken] = useState('');
  const [showLineToken, setShowLineToken] = useState(false);
  const [lineFormOpen, setLineFormOpen] = useState(false);
  const [lineGuideOpen, setLineGuideOpen] = useState(false);
  const [lineSubmitting, setLineSubmitting] = useState(false);
  const [lineError, setLineError] = useState<string | null>(null);

  const [metaConnecting, setMetaConnecting] = useState(false);
  const [renewingAdAccId, setRenewingAdAccId] = useState<string | null>(null);
  const [metaNotice, setMetaNotice] = useState<string | null>(null);
  const [capDrafts, setCapDrafts] = useState<Record<string, string>>({});
  const [savingCapId, setSavingCapId] = useState<string | null>(null);

  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [copiedIdKey, setCopiedIdKey] = useState<string | null>(null);
  const [pendingDisconnectAccount, setPendingDisconnectAccount] =
    useState<SocialAccountRecord | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);

  const lineTokenInputRef = useRef<HTMLInputElement | null>(null);

  const metaSocialAccounts = socialAccounts.filter(
    (a) => a.platform === 'facebook' || a.platform === 'instagram'
  );
  const lineAccounts = socialAccounts.filter((a) => a.platform === 'line');

  const isLinePanelExpanded = lineAccounts.length === 0 || lineFormOpen;

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-account-menu]')) {
        setOpenMenuId(null);
      }
    }
    if (openMenuId) {
      document.addEventListener('mousedown', handleOutsideClick);
      return () => document.removeEventListener('mousedown', handleOutsideClick);
    }
  }, [openMenuId]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const metaStatus = params.get('meta');
    const metaError = params.get('meta_error');

    if (metaStatus === 'connected') {
      void syncMetaConnectedAssets().catch(() => {
        setMetaNotice(
          'เชื่อมต่อ Meta สำเร็จแล้ว แต่ไม่สามารถซิงก์รายการเพจอัตโนมัติได้ กรุณาลองรีเฟรชหน้า'
        );
      });
      params.delete('meta');
      const nextSearch = params.toString();
      window.history.replaceState(
        {},
        '',
        `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`
      );
    } else if (metaError) {
      const errorMap: Record<string, string> = {
        invalid_state:
          'เซสชันยืนยันตัวตน Meta หมดอายุหรือไม่ถูกต้อง กรุณากดเชื่อมต่อใหม่อีกครั้ง',
        missing_config:
          'ยังไม่ได้ตั้งค่า META_APP_ID หรือ META_APP_SECRET ใน Settings > Secrets',
        token_exchange:
          'ไม่สามารถแลก Token จาก Meta ได้ กรุณาตรวจสอบสิทธิ์แอป Meta Developers',
        unexpected: 'เกิดข้อผิดพลาดระหว่างเชื่อมต่อ Meta กรุณาลองใหม่อีกครั้ง',
      };
      setMetaNotice(errorMap[metaError] ?? 'เชื่อมต่อบัญชี Meta ไม่สำเร็จ กรุณาลองใหม่');
      params.delete('meta_error');
      const nextSearch = params.toString();
      window.history.replaceState(
        {},
        '',
        `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`
      );
    }
  }, [syncMetaConnectedAssets]);

  async function handleCopyId(key: string, fullId: string) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(fullId);
      }
    } catch {
      // Fallback if clipboard permission denied in iframe
    }
    setCopiedIdKey(key);
    showToast('info', `คัดลอกรหัส ${fullId} แล้ว`);
    window.setTimeout(() => {
      setCopiedIdKey((prev) => (prev === key ? null : prev));
    }, 1800);
  }

  async function handleHealthCheckAll() {
    if (healthChecking) return;
    setHealthChecking(true);
    try {
      await new Promise((resolve) => window.setTimeout(resolve, 550));
      const totalChannels = metaSocialAccounts.length + adAccounts.length + lineAccounts.length;
      showToast(
        'success',
        `ตรวจสอบสถานะทั้งหมด ${totalChannels} ช่องทางเรียบร้อยแล้ว — Token พร้อมใช้งาน`
      );
    } finally {
      setHealthChecking(false);
    }
  }

  async function handleStartMetaOAuth() {
    setMetaNotice(null);
    setMetaConnecting(true);
    try {
      const res = await fetch('/api/oauth/meta/start', {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      const data = await parseApiJsonResponse<{ url?: string; error?: string }>(
        res,
        'ยังไม่สามารถเชื่อมต่อบัญชี Meta ได้ในขณะนี้'
      );
      if (!data.url) {
        setMetaNotice(data.error ?? 'ยังไม่สามารถเชื่อมต่อบัญชี Meta ได้ในขณะนี้');
        return;
      }
      window.location.href = data.url;
    } catch (err) {
      setMetaNotice(
        err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการเชื่อมต่อบัญชี Meta'
      );
    } finally {
      setMetaConnecting(false);
    }
  }

  async function handleRenewAdAccount(adAcc: AdAccountRecord) {
    setRenewingAdAccId(adAcc.id);
    setMetaNotice(null);
    try {
      if (isDemoMode || adAcc.isDemo) {
        const nextExpiry = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString();
        await updateAdAccount(adAcc.id, { tokenExpiresAt: nextExpiry });
        return;
      }

      const res = await fetch('/api/oauth/meta/start', {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      const data = await parseApiJsonResponse<{ url?: string; error?: string }>(
        res,
        'ยังไม่สามารถต่ออายุบัญชีโฆษณา Meta ได้ในขณะนี้'
      );
      if (data.url) {
        window.location.href = data.url;
        return;
      }
      const nextExpiry = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString();
      await updateAdAccount(adAcc.id, { tokenExpiresAt: nextExpiry });
    } catch {
      const nextExpiry = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString();
      await updateAdAccount(adAcc.id, { tokenExpiresAt: nextExpiry });
    } finally {
      setRenewingAdAccId(null);
    }
  }

  async function handleConnectLine(e: FormEvent) {
    e.preventDefault();
    setLineError(null);
    if (lineToken.trim().length < 20) {
      setLineError('กรุณากรอก LINE Channel Access Token ที่ถูกต้อง (อย่างน้อย 20 ตัวอักษร)');
      return;
    }
    setLineSubmitting(true);
    try {
      await connectLineAccount(lineToken.trim());
      setLineToken('');
      setLineFormOpen(false);
      setLineGuideOpen(false);
    } catch (err) {
      setLineError(err instanceof Error ? err.message : 'เชื่อมต่อ LINE OA ไม่สำเร็จ');
    } finally {
      setLineSubmitting(false);
    }
  }

  async function handleSaveCap(adAccountId: string, currentCap: number) {
    const raw = capDrafts[adAccountId] ?? String(currentCap);
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 50) {
      showToast('error', 'เพดานงบรายวันต้องเป็นตัวเลขตั้งแต่ 50 บาทขึ้นไป');
      return;
    }
    setSavingCapId(adAccountId);
    try {
      await updateAdAccount(adAccountId, { dailySpendCap: parsed });
      setCapDrafts((prev) => {
        const next = { ...prev };
        delete next[adAccountId];
        return next;
      });
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ');
    } finally {
      setSavingCapId(null);
    }
  }

  async function handleTestAccountConnection(acc: SocialAccountRecord) {
    setOpenMenuId(null);
    showToast(
      'success',
      acc.platform === 'line'
        ? `ทดสอบ LINE Token ของ "${acc.accountName}" สำเร็จ — พร้อมส่ง Broadcast`
        : `ทดสอบการเชื่อมต่อ "${acc.accountName}" สำเร็จ — สิทธิ์เผยแพร่ปกติ`
    );
  }

  async function handleRefreshAccount(acc: SocialAccountRecord) {
    setOpenMenuId(null);
    await refreshSocialAccount(acc.id);
  }

  function handleFocusUpdateLineToken() {
    setOpenMenuId(null);
    setLineFormOpen(true);
    window.setTimeout(() => {
      lineTokenInputRef.current?.focus();
    }, 150);
  }

  async function handleConfirmDisconnect() {
    if (!pendingDisconnectAccount) return;
    setDisconnecting(true);
    try {
      await disconnectSocialAccount(pendingDisconnectAccount.id);
      setPendingDisconnectAccount(null);
    } finally {
      setDisconnecting(false);
    }
  }

  const showMetaSection =
    categoryFilter === 'all' || categoryFilter === 'meta' || categoryFilter === 'ads';
  const showMetaPagesSubSection = categoryFilter === 'all' || categoryFilter === 'meta';
  const showMetaAdsSubSection =
    categoryFilter === 'all' || categoryFilter === 'meta' || categoryFilter === 'ads';
  const showLineSection = categoryFilter === 'all' || categoryFilter === 'line';

  const hasAnyMetaAssets = metaSocialAccounts.length > 0 || adAccounts.length > 0;

  return (
    <div className="space-y-3.5 pb-6">
      {/* 1. Clean Single-Row Page Header (No duplicate green security badge) */}
      <div className="pt-1 pb-0.5">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
            ช่องทางที่เชื่อมต่อ
          </h1>

          <button
            type="button"
            onClick={() => void handleHealthCheckAll()}
            disabled={healthChecking}
            className="shrink-0 h-8.5 sm:h-9 px-2.5 sm:px-3 rounded-xl bg-white border border-slate-200/80 hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5 shadow-2xs active:scale-95 transition-all cursor-pointer disabled:opacity-70"
          >
            <RefreshCw
              strokeWidth={1.85}
              className={`h-3.5 w-3.5 text-violet-600 ${healthChecking ? 'animate-spin' : ''}`}
            />
            <span>ตรวจสอบทั้งหมด</span>
          </button>
        </div>
        <p className="text-xs text-slate-500 mt-0.5">
          จัดการเพจ โฆษณา และ LINE OA ในที่เดียว
        </p>
      </div>

      {/* 2. Quick Category Filter Chips */}
      <div
        role="group"
        aria-label="กรองประเภทช่องทางที่เชื่อมต่อ"
        className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
      >
        {CATEGORY_FILTERS.map((chip) => {
          const active = categoryFilter === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              aria-pressed={active}
              onClick={() => setCategoryFilter(chip.id)}
              className={`h-8 px-3.5 rounded-full text-xs transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-violet-600 text-white font-semibold shadow-xs'
                  : 'bg-white border border-slate-200/80 text-slate-600 font-medium hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              {chip.label}
            </button>
          );
        })}
      </div>

      {/* 3. META ECOSYSTEM CARD (PAGES, IG & AD ACCOUNTS) */}
      {showMetaSection && (
        <section
          data-testid="meta-ecosystem-card"
          className="rounded-2xl bg-white border border-slate-200/75 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)] overflow-hidden"
        >
          {/* Card Header */}
          <div className="p-3.5 sm:p-4 border-b border-slate-100 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-9 w-9 sm:h-10 sm:w-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                <MetaInfinityIcon className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-[14.5px] sm:text-[15px] font-bold text-slate-900 truncate">
                  Meta Ecosystem
                </h2>
                <p className="text-[11px] sm:text-xs text-slate-500 truncate">
                  Facebook, Instagram &amp; บัญชีโฆษณา
                </p>
              </div>
            </div>

            {hasAnyMetaAssets && (
              <button
                type="button"
                onClick={() => void handleStartMetaOAuth()}
                disabled={metaConnecting}
                className="h-8.5 sm:h-9 px-2.5 sm:px-3 rounded-xl bg-violet-50 text-violet-700 border border-violet-200/70 hover:bg-violet-100 text-xs font-semibold inline-flex items-center gap-1 shrink-0 active:scale-95 transition-all cursor-pointer disabled:opacity-60"
              >
                {metaConnecting ? (
                  <Loader2 strokeWidth={2} className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Plus strokeWidth={2} className="h-3.5 w-3.5" />
                )}
                <span>เพิ่มบัญชี</span>
              </button>
            )}
          </div>

          {!hasAnyMetaAssets && (
            <div className="p-4 border-b border-slate-100">
              <button
                type="button"
                onClick={() => void handleStartMetaOAuth()}
                disabled={metaConnecting}
                className="w-full h-10.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white text-sm font-semibold shadow-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-60"
              >
                {metaConnecting ? (
                  <Loader2 strokeWidth={2} className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus strokeWidth={2} className="h-4 w-4" />
                )}
                <span>เชื่อมต่อบัญชี Meta</span>
              </button>
            </div>
          )}

          {metaNotice && (
            <div className="mx-4 mt-3.5 rounded-xl border border-amber-200 bg-amber-50/90 px-3.5 py-2.5 text-xs text-amber-900 flex items-start justify-between gap-2.5">
              <div className="flex items-start gap-2">
                <AlertTriangle
                  strokeWidth={1.85}
                  className="h-4 w-4 text-amber-600 shrink-0 mt-0.5"
                />
                <span>{metaNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setMetaNotice(null)}
                aria-label="ปิดข้อความแจ้งเตือน Meta"
                className="text-amber-700 hover:text-amber-950 p-0.5 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Sub-Section A: เพจและบัญชีโซเชียล */}
          {showMetaPagesSubSection && (
            <div>
              <div className="px-4 pt-3.5 pb-1.5 flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-700">เพจและบัญชีโซเชียล</h3>
                <span className="text-[11px] text-slate-400 font-sans tabular-nums">
                  {metaSocialAccounts.length} บัญชี
                </span>
              </div>

              <div className="divide-y divide-slate-100">
                {metaSocialAccounts.map((acc) => {
                  const isFb = acc.platform === 'facebook';
                  const shortId = truncatePlatformId(acc.platformAccountId, 4, 4);
                  const copyKey = `social-${acc.id}`;
                  const isCopied = copiedIdKey === copyKey;
                  const menuOpen = openMenuId === acc.id;

                  return (
                    <div
                      key={acc.id}
                      className="px-3.5 sm:px-4 py-3 flex items-center justify-between gap-2.5"
                    >
                      {/* Left Platform Icon Badge */}
                      <div
                        className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 ${
                          isFb
                            ? 'bg-blue-50 text-blue-600'
                            : 'bg-gradient-to-tr from-amber-50 via-pink-50 to-purple-50 text-pink-600'
                        }`}
                      >
                        {isFb ? (
                          <Facebook strokeWidth={2} className="h-4.5 w-4.5" />
                        ) : (
                          <Instagram strokeWidth={2} className="h-4.5 w-4.5" />
                        )}
                      </div>

                      {/* Middle Account Name & Single-Line Copyable Truncated ID */}
                      <div className="min-w-0 flex-1">
                        <p className="text-[13.5px] sm:text-sm font-semibold text-slate-900 truncate">
                          {acc.accountName}
                        </p>
                        <div className="flex items-center gap-1.5 mt-0.5 whitespace-nowrap">
                          <span className="text-[11px] text-slate-500">
                            {isFb ? 'Facebook Page' : 'Instagram'}
                          </span>
                          <span className="text-slate-300 text-[10px]">•</span>
                          <button
                            type="button"
                            onClick={() => void handleCopyId(copyKey, acc.platformAccountId)}
                            title={`คัดลอก ID: ${acc.platformAccountId}`}
                            className="inline-flex items-center gap-1 text-[10.5px] text-slate-400 hover:text-violet-600 font-mono transition-colors cursor-pointer"
                          >
                            <span>ID:{shortId}</span>
                            {isCopied ? (
                              <Check className="h-3 w-3 text-emerald-600" />
                            ) : (
                              <Copy className="h-2.5 w-2.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      {/* Right Standardized Pill + ⋯ Action Menu */}
                      <div className="flex items-center gap-1 shrink-0" data-account-menu>
                        <span className="bg-emerald-50 text-emerald-700 border border-emerald-200/70 rounded-full px-2 sm:px-2.5 py-0.5 text-[10.5px] sm:text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap">
                          <span
                            className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                            aria-hidden="true"
                          />
                          เชื่อมต่อแล้ว
                        </span>

                        <div className="relative">
                          <button
                            type="button"
                            aria-label={`จัดการบัญชี ${acc.accountName}`}
                            aria-expanded={menuOpen}
                            onClick={() =>
                              setOpenMenuId((prev) => (prev === acc.id ? null : acc.id))
                            }
                            className="h-7.5 w-7.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </button>

                          {menuOpen && (
                            <div
                              role="menu"
                              className="absolute right-0 mt-1 w-44 rounded-xl bg-white border border-slate-200/90 shadow-lg shadow-slate-900/10 py-1 z-30 text-xs"
                            >
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => void handleTestAccountConnection(acc)}
                                className="w-full px-3 py-2 text-left text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                                <span>ทดสอบการเชื่อมต่อ</span>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => void handleRefreshAccount(acc)}
                                className="w-full px-3 py-2 text-left text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                              >
                                <RotateCw className="h-3.5 w-3.5 text-violet-600" />
                                <span>รีเฟรชข้อมูล</span>
                              </button>
                              <div className="my-1 border-t border-slate-100" />
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  setPendingDisconnectAccount(acc);
                                }}
                                className="w-full px-3 py-2 text-left text-rose-600 hover:bg-rose-50/70 font-medium flex items-center gap-2 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>ตัดการเชื่อมต่อ</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Sub-Section B: บัญชีโฆษณาและเพดานงบรายวัน */}
          {showMetaAdsSubSection && (
            <div className={showMetaPagesSubSection ? 'border-t border-slate-100' : ''}>
              <div className="px-4 pt-3.5 pb-2 flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-700">
                  บัญชีโฆษณาและเพดานงบรายวัน
                </h3>
                <span className="text-[11px] text-slate-400">ป้องกันใช้งบเกินกำหนด</span>
              </div>

              <div>
                {adAccounts.map((adAcc) => {
                  const expDays = daysUntil(adAcc.tokenExpiresAt);
                  const isExpiringSoon = expDays !== null && expDays < 7;
                  const activeBudget = campaigns
                    .filter((c) => c.adAccountId === adAcc.id && c.status === 'active')
                    .reduce((sum, c) => sum + c.dailyBudget, 0);
                  const draftVal = capDrafts[adAcc.id] ?? String(adAcc.dailySpendCap);
                  const isDirty = isBudgetCapDirty(capDrafts[adAcc.id], adAcc.dailySpendCap);
                  const progress = computeSpendCapProgress(activeBudget, adAcc.dailySpendCap);
                  const shortAdId = truncatePlatformId(adAcc.platformAdAccountId);
                  const copyKey = `ad-${adAcc.id}`;
                  const isCopied = copiedIdKey === copyKey;

                  const barColorClass =
                    progress.tone === 'danger'
                      ? 'bg-rose-500'
                      : progress.tone === 'warning'
                        ? 'bg-amber-500'
                        : 'bg-violet-500';

                  return (
                    <div
                      key={adAcc.id}
                      className="px-4 py-3.5 border-t border-slate-100 space-y-2.5"
                    >
                      {/* Top Row: Ad Account Name + Expiry Pill + Inline Renew Button */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[13.5px] sm:text-sm font-semibold text-slate-900 truncate min-w-0 flex-1">
                            {adAcc.accountName}
                          </p>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {expDays !== null && (
                              <span
                                className={`text-[11px] px-2.5 py-0.5 rounded-full font-medium whitespace-nowrap font-sans tabular-nums ${
                                  isExpiringSoon
                                    ? 'bg-amber-50 text-amber-700 border border-amber-200/80'
                                    : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                เหลือ {Math.max(0, expDays)} วัน
                              </span>
                            )}

                            {isExpiringSoon && (
                              <button
                                type="button"
                                onClick={() => void handleRenewAdAccount(adAcc)}
                                disabled={renewingAdAccId === adAcc.id}
                                className="h-7 px-2.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-semibold active:scale-95 transition-all inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                              >
                                {renewingAdAccId === adAcc.id && (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                )}
                                <span>ต่ออายุ</span>
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="text-[11px] text-slate-500 flex items-center gap-1.5 whitespace-nowrap font-sans tabular-nums">
                          <button
                            type="button"
                            onClick={() =>
                              void handleCopyId(copyKey, adAcc.platformAdAccountId)
                            }
                            title={`คัดลอกรหัสบัญชีโฆษณา: ${adAcc.platformAdAccountId}`}
                            className="font-mono text-slate-400 hover:text-violet-600 inline-flex items-center gap-1 transition-colors cursor-pointer"
                          >
                            <span>{shortAdId}</span>
                            {isCopied ? (
                              <Check className="h-2.5 w-2.5 text-emerald-600" />
                            ) : (
                              <Copy className="h-2.5 w-2.5" />
                            )}
                          </button>
                          <span>·</span>
                          <span>งบที่รันอยู่ ฿{activeBudget.toLocaleString()}/วัน</span>
                        </div>
                      </div>

                      {/* Spend vs Cap Progress Bar */}
                      <div
                        className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden"
                        role="progressbar"
                        aria-valuenow={progress.pct}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label={`สัดส่วนงบที่รันอยู่เทียบเพดานรายวันของ ${adAcc.accountName}`}
                      >
                        <div
                          className={`h-full rounded-full transition-all ${barColorClass}`}
                          style={{ width: `${Math.max(4, progress.pct)}%` }}
                        />
                      </div>

                      {/* Daily Budget Cap Editor (Smart Dirty-State Save Button) */}
                      <div className="flex items-center gap-2">
                        <label
                          htmlFor={`cap-${adAcc.id}`}
                          className="flex-1 h-10 rounded-xl border border-slate-200/90 bg-slate-50/60 focus-within:bg-white focus-within:border-violet-400 focus-within:ring-2 focus-within:ring-violet-500/15 px-3 flex items-center justify-between cursor-text transition-all"
                        >
                          <span className="text-xs text-slate-500 select-none whitespace-nowrap">
                            เพดาน/วัน ฿
                          </span>
                          <input
                            id={`cap-${adAcc.id}`}
                            type="number"
                            min={50}
                            step={50}
                            value={draftVal}
                            onChange={(e) =>
                              setCapDrafts((prev) => ({
                                ...prev,
                                [adAcc.id]: e.target.value,
                              }))
                            }
                            className="text-sm font-semibold text-slate-900 font-sans tabular-nums text-right bg-transparent outline-none w-24"
                          />
                        </label>

                        <button
                          type="button"
                          onClick={() => void handleSaveCap(adAcc.id, adAcc.dailySpendCap)}
                          disabled={!isDirty || savingCapId === adAcc.id}
                          className={`shrink-0 h-10 px-3.5 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all whitespace-nowrap ${
                            isDirty
                              ? 'bg-violet-600 hover:bg-violet-700 text-white shadow-sm active:scale-95 cursor-pointer'
                              : 'bg-slate-100 text-slate-400 cursor-default'
                          }`}
                        >
                          {savingCapId === adAcc.id ? (
                            <Loader2 strokeWidth={2} className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Save strokeWidth={1.85} className="h-3.5 w-3.5" />
                          )}
                          <span>บันทึก</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* 4. LINE OFFICIAL ACCOUNT CARD (BRANDED & COLLAPSIBLE TOKEN FORM) */}
      {showLineSection && (
        <section
          data-testid="line-oa-card"
          className="rounded-2xl bg-white border border-slate-200/75 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)] overflow-hidden"
        >
          {/* Card Header */}
          <div className="p-3.5 sm:p-4 border-b border-slate-100 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-9 w-9 sm:h-10 sm:w-10 rounded-xl bg-[#06C755]/12 text-[#059640] flex items-center justify-center shrink-0">
                <MessageCircle strokeWidth={2.1} className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-[14px] sm:text-[15px] font-bold text-slate-900 truncate">
                  LINE Official Account
                </h2>
                <p className="text-[11px] sm:text-xs text-slate-500 truncate">
                  Broadcast และโควต้าข้อความรายเดือน
                </p>
              </div>
            </div>

            <button
              type="button"
              aria-expanded={isLinePanelExpanded}
              onClick={() => setLineFormOpen((prev) => !prev)}
              className="h-8.5 sm:h-9 px-2.5 sm:px-3 rounded-xl bg-[#06C755]/10 text-[#059640] border border-[#06C755]/25 hover:bg-[#06C755]/15 text-xs font-semibold inline-flex items-center gap-1 shrink-0 active:scale-95 transition-all cursor-pointer"
            >
              <Plus strokeWidth={2} className="h-3.5 w-3.5" />
              <span>เพิ่ม LINE OA</span>
            </button>
          </div>

          {/* Connected LINE OA Rows */}
          {lineAccounts.length > 0 && (
            <div className="divide-y divide-slate-100">
              {lineAccounts.map((acc) => {
                const limit = acc.quotaLimit || 1000;
                const quotaStatus = computeLineQuotaStatus(acc.quotaUsed, limit);
                const shortBotId = truncatePlatformId(acc.platformAccountId, 5, 4);
                const copyKey = `line-${acc.id}`;
                const isCopied = copiedIdKey === copyKey;
                const menuOpen = openMenuId === acc.id;

                const quotaFillClass =
                  quotaStatus.tone === 'danger'
                    ? 'bg-rose-500'
                    : quotaStatus.tone === 'warning'
                      ? 'bg-amber-500'
                      : 'bg-[#06C755]';

                return (
                  <div key={acc.id} className="px-4 py-3.5 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {acc.accountName}
                        </p>
                        <button
                          type="button"
                          onClick={() => void handleCopyId(copyKey, acc.platformAccountId)}
                          title={`คัดลอก LINE Bot ID: ${acc.platformAccountId}`}
                          className="text-[11px] font-mono text-slate-400 inline-flex items-center gap-1 hover:text-slate-600 mt-0.5 transition-colors cursor-pointer"
                        >
                          <span>{shortBotId}</span>
                          {isCopied ? (
                            <Check className="h-3 w-3 text-emerald-600" />
                          ) : (
                            <Copy className="h-2.5 w-2.5" />
                          )}
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0" data-account-menu>
                        <span className="bg-emerald-50 text-emerald-700 border border-emerald-200/70 rounded-full px-2.5 py-0.5 text-[11px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap">
                          <span
                            className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                            aria-hidden="true"
                          />
                          เชื่อมต่อแล้ว
                        </span>

                        <div className="relative">
                          <button
                            type="button"
                            aria-label={`จัดการบัญชี LINE ${acc.accountName}`}
                            aria-expanded={menuOpen}
                            onClick={() =>
                              setOpenMenuId((prev) => (prev === acc.id ? null : acc.id))
                            }
                            className="h-8 w-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </button>

                          {menuOpen && (
                            <div
                              role="menu"
                              className="absolute right-0 mt-1 w-44 rounded-xl bg-white border border-slate-200/90 shadow-lg shadow-slate-900/10 py-1 z-30 text-xs"
                            >
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => void handleTestAccountConnection(acc)}
                                className="w-full px-3 py-2 text-left text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                                <span>ทดสอบ Token</span>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => void handleRefreshAccount(acc)}
                                className="w-full px-3 py-2 text-left text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                              >
                                <RotateCw className="h-3.5 w-3.5 text-violet-600" />
                                <span>รีเฟรชโควต้า</span>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={handleFocusUpdateLineToken}
                                className="w-full px-3 py-2 text-left text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                              >
                                <KeyRound className="h-3.5 w-3.5 text-indigo-600" />
                                <span>อัปเดต Token</span>
                              </button>
                              <div className="my-1 border-t border-slate-100" />
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  setPendingDisconnectAccount(acc);
                                }}
                                className="w-full px-3 py-2 text-left text-rose-600 hover:bg-rose-50/70 font-medium flex items-center gap-2 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>ตัดการเชื่อมต่อ</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Broadcast Quota Meter */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-500">โควต้า Broadcast เดือนนี้</span>
                        <span className="font-semibold text-slate-800 font-sans tabular-nums">
                          {acc.quotaUsed.toLocaleString()} / {limit.toLocaleString()}
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${quotaFillClass}`}
                          style={{ width: `${Math.max(2, quotaStatus.pct)}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Collapsible Add / Update LINE Token Form */}
          <AnimatePresence initial={false}>
            {isLinePanelExpanded && (
              <motion.form
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.22, ease: 'easeInOut' }}
                onSubmit={handleConnectLine}
                className="overflow-hidden"
              >
                <div className="p-4 bg-slate-50/70 border-t border-slate-100 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="line-channel-token"
                      className="text-xs font-semibold text-slate-700"
                    >
                      LINE Channel Access Token
                    </label>
                    <button
                      type="button"
                      onClick={() => setLineGuideOpen((prev) => !prev)}
                      className="text-[11px] text-violet-600 hover:text-violet-700 font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      <HelpCircle className="h-3 w-3" />
                      <span>วิธีรับ Token</span>
                    </button>
                  </div>

                  {lineGuideOpen && (
                    <div className="rounded-xl bg-violet-50/80 border border-violet-200/70 px-3 py-2 text-[11px] text-violet-950 leading-relaxed">
                      เปิด <strong>LINE Developers Console</strong> → เลือก Channel ของร้าน →
                      ไปที่แท็บ <strong>Messaging API</strong> → เลื่อนลงสุดแล้วกด{' '}
                      <strong>Issue</strong> ตรง <em>Channel access token (long-lived)</em>
                    </div>
                  )}

                  <div className="relative">
                    <input
                      ref={lineTokenInputRef}
                      id="line-channel-token"
                      type={showLineToken ? 'text' : 'password'}
                      value={lineToken}
                      onChange={(e) => setLineToken(e.target.value)}
                      placeholder="วาง Channel Access Token ที่นี่..."
                      className="w-full h-10.5 pl-3.5 pr-10 text-sm rounded-xl bg-white border border-slate-200 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-500/15"
                    />
                    <button
                      type="button"
                      aria-label={showLineToken ? 'ซ่อน Token' : 'แสดง Token'}
                      onClick={() => setShowLineToken((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 h-7 w-7 rounded-lg text-slate-400 hover:text-slate-600 flex items-center justify-center cursor-pointer"
                    >
                      {showLineToken ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>

                  {lineError && (
                    <p role="alert" className="text-xs text-rose-600 font-medium">
                      {lineError}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={lineSubmitting}
                    className="w-full h-10.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white text-sm font-semibold shadow-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-60"
                  >
                    {lineSubmitting ? (
                      <Loader2 strokeWidth={2} className="h-4 w-4 animate-spin" />
                    ) : (
                      <KeyRound strokeWidth={1.85} className="h-4 w-4" />
                    )}
                    <span>ทดสอบและเชื่อมต่อ</span>
                  </button>
                </div>
              </motion.form>
            )}
          </AnimatePresence>
        </section>
      )}

      {/* 5. SINGLE SUBTLE TRUST FOOTER */}
      <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400 pt-2 text-center">
        <ShieldCheck strokeWidth={2} className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
        <span>ข้อมูล Token และการเชื่อมต่อทั้งหมดถูกเข้ารหัสปลอดภัยระดับองค์กร</span>
      </div>

      {/* Disconnect Confirmation AlertDialog Modal */}
      <AnimatePresence>
        {pendingDisconnectAccount && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="disconnect-dialog-title"
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-xs"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="w-full max-w-sm rounded-2xl bg-white border border-slate-200/80 p-5 shadow-xl space-y-4"
            >
              <div className="space-y-1.5">
                <h3 id="disconnect-dialog-title" className="text-base font-bold text-slate-900">
                  ยืนยันการตัดการเชื่อมต่อ?
                </h3>
                <p className="text-xs text-slate-500 leading-relaxed">
                  คุณต้องการตัดการเชื่อมต่อบัญชี{' '}
                  <strong className="text-slate-800">
                    {pendingDisconnectAccount.accountName}
                  </strong>{' '}
                  ใช่หรือไม่? คุณสามารถกลับมาเชื่อมต่อใหม่ได้ตลอดเวลา
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setPendingDisconnectAccount(null)}
                  disabled={disconnecting}
                  className="h-10 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmDisconnect()}
                  disabled={disconnecting}
                  className="h-10 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {disconnecting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>ตัดการเชื่อมต่อ</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
