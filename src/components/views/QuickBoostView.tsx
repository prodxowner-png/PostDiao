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
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Input } from '../ui/input';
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
        <h1 className="text-xl sm:text-2xl font-semibold tracking-[-0.02em] text-[#0F172A]">
          ยิงแอดด่วน
        </h1>
        <p className="text-xs sm:text-sm text-[#64748B] mt-0.5">
          เลือกโพสต์ เป้าหมาย และงบประมาณ เพื่อเริ่มโปรโมทได้อย่างปลอดภัยในไม่กี่ขั้นตอน
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start">
        {/* Wizard Steps */}
        <div className="lg:col-span-8 space-y-5">
          {/* Step 1: Select Published Facebook Post */}
          <Card className="overflow-hidden">
            <div className="px-5 py-4 border-b border-[#EDF2F7] bg-[#F7F8FA]/40">
              <h2 className="text-sm font-semibold text-[#0F172A]">
                1. เลือกโพสต์ Facebook ที่ต้องการโปรโมท
              </h2>
            </div>

            {publishedFbOptions.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <p className="text-sm text-[#334155]">
                  ยังไม่มีโพสต์ Facebook ที่เผยแพร่สำเร็จสำหรับยิงแอด
                </p>
                <Button type="button" size="sm" onClick={() => onNavigate('composer')}>
                  สร้างและเผยแพร่โพสต์ก่อน
                </Button>
              </div>
            ) : (
              <div className="divide-y divide-[#EDF2F7]">
                {publishedFbOptions.map((item) => {
                  const active = item.postTargetId === selectedTargetId;
                  return (
                    <button
                      key={item.postTargetId}
                      type="button"
                      onClick={() => setSelectedTargetId(item.postTargetId)}
                      className={`w-full text-left px-5 py-4 flex items-start gap-3.5 transition-colors cursor-pointer ${
                        active ? 'bg-[#7C3AED]/[0.05]' : 'bg-white hover:bg-[#F7F8FA]/50'
                      }`}
                    >
                      {item.thumb ? (
                        <img
                          src={item.thumb}
                          alt={item.accountName}
                          referrerPolicy="no-referrer"
                          className="h-14 w-14 rounded-lg object-cover border border-[#E7EAF0] shrink-0"
                        />
                      ) : (
                        <div className="h-14 w-14 rounded-lg bg-[#EFF1F4] border border-[#E7EAF0] shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-[#7C3AED]">{item.accountName}</p>
                        <p className="text-sm text-[#0F172A] line-clamp-2 mt-0.5 leading-snug">
                          {item.caption}
                        </p>
                      </div>
                      <span
                        className={`h-5 w-5 rounded-full border flex items-center justify-center shrink-0 mt-1 transition-colors ${
                          active
                            ? 'bg-[#7C3AED] border-[#7C3AED] text-white'
                            : 'border-[#CBD5E1] bg-white'
                        }`}
                      >
                        {active && <Check strokeWidth={2.25} className="h-3 w-3" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </Card>

          {/* Step 2: Select Ad Account */}
          <Card className="overflow-hidden">
            <div className="px-5 py-4 border-b border-[#EDF2F7] bg-[#F7F8FA]/40">
              <h2 className="text-sm font-semibold text-[#0F172A]">2. เลือกบัญชีโฆษณา</h2>
            </div>
            <div className="divide-y divide-[#EDF2F7]">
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
                      active ? 'bg-[#7C3AED]/[0.05]' : 'bg-white hover:bg-[#F7F8FA]/50'
                    }`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-semibold text-[#0F172A] truncate">
                        {acc.accountName}
                      </p>
                      <p className="text-[11px] font-mono text-[#64748B]">{acc.platformAdAccountId}</p>
                      <p className="text-xs text-[#334155] pt-0.5 font-sans tabular-nums">
                        คงเหลือวงเงินเพิ่มได้{' '}
                        <span className="font-semibold text-[#7C3AED]">
                          ฿{headroom.toLocaleString()}
                        </span>{' '}
                        / เพดาน ฿{acc.dailySpendCap.toLocaleString()}/วัน
                      </p>
                    </div>
                    <span
                      className={`h-5 w-5 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                        active
                          ? 'bg-[#7C3AED] border-[#7C3AED] text-white'
                          : 'border-[#CBD5E1] bg-white'
                      }`}
                    >
                      {active && <Check strokeWidth={2.25} className="h-3 w-3" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </Card>

          {/* Step 3: Select Ad Preset */}
          <Card className="p-5 sm:p-6 space-y-4">
            <h2 className="text-sm font-semibold text-[#0F172A]">3. เลือกเป้าหมายโฆษณา</h2>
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
                    className={`text-left p-4 rounded-xl border space-y-2 transition-all duration-150 active:scale-[0.985] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED]/25 ${
                      active
                        ? 'border-[#7C3AED] bg-[#7C3AED]/[0.06] ring-1 ring-[#7C3AED]/20'
                        : 'border-[#E7EAF0] bg-white hover:border-[#CBD5E1] hover:bg-[#F7F8FA]/50'
                    }`}
                  >
                    <Icon
                      strokeWidth={1.75}
                      className={`h-5 w-5 ${active ? 'text-[#7C3AED]' : 'text-[#64748B]'}`}
                    />
                    <p className="text-sm font-semibold text-[#0F172A]">{preset.shortLabelTh}</p>
                    <p className="text-xs text-[#64748B] leading-relaxed">{preset.descriptionTh}</p>
                  </button>
                );
              })}
            </div>

            {presetKey === 'local_awareness' && (
              <div className="pt-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-[#EDF2F7]">
                <label htmlFor="geo-radius" className="text-xs font-medium text-[#334155]">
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
                    className="w-40 accent-[#7C3AED]"
                  />
                  <span className="text-sm font-sans tabular-nums font-semibold text-[#0F172A] w-16 text-right">
                    {radiusKm} กม.
                  </span>
                </div>
              </div>
            )}
          </Card>

          {/* Step 4: Budget & Duration */}
          <Card className="p-5 sm:p-6 space-y-4">
            <h2 className="text-sm font-semibold text-[#0F172A]">
              4. กำหนดงบประมาณและระยะเวลา
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="boost-daily-budget" className="block text-xs font-medium text-[#334155]">
                  งบประมาณต่อวัน (บาท · ขั้นต่ำ 50 บาท)
                </label>
                <Input
                  id="boost-daily-budget"
                  type="number"
                  min={50}
                  step={50}
                  value={dailyBudget}
                  onChange={(e) => setDailyBudget(Number(e.target.value))}
                  className="font-sans tabular-nums"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="boost-duration" className="block text-xs font-medium text-[#334155]">
                  ระยะเวลารันโฆษณา (1–30 วัน)
                </label>
                <Input
                  id="boost-duration"
                  type="number"
                  min={1}
                  max={30}
                  value={durationDays}
                  onChange={(e) =>
                    setDurationDays(Math.min(30, Math.max(1, Number(e.target.value) || 1)))
                  }
                  className="font-sans tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="boost-campaign-name" className="block text-xs font-medium text-[#334155]">
                ชื่อแคมเปญ (ไม่บังคับ)
              </label>
              <Input
                id="boost-campaign-name"
                type="text"
                value={campaignName}
                onChange={(e) => setCampaignName(e.target.value)}
                placeholder="เช่น โปรโมทเซรั่ม Baan Botanica รอบสิ้นเดือน"
              />
            </div>
          </Card>
        </div>

        {/* Right Sticky Summary */}
        <aside className="lg:col-span-4 stripe-card p-5 sm:p-6 space-y-5 lg:sticky lg:top-6">
          <h2 className="text-sm font-semibold text-[#0F172A]">สรุปงบประมาณแคมเปญ</h2>

          <div className="space-y-2.5 text-sm">
            <div className="flex justify-between">
              <span className="text-[#64748B]">เป้าหมาย</span>
              <span className="font-medium text-[#0F172A]">
                {META_AD_PRESETS[presetKey].shortLabelTh}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#64748B]">งบประมาณรายวัน</span>
              <span className="font-sans tabular-nums font-medium text-[#0F172A]">
                ฿{(Number.isFinite(dailyBudget) ? dailyBudget : 0).toLocaleString()}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#64748B]">ระยะเวลา</span>
              <span className="font-sans tabular-nums font-medium text-[#0F172A]">
                {durationDays} วัน
              </span>
            </div>
            <div className="pt-3 border-t border-[#EDF2F7] flex justify-between items-baseline">
              <span className="font-semibold text-[#0F172A]">งบประมาณรวมโดยประมาณ</span>
              <span className="text-xl font-semibold text-[#0F172A] font-sans tabular-nums tracking-[-0.02em]">
                ฿{estimatedTotal.toLocaleString()}
              </span>
            </div>
          </div>

          {selectedAdAccount && (
            <div
              className={`rounded-lg border px-3.5 py-3 text-xs ${
                capCheck.allowed
                  ? 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]'
                  : 'bg-[#FEF2F2] text-[#BE123C] border-[#FECDD3]'
              }`}
            >
              <div className="flex items-start gap-2">
                {capCheck.allowed ? (
                  <ShieldCheck strokeWidth={1.75} className="h-4 w-4 text-[#047857] shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle strokeWidth={1.75} className="h-4 w-4 text-[#BE123C] shrink-0 mt-0.5" />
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
            <p role="alert" className="text-xs text-[#BE123C]">
              {error}
            </p>
          )}

          <Button
            type="button"
            disabled={!capCheck.allowed || !selectedPost || !selectedAdAccount || dailyBudget < 50}
            onClick={handleOpenConfirm}
            className="w-full min-h-[46px] font-semibold"
          >
            <Rocket strokeWidth={1.75} className="h-4 w-4" />
            ตรวจสอบและเปิดแคมเปญ
          </Button>
        </aside>
      </div>

      {/* Confirmation Dialog */}
      {confirmOpen && selectedAdAccount && selectedPost && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="boost-confirm-title"
          className="fixed inset-0 z-50 bg-[#0F172A]/40 backdrop-blur-[3px] flex items-center justify-center p-4"
        >
          <div className="max-w-md w-full stripe-popover p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="boost-confirm-title" className="text-base font-semibold text-[#0F172A]">
                  ยืนยันการเปิดแคมเปญโฆษณา
                </h3>
                <p className="text-xs text-[#64748B] mt-1">
                  ระบบจะตรวจสอบโครงสร้างโฆษณาและเพดานงบให้ครบถ้วนก่อนเริ่มนำส่งจริง
                </p>
              </div>
              <button
                type="button"
                aria-label="ปิดหน้าต่างยืนยัน"
                onClick={() => setConfirmOpen(false)}
                className="h-9 w-9 -mr-1.5 -mt-1 rounded-lg flex items-center justify-center text-[#64748B] hover:text-[#0F172A] hover:bg-[#EFF1F4] cursor-pointer"
              >
                <X strokeWidth={1.75} className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-lg bg-[#EFF1F4] border border-[#E7EAF0] p-4 space-y-2 text-xs text-[#334155]">
              <p>
                <span className="text-[#64748B]">บัญชีโฆษณา:</span>{' '}
                <span className="font-semibold text-[#0F172A]">{selectedAdAccount.accountName}</span>
              </p>
              <p>
                <span className="text-[#64748B]">เป้าหมาย:</span>{' '}
                <span className="font-semibold text-[#0F172A]">
                  {META_AD_PRESETS[presetKey].labelTh}
                </span>
              </p>
              <p className="font-sans tabular-nums">
                <span className="text-[#64748B]">งบประมาณ:</span>{' '}
                <span className="font-semibold text-[#0F172A]">
                  ฿{dailyBudget.toLocaleString()}/วัน × {durationDays} วัน (รวม ฿
                  {estimatedTotal.toLocaleString()})
                </span>
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setConfirmOpen(false)}
              >
                ยกเลิก
              </Button>
              <Button
                type="button"
                disabled={launching}
                onClick={() => void handleConfirmLaunch()}
                className="font-semibold"
              >
                {launching && <Loader2 strokeWidth={1.75} className="h-4 w-4 animate-spin" />}
                ยืนยันยิงแอดเลย
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
