import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  CreditCard,
  Crown,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  LayoutDashboard,
  Loader2,
  Lock,
  Megaphone,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Tag,
  Terminal,
  Trash2,
  Users,
  X,
  XCircle,
  Zap,
  ZoomIn,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { apiFetch, parseApiJsonResponse } from '../../lib/http';
import type { AppView } from '../../lib/types';
import type {
  AdminAiPromptRecord,
  AdminPaymentSlipRecord,
  AdminPlanRecord,
  AdminPostJobRecord,
  AdminProfileRecord,
  AdminPromoCodeRecord,
  AdminSecretCategory,
  AdminSystemSecretPublic,
  AdminSystemSettingRecord,
} from '../../lib/admin/store';
import type { AdminAuditLogEntry } from '../../lib/admin/audit';

export type AdminTabKey = 'home' | 'users' | 'studio' | 'settings';

interface OwnerAdminConsoleViewProps {
  initialTab?: AdminTabKey;
  onNavigate: (view: AppView) => void;
}

interface AdminBootstrapPayload {
  adminInfo: {
    isAdmin: boolean;
    email: string | null;
    isDemoAdmin: boolean;
    hasOwnerAdmin: boolean;
  };
  stats: {
    salesTodayThb: number;
    pendingSlipsCount: number;
    failedJobsCount: number;
    founderSeatsClaimed: number;
    founderMaxSeats: number;
    totalUsersCount: number;
  };
  profiles: AdminProfileRecord[];
  plans: AdminPlanRecord[];
  slips: AdminPaymentSlipRecord[];
  promoCodes: AdminPromoCodeRecord[];
  postJobs: AdminPostJobRecord[];
  aiPrompts: AdminAiPromptRecord[];
  systemSettings: AdminSystemSettingRecord[];
  secrets: AdminSystemSecretPublic[];
  auditLogs: AdminAuditLogEntry[];
}

function resolveTabFromPath(fallback?: AdminTabKey): AdminTabKey {
  if (typeof window === 'undefined') return fallback || 'home';
  const pathname = window.location.pathname.replace(/\/+$/, '');
  if (pathname === '/admin/users') return 'users';
  if (pathname === '/admin/studio') return 'studio';
  if (pathname === '/admin/settings') return 'settings';
  if (pathname === '/admin' || pathname === '/admin/payments') return fallback || 'home';
  return fallback || 'home';
}

function tabToPath(tab: AdminTabKey): string {
  if (tab === 'users') return '/admin/users';
  if (tab === 'studio') return '/admin/studio';
  if (tab === 'settings') return '/admin/settings';
  return '/admin';
}

