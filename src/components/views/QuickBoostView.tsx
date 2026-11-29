import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Loader2,
  MapPin,
  MessageSquare,
  Rocket,
  ShieldCheck,
  ThumbsUp,
  X,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { META_AD_PRESETS } from '../../lib/ads/presets';
import { checkDailySpendCap } from '../../lib/ads/rule-schemas';
import type { AdPresetKey, AppView } from '../../lib/types';

interface QuickBoostViewProps {
  preselectedPostTargetId?: string | null;
  onNavigate: (view: AppView) => void;
}

const PRESET_ICONS: Record<AdPresetKey, typeof MessageSquare> = {
  messages: MessageSquare,
  engagement: ThumbsUp,
  local_awareness: MapPin,
};

export function QuickBoostView({ preselectedPostTargetId, onNavigate }: QuickBoostViewProps) {
  const { posts, adAccounts, campaigns, launchQuickBoost } = useWorkspace();

  const publishedFbOptions = useMemo(() => {
    const items: Array<{
      postId: string;
      postTargetId: string;
      accountName: string;
      caption: string;
      thumb: string;
      platformPostId: string;
    }> = [];
    for (const p of posts) {
      for (const t of p.targets) {
        if (t.platform === 'facebook' && t.status === 'published') {
          items.push({
            postId: p.id,
            postTargetId: t.id,
            accountName: t.accountName,
            caption: t.customCaption || p.baseCaption,
            thumb: p.mediaUrls[0]?.url ?? '',
            platformPostId: t.platformPostId,
          });
        }
      }
    }
    return items;
  }, [posts]);

  const activeAdAccounts = useMemo(
    () => adAccounts.filter((a) => a.isActive),
    [adAccounts]
  );

  const [selectedTargetId, setSelectedTargetId] = useState<string>('');
  const [selectedAdAccountId, setSelectedAdAccountId] = useState<string>('');
  const [presetKey, setPresetKey] = useState<AdPresetKey>('messages');
  const [dailyBudget, setDailyBudget] = useState<number>(300);
  const [durationDays, setDurationDays] = useState<number>(3);
  const [radiusKm, setRadiusKm] = useState<number>(5);
  const [campaignName, setCampaignName] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [launching, setLaunching] = useState(false);

  useEffect(() => {
    if (
      preselectedPostTargetId &&
      publishedFbOptions.some((o) => o.postTargetId === preselectedPostTargetId)
    ) {
      setSelectedTargetId(preselectedPostTargetId);
    } else if (!selectedTargetId && publishedFbOptions.length > 0) {
      setSelectedTargetId(publishedFbOptions[0].postTargetId);
    }
  }, [preselectedPostTargetId, publishedFbOptions, selectedTargetId]);

  useEffect(() => {
    if (!selectedAdAccountId && activeAdAccounts.length > 0) {
      setSelectedAdAccountId(activeAdAccounts[0].id);
    }
  }, [activeAdAccounts, selectedAdAccountId]);

  const selectedPost = publishedFbOptions.find((o) => o.postTargetId === selectedTargetId);
  const selectedAdAccount = activeAdAccounts.find((a) => a.id === selectedAdAccountId);

  const currentActiveBudget = useMemo(() => {
    if (!selectedAdAccount) return 0;
    return campaigns
      .filter((c) => c.adAccountId === selectedAdAccount.id && c.status === 'active')
      .reduce((sum, c) => sum + c.dailyBudget, 0);
  }, [campaigns, selectedAdAccount]);

  const capCheck = useMemo(() => {
    return checkDailySpendCap({
      currentActiveDailyBudget: currentActiveBudget,
      newDailyBudget: Number.isFinite(dailyBudget) ? dailyBudget : 0,
      dailySpendCap: selectedAdAccount?.dailySpendCap ?? 0,
    });
  }, [currentActiveBudget, dailyBudget, selectedAdAccount]);

  const estimatedTotal = Math.max(0, (Number.isFinite(dailyBudget) ? dailyBudget : 0) * durationDays);

  function handleOpenConfirm() {
    setError(null);
    if (!selectedPost) {
      setError('กรุณาเลือกโพสต์ Facebook ที่เผยแพร่แล้ว');
      return;
    }
    if (!selectedAdAccount) {
      setError('กรุณาเลือกบัญชีโฆษณา');
      return;
    }
    if (!Number.isFinite(dailyBudget) || dailyBudget < 50) {
      setError('งบประมาณโฆษณาขั้นต่ำคือ 50 บาทต่อวัน');
      return;
    }
    if (!capCheck.allowed) {
      setError(
        `งบรวมต่อวัน (${capCheck.projectedTotal.toLocaleString()} บาท) เกินเพดานที่ตั้งไว้ (${selectedAdAccount.dailySpendCap.toLocaleString()} บาท) — คงเหลือวงเงินเพิ่มได้ ${capCheck.remaining.toLocaleString()} บาท`
      );
      return;
    }
    setConfirmOpen(true);
  }

  async function handleConfirmLaunch() {
    if (!selectedPost || !selectedAdAccount) return;
    setLaunching(true);
    setError(null);
    try {
      const effectiveName =
        campaignName.trim() ||
        `QuickBoost ${META_AD_PRESETS[presetKey].shortLabelTh} — ${selectedPost.accountName}`;
      await launchQuickBoost({
        postId: selectedPost.postId,
        postTargetId: selectedPost.postTargetId,
        adAccountId: selectedAdAccount.id,
        presetKey,
        dailyBudget,
        durationDays,
        campaignName: effectiveName,
        geoLocation:
          presetKey === 'local_awareness'
            ? { lat: 13.7563, lng: 100.5018, radiusKm }
            : undefined,
      });
      setConfirmOpen(false);
      onNavigate('ads');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เปิดแคมเปญไม่สำเร็จ');
      setConfirmOpen(false);
    } finally {
      setLaunching(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900">
          ยิงแอดด่วน
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
          เลือกโพสต์ เป้าหมาย และงบประมาณ เพื่อเริ่มโปรโมทได้อย่างปลอดภัยในไม่กี่ขั้นตอน
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Wizard Steps */}
        <div className="lg:col-span-8 space-y-5">
          {/* Step 1: Select Published Facebook Post */}
          <section className="bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100">
              <h2 className="text-sm font-semibold text-slate-900">
                1. เลือกโพสต์ Facebook ที่ต้องการโปรโมท
              </h2>
            </div>

            {publishedFbOptions.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <p className="text-sm text-slate-600">
                  ยังไม่มีโพสต์ Facebook ที่เผยแพร่สำเร็จสำหรับยิงแอด
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('composer')}
                  className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 cursor-pointer"
                >
                  สร้างและเผยแพร่โพสต์ก่อน
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {publishedFbOptions.map((item) => {
                  const active = item.postTargetId === selectedTargetId;
                  return (
                    <button
                      key={item.postTargetId}
                      type="button"
                      onClick={() => setSelectedTargetId(item.postTargetId)}
                      className={`w-full text-left px-5 py-4 flex items-start gap-3.5 transition-colors cursor-pointer ${
                        active ? 'bg-indigo-50/50' : 'bg-white hover:bg-slate-50/70'
                      }`}
                    >
                      {item.thumb ? (
                        <img
                          src={item.thumb}
                          alt={item.accountName}
                          referrerPolicy="no-referrer"
                          className="h-14 w-14 rounded-xl object-cover border border-slate-200/70 shrink-0"
                        />
                      ) : (
                        <div className="h-14 w-14 rounded-xl bg-slate-100 shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-indigo-700">{item.accountName}</p>
                        <p className="text-sm text-slate-900 line-clamp-2 mt-0.5 leading-snug">
                          {item.caption}
                        </p>
                      </div>
                      <span
                        className={`h-5 w-5 rounded-full border flex items-center justify-center shrink-0 mt-1 ${
                          active
                            ? 'bg-slate-900 border-slate-900 text-white'
                            : 'border-slate-300 bg-white'
                        }`}
                      >
                        {active && <Check strokeWidth={2.25} className="h-3 w-3" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Step 2: Select Ad Account */}
          <section className="bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100">
              <h2 className="text-sm font-semibold text-slate-900">2. เลือกบัญชีโฆษณา</h2>
            </div>
            <div className="divide-y divide-slate-100">
              {activeAdAccounts.map((acc) => {
                const active = acc.id === selectedAdAccountId;
                const usedBudget = campaigns
                  .filter((c) => c.adAccountId === acc.id && c.status === 'active')
                  .reduce((sum, c) => sum + c.dailyBudget, 0);
                const headroom = Math.max(0, acc.dailySpendCap - usedBudget);

                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => setSelectedAdAccountId(acc.id)}
                    className={`w-full text-left px-5 py-4 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      active ? 'bg-indigo-50/50' : 'bg-white hover:bg-slate-50/70'
                    }`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {acc.accountName}
                      </p>
                      <p className="text-[11px] text-slate-400">{acc.platformAdAccountId}</p>
                      <p className="text-xs text-slate-600 pt-0.5 font-sans tabular-nums">
                        คงเหลือวงเงินเพิ่มได้{' '}
                        <span className="font-semibold text-indigo-700">
                          ฿{headroom.toLocaleString()}
                        </span>{' '}
                        / เพดาน ฿{acc.dailySpendCap.toLocaleString()}/วัน
                      </p>
                    </div>
                    <span
                      className={`h-5 w-5 rounded-full border flex items-center justify-center shrink-0 ${
                        active
                          ? 'bg-slate-900 border-slate-900 text-white'
                          : 'border-slate-300 bg-white'
                      }`}
                    >
                      {active && <Check strokeWidth={2.25} className="h-3 w-3" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Step 3: Select Ad Preset */}
          <section className="bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">3. เลือกเป้าหมายโฆษณา</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {(Object.keys(META_AD_PRESETS) as AdPresetKey[]).map((key) => {
                const preset = META_AD_PRESETS[key];
                const Icon = PRESET_ICONS[key];
                const active = presetKey === key;

                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setPresetKey(key)}
                    className={`text-left p-4 rounded-xl border space-y-2 transition-colors cursor-pointer ${
                      active
                        ? 'border-indigo-300 bg-indigo-50/60'
                        : 'border-slate-200/80 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <Icon
                      strokeWidth={1.75}
                      className={`h-5 w-5 ${active ? 'text-indigo-600' : 'text-slate-400'}`}
                    />
                    <p className="text-sm font-semibold text-slate-900">{preset.shortLabelTh}</p>
                    <p className="text-xs text-slate-500 leading-relaxed">{preset.descriptionTh}</p>
                  </button>
                );
              })}
            </div>

            {presetKey === 'local_awareness' && (
              <div className="pt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-slate-100">
                <label htmlFor="geo-radius" className="text-xs font-medium text-slate-700">
                  รัศมีเป้าหมายรอบร้านค้า (กิโลเมตร)
                </label>
                <div className="flex items-center gap-3">
                  <input
                    id="geo-radius"
                    type="range"
                    min={1}
                    max={25}
                    value={radiusKm}
                    onChange={(e) => setRadiusKm(Number(e.target.value))}
                    className="w-40 accent-slate-900"
                  />
                  <span className="text-sm font-sans tabular-nums font-semibold text-slate-900 w-16 text-right">
                    {radiusKm} กม.
                  </span>
                </div>
              </div>
            )}
          </section>

          {/* Step 4: Budget & Duration */}
          <section className="bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">
              4. กำหนดงบประมาณและระยะเวลา
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="boost-daily-budget" className="block text-xs font-medium text-slate-700">
                  งบประมาณต่อวัน (บาท · ขั้นต่ำ 50 บาท)
                </label>
                <input
                  id="boost-daily-budget"
                  type="number"
                  min={50}
                  step={50}
                  value={dailyBudget}
                  onChange={(e) => setDailyBudget(Number(e.target.value))}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-200/90 text-sm font-sans tabular-nums tracking-tight text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="boost-duration" className="block text-xs font-medium text-slate-700">
                  ระยะเวลารันโฆษณา (1–30 วัน)
                </label>
                <input
                  id="boost-duration"
                  type="number"
                  min={1}
                  max={30}
                  value={durationDays}
                  onChange={(e) =>
                    setDurationDays(Math.min(30, Math.max(1, Number(e.target.value) || 1)))
                  }
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-200/90 text-sm font-sans tabular-nums tracking-tight text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="boost-campaign-name" className="block text-xs font-medium text-slate-700">
                ชื่อแคมเปญ (ไม่บังคับ)
              </label>
              <input
                id="boost-campaign-name"
                type="text"
                value={campaignName}
                onChange={(e) => setCampaignName(e.target.value)}
                placeholder="เช่น โปรโมทเซรั่ม Baan Botanica รอบสิ้นเดือน"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-200/90 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </section>
        </div>

        {/* Right Sticky Summary */}
        <aside className="lg:col-span-4 bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] p-5 space-y-5 lg:sticky lg:top-6">
          <h2 className="text-sm font-semibold text-slate-900">สรุปงบประมาณแคมเปญ</h2>

          <div className="space-y-2.5 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-500">เป้าหมาย</span>
              <span className="font-medium text-slate-900">
                {META_AD_PRESETS[presetKey].shortLabelTh}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">งบประมาณรายวัน</span>
              <span className="font-sans tabular-nums font-medium text-slate-900">
                ฿{(Number.isFinite(dailyBudget) ? dailyBudget : 0).toLocaleString()}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">ระยะเวลา</span>
              <span className="font-sans tabular-nums font-medium text-slate-900">
                {durationDays} วัน
              </span>
            </div>
            <div className="pt-3 border-t border-slate-100 flex justify-between items-baseline">
              <span className="font-semibold text-slate-900">งบประมาณรวมโดยประมาณ</span>
              <span className="text-xl font-semibold text-slate-900 font-sans tabular-nums tracking-tight">
                ฿{estimatedTotal.toLocaleString()}
              </span>
            </div>
          </div>

          {selectedAdAccount && (
            <div
              className={`rounded-xl px-3.5 py-3 text-xs ${
                capCheck.allowed
                  ? 'bg-emerald-50/70 text-emerald-900 ring-1 ring-emerald-600/15'
                  : 'bg-rose-50 text-rose-800 ring-1 ring-rose-600/15'
              }`}
            >
              <div className="flex items-start gap-2">
                {capCheck.allowed ? (
                  <ShieldCheck strokeWidth={1.75} className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle strokeWidth={1.75} className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                )}
                <div className="space-y-0.5 font-sans tabular-nums">
                  <p className="font-semibold">
                    {capCheck.allowed ? 'ผ่านเกณฑ์เพดานงบรายวัน' : 'เกินเพดานงบรายวันที่กำหนด'}
                  </p>
                  <p>
                    งบรวมหลังเปิด: ฿{capCheck.projectedTotal.toLocaleString()} / เพดาน ฿
                    {selectedAdAccount.dailySpendCap.toLocaleString()} ต่อวัน
                  </p>
                </div>
              </div>
            </div>
          )}

          {error && (
            <p role="alert" className="text-xs text-rose-600">
              {error}
            </p>
          )}

          <button
            type="button"
            disabled={!capCheck.allowed || !selectedPost || !selectedAdAccount || dailyBudget < 50}
            onClick={handleOpenConfirm}
            className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Rocket strokeWidth={1.75} className="h-4 w-4" />
            ตรวจสอบและเปิดแคมเปญ
          </button>
        </aside>
      </div>

      {/* Obsidian Confirmation Dialog */}
      {confirmOpen && selectedAdAccount && selectedPost && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="boost-confirm-title"
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="max-w-md w-full bg-white border border-slate-200/80 rounded-2xl p-6 space-y-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="boost-confirm-title" className="text-base font-semibold text-slate-900">
                  ยืนยันการเปิดแคมเปญโฆษณา
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  ระบบจะตรวจสอบโครงสร้างโฆษณาและเพดานงบให้ครบถ้วนก่อนเริ่มนำส่งจริง
                </p>
              </div>
              <button
                type="button"
                aria-label="ปิดหน้าต่างยืนยัน"
                onClick={() => setConfirmOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X strokeWidth={1.75} className="h-5 w-5" />
              </button>
            </div>

            <div className="rounded-xl bg-slate-50 p-4 space-y-2 text-xs text-slate-700">
              <p>
                <span className="text-slate-500">บัญชีโฆษณา:</span>{' '}
                <span className="font-semibold text-slate-900">{selectedAdAccount.accountName}</span>
              </p>
              <p>
                <span className="text-slate-500">เป้าหมาย:</span>{' '}
                <span className="font-semibold text-slate-900">
                  {META_AD_PRESETS[presetKey].labelTh}
                </span>
              </p>
              <p className="font-sans tabular-nums">
                <span className="text-slate-500">งบประมาณ:</span>{' '}
                <span className="font-semibold text-slate-900">
                  ฿{dailyBudget.toLocaleString()}/วัน × {durationDays} วัน (รวม ฿
                  {estimatedTotal.toLocaleString()})
                </span>
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="min-h-[42px] px-4 py-2 rounded-xl text-sm font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={launching}
                onClick={() => void handleConfirmLaunch()}
                className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 cursor-pointer disabled:opacity-60"
              >
                {launching && <Loader2 strokeWidth={1.75} className="h-4 w-4 animate-spin" />}
                ยืนยันยิงแอดเลย
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
