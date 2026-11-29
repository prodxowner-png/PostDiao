import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Crown,
  ImageOff,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
  XCircle,
  ZoomIn,
} from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { db, OperationType } from '../../lib/firebase';
import { useWorkspace } from '../../context/WorkspaceContext';
import {
  BILLING_PLANS,
  FOUNDER_PASS_MAX_SEATS,
  type PaidPlanCode,
} from '../../lib/billing/plans';
import {
  applyApprovedPlanToSubscription,
  createTrialSubscription,
  type PaymentSlipRecord,
  type SubscriptionRecord,
} from '../../lib/billing/guard';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { Input } from '../ui/input';
import type { AppView } from '../../lib/types';

interface AdminPaymentsViewProps {
  onNavigate: (view: AppView) => void;
}

type StatusFilter = 'pending' | 'all' | 'approved' | 'rejected';
type AccessState = 'checking' | 'authorized' | 'denied';

function formatDateTimeThai(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '—';
  return new Intl.DateTimeFormat('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed);
}

function isSafeSlipImageSrc(raw: string): boolean {
  const value = raw.trim();
  if (!value) return false;
  if (value.startsWith('https://')) return true;
  if (/^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[a-zA-Z0-9+/=]+$/.test(value)) {
    return true;
  }
  return false;
}

function SlipStatusBadge({ status }: { status: PaymentSlipRecord['status'] }) {
  if (status === 'approved') {
    return (
      <Badge variant="success">
        <CheckCircle2 strokeWidth={1.75} className="h-3 w-3 shrink-0" />
        อนุมัติแล้ว
      </Badge>
    );
  }
  if (status === 'rejected') {
    return (
      <Badge variant="destructive">
        <XCircle strokeWidth={1.75} className="h-3 w-3 shrink-0" />
        ปฏิเสธแล้ว
      </Badge>
    );
  }
  return (
    <Badge variant="warning">
      <Clock strokeWidth={1.75} className="h-3 w-3 shrink-0" />
      รอตรวจสอบ
    </Badge>
  );
}

export function AdminPaymentsView({ onNavigate }: AdminPaymentsViewProps) {
  const {
    authReady,
    user,
    isDemoMode,
    founderPassStats,
    getAuthHeaders,
    refreshBilling,
    showToast,
  } = useWorkspace();

  const [accessState, setAccessState] = useState<AccessState>('checking');
  const [reviewerEmail, setReviewerEmail] = useState<string | null>(null);
  const [slips, setSlips] = useState<PaymentSlipRecord[]>([]);
  const [seatsInfo, setSeatsInfo] = useState(founderPassStats);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [filter, setFilter] = useState<StatusFilter>('pending');
  const [searchQuery, setSearchQuery] = useState('');
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [processingAction, setProcessingAction] = useState<'approve' | 'reject' | null>(null);
  const [previewSlip, setPreviewSlip] = useState<PaymentSlipRecord | null>(null);

  const loadPayments = useCallback(async () => {
    if (!authReady) return;

    // In live mode, require a signed-in user with a verified email before calling admin APIs
    if (!isDemoMode && (!user?.email || !user.emailVerified)) {
      setAccessState('denied');
      setReviewerEmail(null);
      setSlips([]);
      setErrorMsg(
        'กรุณาเข้าสู่ระบบด้วยบัญชี Google ที่ยืนยันอีเมลแล้วและอยู่ในรายการ ADMIN_EMAILS'
      );
      return;
    }

    setRefreshing(true);
    setErrorMsg(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/payments', { headers });
      const data = (await res.json()) as {
        error?: string;
        slips?: PaymentSlipRecord[];
        founderPass?: { approvedSeats: number; remainingSeats: number; maxSeats: number };
        reviewerEmail?: string | null;
        isDemoAdmin?: boolean;
      };

      if (res.status === 401 || res.status === 403) {
        setAccessState('denied');
        setReviewerEmail(null);
        setSlips([]);
        setErrorMsg(
          data.error ??
            'บัญชีของคุณไม่ได้รับอนุญาตให้เข้าถึงหน้าอนุมัติสลิป (จำกัดเฉพาะอีเมลใน ADMIN_EMAILS)'
        );
        return;
      }

      if (!res.ok) {
        throw new Error(data.error ?? 'ไม่สามารถโหลดรายการสลิปได้');
      }

      // Bind live signed-in user email strictly to the server-verified ADMIN_EMAILS reviewer
      if (!isDemoMode && user?.email) {
        const verifiedServerEmail = (data.reviewerEmail ?? '').trim().toLowerCase();
        const activeUserEmail = user.email.trim().toLowerCase();
        if (data.isDemoAdmin || !verifiedServerEmail || verifiedServerEmail !== activeUserEmail) {
          setAccessState('denied');
          setReviewerEmail(null);
          setSlips([]);
          setErrorMsg(
            'อีเมลผู้ใช้งานปัจจุบันไม่ตรงกับสิทธิ์ผู้ดูแลที่ยืนยันบนเซิร์ฟเวอร์ (ADMIN_EMAILS)'
          );
          return;
        }
      }

      setAccessState('authorized');
      setReviewerEmail(data.reviewerEmail ?? user?.email ?? null);

      let combinedSlips = data.slips ?? [];

      // When signed in with live Firebase Auth as server-verified admin, also merge Firestore paymentSlips
      if (user && !isDemoMode && user.emailVerified) {
        try {
          const snap = await getDocs(collection(db, 'paymentSlips'));
          const fsSlips: PaymentSlipRecord[] = snap.docs.map((d) => {
            const raw = d.data();
            const createdAtVal =
              raw.createdAt && typeof raw.createdAt === 'object' && 'toDate' in raw.createdAt
                ? raw.createdAt.toDate().toISOString()
                : new Date().toISOString();
            return {
              id: d.id,
              ownerId: String(raw.ownerId ?? ''),
              workspaceId: String(raw.workspaceId ?? ''),
              workspaceName: String(raw.workspaceName || 'PostDiao Store'),
              submitterEmail: String(raw.submitterEmail || ''),
              planCode: (raw.planCode as PaidPlanCode) || 'starter_monthly',
              amountThb: Number(raw.amountThb ?? 0),
              slipImageUrl: String(raw.slipImageUrl || ''),
              slipRef: raw.slipRef ? String(raw.slipRef) : null,
              status: (raw.status as PaymentSlipRecord['status']) || 'pending',
              note: String(raw.note || ''),
              createdAt: createdAtVal,
              reviewedAt: raw.reviewedAt ? String(raw.reviewedAt) : null,
              reviewedBy: raw.reviewedBy ? String(raw.reviewedBy) : null,
            };
          });
          const byId = new Map<string, PaymentSlipRecord>();
          for (const s of combinedSlips) byId.set(s.id, s);
          for (const s of fsSlips) byId.set(s.id, s);
          combinedSlips = Array.from(byId.values()).sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          );
        } catch (fsErr) {
          console.error(
            'Firestore Error:',
            JSON.stringify({
              operationType: OperationType.LIST,
              path: 'paymentSlips',
              error: fsErr instanceof Error ? fsErr.message : String(fsErr),
            })
          );
        }
      }

      setSlips(combinedSlips);
      if (data.founderPass) {
        setSeatsInfo(data.founderPass);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ไม่สามารถโหลดรายการสลิปได้');
      setAccessState((prev) => (prev === 'checking' ? 'denied' : prev));
    } finally {
      setRefreshing(false);
    }
  }, [authReady, getAuthHeaders, isDemoMode, user]);

  useEffect(() => {
    void loadPayments();
  }, [loadPayments]);

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    for (const s of slips) {
      if (s.status === 'pending') pending += 1;
      else if (s.status === 'approved') approved += 1;
      else if (s.status === 'rejected') rejected += 1;
    }
    return { pending, approved, rejected, total: slips.length };
  }, [slips]);

  const filteredSlips = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return slips.filter((s) => {
      if (filter !== 'all' && s.status !== filter) return false;
      if (!q) return true;
      const planName = BILLING_PLANS[s.planCode]?.thaiName?.toLowerCase() ?? '';
      return (
        s.workspaceName.toLowerCase().includes(q) ||
        s.submitterEmail.toLowerCase().includes(q) ||
        (s.slipRef ?? '').toLowerCase().includes(q) ||
        (s.note ?? '').toLowerCase().includes(q) ||
        planName.includes(q)
      );
    });
  }, [filter, searchQuery, slips]);

  async function handleReview(slip: PaymentSlipRecord, action: 'approve' | 'reject') {
    if (slip.status !== 'pending' || processingId) return;
    setProcessingId(slip.id);
    setProcessingAction(action);

    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/admin/payments/${encodeURIComponent(slip.id)}/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({ action }),
      });

      const data = (await res.json()) as {
        error?: string;
        slip?: PaymentSlipRecord;
        subscription?: SubscriptionRecord;
        founderPass?: { approvedSeats: number; remainingSeats: number; maxSeats: number };
      };

      // Strictly enforce server ADMIN_EMAILS check before any client Firestore commit
      if (res.status === 401 || res.status === 403) {
        setAccessState('denied');
        throw new Error(data.error ?? 'ไม่มีสิทธิ์อนุมัติรายการชำระเงิน');
      }

      let updatedSlip: PaymentSlipRecord | null = res.ok && data.slip ? data.slip : null;
      let nextFounderPass = data.founderPass ?? null;

      // In live Firebase mode, atomically update Firestore paymentSlips + subscriptions + billingMeta
      if (user && !isDemoMode) {
        const slipRef = doc(db, 'paymentSlips', slip.id);
        const fsSlipSnap = await getDoc(slipRef);
        if (fsSlipSnap.exists()) {
          const nowIso = new Date().toISOString();
          const batch = writeBatch(db);
          const reviewedRefCode =
            data.slip?.slipRef ||
            `MANUAL_${slip.id.slice(-8).toUpperCase()}_${Date.now().toString().slice(-5)}`;
          const actorEmail = reviewerEmail || user.email || 'admin';

          batch.update(slipRef, {
            status: action === 'approve' ? 'approved' : 'rejected',
            slipRef: action === 'approve' ? reviewedRefCode : '',
            note: slip.note,
            reviewedAt: nowIso,
            reviewedBy: actorEmail,
          });

          if (action === 'approve') {
            const subRef = doc(db, 'subscriptions', slip.workspaceId);
            const subSnap = await getDoc(subRef);
            const currentSub: SubscriptionRecord = subSnap.exists()
              ? {
                  workspaceId: slip.workspaceId,
                  ownerId: String(subSnap.data().ownerId || slip.ownerId),
                  workspaceName: String(subSnap.data().workspaceName || slip.workspaceName),
                  planCode: subSnap.data().planCode || 'trial',
                  status: subSnap.data().status || 'trialing',
                  expiresAt: subSnap.data().expiresAt ? String(subSnap.data().expiresAt) : null,
                  aiQuotaLimit: Number(subSnap.data().aiQuotaLimit ?? 15),
                  aiQuotaUsed: Number(subSnap.data().aiQuotaUsed ?? 0),
                  quotaResetAt: String(subSnap.data().quotaResetAt || nowIso),
                  botRulesLimit: Number(subSnap.data().botRulesLimit ?? 2),
                  createdAt: nowIso,
                  updatedAt: nowIso,
                }
              : createTrialSubscription({
                  workspaceId: slip.workspaceId,
                  ownerId: slip.ownerId,
                  workspaceName: slip.workspaceName,
                });

            const metaRef = doc(db, 'billingMeta', 'founderPass');
            const metaSnap = await getDoc(metaRef);
            const currentSeats = metaSnap.exists()
              ? Number(metaSnap.data().approvedSeats ?? seatsInfo.approvedSeats)
              : seatsInfo.approvedSeats;

            const applied = applyApprovedPlanToSubscription({
              current: currentSub,
              planCode: slip.planCode,
              approvedFounderSeats: currentSeats,
            });
            if (!applied.ok) {
              throw new Error(applied.error);
            }

            if (subSnap.exists()) {
              batch.update(subRef, {
                planCode: applied.nextSubscription.planCode,
                status: applied.nextSubscription.status,
                expiresAt: applied.nextSubscription.expiresAt ?? '',
                aiQuotaLimit: applied.nextSubscription.aiQuotaLimit,
                aiQuotaUsed: applied.nextSubscription.aiQuotaUsed,
                quotaResetAt: applied.nextSubscription.quotaResetAt,
                botRulesLimit: applied.nextSubscription.botRulesLimit,
                updatedAt: serverTimestamp(),
              });
            } else {
              batch.set(subRef, {
                ownerId: slip.ownerId,
                workspaceId: slip.workspaceId,
                workspaceName: slip.workspaceName,
                planCode: applied.nextSubscription.planCode,
                status: applied.nextSubscription.status,
                expiresAt: applied.nextSubscription.expiresAt ?? '',
                aiQuotaLimit: applied.nextSubscription.aiQuotaLimit,
                aiQuotaUsed: applied.nextSubscription.aiQuotaUsed,
                quotaResetAt: applied.nextSubscription.quotaResetAt,
                botRulesLimit: applied.nextSubscription.botRulesLimit,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }

            if (slip.planCode === 'founder_pass') {
              if (metaSnap.exists()) {
                batch.update(metaRef, {
                  approvedSeats: applied.nextFounderSeats,
                  updatedAt: serverTimestamp(),
                });
              } else {
                batch.set(metaRef, {
                  approvedSeats: applied.nextFounderSeats,
                  maxSeats: FOUNDER_PASS_MAX_SEATS,
                  updatedAt: serverTimestamp(),
                });
              }
              nextFounderPass = {
                approvedSeats: applied.nextFounderSeats,
                remainingSeats: Math.max(0, FOUNDER_PASS_MAX_SEATS - applied.nextFounderSeats),
                maxSeats: FOUNDER_PASS_MAX_SEATS,
              };
            }
          }

          try {
            await batch.commit();
          } catch (commitErr) {
            console.error(
              'Firestore Error:',
              JSON.stringify({
                operationType: OperationType.WRITE,
                path: `paymentSlips/${slip.id}`,
                error: commitErr instanceof Error ? commitErr.message : String(commitErr),
              })
            );
            throw new Error('ไม่สามารถบันทึกสถานะการอนุมัติลงฐานข้อมูลได้ กรุณาตรวจสอบสิทธิ์ผู้ดูแลระบบ');
          }

          updatedSlip = {
            ...slip,
            status: action === 'approve' ? 'approved' : 'rejected',
            slipRef: action === 'approve' ? reviewedRefCode : null,
            reviewedAt: nowIso,
            reviewedBy: actorEmail,
          };
        } else if (!res.ok) {
          throw new Error(data.error ?? 'ดำเนินการอนุมัติไม่สำเร็จ');
        }
      } else if (!res.ok) {
        throw new Error(data.error ?? 'ดำเนินการอนุมัติไม่สำเร็จ');
      }

      if (nextFounderPass) {
        setSeatsInfo(nextFounderPass);
      }

      const resolvedSlip: PaymentSlipRecord = updatedSlip ?? {
        ...slip,
        status: action === 'approve' ? 'approved' : 'rejected',
        reviewedAt: new Date().toISOString(),
        reviewedBy: reviewerEmail,
      };

      setSlips((prev) => prev.map((item) => (item.id === slip.id ? resolvedSlip : item)));
      setPreviewSlip((prev) => (prev && prev.id === slip.id ? resolvedSlip : prev));

      await refreshBilling();
      showToast(
        action === 'approve' ? 'success' : 'info',
        action === 'approve'
          ? `อนุมัติ ${BILLING_PLANS[slip.planCode].thaiName} ให้ "${slip.workspaceName}" เรียบร้อยแล้ว`
          : `ปฏิเสธสลิปของ "${slip.workspaceName}" เรียบร้อยแล้ว`
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'ไม่สามารถดำเนินการได้');
    } finally {
      setProcessingId(null);
      setProcessingAction(null);
    }
  }

  // Gate 1: Verifying ADMIN_EMAILS access before exposing admin console UI
  if (accessState === 'checking') {
    return (
      <div className="max-w-lg mx-auto py-16">
        <div className="stripe-card p-8 text-center space-y-3">
          <Loader2 className="h-6 w-6 animate-spin text-[#635BFF] mx-auto" />
          <div className="space-y-1">
            <p className="text-sm font-semibold text-[#0A2540]">กำลังตรวจสอบสิทธิ์ผู้ดูแลระบบ</p>
            <p className="text-xs text-[#697386]">ยืนยันตัวตนกับรายการอีเมลผู้ดูแล (ADMIN_EMAILS)</p>
          </div>
        </div>
      </div>
    );
  }

  // Gate 2: Strictly restricted to ADMIN_EMAILS
  if (accessState === 'denied') {
    return (
      <div className="max-w-lg mx-auto py-12">
        <div className="stripe-card p-7 text-center space-y-5">
          <div className="h-12 w-12 rounded-xl bg-[#FEF2F2] border border-[#FECDD3] text-[#BE123C] flex items-center justify-center mx-auto">
            <ShieldAlert strokeWidth={1.75} className="h-6 w-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-semibold text-[#0A2540]">จำกัดสิทธิ์เฉพาะผู้ดูแลระบบ</h1>
            <p className="text-sm text-[#425466] leading-relaxed">
              {errorMsg ??
                'หน้านี้เปิดให้เข้าถึงเฉพาะอีเมลผู้ดูแลที่กำหนดไว้ในตัวแปรระบบ ADMIN_EMAILS เท่านั้น'}
            </p>
            {user?.email && (
              <p className="text-xs text-[#697386] pt-1 break-all">
                บัญชีที่เข้าสู่ระบบปัจจุบัน:{' '}
                <span className="font-medium text-[#0A2540]">{user.email}</span>
              </p>
            )}
          </div>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
            <Button
              type="button"
              variant="default"
              onClick={() => onNavigate('billing')}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px]"
            >
              กลับหน้าแพ็กเกจและการชำระเงิน
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => onNavigate('overview')}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px]"
            >
              กลับหน้าภาพรวม
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 min-w-0">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="success">
              <ShieldCheck strokeWidth={1.75} className="h-3.5 w-3.5" />
              Owner Approval Console
            </Badge>
            {reviewerEmail && (
              <span className="text-[11px] text-[#697386] truncate max-w-full">
                ผู้ดูแล: <span className="text-[#0A2540] font-medium">{reviewerEmail}</span>
              </span>
            )}
          </div>
          <h1 className="text-xl sm:text-2xl font-semibold text-[#0A2540] tracking-tight">
            อนุมัติสลิปการชำระเงิน
          </h1>
          <p className="text-sm text-[#425466]">
            ตรวจสอบสลิปโอน PromptPay และอนุมัติเปิดสิทธิ์แพ็กเกจแบบ 1 คลิก
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void loadPayments()}
          disabled={refreshing}
          className="self-start sm:self-auto min-h-[44px] sm:min-h-[38px] shrink-0"
        >
          <RefreshCw
            strokeWidth={1.75}
            className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
          />
          รีเฟรชรายการ
        </Button>
      </div>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="stripe-card p-4">
          <p className="text-xs font-medium text-[#425466]">รอตรวจสอบ</p>
          <p className="text-2xl font-semibold text-[#B45309] font-sans tabular-nums tracking-tight mt-1">
            {counts.pending}
          </p>
        </div>
        <div className="stripe-card p-4">
          <p className="text-xs font-medium text-[#425466]">อนุมัติแล้ว</p>
          <p className="text-2xl font-semibold text-[#047857] font-sans tabular-nums tracking-tight mt-1">
            {counts.approved}
          </p>
        </div>
        <div className="stripe-card p-4">
          <p className="text-xs font-medium text-[#425466]">ปฏิเสธแล้ว</p>
          <p className="text-2xl font-semibold text-[#0A2540] font-sans tabular-nums tracking-tight mt-1">
            {counts.rejected}
          </p>
        </div>
        <div className="stripe-card p-4">
          <p className="text-xs font-medium text-[#425466] flex items-center gap-1 truncate">
            <Crown strokeWidth={1.75} className="h-3.5 w-3.5 text-[#635BFF] shrink-0" />
            <span className="truncate">Founder Pass คงเหลือ</span>
          </p>
          <p className="text-2xl font-semibold text-[#0A2540] font-sans tabular-nums tracking-tight mt-1">
            {seatsInfo.remainingSeats}
            <span className="text-xs font-normal text-[#697386]">/{seatsInfo.maxSeats}</span>
          </p>
        </div>
      </div>

      {/* Filter Tabs + Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="ตัวกรองสถานะสลิปการชำระเงิน"
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 max-w-full"
        >
          {(
            [
              { id: 'pending', label: `รอตรวจสอบ (${counts.pending})` },
              { id: 'all', label: `ทั้งหมด (${counts.total})` },
              { id: 'approved', label: `อนุมัติแล้ว (${counts.approved})` },
              { id: 'rejected', label: `ปฏิเสธแล้ว (${counts.rejected})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              onClick={() => setFilter(tab.id)}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer font-sans tabular-nums shrink-0 ${
                filter === tab.id
                  ? 'bg-[#635BFF] text-white shadow-xs'
                  : 'bg-white border border-[#E3E8EE] text-[#425466] hover:border-[#CBD5E1] hover:text-[#0A2540]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            strokeWidth={1.75}
            className="h-3.5 w-3.5 text-[#697386] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
          />
          <Input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ค้นหาร้านค้า อีเมล หรือเลขอ้างอิง"
            aria-label="ค้นหารายการสลิป"
            className="h-10 sm:h-9 pl-8 pr-3 text-xs"
          />
        </div>
      </div>

      {/* Slips List Card */}
      <section className="stripe-card overflow-hidden">
        {refreshing && slips.length === 0 ? (
          <div className="py-12 flex flex-col items-center justify-center gap-2 text-[#697386]">
            <Loader2 className="h-5 w-5 animate-spin text-[#635BFF]" />
            <span className="text-xs">กำลังโหลดรายการสลิป...</span>
          </div>
        ) : errorMsg ? (
          <div className="p-6 text-center text-sm text-[#BE123C] flex items-center justify-center gap-2">
            <AlertCircle strokeWidth={1.75} className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        ) : filteredSlips.length === 0 ? (
          <div className="py-14 px-4 text-center space-y-1.5">
            <p className="text-sm font-medium text-[#0A2540]">
              {searchQuery.trim() ? 'ไม่พบรายการสลิปที่ตรงกับคำค้นหา' : 'ไม่มีรายการสลิปในหมวดนี้'}
            </p>
            <p className="text-xs text-[#697386]">
              {searchQuery.trim()
                ? 'ลองล้างคำค้นหาหรือสลับตัวกรองสถานะด้านบน'
                : 'เมื่อมีลูกค้าแจ้งชำระเงินผ่าน PromptPay QR รายการจะแสดงที่นี่ทันที'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#EDF2F7]">
            {filteredSlips.map((slip) => {
              const plan = BILLING_PLANS[slip.planCode];
              const isBusy = processingId === slip.id;
              const safeImg = isSafeSlipImageSrc(slip.slipImageUrl);

              return (
                <article
                  key={slip.id}
                  className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#F5F5F7]/60 transition-colors"
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    {safeImg ? (
                      <button
                        type="button"
                        onClick={() => setPreviewSlip(slip)}
                        aria-label={`ดูรูปสลิปของ ${slip.workspaceName}`}
                        className="relative group h-20 w-16 rounded-lg overflow-hidden border border-[#E3E8EE] bg-[#EFF1F4] shrink-0 cursor-pointer"
                      >
                        <img
                          src={slip.slipImageUrl}
                          alt={`สลิป ${slip.workspaceName}`}
                          className="h-full w-full object-cover"
                        />
                        <span className="absolute inset-0 bg-[#0A2540]/0 group-hover:bg-[#0A2540]/35 flex items-center justify-center transition-colors">
                          <ZoomIn className="h-4 w-4 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                        </span>
                      </button>
                    ) : (
                      <div
                        aria-label="ไม่มีตัวอย่างภาพสลิป"
                        className="h-20 w-16 rounded-lg border border-[#E3E8EE] bg-[#EFF1F4] text-[#697386] flex items-center justify-center shrink-0"
                      >
                        <ImageOff strokeWidth={1.75} className="h-4 w-4" />
                      </div>
                    )}

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-sm font-semibold text-[#0A2540] break-words">
                          {slip.workspaceName}
                        </h2>
                        <SlipStatusBadge status={slip.status} />
                      </div>

                      <p className="text-xs font-medium text-[#425466]">
                        {plan?.thaiName ?? slip.planCode}{' '}
                        <span className="font-semibold text-[#0A2540] font-sans tabular-nums">
                          · ฿{slip.amountThb.toLocaleString()}
                        </span>
                      </p>

                      <p className="text-[11px] text-[#697386] flex flex-wrap items-center gap-x-2 gap-y-0.5 font-sans tabular-nums break-all">
                        <span className="inline-flex items-center gap-1 whitespace-nowrap">
                          <Clock strokeWidth={1.75} className="h-3 w-3 text-[#697386]" />
                          {formatDateTimeThai(slip.createdAt)}
                        </span>
                        {slip.submitterEmail && <span>· {slip.submitterEmail}</span>}
                        {slip.note && <span className="break-words">· “{slip.note}”</span>}
                      </p>
                    </div>
                  </div>

                  {slip.status === 'pending' ? (
                    <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 shrink-0 sm:self-center w-full sm:w-auto">
                      <button
                        type="button"
                        disabled={Boolean(processingId)}
                        onClick={() => void handleReview(slip, 'reject')}
                        aria-label={`ปฏิเสธสลิปของ ${slip.workspaceName}`}
                        className="min-h-[44px] px-4 rounded-lg border border-[#E3E8EE] bg-white hover:border-[#FECDD3] hover:bg-[#FEF2F2] text-xs font-semibold text-[#425466] hover:text-[#BE123C] inline-flex items-center justify-center gap-1.5 transition-colors active:scale-[0.985] cursor-pointer disabled:opacity-50"
                      >
                        {isBusy && processingAction === 'reject' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <X strokeWidth={1.75} className="h-3.5 w-3.5" />
                        )}
                        ปฏิเสธ
                      </button>
                      <Button
                        type="button"
                        variant="default"
                        disabled={Boolean(processingId)}
                        onClick={() => void handleReview(slip, 'approve')}
                        aria-label={`อนุมัติสลิปของ ${slip.workspaceName}`}
                        className="min-h-[44px] px-4 text-xs"
                      >
                        {isBusy && processingAction === 'approve' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Check strokeWidth={2} className="h-3.5 w-3.5" />
                        )}
                        อนุมัติ
                      </Button>
                    </div>
                  ) : (
                    <div className="text-[11px] text-[#697386] sm:text-right shrink-0 font-sans tabular-nums space-y-0.5 break-all">
                      {slip.reviewedAt && <p>ตรวจเมื่อ {formatDateTimeThai(slip.reviewedAt)}</p>}
                      {slip.slipRef && <p className="text-[#425466]">อ้างอิง {slip.slipRef}</p>}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Slip Image Lightbox Modal with 1-Click Approve / Reject */}
      {previewSlip && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="ภาพสลิปการโอนเงินขนาดใหญ่"
          onClick={() => setPreviewSlip(null)}
          className="fixed inset-0 z-50 bg-[#0A2540]/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-xl border border-[#E3E8EE] max-w-md w-full max-h-[90dvh] flex flex-col overflow-hidden stripe-popover my-auto"
          >
            <div className="px-4 py-3 border-b border-[#EDF2F7] flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-[#0A2540] truncate">
                    {previewSlip.workspaceName}
                  </p>
                  <SlipStatusBadge status={previewSlip.status} />
                </div>
                <p className="text-xs text-[#697386] font-sans tabular-nums mt-0.5">
                  {BILLING_PLANS[previewSlip.planCode]?.thaiName ?? previewSlip.planCode} · ฿
                  {previewSlip.amountThb.toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewSlip(null)}
                aria-label="ปิดภาพสลิป"
                className="min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center text-[#697386] hover:text-[#0A2540] hover:bg-[#EFF1F4] transition-colors cursor-pointer shrink-0"
              >
                <X strokeWidth={1.75} className="h-4 w-4" />
              </button>
            </div>

            <div className="p-4 bg-[#F5F5F7] flex items-center justify-center overflow-y-auto">
              {isSafeSlipImageSrc(previewSlip.slipImageUrl) ? (
                <img
                  src={previewSlip.slipImageUrl}
                  alt={`สลิปโอนเงิน ${previewSlip.workspaceName}`}
                  className="max-h-[55vh] max-w-full w-auto rounded-lg object-contain border border-[#E3E8EE] bg-white"
                />
              ) : (
                <div className="py-12 text-center text-xs text-[#697386] space-y-2">
                  <ImageOff strokeWidth={1.75} className="h-6 w-6 mx-auto" />
                  <p>ไม่สามารถแสดงภาพสลิปนี้ได้</p>
                </div>
              )}
            </div>

            {previewSlip.status === 'pending' && (
              <div className="px-4 py-3 border-t border-[#EDF2F7] bg-white grid grid-cols-2 gap-2.5 shrink-0 pb-safe">
                <button
                  type="button"
                  disabled={Boolean(processingId)}
                  onClick={() => void handleReview(previewSlip, 'reject')}
                  className="min-h-[44px] px-4 rounded-lg border border-[#E3E8EE] bg-white hover:border-[#FECDD3] hover:bg-[#FEF2F2] text-xs font-semibold text-[#425466] hover:text-[#BE123C] inline-flex items-center justify-center gap-1.5 transition-colors active:scale-[0.985] cursor-pointer disabled:opacity-50"
                >
                  {processingId === previewSlip.id && processingAction === 'reject' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <X strokeWidth={1.75} className="h-3.5 w-3.5" />
                  )}
                  ปฏิเสธสลิป
                </button>
                <Button
                  type="button"
                  variant="default"
                  disabled={Boolean(processingId)}
                  onClick={() => void handleReview(previewSlip, 'approve')}
                  className="min-h-[44px] px-4 text-xs"
                >
                  {processingId === previewSlip.id && processingAction === 'approve' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Check strokeWidth={2} className="h-3.5 w-3.5" />
                  )}
                  อนุมัติ 1 คลิก
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