function formatBangkokDateTime(iso: string | null | undefined): string {
  if (!iso) return '-';
  try {
    return new Intl.DateTimeFormat('th-TH', {
      timeZone: 'Asia/Bangkok',
      day: 'numeric',
      month: 'short',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function OwnerAdminConsoleView({
  initialTab,
  onNavigate,
}: OwnerAdminConsoleViewProps) {
  const { user, isDemoMode, showToast: pushToast } = useWorkspace();

  const [activeTab, setActiveTab] = useState<AdminTabKey>(() => resolveTabFromPath(initialTab));
  const [usersSubTab, setUsersSubTab] = useState<'users' | 'plans' | 'promos'>('users');
  const [studioSubTab, setStudioSubTab] = useState<'jobs' | 'prompts'>('jobs');

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [data, setData] = useState<AdminBootstrapPayload | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Search & filter state
  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<'all' | 'founder_pass' | 'pro' | 'suspended'>('all');
  const [jobFilter, setJobFilter] = useState<'all' | 'failed' | 'scheduled' | 'processing' | 'published'>('all');
  const [secretCategoryFilter, setSecretCategoryFilter] = useState<'all' | AdminSecretCategory>('all');

  // Slip Zoom & Reject Drawers
  const [zoomSlip, setZoomSlip] = useState<AdminPaymentSlipRecord | null>(null);
  const [rejectSlipTarget, setRejectSlipTarget] = useState<AdminPaymentSlipRecord | null>(null);
  const [rejectReasonInput, setRejectReasonInput] = useState('ยอดเงินหรือข้อมูลสลิปไม่ตรงกับแพ็กเกจที่เลือก');

  // Confirm Dialog state (1-step confirmation for destructive actions)
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    tone: 'danger' | 'primary';
    onConfirm: () => Promise<void>;
  } | null>(null);

  // User Drawer state (Create / Edit)
  const [userDrawer, setUserDrawer] = useState<{
    mode: 'create' | 'edit';
    record: Partial<AdminProfileRecord>;
  } | null>(null);

  // Plan Drawer state (Create / Edit)
  const [planDrawer, setPlanDrawer] = useState<{
    mode: 'create' | 'edit';
    record: Partial<AdminPlanRecord> & { featuresText?: string };
  } | null>(null);

  // Promo Drawer state (Create / Edit)
  const [promoDrawer, setPromoDrawer] = useState<{
    mode: 'create' | 'edit';
    record: Partial<AdminPromoCodeRecord>;
  } | null>(null);

  // Post Job Drawer state (Create / Edit / Inspect)
  const [jobDrawer, setJobDrawer] = useState<{
    mode: 'create' | 'edit';
    record: Partial<AdminPostJobRecord>;
  } | null>(null);

  // AI Prompt Drawer state (Create / Edit)
  const [promptDrawer, setPromptDrawer] = useState<{
    mode: 'create' | 'edit';
    record: Partial<AdminAiPromptRecord>;
  } | null>(null);

  // Secret Drawer state (Create / Edit)
  const [secretDrawer, setSecretDrawer] = useState<{
    mode: 'create' | 'edit';
    record: Partial<AdminSystemSecretPublic> & { plaintext_value?: string };
  } | null>(null);

  // Revealed secrets map with 15-second auto-hide timer
  const [revealedSecrets, setRevealedSecrets] = useState<
    Record<string, { plaintext: string; expiresAt: number }>
  >({});
  const revealTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  // Expanded Audit Log JSON Diff state
  const [expandedAuditId, setExpandedAuditId] = useState<string | null>(null);

  const getAuthHeaders = useCallback(async (): Promise<Record<string, string>> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (user && !isDemoMode) {
      const token = await user.getIdToken();
      headers.Authorization = `Bearer ${token}`;
    } else {
      headers['x-demo-mode'] = '1';
    }
    return headers;
  }, [user, isDemoMode]);

  const loadBootstrap = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      else setRefreshing(true);
      setErrorMsg(null);
      try {
        const headers = await getAuthHeaders();
        const res = await apiFetch('/api/admin/bootstrap', { headers });
        const json = await parseApiJsonResponse<AdminBootstrapPayload & { error?: string }>(
          res,
          'ไม่สามารถโหลดข้อมูลศูนย์ควบคุมระบบได้'
        );
        setData(json);
      } catch (err: any) {
        setErrorMsg(err?.message || 'ไม่สามารถเชื่อมต่อศูนย์ควบคุมระบบได้');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [getAuthHeaders]
  );

  useEffect(() => {
    void loadBootstrap(false);
  }, [loadBootstrap]);

  useEffect(() => {
    const timers = revealTimersRef.current;
    return () => {
      Object.values(timers).forEach(clearTimeout);
    };
  }, []);

  const handleSelectTab = (tab: AdminTabKey) => {
    setActiveTab(tab);
    const nextPath = tabToPath(tab);
    if (typeof window !== 'undefined' && window.location.pathname !== nextPath) {
      window.history.pushState({ view: 'admin_console', tab }, '', nextPath);
    }
  };

  // Helper to get setting JSON value
  const getSettingObj = useCallback(
    <T extends Record<string, any>>(key: string, fallback: T): T => {
      const found = data?.systemSettings.find((s) => s.key === key);
      if (!found || typeof found.value !== 'object' || found.value === null) {
        return fallback;
      }
      return { ...fallback, ...(found.value as T) };
    },
    [data?.systemSettings]
  );

  // 1. Claim Initial Owner Admin (Secure First-Owner Bootstrap)
  const handleClaimInitialOwner = async () => {
    setBusyKey('claim-owner');
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch('/api/admin/claim-owner', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          email: user?.email || 'b.b.thodsawat@gmail.com',
          fullName: user?.displayName || 'คุณทศวรรษ (Owner Admin)',
        }),
      });
      await parseApiJsonResponse(res, 'เคลมสิทธิ์ Owner Admin ไม่สำเร็จ');
      setData((prev) =>
        prev
          ? {
              ...prev,
              adminInfo: {
                ...prev.adminInfo,
                hasOwnerAdmin: true,
                isAdmin: true,
              },
            }
          : prev
      );
      pushToast('success', 'เคลมสิทธิ์ Owner Admin สำเร็จแล้ว');
      await loadBootstrap(true);
    } catch (err: any) {
      pushToast('error', err?.message || 'ไม่สามารถเคลมสิทธิ์ได้');
    } finally {
      setBusyKey(null);
    }
  };

  // 2. Atomic Slip Approval & Rejection
  const handleApproveSlip = async (slip: AdminPaymentSlipRecord) => {
    setBusyKey(`slip-approve-${slip.id}`);
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch(`/api/admin/payments/${encodeURIComponent(slip.id)}/approve`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'approve' }),
      });
      await parseApiJsonResponse(res, 'อนุมัติสลิปไม่สำเร็จ');
      pushToast(
        'success',
        `อนุมัติสลิป ฿${slip.amount_thb.toLocaleString()} (${slip.plan_name || slip.plan_id}) และอัปเกรดสิทธิ์เรียบร้อยแล้ว`
      );
      await loadBootstrap(true);
    } catch (err: any) {
      pushToast('error', err?.message || 'อนุมัติสลิปไม่สำเร็จ');
    } finally {
      setBusyKey(null);
    }
  };

  const handleConfirmRejectSlip = async () => {
    if (!rejectSlipTarget) return;
    setBusyKey(`slip-reject-${rejectSlipTarget.id}`);
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch(
        `/api/admin/payments/${encodeURIComponent(rejectSlipTarget.id)}/reject`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ reason: rejectReasonInput }),
        }
      );
      await parseApiJsonResponse(res, 'ปฏิเสธสลิปไม่สำเร็จ');
      pushToast('info', 'ปฏิเสธสลิปและบันทึกเหตุผลเรียบร้อยแล้ว');
      setRejectSlipTarget(null);
      await loadBootstrap(true);
    } catch (err: any) {
      pushToast('error', err?.message || 'ปฏิเสธสลิปไม่สำเร็จ');
    } finally {
      setBusyKey(null);
    }
  };

  // 3. Post Jobs 1-Tap Retry / Cancel / Save / Delete
  const handleRetryJob = async (job: AdminPostJobRecord) => {
    setBusyKey(`job-retry-${job.id}`);
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch(`/api/admin/post-jobs/${encodeURIComponent(job.id)}/retry`, {
        method: 'POST',
        headers,
      });
      await parseApiJsonResponse(res, 'สั่ง Retry คิวโพสต์ไม่สำเร็จ');
      pushToast('success', 'รีเซ็ตคิวโพสต์และส่งเข้าคิวทำงานใหม่เรียบร้อยแล้ว');
      await loadBootstrap(true);
    } catch (err: any) {
      pushToast('error', err?.message || 'สั่ง Retry คิวโพสต์ไม่สำเร็จ');
    } finally {
      setBusyKey(null);
    }
  };

  const handleCancelJob = async (job: AdminPostJobRecord) => {
    setBusyKey(`job-cancel-${job.id}`);
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch(`/api/admin/post-jobs/${encodeURIComponent(job.id)}/cancel`, {
        method: 'POST',
        headers,
      });
      await parseApiJsonResponse(res, 'ยกเลิกคิวโพสต์ไม่สำเร็จ');
      pushToast('info', 'ยกเลิกคิวโพสต์เรียบร้อยแล้ว');
      await loadBootstrap(true);
    } catch (err: any) {
      pushToast('error', err?.message || 'ยกเลิกคิวโพสต์ไม่สำเร็จ');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveJobDrawer = async () => {
    if (!jobDrawer) return;
    setBusyKey('save-job-drawer');
    try {
      const headers = await getAuthHeaders();
      const isCreate = jobDrawer.mode === 'create';
      const url = isCreate
        ? '/api/admin/post-jobs'
        : `/api/admin/post-jobs/${encodeURIComponent(String(jobDrawer.record.id))}`;
      const res = await apiFetch(url, {
        method: isCreate ? 'POST' : 'PATCH',
        headers,
        body: JSON.stringify({
          user_id: jobDrawer.record.user_id,
          content_text: jobDrawer.record.content_text || '',
          platforms: jobDrawer.record.platforms?.length ? jobDrawer.record.platforms : ['facebook'],
          status: jobDrawer.record.status || 'scheduled',
          scheduled_at: jobDrawer.record.scheduled_at || null,
          error_message: jobDrawer.record.error_message ?? null,
        }),
      });
      await parseApiJsonResponse(res, 'บันทึกคิวโพสต์ไม่สำเร็จ');
      pushToast('success', isCreate ? 'เพิ่มคิวโพสต์ใหม่สำเร็จ' : 'บันทึกการแก้ไขคิวโพสต์แล้ว');
      setJobDrawer(null);
      await loadBootstrap(true);
    } catch (err: any) {
      pushToast('error', err?.message || 'บันทึกคิวโพสต์ไม่สำเร็จ');
    } finally {
      setBusyKey(null);
    }
  };

  // 4. Users / Profiles CRUD + Quick AI Credit Stepper
  const handleQuickCreditAdjust = async (profile: AdminProfileRecord, delta: number) => {
    const nextCredits = Math.max(0, profile.ai_credits + delta);
    setBusyKey(`credit-${profile.id}`);
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch(`/api/admin/users/${encodeURIComponent(profile.id)}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ ai_credits: nextCredits }),
      });
      await parseApiJsonResponse(res, 'ปรับเครดิต AI ไม่สำเร็จ');
      pushToast(
        'success',
        `ปรับเครดิต AI ของ ${profile.full_name} เป็น ${nextCredits.toLocaleString()} เครดิต`
      );
      await loadBootstrap(true);
    } catch (err: any) {
      pushToast('error', err?.message || 'ปรับเครดิต AI ไม่สำเร็จ');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveUserDrawer = async () => {
    if (!userDrawer) return;
    setBusyKey('save-user-drawer');
    try {
      const headers = await getAuthHeaders();
      const isCreate = userDrawer.mode === 'create';
      const url = isCreate
        ? '/api/admin/users'
        : `/api/admin/users/${encodeURIComponent(String(userDrawer.record.id))}`;
      const res = await apiFetch(url, {
        method: isCreate ? 'POST' : 'PATCH',
        headers,
        body: JSON.stringify(userDrawer.record),
      });
      await parseApiJsonResponse(res, 'บันทึกข้อมูลผู้ใช้งานไม่สำเร็จ');
      pushToast('success', isCreate ? 'สร้างบัญชีผู้ใช้งานใหม่สำเร็จ' : 'อัปเดตข้อมูลผู้ใช้งานเรียบร้อยแล้ว');
      setUserDrawer(null);
      await loadBootstrap(true);
    } catch (err: any) {
      pushToast('error', err?.message || 'บันทึกข้อมูลผู้ใช้งานไม่สำเร็จ');
    } finally {
      setBusyKey(null);
    }
  };

  // 5. Plans CRUD
  const handleSavePlanDrawer = async () => {
    if (!planDrawer) return;
    setBusyKey('save-plan-drawer');
    try {
      const headers = await getAuthHeaders();
      const isCreate = planDrawer.mode === 'create';
      const features = (planDrawer.record.featuresText ?? '')
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
      const payload = {
        id: planDrawer.record.id,
        name: planDrawer.record.name,
        price_thb: Number(planDrawer.record.price_thb ?? 0),
        billing_cycle: planDrawer.record.billing_cycle || 'monthly',
        max_seats:
          planDrawer.record.max_seats === null ||
          planDrawer.record.max_seats === undefined ||
          String(planDrawer.record.max_seats) === ''
            ? null
            : Number(planDrawer.record.max_seats),
        seats_claimed: Number(planDrawer.record.seats_claimed ?? 0),
        ai_credits_monthly: Number(planDrawer.record.ai_credits_monthly ?? 100),
        max_posts_monthly: Number(planDrawer.record.max_posts_monthly ?? 100),
        features,
        is_active: planDrawer.record.is_active !== false,
      };
      const url = isCreate
        ? '/api/admin/plans'
        : `/api/admin/plans/${encodeURIComponent(String(planDrawer.record.id))}`;
      const res = await apiFetch(url, {
        method: isCreate ? 'POST' : 'PATCH',
        headers,
        body: JSON.stringify(payload),
      });
      await parseApiJsonResponse(res, 'บันทึกแพ็กเกจไม่สำเร็จ');
      pushToast('success', isCreate ? 'สร้างแพ็กเกจใหม่สำเร็จ' : 'อัปเดตแพ็กเกจเรียบร้อยแล้ว');
      setPlanDrawer(null);
      await loadBootstrap(true);
    } catch (err: any) {
      pushToast('error', err?.message || 'บันทึกแพ็กเกจไม่สำเร็จ');
    } finally {
      setBusyKey(null);
    }
  };

  // 6. Promo Codes CRUD
  const handleSavePromoDrawer = async () => {
    if (!promoDrawer) return;
    setBusyKey('save-promo-drawer');
    try {
      const headers = await getAuthHeaders();
      const isCreate = promoDrawer.mode === 'create';
      const url = isCreate
        ? '/api/admin/promos'
        : `/api/admin/promos/${encodeURIComponent(String(promoDrawer.record.id))}`;
      const res = await apiFetch(url, {
        method: isCreate ? 'POST' : 'PATCH',
        headers,
        body: JSON.stringify(promoDrawer.record),
      });
      await parseApiJsonResponse(res, 'บันทึกโค้ดส่วนลดไม่สำเร็จ');
      pushToast('success', isCreate ? 'สร้างโค้ดส่วนลดใหม่สำเร็จ' : 'อัปเดตโค้ดส่วนลดเรียบร้อยแล้ว');
      setPromoDrawer(null);
      await loadBootstrap(true);
    } catch (err: any) {
      pushToast('error', err?.message || 'บันทึกโค้ดส่วนลดไม่สำเร็จ');
    } finally {
      setBusyKey(null);
    }
  };

  // 7. AI Prompts CRUD & Auto-Save Toggle (Optimistic)
  const handleTogglePromptActive = async (prompt: AdminAiPromptRecord) => {
    const nextActive = !prompt.is_active;
    setData((prev) =>
      prev
        ? {
            ...prev,
            aiPrompts: prev.aiPrompts.map((p) =>
              p.id === prompt.id ? { ...p, is_active: nextActive } : p
            ),
          }
        : prev
    );
    setBusyKey(`prompt-toggle-${prompt.id}`);
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch(`/api/admin/ai-prompts/${encodeURIComponent(prompt.id)}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ is_active: nextActive }),
      });
      await parseApiJsonResponse(res, 'เปลี่ยนสถานะ AI Prompt ไม่สำเร็จ');
      pushToast(
        'success',
        `${nextActive ? 'เปิดใช้งาน' : 'ปิดใช้งาน'} "${prompt.name}" แล้ว`
      );
      await loadBootstrap(true);
    } catch (err: any) {
      pushToast('error', err?.message || 'เปลี่ยนสถานะ AI Prompt ไม่สำเร็จ');
      await loadBootstrap(true);
    } finally {
      setBusyKey(null);
    }
  };

  const handleSavePromptDrawer = async () => {
    if (!promptDrawer) return;
    setBusyKey('save-prompt-drawer');
    try {
      const headers = await getAuthHeaders();
      const isCreate = promptDrawer.mode === 'create';
      const url = isCreate
        ? '/api/admin/ai-prompts'
        : `/api/admin/ai-prompts/${encodeURIComponent(String(promptDrawer.record.id))}`;
      const res = await apiFetch(url, {
        method: isCreate ? 'POST' : 'PATCH',
        headers,
        body: JSON.stringify(promptDrawer.record),
      });
      await parseApiJsonResponse(res, 'บันทึก AI Prompt ไม่สำเร็จ');
      pushToast('success', isCreate ? 'สร้าง AI Prompt ใหม่สำเร็จ' : 'อัปเดต AI Prompt เรียบร้อยแล้ว');
      setPromptDrawer(null);
      await loadBootstrap(true);
    } catch (err: any) {
      pushToast('error', err?.message || 'บันทึก AI Prompt ไม่สำเร็จ');
    } finally {
      setBusyKey(null);
    }
  };

  // 8. System Settings Auto-Save (Instant Optimistic Feedback)
  const handleUpdateSystemSetting = async (
    key: string,
    nextValue: Record<string, any>,
    label: string
  ) => {
    setData((prev) => {
      if (!prev) return prev;
      const exists = prev.systemSettings.some((s) => s.key === key);
      const nextSettings = exists
        ? prev.systemSettings.map((s) =>
            s.key === key ? { ...s, value: nextValue, updated_at: new Date().toISOString() } : s
          )
        : [
            ...prev.systemSettings,
            {
              key,
              value: nextValue,
              description: label,
              updated_at: new Date().toISOString(),
              updated_by: user?.uid || null,
            },
          ];
      return { ...prev, systemSettings: nextSettings };
    });

    setBusyKey(`setting-${key}`);
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch(`/api/admin/settings/${encodeURIComponent(key)}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ value: nextValue }),
      });
      await parseApiJsonResponse(res, 'บันทึกการตั้งค่าระบบไม่สำเร็จ');
      pushToast('success', `บันทึก "${label}" เรียบร้อยแล้ว`);
      await loadBootstrap(true);
    } catch (err: any) {
      pushToast('error', err?.message || 'บันทึกการตั้งค่าระบบไม่สำเร็จ');
      await loadBootstrap(true);
    } finally {
      setBusyKey(null);
    }
  };

  // 9. Environment & Secrets Vault Actions (Save, Reveal 15s, Live Test, Clear/Delete)
  const handleSaveSecretDrawer = async () => {
    if (!secretDrawer) return;
    setBusyKey('save-secret-drawer');
    try {
      const headers = await getAuthHeaders();
      const isCreate = secretDrawer.mode === 'create';
      const url = isCreate
        ? '/api/admin/secrets'
        : `/api/admin/secrets/${encodeURIComponent(String(secretDrawer.record.id))}`;
      const res = await apiFetch(url, {
        method: isCreate ? 'POST' : 'PATCH',
        headers,
        body: JSON.stringify({
          key_name: secretDrawer.record.key_name,
          category: secretDrawer.record.category || 'other',
          label: secretDrawer.record.label,
          description: secretDrawer.record.description,
          plaintext_value: secretDrawer.record.plaintext_value,
          is_secret: secretDrawer.record.is_secret !== false,
          is_active: secretDrawer.record.is_active !== false,
        }),
      });
      await parseApiJsonResponse(res, 'บันทึก Environment Secret ไม่สำเร็จ');
      pushToast(
        'success',
        `เข้ารหัส AES-256-GCM และบันทึก ${secretDrawer.record.key_name || 'Secret'} เรียบร้อยแล้ว`
      );
      setSecretDrawer(null);
      await loadBootstrap(true);
    } catch (err: any) {
      pushToast('error', err?.message || 'บันทึก Environment Secret ไม่สำเร็จ');
    } finally {
      setBusyKey(null);
    }
  };

  const handleRevealSecret = async (secret: AdminSystemSecretPublic) => {
    if (revealedSecrets[secret.id]) {
      setRevealedSecrets((prev) => {
        const copy = { ...prev };
        delete copy[secret.id];
        return copy;
      });
      return;
    }

    setBusyKey(`secret-reveal-${secret.id}`);
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch(`/api/admin/secrets/${encodeURIComponent(secret.id)}/reveal`, {
        method: 'POST',
        headers,
      });
      const json = await parseApiJsonResponse<{
        ok: boolean;
        plaintext: string;
        autoHideSeconds: number;
        error?: string;
      }>(res, 'เปิดดูค่าจริงไม่สำเร็จ');

      const expiresAt = Date.now() + (json.autoHideSeconds || 15) * 1000;
      setRevealedSecrets((prev) => ({
        ...prev,
        [secret.id]: { plaintext: json.plaintext, expiresAt },
      }));

      if (revealTimersRef.current[secret.id]) {
        clearTimeout(revealTimersRef.current[secret.id]);
      }
      revealTimersRef.current[secret.id] = setTimeout(() => {
        setRevealedSecrets((prev) => {
          const copy = { ...prev };
          delete copy[secret.id];
          return copy;
        });
      }, (json.autoHideSeconds || 15) * 1000);

      pushToast('info', `แสดงค่าจริงของ ${secret.key_name} เป็นเวลา 15 วินาที (บันทึก Audit Log แล้ว)`);
      await loadBootstrap(true);
    } catch (err: any) {
      pushToast('error', err?.message || 'ไม่สามารถถอดรหัสค่า Secret ได้');
    } finally {
      setBusyKey(null);
    }
  };

  const handleTestSecretConnection = async (secret: AdminSystemSecretPublic) => {
    setBusyKey(`secret-test-${secret.id}`);
    try {
      const headers = await getAuthHeaders();
      const res = await apiFetch(`/api/admin/secrets/${encodeURIComponent(secret.id)}/test`, {
        method: 'POST',
        headers,
      });
      const json = await parseApiJsonResponse<{
        ok: boolean;
        status: 'passed' | 'failed';
        message: string;
        error?: string;
      }>(res, 'ทดสอบการเชื่อมต่อไม่สำเร็จ');

      pushToast(json.ok ? 'success' : 'error', json.message);
      await loadBootstrap(true);
    } catch (err: any) {
      pushToast('error', err?.message || 'ทดสอบการเชื่อมต่อไม่สำเร็จ');
    } finally {
      setBusyKey(null);
    }
  };

  // Filtered lists
  const pendingSlips = useMemo(
    () => (data?.slips ?? []).filter((s) => s.status === 'pending'),
    [data?.slips]
  );

  const failedJobs = useMemo(
    () => (data?.postJobs ?? []).filter((j) => j.status === 'failed'),
    [data?.postJobs]
  );

  const filteredProfiles = useMemo(() => {
    const list = data?.profiles ?? [];
    return list.filter((p) => {
      if (userFilter === 'founder_pass' && p.plan_id !== 'founder_pass') return false;
      if (
        userFilter === 'pro' &&
        !['pro_monthly', 'pro_yearly', 'starter_monthly'].includes(p.plan_id)
      )
        return false;
      if (userFilter === 'suspended' && !p.is_suspended && p.plan_status !== 'suspended')
        return false;

      if (userSearch.trim()) {
        const q = userSearch.trim().toLowerCase();
        return (
          p.email.toLowerCase().includes(q) ||
          p.full_name.toLowerCase().includes(q) ||
          (p.phone || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [data?.profiles, userFilter, userSearch]);

  const filteredJobs = useMemo(() => {
    const list = data?.postJobs ?? [];
    if (jobFilter === 'all') return list;
    return list.filter((j) => j.status === jobFilter);
  }, [data?.postJobs, jobFilter]);

  const filteredSecrets = useMemo(() => {
    const list = data?.secrets ?? [];
    if (secretCategoryFilter === 'all') return list;
    return list.filter((s) => s.category === secretCategoryFilter);
  }, [data?.secrets, secretCategoryFilter]);

  if (loading && !data) {
    return (
      <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-500">
        <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
        <p className="text-sm font-medium">กำลังโหลดศูนย์ควบคุมเจ้าของระบบ (Owner Admin Console)...</p>
      </div>
    );
  }

  if (errorMsg && !data) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200/80 p-6 sm:p-8 text-center space-y-4 admin-card-shadow">
        <div className="h-12 w-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
          <ShieldAlert strokeWidth={1.75} className="h-6 w-6" />
        </div>
        <div className="space-y-1">
          <h1 className="text-lg font-bold text-slate-900">ไม่มีสิทธิ์เข้าถึงศูนย์ควบคุมเจ้าของระบบ</h1>
          <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">{errorMsg}</p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate('overview')}
            className="h-11 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
            กลับหน้าภาพรวมร้านค้า
          </button>
          <button
            type="button"
            onClick={() => void handleClaimInitialOwner()}
            className="h-11 px-4 rounded-xl border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Crown className="h-4 w-4" />
            เคลมสิทธิ์ Owner Admin ครั้งแรก
          </button>
        </div>
      </div>
    );
  }

  const stats = data?.stats ?? {
    salesTodayThb: 0,
    pendingSlipsCount: 0,
    failedJobsCount: 0,
    founderSeatsClaimed: 12,
    founderMaxSeats: 50,
    totalUsersCount: 0,
  };

  const featureFlags = getSettingObj('feature_flags', {
    enable_signup: true,
    enable_founder_pass: true,
    enable_ai_caption: true,
    enable_auto_schedule: true,
  });

  const platformToggles = getSettingObj('platform_toggles', {
    facebook: true,
    instagram: true,
    tiktok: true,
    line_oa: true,
  });

  const maintenanceConfig = getSettingObj('maintenance_mode', {
    enabled: false,
    message: 'ระบบกำลังอัปเกรดเพื่อเพิ่มประสิทธิภาพ กรุณากลับมาใหม่ในอีกสักครู่',
  });

  const announcementConfig = getSettingObj('global_announcement', {
    enabled: true,
    text: '🔥 เปิดจอง Founder Pass ตลอดชีพ 1,990.- จำกัดเพียง 50 สิทธิ์แรกเท่านั้น!',
    type: 'promo',
  });

  const promptpayConfig = getSettingObj('promptpay_config', {
    promptpay_id: '0812345678',
    account_name: 'PostDiao Official',
    bank_name: 'PromptPay',
  });

  const brandingConfig = getSettingObj('branding_config', {
    app_name: 'PostDiao (โพสต์เดียว)',
    tagline: 'โพสต์เดียวครบทุกโซเชียล ด้วยพลัง AI',
    support_line: '@postdiao',
  });

  const adminEmail = data?.adminInfo.email || user?.email || 'b.b.thodsawat@gmail.com';

  const adminNavItems = [
    {
      key: 'home' as const,
      mobileLabel: 'หน้าหลัก',
      headerTitle: 'หน้าหลัก',
      desktopLabel: 'หน้าหลัก',
      icon: LayoutDashboard,
      badge: pendingSlips.length + failedJobs.length,
    },
    {
      key: 'users' as const,
      mobileLabel: 'ลูกค้า',
      headerTitle: 'ลูกค้า & แพ็กเกจ',
      desktopLabel: 'ลูกค้า & แพ็กเกจ',
      icon: Users,
      badge: 0,
    },
    {
      key: 'studio' as const,
      mobileLabel: 'คิว & AI',
      headerTitle: 'คิว & AI',
      desktopLabel: 'คิว & AI',
      icon: Sparkles,
      badge: failedJobs.length,
    },
    {
      key: 'settings' as const,
      mobileLabel: 'ตั้งค่า',
      headerTitle: 'ตั้งค่าระบบ',
      desktopLabel: 'ตั้งค่าระบบ',
      icon: Settings,
      badge: 0,
    },
  ] as const;

  const currentTabMeta =
    adminNavItems.find((item) => item.key === activeTab) ?? adminNavItems[0];

  return (
    <div className="min-h-screen bg-[#F6F7FB] text-slate-900 flex flex-col lg:flex-row">
      {/* =====================================================================
          DESKTOP LEFT SIDEBAR (w-64 on lg:)
      ===================================================================== */}
      <aside
        aria-label="เมนูผู้ดูแลระบบ"
        className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200/75 z-30"
      >
        <div className="h-14 px-4 border-b border-slate-100 flex items-center gap-2.5">
          <span className="h-8 w-8 rounded-xl bg-gradient-to-br from-violet-600 to-indigo-600 text-white flex items-center justify-center shadow-xs shrink-0">
            <ShieldCheck strokeWidth={1.85} className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900 leading-tight">PostDiao Admin</p>
            <p className="text-[10.5px] text-slate-500 leading-tight">ศูนย์ควบคุมระบบสูงสุด</p>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {adminNavItems.map((item) => {
            const Icon = item.icon;
            const isSelected = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => handleSelectTab(item.key)}
                aria-current={isSelected ? 'page' : undefined}
                className={`w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl text-sm transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-violet-50 text-violet-700 font-semibold'
                    : 'text-slate-600 font-medium hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Icon
                    strokeWidth={1.8}
                    className={`h-[18px] w-[18px] shrink-0 ${
                      isSelected ? 'text-violet-600' : 'text-slate-400'
                    }`}
                  />
                  <span className="truncate">{item.desktopLabel}</span>
                </div>
                {item.badge > 0 && (
                  <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-amber-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-100 bg-slate-50/50 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-violet-700">Owner Admin</span>
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/70 px-2 py-0.5 rounded-full">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              ออนไลน์
            </span>
          </div>
          <p className="text-xs font-medium text-slate-700 truncate" title={adminEmail}>
            {adminEmail}
          </p>
        </div>
      </aside>

      {/* =====================================================================
          MAIN ADMIN COLUMN (Slim 56px Top Bar + Content + Mobile Bottom Nav)
      ===================================================================== */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* SLIM SINGLE-ROW ADMIN TOP BAR (h-14 / 56px MAX) */}
        <header
          data-testid="admin-slim-topbar"
          className="sticky top-0 z-30 h-14 px-3 sm:px-6 bg-white/90 backdrop-blur-md border-b border-slate-200/75 flex items-center justify-between gap-2"
        >
          {/* Left: Compact back-to-store pill button */}
          <button
            type="button"
            onClick={() => onNavigate('overview')}
            className="h-9 px-2.5 rounded-xl bg-violet-50 text-violet-700 hover:bg-violet-100 text-xs font-medium inline-flex items-center gap-1.5 active:scale-95 transition-all shrink-0 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>หน้าร้าน</span>
          </button>

          {/* Center: Current Tab Title + Tiny Admin Pill */}
          <div className="flex items-center justify-center gap-1.5 min-w-0">
            <h1 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight truncate">
              {currentTabMeta.headerTitle}
            </h1>
            <span
              title={`ผู้ดูแลระบบ: ${adminEmail}`}
              className="text-[10px] px-1.5 py-0.5 rounded-md bg-violet-100 text-violet-700 font-semibold shrink-0"
            >
              Admin
            </span>
          </div>

          {/* Right: Single Icon-Only Refresh Button */}
          <button
            type="button"
            onClick={() => void loadBootstrap(true)}
            disabled={refreshing}
            aria-label="รีเฟรชข้อมูล"
            title="รีเฟรชข้อมูล"
            className="h-9 w-9 rounded-xl border border-slate-200/80 bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center active:scale-95 transition-all shrink-0 cursor-pointer"
          >
            <RefreshCw
              className={`h-4 w-4 ${refreshing ? 'animate-spin text-violet-600' : ''}`}
            />
          </button>
        </header>

        {/* CRISP MOBILE WORKSPACE MAIN CONTAINER */}
        <main className="px-3.5 pt-3.5 pb-24 lg:pb-10 space-y-3.5 bg-[#F6F7FB] min-h-[calc(100dvh-3.5rem)] max-w-6xl mx-auto w-full">
          {/* COMPACT SINGLE-ROW FIRST-OWNER BOOTSTRAP BANNER */}
          {data && !data.adminInfo.hasOwnerAdmin && (
            <div
              data-testid="compact-bootstrap-banner"
              className="rounded-2xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white px-3.5 py-2.5 shadow-md shadow-violet-500/20 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Crown className="h-5 w-5 shrink-0 text-amber-300" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold leading-tight truncate">
                    ยังไม่ได้ผูกสิทธิ์ Owner Admin
                  </p>
                  <p className="text-[11px] text-violet-100 leading-tight truncate mt-0.5">
                    กดปุ่มเพื่อตั้งบัญชีนี้เป็นเจ้าของระบบ
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleClaimInitialOwner()}
                disabled={busyKey === 'claim-owner'}
                className="shrink-0 h-9 px-3.5 rounded-xl bg-white text-violet-700 hover:bg-violet-50 text-xs font-semibold shadow-xs active:scale-95 transition-all inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {busyKey === 'claim-owner' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>เคลมสิทธิ์</span>
              </button>
            </div>
          )}

          {/* =====================================================================
              TAB 1: หน้าหลัก (/admin) — Compact 3-Column KPI Strip + Action Needed Inbox
          ===================================================================== */}
          {activeTab === 'home' && (
            <div className="space-y-3.5">
              {/* Top 3 KPI Summary Cards (3 columns even on mobile so 70%+ viewport shows action controls) */}
              <div className="grid grid-cols-3 gap-2.5 sm:gap-3.5">
                {/* KPI 1: ยอดขายวันนี้ */}
                <div className="bg-white rounded-2xl border border-slate-200/80 p-3 sm:p-4 admin-card-shadow flex flex-col justify-between gap-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] sm:text-xs font-medium text-slate-500 whitespace-nowrap">
                      ยอดขาย
                    </span>
                    <span className="h-6 w-6 sm:h-8 sm:w-8 rounded-lg sm:rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                      <CreditCard className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                    </span>
                  </div>
                  <p className="text-lg sm:text-2xl font-bold text-slate-900 tabular-nums tracking-tight truncate">
                    ฿{stats.salesTodayThb.toLocaleString()}
                  </p>
                  <p className="text-[10.5px] sm:text-xs text-slate-500 whitespace-nowrap">
                    รอตรวจ{' '}
                    <span className="font-semibold text-amber-600 tabular-nums">
                      {pendingSlips.length} สลิป
                    </span>
                  </p>
                </div>

                {/* KPI 2: Founder Pass Seats Progress */}
                <div className="bg-white rounded-2xl border border-slate-200/80 p-3 sm:p-4 admin-card-shadow flex flex-col justify-between gap-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] sm:text-xs font-medium text-slate-500 whitespace-nowrap">
                      Founder
                    </span>
                    <span className="h-6 w-6 sm:h-8 sm:w-8 rounded-lg sm:rounded-xl bg-violet-50 text-violet-600 flex items-center justify-center shrink-0">
                      <Crown className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                    </span>
                  </div>
                  <p className="text-lg sm:text-2xl font-bold text-slate-900 tabular-nums tracking-tight truncate">
                    {stats.founderSeatsClaimed}/{stats.founderMaxSeats}
                  </p>
                  <div className="space-y-1">
                    <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-violet-600 to-indigo-600 transition-all"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.round(
                              (stats.founderSeatsClaimed / Math.max(1, stats.founderMaxSeats)) * 100
                            )
                          )}%`,
                        }}
                      />
                    </div>
                    <p className="text-[10.5px] sm:text-xs font-medium text-violet-600 tabular-nums whitespace-nowrap">
                      เหลือ {Math.max(0, stats.founderMaxSeats - stats.founderSeatsClaimed)} ที่นั่ง
                    </p>
                  </div>
                </div>

                {/* KPI 3: คิวโพสต์มีปัญหา */}
                <div className="bg-white rounded-2xl border border-slate-200/80 p-3 sm:p-4 admin-card-shadow flex flex-col justify-between gap-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] sm:text-xs font-medium text-slate-500 whitespace-nowrap">
                      คิวปัญหา
                    </span>
                    <span
                      className={`h-6 w-6 sm:h-8 sm:w-8 rounded-lg sm:rounded-xl flex items-center justify-center shrink-0 ${
                        failedJobs.length > 0
                          ? 'bg-rose-50 text-rose-600'
                          : 'bg-emerald-50 text-emerald-600'
                      }`}
                    >
                      <AlertTriangle className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                    </span>
                  </div>
                  <p className="text-lg sm:text-2xl font-bold text-slate-900 tabular-nums tracking-tight truncate">
                    {failedJobs.length} รายการ
                  </p>
                  <p className="text-[10.5px] sm:text-xs text-slate-500 whitespace-nowrap">
                    รวม{' '}
                    <span className="font-semibold text-slate-800 tabular-nums">
                      {(data?.postJobs ?? []).length} โพสต์
                    </span>
                  </p>
                </div>
              </div>

          {/* Action Needed Inbox 1: สลิปโอนเงินรอตรวจสอบ (Pending PromptPay Slips) */}
          <section className="bg-white rounded-2xl border border-slate-200/80 admin-card-shadow overflow-hidden">
            <div className="px-4 sm:px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                <h2 className="text-sm sm:text-base font-bold text-slate-900">
                  สลิป PromptPay รอตรวจสอบ ({pendingSlips.length})
                </h2>
              </div>
              <span className="text-xs text-slate-500">
                อนุมัติ 1 คลิก อัปเกรดแพ็กเกจ + เติมเครดิต AI อัตโนมัติ
              </span>
            </div>

            {pendingSlips.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <CheckCircle2 className="h-8 w-8 text-emerald-500 mx-auto" />
                <p className="text-sm font-semibold text-slate-800">ตรวจสลิปครบทุกรายการแล้ว</p>
                <p className="text-xs text-slate-500">ไม่มีรายการโอนเงินค้างตรวจสอบในขณะนี้</p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {pendingSlips.map((slip) => {
                  const isApproving = busyKey === `slip-approve-${slip.id}`;
                  return (
                    <div
                      key={slip.id}
                      className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/50 transition-colors"
                    >
                      <div className="flex items-start gap-3.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => setZoomSlip(slip)}
                          className="group relative h-20 w-16 rounded-xl border border-slate-200 overflow-hidden bg-slate-100 shrink-0 cursor-pointer"
                          aria-label="ขยายดูรูปสลิป"
                        >
                          <img
                            src={slip.slip_image_url}
                            alt="สลิปโอนเงิน"
                            className="h-full w-full object-cover"
                          />
                          <span className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity">
                            <ZoomIn className="h-4 w-4" />
                          </span>
                        </button>

                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-slate-900">
                              {slip.user_name || slip.user_email}
                            </span>
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200/60">
                              {slip.plan_name || slip.plan_id}
                            </span>
                            <span className="text-sm font-bold text-emerald-700 tabular-nums">
                              ฿{slip.amount_thb.toLocaleString()}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 truncate">
                            อีเมล: {slip.user_email} · แจ้งเมื่อ {formatBangkokDateTime(slip.created_at)}
                          </p>
                          {slip.transfer_ref && (
                            <p className="text-[11px] font-mono text-slate-500">
                              Ref: {slip.transfer_ref}
                            </p>
                          )}
                          {slip.note && (
                            <p className="text-xs text-slate-600 bg-slate-100/80 px-2.5 py-1 rounded-lg">
                              หมายเหตุ: {slip.note}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setZoomSlip(slip)}
                          className="h-11 px-3 rounded-xl border border-slate-200/80 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          ดูสลิป
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleApproveSlip(slip)}
                          disabled={isApproving}
                          className="h-11 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-60"
                        >
                          {isApproving ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Check className="h-4 w-4" />
                          )}
                          อนุมัติ
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRejectSlipTarget(slip);
                            setRejectReasonInput('ยอดเงินหรือข้อมูลสลิปไม่ตรงกับแพ็กเกจที่เลือก');
                          }}
                          className="h-11 px-3.5 rounded-xl border border-rose-200 bg-rose-50/70 hover:bg-rose-100 text-rose-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                          ปฏิเสธ
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Action Needed Inbox 2: คิวโพสต์ที่ส่งไม่ผ่าน (Failed Post Jobs) */}
          <section className="bg-white rounded-2xl border border-slate-200/80 admin-card-shadow overflow-hidden">
            <div className="px-4 sm:px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
                <h2 className="text-sm sm:text-base font-bold text-slate-900">
                  คิวโพสต์ที่ส่งไม่ผ่าน ({failedJobs.length})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  handleSelectTab('studio');
                  setStudioSubTab('jobs');
                }}
                className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 inline-flex items-center gap-1 cursor-pointer"
              >
                ดูคิวทั้งหมด
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {failedJobs.length === 0 ? (
              <div className="p-8 text-center space-y-1.5">
                <CheckCircle2 className="h-8 w-8 text-emerald-500 mx-auto" />
                <p className="text-sm font-semibold text-slate-800">ไม่มีคิวโพสต์ตกหล่น</p>
                <p className="text-xs text-slate-500">ทุกแคมเปญและโพสต์ทำงานได้ตามปกติ</p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {failedJobs.map((job) => (
                  <div
                    key={job.id}
                    className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                          FAILED (Retry {job.retry_count})
                        </span>
                        {job.platforms.map((plat) => (
                          <span
                            key={plat}
                            className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 text-slate-700 uppercase"
                          >
                            {plat}
                          </span>
                        ))}
                        <span className="text-xs text-slate-500">
                          โดย {job.user_name || job.user_email}
                        </span>
                      </div>
                      <p className="text-xs sm:text-sm font-medium text-slate-900 line-clamp-2">
                        {job.content_text}
                      </p>
                      {job.error_message && (
                        <p className="text-xs text-rose-600 bg-rose-50/70 border border-rose-200/60 px-2.5 py-1 rounded-lg">
                          สาเหตุ: {job.error_message}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleRetryJob(job)}
                        disabled={busyKey === `job-retry-${job.id}`}
                        className="h-11 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Retry ทันที
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCancelJob(job)}
                        disabled={busyKey === `job-cancel-${job.id}`}
                        className="h-11 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        ยกเลิก
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* =====================================================================
          TAB 2: คนและแพ็กเกจ (/admin/users) — [ผู้ใช้งาน] | [แพ็กเกจ] | [โค้ดส่วนลด]
      ===================================================================== */}
      {activeTab === 'users' && (
        <div className="space-y-4">
          {/* Segmented Control */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex p-1 rounded-xl bg-slate-200/70 border border-slate-200">
              {(
                [
                  { id: 'users' as const, label: `ผู้ใช้งาน (${(data?.profiles ?? []).length})` },
                  { id: 'plans' as const, label: `แพ็กเกจ (${(data?.plans ?? []).length})` },
                  { id: 'promos' as const, label: `โค้ดส่วนลด (${(data?.promoCodes ?? []).length})` },
                ] as const
              ).map((seg) => (
                <button
                  key={seg.id}
                  type="button"
                  onClick={() => setUsersSubTab(seg.id)}
                  className={`h-9 px-3.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    usersSubTab === seg.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {seg.label}
                </button>
              ))}
            </div>

            {usersSubTab === 'users' && (
              <button
                type="button"
                onClick={() =>
                  setUserDrawer({
                    mode: 'create',
                    record: {
                      email: '',
                      full_name: '',
                      phone: '',
                      role: 'user',
                      plan_id: 'free',
                      plan_status: 'active',
                      ai_credits: 50,
                      is_suspended: false,
                    },
                  })
                }
                className="h-10 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                เพิ่มผู้ใช้งาน
              </button>
            )}

            {usersSubTab === 'plans' && (
              <button
                type="button"
                onClick={() =>
                  setPlanDrawer({
                    mode: 'create',
                    record: {
                      id: '',
                      name: '',
                      price_thb: 590,
                      billing_cycle: 'monthly',
                      max_seats: null,
                      seats_claimed: 0,
                      ai_credits_monthly: 200,
                      max_posts_monthly: 100,
                      featuresText: 'เชื่อมต่อทุกโซเชียล\nสร้างแคปชัน AI 200 ครั้ง/เดือน',
                      is_active: true,
                    },
                  })
                }
                className="h-10 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                สร้างแพ็กเกจใหม่
              </button>
            )}

            {usersSubTab === 'promos' && (
              <button
                type="button"
                onClick={() =>
                  setPromoDrawer({
                    mode: 'create',
                    record: {
                      code: '',
                      discount_type: 'percent',
                      discount_value: 20,
                      max_uses: 100,
                      is_active: true,
                    },
                  })
                }
                className="h-10 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                สร้างโค้ดส่วนลด
              </button>
            )}
          </div>

          {/* SUB-TAB A: ผู้ใช้งาน (Profiles Full CRUD) */}
          {usersSubTab === 'users' && (
            <div className="space-y-3.5">
              <div className="bg-white rounded-2xl border border-slate-200/80 p-3.5 admin-card-shadow flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative flex-1">
                  <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="ค้นหาชื่อ, อีเมล หรือเบอร์โทร..."
                    className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200/80 bg-slate-50/60 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  {(
                    [
                      { id: 'all' as const, label: 'ทั้งหมด' },
                      { id: 'founder_pass' as const, label: 'Founder Pass' },
                      { id: 'pro' as const, label: 'Pro / Starter' },
                      { id: 'suspended' as const, label: 'ถูกระงับ' },
                    ] as const
                  ).map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => setUserFilter(chip.id)}
                      className={`h-8 px-3 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
                        userFilter === chip.id
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                      }`}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                {filteredProfiles.map((p) => (
                  <div
                    key={p.id}
                    className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 admin-card-shadow flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">{p.full_name}</span>
                        {p.role === 'owner_admin' && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-600 text-white">
                            OWNER ADMIN
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700">
                          แพ็กเกจ: {p.plan_id}
                        </span>
                        {p.is_suspended && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700">
                            ระงับการใช้งาน
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500">
                        {p.email} {p.phone ? `· ${p.phone}` : ''}
                      </p>
                      <p className="text-xs font-medium text-indigo-700 tabular-nums">
                        เครดิต AI คงเหลือ: {p.ai_credits.toLocaleString()} เครดิต
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {/* Quick AI Credit Stepper (-10 / +10 / +50) */}
                      <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50 p-1 gap-1">
                        <button
                          type="button"
                          onClick={() => void handleQuickCreditAdjust(p, -10)}
                          disabled={busyKey === `credit-${p.id}`}
                          className="h-8 px-2 rounded-lg bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-bold cursor-pointer"
                        >
                          -10
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleQuickCreditAdjust(p, 10)}
                          disabled={busyKey === `credit-${p.id}`}
                          className="h-8 px-2 rounded-lg bg-white hover:bg-indigo-50 text-indigo-700 text-[11px] font-bold cursor-pointer"
                        >
                          +10
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleQuickCreditAdjust(p, 50)}
                          disabled={busyKey === `credit-${p.id}`}
                          className="h-8 px-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer"
                        >
                          +50
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => setUserDrawer({ mode: 'edit', record: { ...p } })}
                        className="h-10 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        จัดการ
                      </button>

                      {p.role !== 'owner_admin' && (
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDialog({
                              title: `ยืนยันการลบบัญชี ${p.full_name}?`,
                              description: `ระบบจะลบโปรไฟล์ ${p.email} ออกจากฐานข้อมูลและบันทึกใน Audit Log`,
                              confirmLabel: 'ลบผู้ใช้งาน',
                              tone: 'danger',
                              onConfirm: async () => {
                                const headers = await getAuthHeaders();
                                const res = await apiFetch(
                                  `/api/admin/users/${encodeURIComponent(p.id)}`,
                                  { method: 'DELETE', headers }
                                );
                                await parseApiJsonResponse(res, 'ลบผู้ใช้งานไม่สำเร็จ');
                                pushToast('info', `ลบบัญชี ${p.email} เรียบร้อยแล้ว`);
                                await loadBootstrap(true);
                              },
                            })
                          }
                          className="h-10 w-10 rounded-xl border border-rose-200 bg-rose-50/70 hover:bg-rose-100 text-rose-600 inline-flex items-center justify-center cursor-pointer"
                          aria-label="ลบผู้ใช้งาน"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* SUB-TAB B: แพ็กเกจ (Plans Full CRUD) */}
          {usersSubTab === 'plans' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {(data?.plans ?? []).map((plan) => (
                <div
                  key={plan.id}
                  className="bg-white rounded-2xl border border-slate-200/80 p-5 admin-card-shadow flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-base font-bold text-slate-900">{plan.name}</h3>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              plan.is_active
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {plan.is_active ? 'เปิดขาย' : 'ปิดชั่วคราว'}
                          </span>
                        </div>
                        <p className="text-xs font-mono text-slate-400">ID: {plan.id}</p>
                      </div>
                      <p className="text-xl font-bold text-slate-900 tabular-nums">
                        ฿{plan.price_thb.toLocaleString()}
                        <span className="text-xs font-normal text-slate-500">
                          /{plan.billing_cycle}
                        </span>
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 rounded-xl p-3 border border-slate-100">
                      <div>
                        <span className="text-slate-400">เครดิต AI/เดือน:</span>{' '}
                        <span className="font-bold text-slate-800 tabular-nums">
                          {plan.ai_credits_monthly.toLocaleString()}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400">โควตาโพสต์:</span>{' '}
                        <span className="font-bold text-slate-800 tabular-nums">
                          {plan.max_posts_monthly.toLocaleString()}
                        </span>
                      </div>
                      {plan.max_seats !== null && (
                        <div className="col-span-2">
                          <span className="text-slate-400">จำกัดจำนวนสิทธิ์:</span>{' '}
                          <span className="font-bold text-indigo-700 tabular-nums">
                            ใช้ไปแล้ว {plan.seats_claimed} / {plan.max_seats} ที่นั่ง
                          </span>
                        </div>
                      )}
                    </div>

                    <ul className="space-y-1 text-xs text-slate-600">
                      {plan.features.map((feat, i) => (
                        <li key={i} className="flex items-center gap-1.5">
                          <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() =>
                        setPlanDrawer({
                          mode: 'edit',
                          record: {
                            ...plan,
                            featuresText: plan.features.join('\n'),
                          },
                        })
                      }
                      className="h-10 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      แก้ไขแพ็กเกจ
                    </button>
                    {!['free', 'founder_pass'].includes(plan.id) && (
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmDialog({
                            title: `ยืนยันการลบแพ็กเกจ ${plan.name}?`,
                            description: 'สามารถลบได้เฉพาะแพ็กเกจที่ไม่มีผู้ใช้งานผูกอยู่เท่านั้น',
                            confirmLabel: 'ลบแพ็กเกจ',
                            tone: 'danger',
                            onConfirm: async () => {
                              const headers = await getAuthHeaders();
                              const res = await apiFetch(
                                `/api/admin/plans/${encodeURIComponent(plan.id)}`,
                                { method: 'DELETE', headers }
                              );
                              await parseApiJsonResponse(res, 'ลบแพ็กเกจไม่สำเร็จ');
                              pushToast('info', `ลบแพ็กเกจ ${plan.name} แล้ว`);
                              await loadBootstrap(true);
                            },
                          })
                        }
                        className="h-10 w-10 rounded-xl border border-rose-200 bg-rose-50/70 hover:bg-rose-100 text-rose-600 inline-flex items-center justify-center cursor-pointer"
                        aria-label="ลบแพ็กเกจ"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* SUB-TAB C: โค้ดส่วนลด (Promo Codes Full CRUD) */}
          {usersSubTab === 'promos' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {(data?.promoCodes ?? []).map((promo) => (
                <div
                  key={promo.id}
                  className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 admin-card-shadow flex items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-1 rounded-lg font-mono text-sm font-bold bg-indigo-50 text-indigo-700 border border-indigo-200/60">
                        {promo.code}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          promo.is_active
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {promo.is_active ? 'ใช้งานได้' : 'ปิดใช้งาน'}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-slate-800">
                      ส่วนลด:{' '}
                      {promo.discount_type === 'percent'
                        ? `${promo.discount_value}%`
                        : `฿${promo.discount_value.toLocaleString()}`}
                    </p>
                    <p className="text-xs text-slate-500 tabular-nums">
                      ใช้ไปแล้ว {promo.used_count} / {promo.max_uses ?? 'ไม่จำกัด'} ครั้ง
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPromoDrawer({ mode: 'edit', record: { ...promo } })}
                      className="h-10 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      แก้ไข
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmDialog({
                          title: `ลบโค้ดส่วนลด ${promo.code}?`,
                          description: 'เมื่อลบแล้วลูกค้าจะไม่สามารถใช้โค้ดนี้ได้อีก',
                          confirmLabel: 'ลบโค้ดส่วนลด',
                          tone: 'danger',
                          onConfirm: async () => {
                            const headers = await getAuthHeaders();
                            const res = await apiFetch(
                              `/api/admin/promos/${encodeURIComponent(promo.id)}`,
                              { method: 'DELETE', headers }
                            );
                            await parseApiJsonResponse(res, 'ลบโค้ดส่วนลดไม่สำเร็จ');
                            pushToast('info', `ลบโค้ด ${promo.code} แล้ว`);
                            await loadBootstrap(true);
                          },
                        })
                      }
                      className="h-10 w-10 rounded-xl border border-rose-200 bg-rose-50/70 hover:bg-rose-100 text-rose-600 inline-flex items-center justify-center cursor-pointer"
                      aria-label="ลบโค้ดส่วนลด"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          TAB 3: คิวโพสต์และ AI (/admin/studio) — [คิวโพสต์] | [AI Prompts]
      ===================================================================== */}
      {activeTab === 'studio' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex p-1 rounded-xl bg-slate-200/70 border border-slate-200">
              <button
                type="button"
                onClick={() => setStudioSubTab('jobs')}
                className={`h-9 px-3.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  studioSubTab === 'jobs'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                คิวโพสต์ ({(data?.postJobs ?? []).length})
              </button>
              <button
                type="button"
                onClick={() => setStudioSubTab('prompts')}
                className={`h-9 px-3.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  studioSubTab === 'prompts'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                AI Prompts ({(data?.aiPrompts ?? []).length})
              </button>
            </div>

            {studioSubTab === 'jobs' ? (
              <button
                type="button"
                onClick={() =>
                  setJobDrawer({
                    mode: 'create',
                    record: {
                      content_text: '',
                      platforms: ['facebook', 'instagram', 'line_oa'],
                      status: 'scheduled',
                      scheduled_at: new Date(Date.now() + 3600_000).toISOString(),
                    },
                  })
                }
                className="h-10 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                เพิ่มคิวโพสต์
              </button>
            ) : (
              <button
                type="button"
                onClick={() =>
                  setPromptDrawer({
                    mode: 'create',
                    record: {
                      slug: '',
                      name: '',
                      platform: 'all',
                      system_prompt: '',
                      model_primary: 'gemini-2.5-flash',
                      model_fallback: 'gpt-4o-mini',
                      temperature: 0.7,
                      max_tokens: 1024,
                      is_active: true,
                    },
                  })
                }
                className="h-10 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                สร้าง AI Prompt
              </button>
            )}
          </div>

          {/* SUB-TAB A: คิวโพสต์ (Post Jobs Queue Monitor & Full CRUD) */}
          {studioSubTab === 'jobs' && (
            <div className="space-y-3.5">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {(
                  [
                    { id: 'all' as const, label: 'ทั้งหมด' },
                    { id: 'failed' as const, label: 'ส่งไม่ผ่าน (Failed)' },
                    { id: 'scheduled' as const, label: 'ตั้งเวลา (Scheduled)' },
                    { id: 'processing' as const, label: 'กำลังส่ง' },
                    { id: 'published' as const, label: 'สำเร็จแล้ว' },
                  ] as const
                ).map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setJobFilter(chip.id)}
                    className={`h-8 px-3 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
                      jobFilter === chip.id
                        ? 'bg-slate-900 text-white'
                        : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>

              <div className="space-y-2.5">
                {filteredJobs.map((job) => (
                  <div
                    key={job.id}
                    className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 admin-card-shadow flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            job.status === 'failed'
                              ? 'bg-rose-50 text-rose-700 border border-rose-200'
                              : job.status === 'published'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : job.status === 'scheduled'
                                  ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                                  : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {job.status}
                        </span>
                        {job.platforms.map((plat) => (
                          <span
                            key={plat}
                            className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 text-slate-700 uppercase"
                          >
                            {plat}
                          </span>
                        ))}
                        <span className="text-xs text-slate-500">
                          {job.user_name || job.user_email} · {formatBangkokDateTime(job.scheduled_at || job.created_at)}
                        </span>
                      </div>
                      <p className="text-xs sm:text-sm font-medium text-slate-900 line-clamp-2">
                        {job.content_text}
                      </p>
                      {job.error_message && (
                        <p className="text-xs text-rose-600 bg-rose-50/70 px-2.5 py-1 rounded-lg">
                          Error: {job.error_message}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleRetryJob(job)}
                        className="h-9 px-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Retry
                      </button>
                      <button
                        type="button"
                        onClick={() => setJobDrawer({ mode: 'edit', record: { ...job } })}
                        className="h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        แก้ไข
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmDialog({
                            title: 'ยืนยันการลบคิวโพสต์นี้?',
                            description: 'รายการโพสต์จะถูกลบออกจากคิวและบันทึกใน Audit Log',
                            confirmLabel: 'ลบคิวโพสต์',
                            tone: 'danger',
                            onConfirm: async () => {
                              const headers = await getAuthHeaders();
                              const res = await apiFetch(
                                `/api/admin/post-jobs/${encodeURIComponent(job.id)}`,
                                { method: 'DELETE', headers }
                              );
                              await parseApiJsonResponse(res, 'ลบคิวโพสต์ไม่สำเร็จ');
                              pushToast('info', 'ลบคิวโพสต์เรียบร้อยแล้ว');
                              await loadBootstrap(true);
                            },
                          })
                        }
                        className="h-9 w-9 rounded-xl border border-rose-200 bg-rose-50/70 hover:bg-rose-100 text-rose-600 inline-flex items-center justify-center cursor-pointer"
                        aria-label="ลบคิวโพสต์"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* SUB-TAB B: AI Prompts Studio (Full CRUD) */}
          {studioSubTab === 'prompts' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {(data?.aiPrompts ?? []).map((prompt) => (
                <div
                  key={prompt.id}
                  className="bg-white rounded-2xl border border-slate-200/80 p-5 admin-card-shadow flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-bold text-slate-900">{prompt.name}</h3>
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-indigo-50 text-indigo-700">
                            {prompt.platform}
                          </span>
                        </div>
                        <p className="text-[11px] font-mono text-slate-400">slug: {prompt.slug}</p>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={prompt.is_active}
                        onClick={() => void handleTogglePromptActive(prompt)}
                        className={`h-6 w-11 rounded-full transition-colors p-0.5 cursor-pointer ${
                          prompt.is_active ? 'bg-emerald-600' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                            prompt.is_active ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    <p className="text-xs text-slate-600 bg-slate-50 border border-slate-100 rounded-xl p-3 line-clamp-3 leading-relaxed">
                      {prompt.system_prompt}
                    </p>

                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 font-mono">
                        Primary: {prompt.model_primary}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 font-mono">
                        Fallback: {prompt.model_fallback}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 tabular-nums">
                        Temp: {prompt.temperature}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 tabular-nums">
                        Max: {prompt.max_tokens} tokens
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => setPromptDrawer({ mode: 'edit', record: { ...prompt } })}
                      className="h-9 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      แก้ไข Prompt
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmDialog({
                          title: `ลบ AI Prompt "${prompt.name}"?`,
                          description: 'เทมเพลตนี้จะถูกลบออกจากระบบอย่างถาวร',
                          confirmLabel: 'ลบ Prompt',
                          tone: 'danger',
                          onConfirm: async () => {
                            const headers = await getAuthHeaders();
                            const res = await apiFetch(
                              `/api/admin/ai-prompts/${encodeURIComponent(prompt.id)}`,
                              { method: 'DELETE', headers }
                            );
                            await parseApiJsonResponse(res, 'ลบ AI Prompt ไม่สำเร็จ');
                            pushToast('info', `ลบ Prompt "${prompt.name}" แล้ว`);
                            await loadBootstrap(true);
                          },
                        })
                      }
                      className="h-9 w-9 rounded-xl border border-rose-200 bg-rose-50/70 hover:bg-rose-100 text-rose-600 inline-flex items-center justify-center cursor-pointer"
                      aria-label="ลบ AI Prompt"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          TAB 4: ตั้งค่าระบบ (/admin/settings) — Feature Flags, Secrets Vault & Audit Logs
      ===================================================================== */}
      {activeTab === 'settings' && (
        <div className="space-y-4">
          {/* Admin Account Info Bar (Moved out of the 56px Top Header) */}
          <div className="bg-white rounded-2xl border border-slate-200/80 px-4 py-3 admin-card-shadow flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="h-9 w-9 rounded-xl bg-violet-50 text-violet-600 flex items-center justify-center shrink-0">
                <ShieldCheck strokeWidth={1.8} className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 truncate">{adminEmail}</p>
                <p className="text-[11px] text-slate-500 truncate">
                  บัญชีผู้ดูแลระบบสูงสุด (Owner Admin)
                </p>
              </div>
            </div>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/70 shrink-0">
              สิทธิ์เต็มระบบ
            </span>
          </div>

          {/* Section A & B: Auto-Save Feature Flags & Platform Toggles */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {/* Section A: Feature Flags */}
            <section className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 admin-card-shadow space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Zap className="h-4 w-4 text-violet-600" />
                  ฟีเจอร์หลักของระบบ
                </h2>
                <span className="text-[11px] font-medium text-violet-600 bg-violet-50 px-2 py-0.5 rounded-md">
                  บันทึกอัตโนมัติ
                </span>
              </div>
              <div className="divide-y divide-slate-100">
                {(
                  [
                    {
                      key: 'enable_signup',
                      label: 'เปิดรับสมัครสมาชิกใหม่',
                      description: 'อนุญาตให้ร้านค้าใหม่ลงทะเบียนและเริ่มทดลองใช้งานระบบ',
                    },
                    {
                      key: 'enable_founder_pass',
                      label: 'เปิดขาย Founder Pass ตลอดชีพ',
                      description: 'เปิดรับจองสิทธิ์ตลอดชีพ 50 ร้านแรกในหน้าแพ็กเกจ',
                    },
                    {
                      key: 'enable_ai_caption',
                      label: 'เปิดระบบช่วยเขียนแคปชันด้วย AI',
                      description: 'ใช้งาน Gemini AI ช่วยเขียนแคปชันแยกตามแพลตฟอร์ม',
                    },
                    {
                      key: 'enable_auto_schedule',
                      label: 'เปิดระบบตั้งเวลาโพสต์ล่วงหน้า',
                      description: 'ส่งโพสต์เข้าคิวอัตโนมัติตามวันและเวลาที่ร้านค้ากำหนด',
                    },
                  ] as const
                ).map((item) => {
                  const checked = Boolean(featureFlags[item.key]);
                  return (
                    <div
                      key={item.key}
                      className="py-3 flex items-center justify-between gap-3 active:scale-[0.98] transition-transform"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-slate-800">{item.label}</p>
                        <p className="text-xs text-slate-500 mt-0.5 leading-snug">
                          {item.description}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={checked}
                        aria-label={item.label}
                        onClick={() =>
                          void handleUpdateSystemSetting(
                            'feature_flags',
                            { ...featureFlags, [item.key]: !checked },
                            item.label
                          )
                        }
                        className={`h-6 w-11 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer active:scale-95 ${
                          checked ? 'bg-violet-600' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                            checked ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Section B: Platform Toggles */}
            <section className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 admin-card-shadow space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Activity className="h-4 w-4 text-emerald-600" />
                  เปิด/ปิดช่องทางโซเชียล
                </h2>
                <span className="text-[11px] font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">
                  บันทึกอัตโนมัติ
                </span>
              </div>
              <div className="divide-y divide-slate-100">
                {(
                  [
                    {
                      key: 'facebook',
                      label: 'เชื่อมต่อและโพสต์ Facebook Page',
                      description: 'รองรับการเผยแพร่โพสต์และยิงแอดโฆษณาผ่าน Meta Graph API',
                    },
                    {
                      key: 'instagram',
                      label: 'เชื่อมต่อและโพสต์ Instagram Business',
                      description: 'เผยแพร่รูปภาพและวิดีโอไปยังบัญชี Instagram ของร้านค้า',
                    },
                    {
                      key: 'line_oa',
                      label: 'บรอดแคสต์ LINE Official Account',
                      description: 'ส่งข้อความและรูปภาพหาผู้ติดตามผ่าน LINE Messaging API',
                    },
                    {
                      key: 'tiktok',
                      label: 'เชื่อมต่อ TikTok Social Commerce',
                      description: 'ซิงก์คอนเทนต์และวิดีโอสั้นเข้ากับช่องทาง TikTok',
                    },
                  ] as const
                ).map((item) => {
                  const checked = Boolean(platformToggles[item.key]);
                  return (
                    <div
                      key={item.key}
                      className="py-3 flex items-center justify-between gap-3 active:scale-[0.98] transition-transform"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-slate-800">{item.label}</p>
                        <p className="text-xs text-slate-500 mt-0.5 leading-snug">
                          {item.description}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={checked}
                        aria-label={item.label}
                        onClick={() =>
                          void handleUpdateSystemSetting(
                            'platform_toggles',
                            { ...platformToggles, [item.key]: !checked },
                            item.label
                          )
                        }
                        className={`h-6 w-11 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer active:scale-95 ${
                          checked ? 'bg-emerald-600' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                            checked ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Section C: Maintenance Mode & Global Announcement Banner */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <section className="bg-white rounded-2xl border border-slate-200/80 p-5 admin-card-shadow space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                  โหมดปิดปรับปรุงระบบ (Maintenance Mode)
                </h2>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(maintenanceConfig.enabled)}
                  onClick={() =>
                    void handleUpdateSystemSetting(
                      'maintenance_mode',
                      { ...maintenanceConfig, enabled: !maintenanceConfig.enabled },
                      'โหมดปิดปรับปรุงระบบ'
                    )
                  }
                  className={`h-6 w-11 rounded-full transition-colors p-0.5 cursor-pointer ${
                    maintenanceConfig.enabled ? 'bg-amber-600' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                      maintenanceConfig.enabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
              <p className="text-xs text-slate-500">
                เมื่อเปิดใช้งาน ผู้ใช้ทั่วไปจะเห็นหน้าปิดปรับปรุงชั่วคราว (Owner Admin ยังเข้าใช้งานได้ทุกหน้า)
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  defaultValue={maintenanceConfig.message}
                  onBlur={(e) => {
                    if (e.target.value !== maintenanceConfig.message) {
                      void handleUpdateSystemSetting(
                        'maintenance_mode',
                        { ...maintenanceConfig, message: e.target.value },
                        'ข้อความแจ้งปิดปรับปรุง'
                      );
                    }
                  }}
                  className="flex-1 h-10 px-3 rounded-xl border border-slate-200 text-xs text-slate-800"
                />
              </div>
            </section>

            <section className="bg-white rounded-2xl border border-slate-200/80 p-5 admin-card-shadow space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Megaphone className="h-4 w-4 text-indigo-600" />
                  แบนเนอร์ประกาศทั้งระบบ (Global Announcement)
                </h2>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(announcementConfig.enabled)}
                  onClick={() =>
                    void handleUpdateSystemSetting(
                      'global_announcement',
                      { ...announcementConfig, enabled: !announcementConfig.enabled },
                      'แบนเนอร์ประกาศทั้งระบบ'
                    )
                  }
                  className={`h-6 w-11 rounded-full transition-colors p-0.5 cursor-pointer ${
                    announcementConfig.enabled ? 'bg-indigo-600' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                      announcementConfig.enabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
              <p className="text-xs text-slate-500">
                แสดงแถบข่าวสารหรือโปรโมชันด้านบนสุดของแอปให้ผู้ใช้ทุกคนเห็นทันที
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  defaultValue={announcementConfig.text}
                  onBlur={(e) => {
                    if (e.target.value !== announcementConfig.text) {
                      void handleUpdateSystemSetting(
                        'global_announcement',
                        { ...announcementConfig, text: e.target.value },
                        'ข้อความแบนเนอร์ประกาศ'
                      );
                    }
                  }}
                  className="flex-1 h-10 px-3 rounded-xl border border-slate-200 text-xs text-slate-800"
                />
              </div>
            </section>
          </div>

          {/* Section D: PromptPay & Branding Config */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <section className="bg-white rounded-2xl border border-slate-200/80 p-5 admin-card-shadow space-y-3">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <CreditCard className="h-4 w-4 text-emerald-600" />
                บัญชีรับเงิน PromptPay QR
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    หมายเลข PromptPay (เบอร์โทร / เลขนิติบุคคล)
                  </label>
                  <input
                    type="text"
                    defaultValue={promptpayConfig.promptpay_id}
                    onBlur={(e) => {
                      if (e.target.value !== promptpayConfig.promptpay_id) {
                        void handleUpdateSystemSetting(
                          'promptpay_config',
                          { ...promptpayConfig, promptpay_id: e.target.value },
                          'หมายเลข PromptPay'
                        );
                      }
                    }}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    ชื่อบัญชีรับเงิน
                  </label>
                  <input
                    type="text"
                    defaultValue={promptpayConfig.account_name}
                    onBlur={(e) => {
                      if (e.target.value !== promptpayConfig.account_name) {
                        void handleUpdateSystemSetting(
                          'promptpay_config',
                          { ...promptpayConfig, account_name: e.target.value },
                          'ชื่อบัญชี PromptPay'
                        );
                      }
                    }}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs text-slate-900"
                  />
                </div>
              </div>
            </section>

            <section className="bg-white rounded-2xl border border-slate-200/80 p-5 admin-card-shadow space-y-3">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-indigo-600" />
                ข้อมูลแบรนด์และช่องทางติดต่อ (Branding)
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    ชื่อแอปพลิเคชัน
                  </label>
                  <input
                    type="text"
                    defaultValue={brandingConfig.app_name}
                    onBlur={(e) => {
                      if (e.target.value !== brandingConfig.app_name) {
                        void handleUpdateSystemSetting(
                          'branding_config',
                          { ...brandingConfig, app_name: e.target.value },
                          'ชื่อแบรนด์'
                        );
                      }
                    }}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    LINE Support Official
                  </label>
                  <input
                    type="text"
                    defaultValue={brandingConfig.support_line}
                    onBlur={(e) => {
                      if (e.target.value !== brandingConfig.support_line) {
                        void handleUpdateSystemSetting(
                          'branding_config',
                          { ...brandingConfig, support_line: e.target.value },
                          'LINE Support'
                        );
                      }
                    }}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs text-slate-900"
                  />
                </div>
              </div>
            </section>
          </div>

          {/* Section E: ENVIRONMENT & SECRETS VAULT (ตู้นิรภัย API Keys & Env Vars — AES-256-GCM) */}
          <section className="bg-white rounded-2xl border border-slate-200/80 p-5 admin-card-shadow space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-indigo-600" />
                  <h2 className="text-sm sm:text-base font-bold text-slate-900">
                    ตู้นิรภัย API Keys & Environment Secrets (AES-256-GCM Vault)
                  </h2>
                </div>
                <p className="text-xs text-slate-500">
                  เข้ารหัสทุกคีย์ด้วย Master Key 256-bit มีผลกับระบบทันทีโดยไม่ต้องแก้ไฟล์ .env หรือรีสตาร์ทเซิร์ฟเวอร์
                </p>
              </div>

              <button
                type="button"
                onClick={() =>
                  setSecretDrawer({
                    mode: 'create',
                    record: {
                      key_name: '',
                      category: 'ai',
                      label: '',
                      description: '',
                      plaintext_value: '',
                      is_secret: true,
                      is_active: true,
                    },
                  })
                }
                className="h-10 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm shrink-0 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                เพิ่ม Environment Secret ใหม่
              </button>
            </div>

            {/* Category Filter Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {(
                [
                  { id: 'all' as const, label: 'ทั้งหมด' },
                  { id: 'ai' as const, label: 'AI Providers' },
                  { id: 'line' as const, label: 'LINE OA' },
                  { id: 'social' as const, label: 'Social OAuth' },
                  { id: 'payment' as const, label: 'Payment' },
                  { id: 'system' as const, label: 'Worker / Inngest' },
                  { id: 'other' as const, label: 'อื่นๆ' },
                ] as const
              ).map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSecretCategoryFilter(cat.id)}
                  className={`h-8 px-3 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
                    secretCategoryFilter === cat.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            {/* Secret Cards Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredSecrets.map((sec) => {
                const revealed = revealedSecrets[sec.id];
                const isTesting = busyKey === `secret-test-${sec.id}`;
                const isRevealing = busyKey === `secret-reveal-${sec.id}`;

                return (
                  <div
                    key={sec.id}
                    className="rounded-2xl border border-slate-200/80 bg-[#FAF9F6] p-4 flex flex-col justify-between gap-3.5"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-xs font-bold text-slate-900">
                              {sec.key_name}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                sec.is_configured
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : sec.env_fallback_present
                                    ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                              }`}
                            >
                              {sec.is_configured
                                ? 'ตั้งค่าใน Vault แล้ว'
                                : sec.env_fallback_present
                                  ? 'ใช้ค่าจาก .env'
                                  : 'ยังไม่ตั้งค่า'}
                            </span>
                            {sec.last_test_status !== 'untested' && (
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  sec.last_test_status === 'passed'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-rose-100 text-rose-800'
                                }`}
                              >
                                {sec.last_test_status === 'passed' ? 'เชื่อมต่อผ่าน' : 'ทดสอบไม่ผ่าน'}
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-semibold text-slate-800 mt-0.5">{sec.label}</p>
                          <p className="text-[11px] text-slate-500">{sec.description}</p>
                        </div>

                        <button
                          type="button"
                          role="switch"
                          aria-checked={sec.is_active}
                          onClick={async () => {
                            const headers = await getAuthHeaders();
                            const res = await apiFetch(
                              `/api/admin/secrets/${encodeURIComponent(sec.id)}`,
                              {
                                method: 'PATCH',
                                headers,
                                body: JSON.stringify({ is_active: !sec.is_active }),
                              }
                            );
                            await parseApiJsonResponse(res, 'สลับสถานะ Secret ไม่สำเร็จ');
                            pushToast('success', `อัปเดตสถานะ ${sec.key_name} แล้ว`);
                            await loadBootstrap(true);
                          }}
                          className={`h-6 w-11 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer ${
                            sec.is_active ? 'bg-indigo-600' : 'bg-slate-300'
                          }`}
                        >
                          <span
                            className={`block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                              sec.is_active ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>

                      {/* Masked or 15s Revealed Value Display */}
                      <div className="rounded-xl bg-white border border-slate-200/80 px-3 py-2 flex items-center justify-between gap-2">
                        <code className="text-xs font-mono text-slate-800 truncate">
                          {revealed
                            ? revealed.plaintext
                            : sec.masked_value || (sec.env_fallback_present ? '•••• (จาก .env)' : '— ยังไม่ได้กำหนดค่า —')}
                        </code>
                        {revealed && (
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard?.writeText(revealed.plaintext);
                              pushToast('success', `คัดลอกค่า ${sec.key_name} แล้ว`);
                            }}
                            className="h-7 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                          >
                            <Copy className="h-3 w-3" />
                            คัดลอก
                          </button>
                        )}
                      </div>

                      {sec.last_test_message && (
                        <p
                          className={`text-[11px] px-2.5 py-1 rounded-lg ${
                            sec.last_test_status === 'passed'
                              ? 'bg-emerald-50/80 text-emerald-800'
                              : 'bg-rose-50/80 text-rose-700'
                          }`}
                        >
                          {sec.last_test_message}
                        </p>
                      )}
                    </div>

                    {/* Secret Card Action Buttons */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200/70">
                      <button
                        type="button"
                        onClick={() =>
                          setSecretDrawer({
                            mode: 'edit',
                            record: { ...sec, plaintext_value: '' },
                          })
                        }
                        className="h-9 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        ตั้งค่า / แก้ไข
                      </button>

                      {(sec.is_configured || sec.env_fallback_present) && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleRevealSecret(sec)}
                            disabled={isRevealing}
                            className="h-9 px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            {revealed ? (
                              <>
                                <EyeOff className="h-3.5 w-3.5" />
                                ซ่อนค่า
                              </>
                            ) : (
                              <>
                                <Eye className="h-3.5 w-3.5" />
                                ดูค่าจริง
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleTestSecretConnection(sec)}
                            disabled={isTesting}
                            className="h-9 px-2.5 rounded-xl border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            {isTesting ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Activity className="h-3.5 w-3.5" />
                            )}
                            ทดสอบเชื่อมต่อ
                          </button>
                        </>
                      )}

                      {sec.is_configured && (
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDialog({
                              title: `ล้างค่าที่เก็บไว้ของ ${sec.key_name}?`,
                              description:
                                'ระบบจะล้างค่ารหัสลับที่เข้ารหัสไว้ในฐานข้อมูล (หากมีค่าใน .env ระบบจะกลับไปใช้ค่าจาก .env แทน)',
                              confirmLabel: 'ล้างค่า Secret',
                              tone: 'danger',
                              onConfirm: async () => {
                                const headers = await getAuthHeaders();
                                const res = await apiFetch(
                                  `/api/admin/secrets/${encodeURIComponent(sec.id)}?mode=clear`,
                                  { method: 'DELETE', headers }
                                );
                                await parseApiJsonResponse(res, 'ล้างค่า Secret ไม่สำเร็จ');
                                pushToast('info', `ล้างค่า ${sec.key_name} ใน Vault แล้ว`);
                                await loadBootstrap(true);
                              },
                            })
                          }
                          className="h-9 px-2.5 rounded-xl border border-rose-200 bg-rose-50/60 hover:bg-rose-100 text-rose-700 text-xs font-semibold inline-flex items-center gap-1 ml-auto cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          ล้างค่า
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Section F: Immutable Admin Audit Logs Viewer (ประวัติการจัดการระบบ) */}
          <section className="bg-white rounded-2xl border border-slate-200/80 p-5 admin-card-shadow space-y-4">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <h2 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
                  <Terminal className="h-4 w-4 text-slate-700" />
                  ประวัติการจัดการระบบ (Immutable Audit Logs)
                </h2>
                <p className="text-xs text-slate-500">
                  บันทึกทุกคำสั่งแก้ไขของผู้ดูแลระบบแบบ Append-Only พร้อมซ่อนค่ารหัสลับอัตโนมัติ
                </p>
              </div>
              <span className="text-xs font-mono text-slate-400">
                {(data?.auditLogs ?? []).length} รายการล่าสุด
              </span>
            </div>

            <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
              {(data?.auditLogs ?? []).map((log) => {
                const isExpanded = expandedAuditId === log.id;
                return (
                  <div key={log.id} className="py-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded-md font-mono text-[11px] font-bold bg-slate-900 text-white">
                          {log.action}
                        </span>
                        <span className="text-xs font-semibold text-slate-800">
                          {log.target_table}
                          {log.target_id ? ` (${log.target_id})` : ''}
                        </span>
                        <span className="text-xs text-slate-500">โดย {log.admin_email}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-slate-400 tabular-nums">
                          {formatBangkokDateTime(log.created_at)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setExpandedAuditId(isExpanded ? null : log.id)}
                          className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 inline-flex items-center gap-0.5 cursor-pointer"
                        >
                          <span>Diff</span>
                          <ChevronDown
                            className={`h-3.5 w-3.5 transition-transform ${
                              isExpanded ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <pre className="p-3 rounded-xl bg-slate-900 text-slate-100 text-[11px] font-mono overflow-x-auto">
                        {JSON.stringify(log.details, null, 2)}
                      </pre>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* =====================================================================
          MODALS & BOTTOM-SHEET DRAWERS
      ===================================================================== */}

      {/* 1. Zoomable Slip Image Modal */}
      {zoomSlip && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="ตรวจสอบสลิปโอนเงิน"
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-2xl space-y-4 p-5">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  สลิปโอนเงิน — {zoomSlip.user_name || zoomSlip.user_email}
                </h3>
                <p className="text-xs text-slate-500">
                  แพ็กเกจ {zoomSlip.plan_name || zoomSlip.plan_id} · ฿
                  {zoomSlip.amount_thb.toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setZoomSlip(null)}
                className="h-8 w-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[60vh] overflow-auto rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center p-2">
              <img
                src={zoomSlip.slip_image_url}
                alt="สลิปโอนเงิน"
                className="max-h-[55vh] w-auto object-contain rounded-xl"
              />
            </div>

            {zoomSlip.status === 'pending' && (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    const target = zoomSlip;
                    setZoomSlip(null);
                    void handleApproveSlip(target);
                  }}
                  className="h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Check className="h-4 w-4" />
                  อนุมัติสลิปนี้ทันที
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = zoomSlip;
                    setZoomSlip(null);
                    setRejectSlipTarget(target);
                  }}
                  className="h-11 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                  ปฏิเสธสลิป
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2. Reject Slip Reason Bottom Sheet / Modal */}
      {rejectSlipTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="ระบุเหตุผลการปฏิเสธสลิป"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200 p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">ระบุเหตุผลที่ปฏิเสธสลิป</h3>
              <button
                type="button"
                onClick={() => setRejectSlipTarget(null)}
                className="h-8 w-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              ผู้โอน: {rejectSlipTarget.user_email} (฿{rejectSlipTarget.amount_thb.toLocaleString()})
            </p>
            <textarea
              rows={3}
              value={rejectReasonInput}
              onChange={(e) => setRejectReasonInput(e.target.value)}
              className="w-full rounded-xl border border-slate-200 p-3 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500"
              placeholder="ระบุเหตุผลเพื่อแจ้งให้ลูกค้าทราบ..."
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectSlipTarget(null)}
                className="h-11 px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmRejectSlip()}
                className="h-11 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                ยืนยันปฏิเสธสลิป
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. User Create/Edit Drawer */}
      {userDrawer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="จัดการข้อมูลผู้ใช้งาน"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {userDrawer.mode === 'create' ? 'เพิ่มผู้ใช้งานใหม่' : 'จัดการข้อมูลผู้ใช้งาน'}
              </h3>
              <button
                type="button"
                onClick={() => setUserDrawer(null)}
                className="h-8 w-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">อีเมล</label>
                <input
                  type="email"
                  value={userDrawer.record.email || ''}
                  onChange={(e) =>
                    setUserDrawer({
                      ...userDrawer,
                      record: { ...userDrawer.record, email: e.target.value },
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
                  placeholder="user@example.com"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">ชื่อ-นามสกุล / ชื่อร้าน</label>
                <input
                  type="text"
                  value={userDrawer.record.full_name || ''}
                  onChange={(e) =>
                    setUserDrawer({
                      ...userDrawer,
                      record: { ...userDrawer.record, full_name: e.target.value },
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">เบอร์โทรศัพท์</label>
                <input
                  type="text"
                  value={userDrawer.record.phone || ''}
                  onChange={(e) =>
                    setUserDrawer({
                      ...userDrawer,
                      record: { ...userDrawer.record, phone: e.target.value },
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">แพ็กเกจ (Plan)</label>
                <select
                  value={userDrawer.record.plan_id || 'free'}
                  onChange={(e) =>
                    setUserDrawer({
                      ...userDrawer,
                      record: { ...userDrawer.record, plan_id: e.target.value },
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs bg-white"
                >
                  {(data?.plans ?? []).map((pl) => (
                    <option key={pl.id} value={pl.id}>
                      {pl.name} (฿{pl.price_thb})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">สิทธิ์ในระบบ (Role)</label>
                <select
                  value={userDrawer.record.role || 'user'}
                  onChange={(e) =>
                    setUserDrawer({
                      ...userDrawer,
                      record: {
                        ...userDrawer.record,
                        role: e.target.value as 'user' | 'owner_admin',
                      },
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs bg-white"
                >
                  <option value="user">ผู้ใช้งานทั่วไป (user)</option>
                  <option value="owner_admin">เจ้าของระบบ (owner_admin)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  เครดิต AI คงเหลือ
                </label>
                <input
                  type="number"
                  min={0}
                  value={userDrawer.record.ai_credits ?? 10}
                  onChange={(e) =>
                    setUserDrawer({
                      ...userDrawer,
                      record: { ...userDrawer.record, ai_credits: Number(e.target.value) },
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs tabular-nums"
                />
              </div>

              <div className="flex items-center justify-between pt-5">
                <span className="text-xs font-semibold text-slate-700">ระงับการใช้งาน (Suspend)</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(userDrawer.record.is_suspended)}
                  onClick={() =>
                    setUserDrawer({
                      ...userDrawer,
                      record: {
                        ...userDrawer.record,
                        is_suspended: !userDrawer.record.is_suspended,
                        plan_status: !userDrawer.record.is_suspended ? 'suspended' : 'active',
                      },
                    })
                  }
                  className={`h-6 w-11 rounded-full transition-colors p-0.5 cursor-pointer ${
                    userDrawer.record.is_suspended ? 'bg-rose-600' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                      userDrawer.record.is_suspended ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setUserDrawer(null)}
                className="h-11 px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={() => void handleSaveUserDrawer()}
                disabled={busyKey === 'save-user-drawer'}
                className="h-11 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
              >
                บันทึกข้อมูลผู้ใช้งาน
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4. Plan Create/Edit Drawer */}
      {planDrawer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="จัดการแพ็กเกจราคา"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {planDrawer.mode === 'create' ? 'สร้างแพ็กเกจใหม่' : `แก้ไขแพ็กเกจ ${planDrawer.record.name}`}
              </h3>
              <button
                type="button"
                onClick={() => setPlanDrawer(null)}
                className="h-8 w-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">รหัสแพ็กเกจ (ID)</label>
                <input
                  type="text"
                  disabled={planDrawer.mode === 'edit'}
                  value={planDrawer.record.id || ''}
                  onChange={(e) =>
                    setPlanDrawer({
                      ...planDrawer,
                      record: { ...planDrawer.record, id: e.target.value },
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono disabled:bg-slate-100"
                  placeholder="agency_monthly"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">ชื่อแพ็กเกจ</label>
                <input
                  type="text"
                  value={planDrawer.record.name || ''}
                  onChange={(e) =>
                    setPlanDrawer({
                      ...planDrawer,
                      record: { ...planDrawer.record, name: e.target.value },
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">ราคา (บาท)</label>
                <input
                  type="number"
                  min={0}
                  value={planDrawer.record.price_thb ?? 0}
                  onChange={(e) =>
                    setPlanDrawer({
                      ...planDrawer,
                      record: { ...planDrawer.record, price_thb: Number(e.target.value) },
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">รอบบิล</label>
                <select
                  value={planDrawer.record.billing_cycle || 'monthly'}
                  onChange={(e) =>
                    setPlanDrawer({
                      ...planDrawer,
                      record: {
                        ...planDrawer.record,
                        billing_cycle: e.target.value as any,
                      },
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs bg-white"
                >
                  <option value="monthly">รายเดือน (monthly)</option>
                  <option value="yearly">รายปี (yearly)</option>
                  <option value="lifetime">ตลอดชีพ (lifetime)</option>
                  <option value="one_time">ครั้งเดียว (one_time)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">เครดิต AI / เดือน</label>
                <input
                  type="number"
                  min={0}
                  value={planDrawer.record.ai_credits_monthly ?? 100}
                  onChange={(e) =>
                    setPlanDrawer({
                      ...planDrawer,
                      record: {
                        ...planDrawer.record,
                        ai_credits_monthly: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">โควตาโพสต์ / เดือน</label>
                <input
                  type="number"
                  min={0}
                  value={planDrawer.record.max_posts_monthly ?? 100}
                  onChange={(e) =>
                    setPlanDrawer({
                      ...planDrawer,
                      record: {
                        ...planDrawer.record,
                        max_posts_monthly: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs tabular-nums"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  จุดเด่นแพ็กเกจ (บรรทัดละ 1 ข้อ)
                </label>
                <textarea
                  rows={3}
                  value={planDrawer.record.featuresText ?? ''}
                  onChange={(e) =>
                    setPlanDrawer({
                      ...planDrawer,
                      record: { ...planDrawer.record, featuresText: e.target.value },
                    })
                  }
                  className="w-full rounded-xl border border-slate-200 p-3 text-xs"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPlanDrawer(null)}
                className="h-11 px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={() => void handleSavePlanDrawer()}
                className="h-11 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
              >
                บันทึกแพ็กเกจ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 5. Promo Code Create/Edit Drawer */}
      {promoDrawer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="จัดการโค้ดส่วนลด"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {promoDrawer.mode === 'create' ? 'สร้างโค้ดส่วนลดใหม่' : 'แก้ไขโค้ดส่วนลด'}
              </h3>
              <button
                type="button"
                onClick={() => setPromoDrawer(null)}
                className="h-8 w-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">รหัสโค้ดส่วนลด</label>
                <input
                  type="text"
                  value={promoDrawer.record.code || ''}
                  onChange={(e) =>
                    setPromoDrawer({
                      ...promoDrawer,
                      record: { ...promoDrawer.record, code: e.target.value.toUpperCase() },
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono uppercase"
                  placeholder="FOUNDER200"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">รูปแบบส่วนลด</label>
                  <select
                    value={promoDrawer.record.discount_type || 'percent'}
                    onChange={(e) =>
                      setPromoDrawer({
                        ...promoDrawer,
                        record: {
                          ...promoDrawer.record,
                          discount_type: e.target.value as 'percent' | 'fixed',
                        },
                      })
                    }
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs bg-white"
                  >
                    <option value="percent">เปอร์เซ็นต์ (%)</option>
                    <option value="fixed">ลดจำนวนเงิน (บาท)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">มูลค่าส่วนลด</label>
                  <input
                    type="number"
                    min={1}
                    value={promoDrawer.record.discount_value ?? 10}
                    onChange={(e) =>
                      setPromoDrawer({
                        ...promoDrawer,
                        record: {
                          ...promoDrawer.record,
                          discount_value: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  จำนวนสิทธิ์สูงสุด (Max Uses)
                </label>
                <input
                  type="number"
                  min={1}
                  value={promoDrawer.record.max_uses ?? 100}
                  onChange={(e) =>
                    setPromoDrawer({
                      ...promoDrawer,
                      record: { ...promoDrawer.record, max_uses: Number(e.target.value) },
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs tabular-nums"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPromoDrawer(null)}
                className="h-11 px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={() => void handleSavePromoDrawer()}
                className="h-11 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
              >
                บันทึกโค้ดส่วนลด
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 6. Post Job Create/Edit Drawer */}
      {jobDrawer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="จัดการคิวโพสต์"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {jobDrawer.mode === 'create' ? 'สร้างคิวโพสต์ใหม่' : 'แก้ไขคิวโพสต์'}
              </h3>
              <button
                type="button"
                onClick={() => setJobDrawer(null)}
                className="h-8 w-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">ข้อความแคปชัน</label>
                <textarea
                  rows={4}
                  value={jobDrawer.record.content_text || ''}
                  onChange={(e) =>
                    setJobDrawer({
                      ...jobDrawer,
                      record: { ...jobDrawer.record, content_text: e.target.value },
                    })
                  }
                  className="w-full rounded-xl border border-slate-200 p-3 text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">สถานะคิว</label>
                  <select
                    value={jobDrawer.record.status || 'scheduled'}
                    onChange={(e) =>
                      setJobDrawer({
                        ...jobDrawer,
                        record: { ...jobDrawer.record, status: e.target.value as any },
                      })
                    }
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs bg-white"
                  >
                    <option value="draft">แบบร่าง (draft)</option>
                    <option value="scheduled">ตั้งเวลา (scheduled)</option>
                    <option value="processing">กำลังส่ง (processing)</option>
                    <option value="published">เผยแพร่แล้ว (published)</option>
                    <option value="failed">ส่งไม่ผ่าน (failed)</option>
                    <option value="cancelled">ยกเลิก (cancelled)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    แพลตฟอร์ม (คั่นด้วยลูกน้ำ)
                  </label>
                  <input
                    type="text"
                    value={(jobDrawer.record.platforms || ['facebook']).join(', ')}
                    onChange={(e) =>
                      setJobDrawer({
                        ...jobDrawer,
                        record: {
                          ...jobDrawer.record,
                          platforms: e.target.value
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        },
                      })
                    }
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setJobDrawer(null)}
                className="h-11 px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={() => void handleSaveJobDrawer()}
                className="h-11 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
              >
                บันทึกคิวโพสต์
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 7. AI Prompt Create/Edit Drawer */}
      {promptDrawer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="จัดการเทมเพลต AI Prompt"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {promptDrawer.mode === 'create' ? 'สร้าง AI Prompt ใหม่' : 'แก้ไข AI Prompt'}
              </h3>
              <button
                type="button"
                onClick={() => setPromptDrawer(null)}
                className="h-8 w-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Slug อ้างอิง</label>
                <input
                  type="text"
                  value={promptDrawer.record.slug || ''}
                  onChange={(e) =>
                    setPromptDrawer({
                      ...promptDrawer,
                      record: { ...promptDrawer.record, slug: e.target.value },
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono"
                  placeholder="hard-sell-caption"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">ชื่อเทมเพลต</label>
                <input
                  type="text"
                  value={promptDrawer.record.name || ''}
                  onChange={(e) =>
                    setPromptDrawer({
                      ...promptDrawer,
                      record: { ...promptDrawer.record, name: e.target.value },
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Primary Model</label>
                <input
                  type="text"
                  value={promptDrawer.record.model_primary || 'gemini-2.5-flash'}
                  onChange={(e) =>
                    setPromptDrawer({
                      ...promptDrawer,
                      record: { ...promptDrawer.record, model_primary: e.target.value },
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Fallback Model</label>
                <input
                  type="text"
                  value={promptDrawer.record.model_fallback || 'gpt-4o-mini'}
                  onChange={(e) =>
                    setPromptDrawer({
                      ...promptDrawer,
                      record: { ...promptDrawer.record, model_fallback: e.target.value },
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Temperature ({promptDrawer.record.temperature ?? 0.7})
                </label>
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.1}
                  value={promptDrawer.record.temperature ?? 0.7}
                  onChange={(e) =>
                    setPromptDrawer({
                      ...promptDrawer,
                      record: { ...promptDrawer.record, temperature: Number(e.target.value) },
                    })
                  }
                  className="w-full accent-indigo-600"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Max Tokens</label>
                <input
                  type="number"
                  min={128}
                  max={8192}
                  value={promptDrawer.record.max_tokens ?? 1024}
                  onChange={(e) =>
                    setPromptDrawer({
                      ...promptDrawer,
                      record: { ...promptDrawer.record, max_tokens: Number(e.target.value) },
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs tabular-nums"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  System Prompt Instruction
                </label>
                <textarea
                  rows={5}
                  value={promptDrawer.record.system_prompt || ''}
                  onChange={(e) =>
                    setPromptDrawer({
                      ...promptDrawer,
                      record: { ...promptDrawer.record, system_prompt: e.target.value },
                    })
                  }
                  className="w-full rounded-xl border border-slate-200 p-3 text-xs leading-relaxed"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPromptDrawer(null)}
                className="h-11 px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={() => void handleSavePromptDrawer()}
                className="h-11 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
              >
                บันทึก AI Prompt
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 8. Environment Secret Create/Edit Drawer */}
      {secretDrawer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="ตั้งค่า Environment Secret"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-indigo-600" />
                <h3 className="text-base font-bold text-slate-900">
                  {secretDrawer.mode === 'create'
                    ? 'เพิ่ม Environment Secret ใหม่'
                    : `ตั้งค่า ${secretDrawer.record.key_name}`}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSecretDrawer(null)}
                className="h-8 w-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    ชื่อตัวแปร (KEY_NAME)
                  </label>
                  <input
                    type="text"
                    disabled={secretDrawer.mode === 'edit'}
                    value={secretDrawer.record.key_name || ''}
                    onChange={(e) =>
                      setSecretDrawer({
                        ...secretDrawer,
                        record: {
                          ...secretDrawer.record,
                          key_name: e.target.value.toUpperCase(),
                        },
                      })
                    }
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono uppercase disabled:bg-slate-100"
                    placeholder="GEMINI_API_KEY"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">หมวดหมู่</label>
                  <select
                    value={secretDrawer.record.category || 'other'}
                    onChange={(e) =>
                      setSecretDrawer({
                        ...secretDrawer,
                        record: {
                          ...secretDrawer.record,
                          category: e.target.value as AdminSecretCategory,
                        },
                      })
                    }
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs bg-white"
                  >
                    <option value="ai">AI Providers</option>
                    <option value="line">LINE OA</option>
                    <option value="social">Social OAuth</option>
                    <option value="payment">Payment</option>
                    <option value="system">System / Worker</option>
                    <option value="other">อื่นๆ</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">ชื่อเรียก (Label)</label>
                <input
                  type="text"
                  value={secretDrawer.record.label || ''}
                  onChange={(e) =>
                    setSecretDrawer({
                      ...secretDrawer,
                      record: { ...secretDrawer.record, label: e.target.value },
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
                  placeholder="Google Gemini API Key"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">คำอธิบาย</label>
                <input
                  type="text"
                  value={secretDrawer.record.description || ''}
                  onChange={(e) =>
                    setSecretDrawer({
                      ...secretDrawer,
                      record: { ...secretDrawer.record, description: e.target.value },
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  ค่าจริงที่ต้องการเข้ารหัส AES-256-GCM (Plaintext Secret Value)
                </label>
                <input
                  type="password"
                  value={secretDrawer.record.plaintext_value || ''}
                  onChange={(e) =>
                    setSecretDrawer({
                      ...secretDrawer,
                      record: { ...secretDrawer.record, plaintext_value: e.target.value },
                    })
                  }
                  className="w-full h-11 px-3 rounded-xl border border-indigo-300 bg-indigo-50/30 text-xs font-mono"
                  placeholder={
                    secretDrawer.record.masked_value
                      ? `ค่าปัจจุบัน: ${secretDrawer.record.masked_value} (พิมพ์ค่าใหม่เพื่อทับ)`
                      : 'วาง API Key หรือ Token ที่นี่...'
                  }
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  ระบบจะเข้ารหัสด้วย AES-256-GCM บนเซิร์ฟเวอร์ทันที และล้าง Cache ภายใน 0 วินาที
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setSecretDrawer(null)}
                className="h-11 px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={() => void handleSaveSecretDrawer()}
                disabled={busyKey === 'save-secret-drawer'}
                className="h-11 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Lock className="h-3.5 w-3.5" />
                เข้ารหัสและบันทึก
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 9. 1-Step Confirmation AlertDialog */}
      {confirmDialog && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-label={confirmDialog.title}
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm bg-white rounded-3xl border border-slate-200 p-5 space-y-4 shadow-2xl">
            <div className="space-y-1.5">
              <h3 className="text-base font-bold text-slate-900">{confirmDialog.title}</h3>
              <p className="text-xs text-slate-500 leading-relaxed">{confirmDialog.description}</p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                className="h-10 px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={async () => {
                  const fn = confirmDialog.onConfirm;
                  setConfirmDialog(null);
                  try {
                    await fn();
                  } catch (err: any) {
                    pushToast('error', err?.message || 'ดำเนินการไม่สำเร็จ');
                  }
                }}
                className={`h-10 px-4 rounded-xl text-white text-xs font-bold cursor-pointer ${
                  confirmDialog.tone === 'danger'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-indigo-600 hover:bg-indigo-700'
                }`}
              >
                {confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
        </main>

        {/* =====================================================================
            DEDICATED 4-TAB ADMIN BOTTOM NAV (ZERO TEXT TRUNCATION)
        ===================================================================== */}
        <nav
          aria-label="แท็บศูนย์ควบคุมเจ้าของระบบ"
          data-testid="admin-bottom-nav"
          className="fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-xl border-t border-slate-200/80 pb-[env(safe-area-inset-bottom)] lg:hidden"
        >
          <div role="tablist" className="grid grid-cols-4 h-16 px-1.5">
            {adminNavItems.map((item) => {
              const Icon = item.icon;
              const isSelected = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => handleSelectTab(item.key)}
                  className={`relative flex flex-col items-center justify-center gap-1 min-h-[48px] active:scale-[0.96] transition-all cursor-pointer ${
                    isSelected
                      ? 'text-violet-700 font-semibold'
                      : 'text-slate-500 hover:text-slate-800 font-medium'
                  }`}
                >
                  {isSelected && (
                    <motion.span
                      layoutId="adminBottomNavIndicator"
                      transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                      className="absolute top-0 inset-x-6 h-[2.5px] rounded-full bg-violet-600"
                    />
                  )}
                  <span
                    className={`relative h-7 w-11 rounded-xl flex items-center justify-center transition-colors ${
                      isSelected ? 'bg-violet-50 text-violet-600' : 'text-slate-500'
                    }`}
                  >
                    <Icon strokeWidth={isSelected ? 2 : 1.75} className="h-[19px] w-[19px]" />
                    {item.badge > 0 && (
                      <span className="absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white tabular-nums">
                        {item.badge}
                      </span>
                    )}
                  </span>
                  <span className="text-[11px] leading-none whitespace-nowrap">
                    {item.mobileLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      </div>
    </div>
  );
}
