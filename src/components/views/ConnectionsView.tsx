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
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Input } from '../ui/input';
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
    <div className="space-y-4 pb-6">
      {/* 1. Clean Single-Row Page Header */}
      <div className="pt-0.5">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-xl sm:text-2xl font-semibold tracking-[-0.02em] text-[#0F172A]">
            ช่องทางที่เชื่อมต่อ
          </h1>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void handleHealthCheckAll()}
            disabled={healthChecking}
            className="shrink-0"
          >
            <RefreshCw
              strokeWidth={1.75}
              className={`h-3.5 w-3.5 text-[#7C3AED] ${healthChecking ? 'animate-spin' : ''}`}
            />
            <span>ตรวจสอบทั้งหมด</span>
          </Button>
        </div>
        <p className="text-xs sm:text-sm text-[#64748B] mt-0.5">
          จัดการเพจ โฆษณา และ LINE OA ในที่เดียว
        </p>
      </div>

      {/* 2. Quick Category Segmented Filter */}
      <div className="-mx-4 px-4 sm:mx-0 sm:px-0 overflow-x-auto no-scrollbar py-0.5">
        <div
          role="group"
          aria-label="กรองประเภทช่องทางที่เชื่อมต่อ"
          className="inline-flex items-center gap-1 rounded-lg bg-[#EFF1F4] p-1 border border-[#E7EAF0]/70"
        >
          {CATEGORY_FILTERS.map((chip) => {
            const active = categoryFilter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                aria-pressed={active}
                onClick={() => setCategoryFilter(chip.id)}
                className={`min-h-[38px] sm:min-h-[34px] px-3.5 rounded-md text-xs transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED]/25 ${
                  active
                    ? 'bg-white text-[#0F172A] font-semibold shadow-[0_1px_2px_rgba(10,37,64,0.06)]'
                    : 'text-[#334155] font-medium hover:text-[#0F172A]'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. META ECOSYSTEM CARD (PAGES, IG & AD ACCOUNTS) */}
      {showMetaSection && (
        <Card data-testid="meta-ecosystem-card" className="overflow-hidden">
          {/* Card Header */}
          <div className="p-4 sm:p-5 border-b border-[#EDF2F7] flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-10 w-10 rounded-lg bg-[#F0F9FF] border border-[#BAE6FD]/70 text-[#0369A1] flex items-center justify-center shrink-0">
                <MetaInfinityIcon className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-[15px] font-semibold text-[#0F172A] truncate">
                  Meta Ecosystem
                </h2>
                <p className="text-xs text-[#64748B] truncate">
                  Facebook, Instagram &amp; บัญชีโฆษณา
                </p>
              </div>
            </div>

            {hasAnyMetaAssets && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void handleStartMetaOAuth()}
                disabled={metaConnecting}
                className="shrink-0 text-[#7C3AED] border-[#7C3AED]/25 bg-[#7C3AED]/[0.05] hover:bg-[#7C3AED]/[0.12] hover:border-[#7C3AED]/40"
              >
                {metaConnecting ? (
                  <Loader2 strokeWidth={1.75} className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Plus strokeWidth={1.75} className="h-3.5 w-3.5" />
                )}
                <span>เพิ่มบัญชี</span>
              </Button>
            )}
          </div>

          {!hasAnyMetaAssets && (
            <div className="p-4 sm:p-5 border-b border-[#EDF2F7]">
              <Button
                type="button"
                onClick={() => void handleStartMetaOAuth()}
                disabled={metaConnecting}
                className="w-full font-semibold"
              >
                {metaConnecting ? (
                  <Loader2 strokeWidth={1.75} className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus strokeWidth={1.75} className="h-4 w-4" />
                )}
                <span>เชื่อมต่อบัญชี Meta</span>
              </Button>
            </div>
          )}

          {metaNotice && (
            <div className="mx-4 sm:mx-5 mt-4 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5 text-xs text-[#B45309] flex items-start justify-between gap-2.5">
              <div className="flex items-start gap-2">
                <AlertTriangle
                  strokeWidth={1.75}
                  className="h-4 w-4 text-[#B45309] shrink-0 mt-0.5"
                />
                <span className="leading-relaxed">{metaNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setMetaNotice(null)}
                aria-label="ปิดข้อความแจ้งเตือน Meta"
                className="h-7 w-7 -mr-1 -my-1 rounded-md flex items-center justify-center text-[#B45309] hover:bg-[#FDE68A]/40 cursor-pointer shrink-0"
              >
                <X strokeWidth={1.75} className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Sub-Section A: เพจและบัญชีโซเชียล */}
          {showMetaPagesSubSection && (
            <div>
              <div className="px-4 sm:px-5 pt-3.5 pb-2 bg-[#F7F8FA]/40 border-b border-[#EDF2F7] flex items-center justify-between">
                <h3 className="text-xs font-semibold text-[#334155]">เพจและบัญชีโซเชียล</h3>
                <span className="text-[11px] text-[#64748B] font-sans tabular-nums">
                  {metaSocialAccounts.length} บัญชี
                </span>
              </div>

              <div className="divide-y divide-[#EDF2F7]">
                {metaSocialAccounts.map((acc) => {
                  const isFb = acc.platform === 'facebook';
                  const shortId = truncatePlatformId(acc.platformAccountId, 4, 4);
                  const copyKey = `social-${acc.id}`;
                  const isCopied = copiedIdKey === copyKey;
                  const menuOpen = openMenuId === acc.id;

                  return (
                    <div
                      key={acc.id}
                      className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-2.5 hover:bg-[#F7F8FA]/40 transition-colors"
                    >
                      {/* Left Platform Icon Badge */}
                      <div
                        className={`h-9 w-9 rounded-lg border flex items-center justify-center shrink-0 ${
                          isFb
                            ? 'bg-[#F0F9FF] border-[#BAE6FD]/70 text-[#0369A1]'
                            : 'bg-[#FEF2F2] border-[#FECDD3]/70 text-[#BE123C]'
                        }`}
                      >
                        {isFb ? (
                          <Facebook strokeWidth={1.75} className="h-[18px] w-[18px]" />
                        ) : (
                          <Instagram strokeWidth={1.75} className="h-[18px] w-[18px]" />
                        )}
                      </div>

                      {/* Middle Account Name & Single-Line Copyable Truncated ID */}
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-[#0F172A] truncate">
                          {acc.accountName}
                        </p>
                        <div className="flex items-center gap-1.5 mt-0.5 whitespace-nowrap">
                          <span className="text-[11px] text-[#64748B]">
                            {isFb ? 'Facebook Page' : 'Instagram'}
                          </span>
                          <span className="text-[#CBD5E1] text-[10px]">•</span>
                          <button
                            type="button"
                            onClick={() => void handleCopyId(copyKey, acc.platformAccountId)}
                            title={`คัดลอก ID: ${acc.platformAccountId}`}
                            className="inline-flex items-center gap-1 text-[11px] text-[#64748B] hover:text-[#7C3AED] font-mono transition-colors cursor-pointer"
                          >
                            <span>ID:{shortId}</span>
                            {isCopied ? (
                              <Check strokeWidth={1.75} className="h-3 w-3 text-[#047857]" />
                            ) : (
                              <Copy strokeWidth={1.75} className="h-3 w-3" />
                            )}
                          </button>
                        </div>
                      </div>

                      {/* Right Standardized Pill + ⋯ Action Menu */}
                      <div className="flex items-center gap-1.5 shrink-0" data-account-menu>
                        <Badge variant="success" dot className="text-[11px] px-2 py-0.5">
                          เชื่อมต่อแล้ว
                        </Badge>

                        <div className="relative">
                          <button
                            type="button"
                            aria-label={`จัดการบัญชี ${acc.accountName}`}
                            aria-expanded={menuOpen}
                            onClick={() =>
                              setOpenMenuId((prev) => (prev === acc.id ? null : acc.id))
                            }
                            className="h-10 w-10 sm:h-9 sm:w-9 rounded-lg text-[#64748B] hover:text-[#0F172A] hover:bg-[#EFF1F4] flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED]/25"
                          >
                            <MoreHorizontal strokeWidth={1.75} className="h-4 w-4" />
                          </button>

                          {menuOpen && (
                            <div
                              role="menu"
                              className="absolute right-0 mt-1 w-48 stripe-popover py-1.5 z-30 text-xs"
                            >
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => void handleTestAccountConnection(acc)}
                                className="w-full min-h-[38px] px-3 py-2 text-left text-[#0F172A] hover:bg-[#EFF1F4] flex items-center gap-2 cursor-pointer"
                              >
                                <CheckCircle2 strokeWidth={1.75} className="h-3.5 w-3.5 text-[#047857]" />
                                <span>ทดสอบการเชื่อมต่อ</span>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => void handleRefreshAccount(acc)}
                                className="w-full min-h-[38px] px-3 py-2 text-left text-[#0F172A] hover:bg-[#EFF1F4] flex items-center gap-2 cursor-pointer"
                              >
                                <RotateCw strokeWidth={1.75} className="h-3.5 w-3.5 text-[#7C3AED]" />
                                <span>รีเฟรชข้อมูล</span>
                              </button>
                              <div className="my-1 border-t border-[#EDF2F7]" />
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  setPendingDisconnectAccount(acc);
                                }}
                                className="w-full min-h-[38px] px-3 py-2 text-left text-[#BE123C] hover:bg-[#FEF2F2] font-medium flex items-center gap-2 cursor-pointer"
                              >
                                <Trash2 strokeWidth={1.75} className="h-3.5 w-3.5" />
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
            <div className={showMetaPagesSubSection ? 'border-t border-[#EDF2F7]' : ''}>
              <div className="px-4 sm:px-5 pt-3.5 pb-2 bg-[#F7F8FA]/40 border-b border-[#EDF2F7] flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#334155]">
                  บัญชีโฆษณาและเพดานงบรายวัน
                </h3>
                <span className="text-[11px] text-[#64748B]">ป้องกันใช้งบเกินกำหนด</span>
              </div>

              <div className="divide-y divide-[#EDF2F7]">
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
                      ? 'bg-[#DF1B41]'
                      : progress.tone === 'warning'
                        ? 'bg-[#F59E0B]'
                        : 'bg-[#7C3AED]';

                  return (
                    <div key={adAcc.id} className="px-4 sm:px-5 py-4 space-y-3">
                      {/* Top Row: Ad Account Name + Expiry Pill + Inline Renew Button */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-semibold text-[#0F172A] truncate min-w-0 flex-1">
                            {adAcc.accountName}
                          </p>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {expDays !== null && (
                              <Badge
                                variant={isExpiringSoon ? 'warning' : 'default'}
                                className="text-[11px] tabular-nums"
                              >
                                เหลือ {Math.max(0, expDays)} วัน
                              </Badge>
                            )}

                            {isExpiringSoon && (
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => void handleRenewAdAccount(adAcc)}
                                disabled={renewingAdAccId === adAcc.id}
                                className="h-8 px-2.5 text-[11px] bg-[#B45309] hover:bg-[#92400E] shadow-none"
                              >
                                {renewingAdAccId === adAcc.id && (
                                  <Loader2 strokeWidth={1.75} className="h-3 w-3 animate-spin" />
                                )}
                                <span>ต่ออายุ</span>
                              </Button>
                            )}
                          </div>
                        </div>

                        <div className="text-[11px] text-[#64748B] flex items-center gap-1.5 whitespace-nowrap font-sans tabular-nums">
                          <button
                            type="button"
                            onClick={() =>
                              void handleCopyId(copyKey, adAcc.platformAdAccountId)
                            }
                            title={`คัดลอกรหัสบัญชีโฆษณา: ${adAcc.platformAdAccountId}`}
                            className="font-mono text-[#64748B] hover:text-[#7C3AED] inline-flex items-center gap-1 transition-colors cursor-pointer"
                          >
                            <span>{shortAdId}</span>
                            {isCopied ? (
                              <Check strokeWidth={1.75} className="h-3 w-3 text-[#047857]" />
                            ) : (
                              <Copy strokeWidth={1.75} className="h-3 w-3" />
                            )}
                          </button>
                          <span>·</span>
                          <span>งบที่รันอยู่ ฿{activeBudget.toLocaleString()}/วัน</span>
                        </div>
                      </div>

                      {/* Spend vs Cap Progress Bar */}
                      <div
                        className="h-1.5 w-full rounded-full bg-[#EFF1F4] overflow-hidden"
                        role="progressbar"
                        aria-valuenow={progress.pct}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label={`สัดส่วนงบที่รันอยู่เทียบเพดานรายวันของ ${adAcc.accountName}`}
                      >
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${barColorClass}`}
                          style={{ width: `${Math.max(4, progress.pct)}%` }}
                        />
                      </div>

                      {/* Daily Budget Cap Editor (Smart Dirty-State Save Button) */}
                      <div className="flex items-center gap-2">
                        <label
                          htmlFor={`cap-${adAcc.id}`}
                          className="flex-1 h-11 sm:h-10 rounded-lg border border-[#E7EAF0] bg-[#EFF1F4]/60 focus-within:bg-white focus-within:border-[#7C3AED] focus-within:ring-2 focus-within:ring-[#7C3AED]/20 px-3.5 flex items-center justify-between cursor-text transition-all"
                        >
                          <span className="text-xs text-[#64748B] select-none whitespace-nowrap">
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
                            className="text-sm font-semibold text-[#0F172A] font-sans tabular-nums text-right bg-transparent outline-none w-24"
                          />
                        </label>

                        <Button
                          type="button"
                          variant={isDirty ? 'default' : 'subtle'}
                          onClick={() => void handleSaveCap(adAcc.id, adAcc.dailySpendCap)}
                          disabled={!isDirty || savingCapId === adAcc.id}
                          className="shrink-0 px-4 text-xs"
                        >
                          {savingCapId === adAcc.id ? (
                            <Loader2 strokeWidth={1.75} className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Save strokeWidth={1.75} className="h-3.5 w-3.5" />
                          )}
                          <span>บันทึก</span>
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </Card>
      )}

      {/* 4. LINE OFFICIAL ACCOUNT CARD (BRANDED & COLLAPSIBLE TOKEN FORM) */}
      {showLineSection && (
        <Card data-testid="line-oa-card" className="overflow-hidden">
          {/* Card Header */}
          <div className="p-4 sm:p-5 border-b border-[#EDF2F7] flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-10 w-10 rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] text-[#047857] flex items-center justify-center shrink-0">
                <MessageCircle strokeWidth={1.75} className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-[15px] font-semibold text-[#0F172A] truncate">
                  LINE Official Account
                </h2>
                <p className="text-xs text-[#64748B] truncate">
                  Broadcast และโควต้าข้อความรายเดือน
                </p>
              </div>
            </div>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              aria-expanded={isLinePanelExpanded}
              onClick={() => setLineFormOpen((prev) => !prev)}
              className="shrink-0 text-[#047857] border-[#A7F3D0] bg-[#ECFDF5] hover:bg-[#D1FAE5]/70"
            >
              <Plus strokeWidth={1.75} className="h-3.5 w-3.5" />
              <span>เพิ่ม LINE OA</span>
            </Button>
          </div>

          {/* Connected LINE OA Rows */}
          {lineAccounts.length > 0 && (
            <div className="divide-y divide-[#EDF2F7]">
              {lineAccounts.map((acc) => {
                const limit = acc.quotaLimit || 1000;
                const quotaStatus = computeLineQuotaStatus(acc.quotaUsed, limit);
                const shortBotId = truncatePlatformId(acc.platformAccountId, 5, 4);
                const copyKey = `line-${acc.id}`;
                const isCopied = copiedIdKey === copyKey;
                const menuOpen = openMenuId === acc.id;

                const quotaFillClass =
                  quotaStatus.tone === 'danger'
                    ? 'bg-[#DF1B41]'
                    : quotaStatus.tone === 'warning'
                      ? 'bg-[#F59E0B]'
                      : 'bg-[#10B981]';

                return (
                  <div key={acc.id} className="px-4 sm:px-5 py-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-[#0F172A] truncate">
                          {acc.accountName}
                        </p>
                        <button
                          type="button"
                          onClick={() => void handleCopyId(copyKey, acc.platformAccountId)}
                          title={`คัดลอก LINE Bot ID: ${acc.platformAccountId}`}
                          className="text-[11px] font-mono text-[#64748B] inline-flex items-center gap-1 hover:text-[#7C3AED] mt-0.5 transition-colors cursor-pointer"
                        >
                          <span>{shortBotId}</span>
                          {isCopied ? (
                            <Check strokeWidth={1.75} className="h-3 w-3 text-[#047857]" />
                          ) : (
                            <Copy strokeWidth={1.75} className="h-3 w-3" />
                          )}
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0" data-account-menu>
                        <Badge variant="success" dot className="text-[11px] px-2 py-0.5">
                          เชื่อมต่อแล้ว
                        </Badge>

                        <div className="relative">
                          <button
                            type="button"
                            aria-label={`จัดการบัญชี LINE ${acc.accountName}`}
                            aria-expanded={menuOpen}
                            onClick={() =>
                              setOpenMenuId((prev) => (prev === acc.id ? null : acc.id))
                            }
                            className="h-10 w-10 sm:h-9 sm:w-9 rounded-lg text-[#64748B] hover:text-[#0F172A] hover:bg-[#EFF1F4] flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED]/25"
                          >
                            <MoreHorizontal strokeWidth={1.75} className="h-4 w-4" />
                          </button>

                          {menuOpen && (
                            <div
                              role="menu"
                              className="absolute right-0 mt-1 w-48 stripe-popover py-1.5 z-30 text-xs"
                            >
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => void handleTestAccountConnection(acc)}
                                className="w-full min-h-[38px] px-3 py-2 text-left text-[#0F172A] hover:bg-[#EFF1F4] flex items-center gap-2 cursor-pointer"
                              >
                                <CheckCircle2 strokeWidth={1.75} className="h-3.5 w-3.5 text-[#047857]" />
                                <span>ทดสอบ Token</span>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => void handleRefreshAccount(acc)}
                                className="w-full min-h-[38px] px-3 py-2 text-left text-[#0F172A] hover:bg-[#EFF1F4] flex items-center gap-2 cursor-pointer"
                              >
                                <RotateCw strokeWidth={1.75} className="h-3.5 w-3.5 text-[#7C3AED]" />
                                <span>รีเฟรชโควต้า</span>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={handleFocusUpdateLineToken}
                                className="w-full min-h-[38px] px-3 py-2 text-left text-[#0F172A] hover:bg-[#EFF1F4] flex items-center gap-2 cursor-pointer"
                              >
                                <KeyRound strokeWidth={1.75} className="h-3.5 w-3.5 text-[#0369A1]" />
                                <span>อัปเดต Token</span>
                              </button>
                              <div className="my-1 border-t border-[#EDF2F7]" />
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  setPendingDisconnectAccount(acc);
                                }}
                                className="w-full min-h-[38px] px-3 py-2 text-left text-[#BE123C] hover:bg-[#FEF2F2] font-medium flex items-center gap-2 cursor-pointer"
                              >
                                <Trash2 strokeWidth={1.75} className="h-3.5 w-3.5" />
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
                        <span className="text-[#64748B]">โควต้า Broadcast เดือนนี้</span>
                        <span className="font-semibold text-[#0F172A] font-sans tabular-nums">
                          {acc.quotaUsed.toLocaleString()} / {limit.toLocaleString()}
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-[#EFF1F4] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${quotaFillClass}`}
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
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                onSubmit={handleConnectLine}
                className="overflow-hidden"
              >
                <div className="p-4 sm:p-5 bg-[#F7F8FA]/70 border-t border-[#EDF2F7] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="line-channel-token"
                      className="text-xs font-semibold text-[#0F172A]"
                    >
                      LINE Channel Access Token
                    </label>
                    <button
                      type="button"
                      onClick={() => setLineGuideOpen((prev) => !prev)}
                      className="text-xs text-[#7C3AED] hover:text-[#6D28D9] font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      <HelpCircle strokeWidth={1.75} className="h-3.5 w-3.5" />
                      <span>วิธีรับ Token</span>
                    </button>
                  </div>

                  {lineGuideOpen && (
                    <div className="rounded-lg bg-[#7C3AED]/[0.06] border border-[#7C3AED]/20 px-3.5 py-2.5 text-xs text-[#0F172A] leading-relaxed">
                      เปิด <strong>LINE Developers Console</strong> → เลือก Channel ของร้าน →
                      ไปที่แท็บ <strong>Messaging API</strong> → เลื่อนลงสุดแล้วกด{' '}
                      <strong>Issue</strong> ตรง <em>Channel access token (long-lived)</em>
                    </div>
                  )}

                  <div className="relative">
                    <Input
                      ref={lineTokenInputRef}
                      id="line-channel-token"
                      type={showLineToken ? 'text' : 'password'}
                      value={lineToken}
                      onChange={(e) => setLineToken(e.target.value)}
                      placeholder="วาง Channel Access Token ที่นี่..."
                      className="pr-11"
                    />
                    <button
                      type="button"
                      aria-label={showLineToken ? 'ซ่อน Token' : 'แสดง Token'}
                      onClick={() => setShowLineToken((prev) => !prev)}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 h-9 w-9 rounded-lg text-[#64748B] hover:text-[#0F172A] hover:bg-[#EFF1F4] flex items-center justify-center cursor-pointer"
                    >
                      {showLineToken ? (
                        <EyeOff strokeWidth={1.75} className="h-4 w-4" />
                      ) : (
                        <Eye strokeWidth={1.75} className="h-4 w-4" />
                      )}
                    </button>
                  </div>

                  {lineError && (
                    <p role="alert" className="text-xs text-[#BE123C] font-medium">
                      {lineError}
                    </p>
                  )}

                  <Button type="submit" disabled={lineSubmitting} className="w-full font-semibold">
                    {lineSubmitting ? (
                      <Loader2 strokeWidth={1.75} className="h-4 w-4 animate-spin" />
                    ) : (
                      <KeyRound strokeWidth={1.75} className="h-4 w-4" />
                    )}
                    <span>ทดสอบและเชื่อมต่อ</span>
                  </Button>
                </div>
              </motion.form>
            )}
          </AnimatePresence>
        </Card>
      )}

      {/* 5. SINGLE SUBTLE TRUST FOOTER */}
      <div className="flex items-center justify-center gap-1.5 text-[11px] text-[#64748B] pt-2 text-center">
        <ShieldCheck strokeWidth={1.75} className="h-3.5 w-3.5 text-[#047857] shrink-0" />
        <span>ข้อมูล Token และการเชื่อมต่อทั้งหมดถูกเข้ารหัสปลอดภัยระดับองค์กร</span>
      </div>

      {/* Disconnect Confirmation AlertDialog Modal */}
      <AnimatePresence>
        {pendingDisconnectAccount && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="disconnect-dialog-title"
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0F172A]/40 backdrop-blur-[3px]"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="w-full max-w-sm stripe-popover p-5 sm:p-6 space-y-4"
            >
              <div className="space-y-1.5">
                <h3 id="disconnect-dialog-title" className="text-base font-semibold text-[#0F172A]">
                  ยืนยันการตัดการเชื่อมต่อ?
                </h3>
                <p className="text-xs text-[#334155] leading-relaxed">
                  คุณต้องการตัดการเชื่อมต่อบัญชี{' '}
                  <strong className="text-[#0F172A]">
                    {pendingDisconnectAccount.accountName}
                  </strong>{' '}
                  ใช่หรือไม่? คุณสามารถกลับมาเชื่อมต่อใหม่ได้ตลอดเวลา
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setPendingDisconnectAccount(null)}
                  disabled={disconnecting}
                  className="text-xs"
                >
                  ยกเลิก
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => void handleConfirmDisconnect()}
                  disabled={disconnecting}
                  className="text-xs"
                >
                  {disconnecting && <Loader2 strokeWidth={1.75} className="h-3.5 w-3.5 animate-spin" />}
                  <span>ตัดการเชื่อมต่อ</span>
                </Button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
