import { useMemo, useState } from 'react';
import { AlertTriangle, Bot, Loader2, Rocket } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { META_AD_PRESETS } from '../../lib/ads/presets';
import type { AppView } from '../../lib/types';
import { DashboardWidget } from '../ads/DashboardWidget';

interface AdsDashboardViewProps {
  onNavigate: (view: AppView) => void;
}

type DateRangeKey = 'today' | '7d' | '30d';

const RANGE_OPTIONS: Array<{ key: DateRangeKey; label: string; factor: number }> = [
  { key: 'today', label: 'วันนี้', factor: 0.35 },
  { key: '7d', label: '7 วันล่าสุด', factor: 1 },
  { key: '30d', label: '30 วันล่าสุด', factor: 2.6 },
];

export function AdsDashboardView({ onNavigate }: AdsDashboardViewProps) {
  const { campaigns, adAccounts, loadingData, toggleCampaignStatus, showToast } = useWorkspace();
  const [range, setRange] = useState<DateRangeKey>('7d');
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [selectedTrendCampaignId, setSelectedTrendCampaignId] = useState<string>('all');

  const rangeFactor = RANGE_OPTIONS.find((r) => r.key === range)?.factor ?? 1;

  const expiringAdAccounts = useMemo(() => {
    return adAccounts.filter((acc) => {
      if (!acc.isActive || !acc.tokenExpiresAt) return false;
      const daysLeft = Math.ceil(
        (new Date(acc.tokenExpiresAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24)
      );
      return daysLeft < 7;
    });
  }, [adAccounts]);

  const metrics = useMemo(() => {
    let totalSpend = 0;
    let totalMessages = 0;
    let totalReach = 0;
    let totalImpressions = 0;
    let totalClicks = 0;

    for (const camp of campaigns) {
      totalSpend += camp.spend * rangeFactor;
      totalMessages += Math.round(camp.messagingConversationsStarted * rangeFactor);
      totalReach += Math.round(camp.reach * rangeFactor);
      totalImpressions += Math.round(camp.impressions * rangeFactor);
      totalClicks += Math.round(camp.clicks * rangeFactor);
    }

    const avgCostPerMessage = totalMessages > 0 ? totalSpend / totalMessages : null;
    const avgCtr = totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : 0;

    return {
      totalSpend,
      totalMessages,
      avgCostPerMessage,
      totalReach,
      avgCtr,
    };
  }, [campaigns, rangeFactor]);

  async function handleToggle(campaignId: string, currentStatus: string) {
    const nextStatus = currentStatus === 'active' ? 'paused' : 'active';
    setTogglingId(campaignId);
    try {
      await toggleCampaignStatus(campaignId, nextStatus);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'เปลี่ยนสถานะไม่สำเร็จ');
    } finally {
      setTogglingId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Executive Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900">
            แดชบอร์ดยิงแอด
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            ติดตามผลโฆษณา เปิด-ปิดแคมเปญได้ทันที และคุมงบผ่านระบบบอทอัตโนมัติ
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:flex sm:items-center shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('rules')}
            className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-medium text-slate-800 bg-white border border-slate-200/90 hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Bot strokeWidth={1.75} className="h-4 w-4 text-[#7C3AED]" />
            กฎอัตโนมัติ
          </button>
          <button
            type="button"
            onClick={() => onNavigate('boost')}
            className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Rocket strokeWidth={1.75} className="h-4 w-4" />
            ยิงแอดด่วน
          </button>
        </div>
      </div>

      {/* Subtle Amber Warning Banner when Token Expires < 7 Days */}
      {expiringAdAccounts.length > 0 && (
        <div
          role="alert"
          className="rounded-2xl border border-amber-200/80 bg-amber-50/80 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle strokeWidth={1.75} className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="text-sm text-amber-950">
              <p className="font-semibold">
                การเชื่อมต่อบัญชีโฆษณาใกล้หมดอายุ (น้อยกว่า 7 วัน)
              </p>
              <p className="text-xs text-amber-800 mt-0.5">
                บัญชี {expiringAdAccounts.map((a) => a.accountName).join(', ')} ควรต่ออายุเพื่อให้บอทดูแลโฆษณาได้ต่อเนื่อง
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('connections')}
            className="min-h-[38px] px-3.5 py-2 rounded-xl text-xs font-semibold text-amber-900 bg-white border border-amber-300/80 hover:bg-amber-100/60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            ต่ออายุการเชื่อมต่อ
          </button>
        </div>
      )}

      {/* Single-Line Date Range Selector */}
      <div
        role="group"
        aria-label="ช่วงเวลาสรุปผลโฆษณา"
        className="flex items-center gap-1.5 overflow-x-auto no-scrollbar"
      >
        {RANGE_OPTIONS.map((opt) => {
          const active = range === opt.key;
          return (
            <button
              key={opt.key}
              type="button"
              aria-pressed={active}
              onClick={() => setRange(opt.key)}
              className={`shrink-0 whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-slate-900 text-white font-semibold'
                  : 'bg-white text-slate-600 border border-slate-200/80 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {/* 2x2 Executive KPI Grid (Zero font-mono) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] p-4 sm:p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500">ยอดใช้จ่ายรวม</p>
          <p className="text-2xl font-semibold text-slate-900 font-sans tabular-nums tracking-tight">
            ฿{metrics.totalSpend.toLocaleString('th-TH', { maximumFractionDigits: 0 })}
          </p>
          <p className="text-xs text-slate-500">ทุกแคมเปญในช่วงที่เลือก</p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] p-4 sm:p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500">ยอดทักแชท</p>
          <p className="text-2xl font-semibold text-slate-900 font-sans tabular-nums tracking-tight">
            {metrics.totalMessages.toLocaleString()}
          </p>
          <p className="text-xs text-slate-500">การเริ่มสนทนาผ่านแชท</p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] p-4 sm:p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500">ต้นทุนเฉลี่ยต่อแชท</p>
          <p className="text-2xl font-semibold text-indigo-700 font-sans tabular-nums tracking-tight">
            {metrics.avgCostPerMessage !== null
              ? `฿${metrics.avgCostPerMessage.toFixed(2)}`
              : '-'}
          </p>
          <p className="text-xs text-slate-500">ต้นทุนต่อการทักแชท</p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] p-4 sm:p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500">ยอดเข้าถึง / CTR</p>
          <p className="text-2xl font-semibold text-slate-900 font-sans tabular-nums tracking-tight">
            {metrics.totalReach.toLocaleString()}
          </p>
          <p className="text-xs text-slate-500 font-sans tabular-nums">
            CTR เฉลี่ย {metrics.avgCtr.toFixed(2)}%
          </p>
        </div>
      </div>

      {/* 30-Day CTR & Conversion Rate Trend Chart */}
      <DashboardWidget
        campaigns={campaigns}
        defaultDays={30}
        selectedCampaignId={selectedTrendCampaignId}
        onSelectCampaign={setSelectedTrendCampaignId}
        isLoading={loadingData}
        onCreateCampaign={() => onNavigate('boost')}
      />

      {/* Single-Layer Campaign List / Table */}
      <section className="bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">รายการแคมเปญโฆษณา</h2>
          <span className="text-xs text-slate-500 font-sans tabular-nums">
            ทั้งหมด {campaigns.length} แคมเปญ
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-100 text-xs font-medium text-slate-500">
                <th className="py-3 px-5">แคมเปญ</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">งบ/วัน</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">ใช้จ่ายแล้ว</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">ทักแชท</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">ต้นทุน/แชท</th>
                <th className="py-3 px-5 text-right whitespace-nowrap">สถานะ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {campaigns.map((camp) => {
                const isActive = camp.status === 'active';
                const scaledSpend = camp.spend * rangeFactor;
                const scaledMsgs = Math.round(camp.messagingConversationsStarted * rangeFactor);
                const cpm = scaledMsgs > 0 ? scaledSpend / scaledMsgs : null;
                const preset = META_AD_PRESETS[camp.presetKey];
                const isFocusedInChart = selectedTrendCampaignId === camp.id;

                return (
                  <tr
                    key={camp.id}
                    className={`transition-colors ${
                      isFocusedInChart ? 'bg-indigo-50/50' : 'hover:bg-slate-50/70'
                    }`}
                  >
                    <td className="py-3.5 px-5">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedTrendCampaignId((prev) => (prev === camp.id ? 'all' : camp.id))
                        }
                        aria-pressed={isFocusedInChart}
                        className="text-left group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded-md cursor-pointer"
                      >
                        <p className="font-semibold text-slate-900 group-hover:text-indigo-700 transition-colors">
                          {camp.name}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {preset?.shortLabelTh ?? camp.objective}
                          {camp.triggeredByRuleId ? ' · เปิดโดยบอทอัตโนมัติ' : ''}
                          {isFocusedInChart ? ' · กำลังแสดงบนกราฟแนวโน้ม' : ''}
                        </p>
                      </button>
                    </td>
                    <td className="py-3.5 px-4 text-right font-sans tabular-nums text-slate-900 whitespace-nowrap">
                      ฿{camp.dailyBudget.toLocaleString()}
                    </td>
                    <td className="py-3.5 px-4 text-right font-sans tabular-nums text-slate-900 whitespace-nowrap">
                      ฿{scaledSpend.toLocaleString('th-TH', { maximumFractionDigits: 0 })}
                    </td>
                    <td className="py-3.5 px-4 text-right font-sans tabular-nums text-slate-900 whitespace-nowrap">
                      {scaledMsgs.toLocaleString()}
                    </td>
                    <td className="py-3.5 px-4 text-right font-sans tabular-nums whitespace-nowrap">
                      <span
                        className={
                          cpm !== null && cpm > 80
                            ? 'text-rose-700 font-semibold'
                            : 'text-slate-900'
                        }
                      >
                        {cpm !== null ? `฿${cpm.toFixed(2)}` : '-'}
                      </span>
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2.5">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap ${
                            isActive
                              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15'
                              : 'bg-slate-100 text-slate-600 ring-1 ring-slate-200'
                          }`}
                        >
                          {isActive ? 'ทำงานอยู่' : 'หยุดชั่วคราว'}
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={isActive}
                          aria-label={`${isActive ? 'หยุดชั่วคราว' : 'เปิดใช้งาน'}แคมเปญ ${camp.name}`}
                          disabled={togglingId === camp.id || camp.status === 'completed'}
                          onClick={() => void handleToggle(camp.id, camp.status)}
                          className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
                            isActive ? 'bg-slate-900' : 'bg-slate-300'
                          }`}
                        >
                          {togglingId === camp.id ? (
                            <Loader2 strokeWidth={1.75} className="h-3.5 w-3.5 animate-spin text-white mx-auto" />
                          ) : (
                            <span
                              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                                isActive ? 'translate-x-6' : 'translate-x-1'
                              }`}
                            />
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
