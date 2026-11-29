import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  KeyRound,
  Loader2,
  Save,
  ShieldCheck,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { parseApiJsonResponse } from '../../lib/http';

function daysUntil(iso: string): number | null {
  if (!iso) return null;
  const diff = new Date(iso).getTime() - Date.now();
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

export function ConnectionsView() {
  const {
    socialAccounts,
    adAccounts,
    campaigns,
    connectLineAccount,
    syncMetaConnectedAssets,
    updateAdAccount,
    showToast,
  } = useWorkspace();

  const [lineToken, setLineToken] = useState('');
  const [lineSubmitting, setLineSubmitting] = useState(false);
  const [lineError, setLineError] = useState<string | null>(null);
  const [metaConnecting, setMetaConnecting] = useState(false);
  const [metaNotice, setMetaNotice] = useState<string | null>(null);
  const [capDrafts, setCapDrafts] = useState<Record<string, string>>({});
  const [savingCapId, setSavingCapId] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const metaStatus = params.get('meta');
    const metaError = params.get('meta_error');

    if (metaStatus === 'connected') {
      void syncMetaConnectedAssets().catch(() => {
        setMetaNotice('เชื่อมต่อ Meta สำเร็จแล้ว แต่ไม่สามารถซิงก์รายการเพจอัตโนมัติได้ กรุณาลองรีเฟรชหน้า');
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
        invalid_state: 'เซสชันยืนยันตัวตน Meta หมดอายุหรือไม่ถูกต้อง กรุณากดเชื่อมต่อใหม่อีกครั้ง',
        missing_config: 'ยังไม่ได้ตั้งค่า META_APP_ID หรือ META_APP_SECRET ใน Settings > Secrets',
        token_exchange: 'ไม่สามารถแลก Token จาก Meta ได้ กรุณาตรวจสอบสิทธิ์แอป Meta Developers',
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

  const metaSocialAccounts = socialAccounts.filter(
    (a) => a.platform === 'facebook' || a.platform === 'instagram'
  );
  const lineAccounts = socialAccounts.filter((a) => a.platform === 'line');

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
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ');
    } finally {
      setSavingCapId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Executive Header with compact Security Shield Badge */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900">
            เชื่อมต่อบัญชี
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            จัดการช่องทางโซเชียลและบัญชีโฆษณาของร้านในที่เดียว
          </p>
        </div>
        <span className="self-start sm:self-auto inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15 whitespace-nowrap shrink-0">
          <ShieldCheck strokeWidth={1.75} className="h-3.5 w-3.5" />
          เข้ารหัสระดับองค์กร
        </span>
      </div>

      {/* Meta Ecosystem Single-Layer Card (ZERO nested bordered cards) */}
      <section className="bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3.5">
          <div className="space-y-0.5">
            <h2 className="text-base font-semibold text-slate-900">Meta Ecosystem</h2>
            <p className="text-xs text-slate-500">
              Facebook Page, Instagram Business และบัญชีโฆษณา Meta
            </p>
          </div>
          <button
            type="button"
            onClick={handleStartMetaOAuth}
            disabled={metaConnecting}
            className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            {metaConnecting ? (
              <Loader2 strokeWidth={1.75} className="h-4 w-4 animate-spin" />
            ) : (
              <ExternalLink strokeWidth={1.75} className="h-4 w-4" />
            )}
            เชื่อมต่อบัญชี Meta
          </button>
        </div>

        {metaNotice && (
          <div className="mx-5 mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-start gap-2.5">
            <AlertTriangle strokeWidth={1.75} className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <span>{metaNotice}</span>
          </div>
        )}

        {/* Connected FB & IG Pages (flat divide-y, zero nested border) */}
        <div className="px-5 pt-4 pb-2">
          <h3 className="text-xs font-semibold text-slate-500">เพจและบัญชีโซเชียล</h3>
        </div>
        <div className="divide-y divide-slate-100 border-b border-slate-100">
          {metaSocialAccounts.map((acc) => (
            <div
              key={acc.id}
              className="px-5 py-3.5 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 truncate">
                  {acc.accountName}
                </p>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {acc.platform === 'facebook' ? 'Facebook Page' : 'Instagram Business'}
                  <span className="text-[11px] text-slate-400 ml-1.5">
                    · {acc.platformAccountId}
                  </span>
                </p>
              </div>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap shrink-0 bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15">
                พร้อมใช้งาน
              </span>
            </div>
          ))}
        </div>

        {/* Connected Meta Ad Accounts with Daily Spend Cap Editor (flat divide-y) */}
        <div className="px-5 pt-4 pb-2 flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-slate-500">บัญชีโฆษณาและเพดานงบรายวัน</h3>
          <span className="text-[11px] text-slate-400">ป้องกันใช้งบเกินกำหนด</span>
        </div>
        <div className="divide-y divide-slate-100">
          {adAccounts.map((adAcc) => {
            const expDays = daysUntil(adAcc.tokenExpiresAt);
            const isExpiringSoon = expDays !== null && expDays < 7;
            const activeBudget = campaigns
              .filter((c) => c.adAccountId === adAcc.id && c.status === 'active')
              .reduce((sum, c) => sum + c.dailyBudget, 0);
            const draftVal = capDrafts[adAcc.id] ?? String(adAcc.dailySpendCap);

            return (
              <div key={adAcc.id} className="px-5 py-4 space-y-3">
                {/* Top row: Ad Account Name + whitespace-nowrap Token Expiry Pill */}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">
                      {adAcc.accountName}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5 font-sans tabular-nums">
                      <span className="text-[11px] text-slate-400">{adAcc.platformAdAccountId}</span>
                      {' · '}งบที่รันอยู่ ฿{activeBudget.toLocaleString()}/วัน
                    </p>
                  </div>
                  {expDays !== null && (
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap shrink-0 font-sans tabular-nums ${
                        isExpiringSoon
                          ? 'bg-amber-50 text-amber-700 ring-1 ring-amber-600/15'
                          : 'bg-slate-100 text-slate-600 ring-1 ring-slate-200'
                      }`}
                    >
                      เหลือ {Math.max(0, expDays)} วัน
                    </span>
                  )}
                </div>

                {/* Bottom row: flex-1 daily spend cap input + shrink-0 Obsidian Save button */}
                <div className="flex items-center gap-2">
                  <label htmlFor={`cap-${adAcc.id}`} className="sr-only">
                    เพดานงบรายวันสำหรับ {adAcc.accountName}
                  </label>
                  <div className="relative flex-1 min-w-0">
                    <span
                      aria-hidden="true"
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 pointer-events-none"
                    >
                      เพดาน/วัน ฿
                    </span>
                    <input
                      id={`cap-${adAcc.id}`}
                      type="number"
                      min={50}
                      step={50}
                      value={draftVal}
                      onChange={(e) =>
                        setCapDrafts((prev) => ({ ...prev, [adAcc.id]: e.target.value }))
                      }
                      className="w-full min-h-[42px] pl-20 pr-3 py-2 rounded-xl border border-slate-200/90 text-sm font-sans tabular-nums tracking-tight text-right text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleSaveCap(adAcc.id, adAcc.dailySpendCap)}
                    disabled={savingCapId === adAcc.id}
                    className="shrink-0 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
                  >
                    {savingCapId === adAcc.id ? (
                      <Loader2 strokeWidth={1.75} className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save strokeWidth={1.75} className="h-3.5 w-3.5" />
                    )}
                    บันทึก
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* LINE OA Single-Layer Card (ZERO nested bordered cards) */}
      <section className="bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] overflow-hidden">
        <div className="p-5 border-b border-slate-100 space-y-0.5">
          <h2 className="text-base font-semibold text-slate-900">LINE Official Account</h2>
          <p className="text-xs text-slate-500">
            ส่งข้อความ Broadcast และติดตามโควต้าข้อความรายเดือน
          </p>
        </div>

        {/* Connected LINE OA accounts & Quota Bar */}
        <div className="divide-y divide-slate-100 border-b border-slate-100">
          {lineAccounts.map((acc) => {
            const limit = acc.quotaLimit || 1000;
            const pct = Math.min(100, Math.round((acc.quotaUsed / limit) * 100));

            return (
              <div key={acc.id} className="p-5 space-y-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">
                      {acc.accountName}
                    </p>
                    <p className="text-[11px] text-slate-400 truncate mt-0.5">
                      {acc.platformAccountId}
                    </p>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap shrink-0 bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15">
                    เชื่อมต่อแล้ว
                  </span>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-600">โควต้า Broadcast เดือนนี้</span>
                    <span className="font-sans tabular-nums tracking-tight font-semibold text-slate-900 whitespace-nowrap">
                      {acc.quotaUsed.toLocaleString()} / {limit.toLocaleString()}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        pct > 85 ? 'bg-rose-500' : 'bg-indigo-600'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Connect New LINE OA Token Form */}
        <form onSubmit={handleConnectLine} className="p-5 space-y-3.5">
          <div className="space-y-1.5">
            <label
              htmlFor="line-channel-token"
              className="block text-xs font-medium text-slate-700"
            >
              เพิ่มหรืออัปเดต LINE Channel Access Token
            </label>
            <input
              id="line-channel-token"
              type="password"
              value={lineToken}
              onChange={(e) => setLineToken(e.target.value)}
              placeholder="วาง Channel Access Token จาก LINE Developers..."
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-200/90 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {lineError && (
            <p role="alert" className="text-xs text-rose-600">
              {lineError}
            </p>
          )}

          <button
            type="submit"
            disabled={lineSubmitting}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            {lineSubmitting ? (
              <Loader2 strokeWidth={1.75} className="h-4 w-4 animate-spin" />
            ) : (
              <KeyRound strokeWidth={1.75} className="h-4 w-4" />
            )}
            ทดสอบและเชื่อมต่อ
          </button>

          <p className="text-[11px] text-slate-400 text-center flex items-center justify-center gap-1.5">
            <ShieldCheck strokeWidth={1.75} className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            ข้อมูลการเชื่อมต่อทั้งหมดถูกเข้ารหัสอย่างปลอดภัยระดับองค์กร
          </p>
        </form>
      </section>
    </div>
  );
}
