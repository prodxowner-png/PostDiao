import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CalendarClock,
  CheckCircle2,
  PenSquare,
  Rocket,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import type { AppView } from '../../lib/types';
import { DashboardWidget } from '../ads/DashboardWidget';

interface OverviewViewProps {
  onNavigate: (view: AppView, opts?: { postTargetId?: string }) => void;
}

const STATUS_BADGE_MAP: Record<string, { label: string; badgeClass: string }> = {
  completed: {
    label: 'สำเร็จ',
    badgeClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15',
  },
  scheduled: {
    label: 'ตั้งเวลา',
    badgeClass: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-600/15',
  },
  partial_failed: {
    label: 'สำเร็จบางส่วน',
    badgeClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-600/15',
  },
  failed: {
    label: 'ไม่สำเร็จ',
    badgeClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/15',
  },
  draft: {
    label: 'ฉบับร่าง',
    badgeClass: 'bg-slate-100 text-slate-600 ring-1 ring-slate-200',
  },
  processing: {
    label: 'กำลังส่ง',
    badgeClass: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-600/15',
  },
};

function formatBangkokTime(iso: string): string {
  if (!iso) return '-';
  return new Intl.DateTimeFormat('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

export function OverviewView({ onNavigate }: OverviewViewProps) {
  const { workspace, posts, campaigns, rules, socialAccounts, auditLogs, loadingData } =
    useWorkspace();

  const totalSpend = campaigns.reduce((sum, c) => sum + c.spend, 0);
  const totalMessages = campaigns.reduce((sum, c) => sum + c.messagingConversationsStarted, 0);
  const activeCampaignsCount = campaigns.filter((c) => c.status === 'active').length;
  const activeRulesCount = rules.filter((r) => r.isActive).length;
  const failedPostsCount = posts.filter(
    (p) => p.status === 'failed' || p.status === 'partial_failed'
  ).length;

  return (
    <div className="space-y-6">
      {/* Executive Header + 50:50 Balanced Quick Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 truncate">
            {workspace?.name ?? 'ภาพรวม PostDiao'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5 tabular-nums">
            เชื่อมต่อแล้ว {socialAccounts.filter((a) => a.isActive).length} ช่องทาง · พร้อมดูแลโพสต์และโฆษณาของคุณ
          </p>
        </div>

        {/* Balanced 2-Column 50:50 Quick Action Bar on Mobile */}
        <div className="grid grid-cols-2 gap-2.5 sm:flex sm:items-center shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('composer')}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
          >
            <PenSquare strokeWidth={1.75} className="h-4 w-4" />
            สร้างโพสต์ใหม่
          </button>
          <button
            type="button"
            onClick={() => onNavigate('boost')}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium text-slate-800 bg-white border border-slate-200/90 hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Rocket strokeWidth={1.75} className="h-4 w-4 text-slate-600" />
            ยิงแอดด่วน
          </button>
        </div>
      </div>

      {/* 2x2 Executive KPI Grid (Zero font-mono, sleek font-sans tabular-nums) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] p-4 sm:p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500">โพสต์ทั้งหมด</p>
          <p className="text-2xl font-semibold text-slate-900 font-sans tabular-nums tracking-tight">
            {posts.length}
          </p>
          <p className="text-xs text-slate-500 truncate">
            {failedPostsCount > 0 ? `รอตรวจสอบ ${failedPostsCount} รายการ` : 'พร้อมเผยแพร่ทุกช่องทาง'}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] p-4 sm:p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500">ยอดใช้จ่ายแอดสะสม</p>
          <p className="text-2xl font-semibold text-slate-900 font-sans tabular-nums tracking-tight">
            ฿{totalSpend.toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
          </p>
          <p className="text-xs text-slate-500 tabular-nums">
            กำลังรัน {activeCampaignsCount} แคมเปญ
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] p-4 sm:p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500">ยอดทักแชทจากโฆษณา</p>
          <p className="text-2xl font-semibold text-slate-900 font-sans tabular-nums tracking-tight">
            {totalMessages.toLocaleString()}
          </p>
          <p className="text-xs text-slate-500 font-sans tabular-nums">
            เฉลี่ย {totalMessages > 0 ? `฿${(totalSpend / totalMessages).toFixed(2)}` : '-'}/แชท
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] p-4 sm:p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500">กฎบอทอัตโนมัติ</p>
          <p className="text-2xl font-semibold text-[#7C3AED] font-sans tabular-nums tracking-tight">
            {activeRulesCount}
          </p>
          <p className="text-xs text-slate-500 truncate">ทำงานอัตโนมัติ 24 ชม.</p>
        </div>
      </div>

      {/* 30-Day CTR & Conversion Rate Trend Chart */}
      <DashboardWidget
        campaigns={campaigns}
        defaultDays={30}
        isLoading={loadingData}
        onCreateCampaign={() => onNavigate('boost')}
      />

      {/* Main 2-Column Overview (Single-layer flat cards with divide-y) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Recent Posts */}
        <section className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">โพสต์ล่าสุด</h2>
            <button
              type="button"
              onClick={() => onNavigate('calendar')}
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-700 cursor-pointer"
            >
              ดูทั้งหมด
              <ArrowRight strokeWidth={1.75} className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            {posts.slice(0, 4).map((post) => {
              const fbPublishedTarget = post.targets.find(
                (t) => t.platform === 'facebook' && t.status === 'published'
              );
              const thumb = post.mediaUrls[0]?.url;
              const badge = STATUS_BADGE_MAP[post.status] ?? STATUS_BADGE_MAP.draft;

              return (
                <div key={post.id} className="p-4 sm:p-5 flex gap-3.5 items-start">
                  {thumb ? (
                    <img
                      src={thumb}
                      alt="ภาพประกอบโพสต์"
                      referrerPolicy="no-referrer"
                      className="h-14 w-14 rounded-xl object-cover border border-slate-200/70 shrink-0"
                    />
                  ) : (
                    <div className="h-14 w-14 rounded-xl bg-slate-100 flex items-center justify-center text-slate-400 text-xs shrink-0">
                      ข้อความ
                    </div>
                  )}

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <p className="text-sm font-medium text-slate-900 line-clamp-2 leading-snug">
                      {post.baseCaption || post.targets[0]?.customCaption || '(ไม่มีข้อความ)'}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap ${badge.badgeClass}`}
                      >
                        {post.status === 'completed' ? (
                          <CheckCircle2 strokeWidth={1.75} className="h-3 w-3" />
                        ) : post.status === 'partial_failed' || post.status === 'failed' ? (
                          <AlertTriangle strokeWidth={1.75} className="h-3 w-3" />
                        ) : (
                          <CalendarClock strokeWidth={1.75} className="h-3 w-3" />
                        )}
                        {badge.label}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">
                        {post.targets.map((t) => (t.platform === 'line' ? 'LINE OA' : t.platform.toUpperCase())).join(' / ')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-sans tabular-nums whitespace-nowrap">
                        {formatBangkokTime(post.scheduledAt || post.createdAt)}
                      </span>
                    </div>
                  </div>

                  {fbPublishedTarget && (
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate('boost', { postTargetId: fbPublishedTarget.id })
                      }
                      className="shrink-0 min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200/80 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      ยิงแอด
                    </button>
                  )}
                </div>
              );
            })}

            {posts.length === 0 && (
              <div className="p-8 text-center space-y-3">
                <p className="text-sm text-slate-600">ยังไม่มีโพสต์ในระบบ</p>
                <button
                  type="button"
                  onClick={() => onNavigate('composer')}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 cursor-pointer"
                >
                  เริ่มสร้างโพสต์แรก
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Active Campaigns & Recent Bot Activity */}
        <div className="lg:col-span-5 space-y-5">
          <section className="bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">แคมเปญโฆษณา</h2>
              <button
                type="button"
                onClick={() => onNavigate('ads')}
                className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-700 cursor-pointer"
              >
                จัดการแอด
                <ArrowRight strokeWidth={1.75} className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {campaigns.slice(0, 3).map((camp) => (
                <div key={camp.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">{camp.name}</p>
                    <p className="text-xs text-slate-500 mt-0.5 font-sans tabular-nums">
                      ใช้ไป ฿{camp.spend.toLocaleString()} · ทักแชท {camp.messagingConversationsStarted}
                    </p>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap shrink-0 ${
                      camp.status === 'active'
                        ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15'
                        : 'bg-slate-100 text-slate-600 ring-1 ring-slate-200'
                    }`}
                  >
                    {camp.status === 'active' ? 'กำลังทำงาน' : 'หยุดชั่วคราว'}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Bot strokeWidth={1.75} className="h-4 w-4 text-[#7C3AED]" />
                กิจกรรมบอทล่าสุด
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('rules')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#7C3AED] hover:text-violet-700 cursor-pointer"
              >
                ตั้งค่ากฎ
                <ArrowRight strokeWidth={1.75} className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {auditLogs.slice(0, 3).map((log) => (
                <div key={log.id} className="px-5 py-3.5 space-y-1">
                  <p className="text-xs text-slate-800 leading-relaxed">{log.summary}</p>
                  <p className="text-[11px] text-slate-400 font-sans tabular-nums">
                    {log.actorType === 'system' ? 'ระบบอัตโนมัติ' : 'ผู้ใช้งาน'} ·{' '}
                    {formatBangkokTime(log.createdAt)}
                  </p>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
