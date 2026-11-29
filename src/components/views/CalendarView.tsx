import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  FileEdit,
  Loader2,
  PenSquare,
  RefreshCw,
  Rocket,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import type { AppView, PostRecord } from '../../lib/types';

interface CalendarViewProps {
  onNavigate: (view: AppView, opts?: { postTargetId?: string }) => void;
}

type FilterKey = 'all' | 'scheduled' | 'completed' | 'error' | 'draft';

const FILTER_TABS: Array<{ key: FilterKey; label: string }> = [
  { key: 'all', label: 'ทั้งหมด' },
  { key: 'scheduled', label: 'ตั้งเวลา' },
  { key: 'completed', label: 'สำเร็จ' },
  { key: 'error', label: 'มีข้อผิดพลาด' },
  { key: 'draft', label: 'ฉบับร่าง' },
];

function formatBangkok(iso: string): string {
  if (!iso) return '-';
  return new Intl.DateTimeFormat('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

function getPostStatusMeta(status: PostRecord['status']) {
  switch (status) {
    case 'completed':
      return {
        label: 'สำเร็จ',
        badgeClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15',
        Icon: CheckCircle2,
      };
    case 'scheduled':
      return {
        label: 'ตั้งเวลา',
        badgeClass: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-600/15',
        Icon: CalendarClock,
      };
    case 'partial_failed':
      return {
        label: 'สำเร็จบางส่วน',
        badgeClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-600/15',
        Icon: AlertTriangle,
      };
    case 'failed':
      return {
        label: 'มีข้อผิดพลาด',
        badgeClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/15',
        Icon: AlertTriangle,
      };
    case 'draft':
      return {
        label: 'ฉบับร่าง',
        badgeClass: 'bg-slate-100 text-slate-600 ring-1 ring-slate-200',
        Icon: FileEdit,
      };
    default:
      return {
        label: 'กำลังส่ง',
        badgeClass: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-600/15',
        Icon: Loader2,
      };
  }
}

export function CalendarView({ onNavigate }: CalendarViewProps) {
  const { posts, retryPostTarget } = useWorkspace();
  const [filter, setFilter] = useState<FilterKey>('all');
  const [retryingKey, setRetryingKey] = useState<string | null>(null);

  const filteredPosts = useMemo(() => {
    return posts.filter((p) => {
      if (filter === 'all') return true;
      if (filter === 'error') return p.status === 'failed' || p.status === 'partial_failed';
      return p.status === filter;
    });
  }, [filter, posts]);

  async function handleRetry(postId: string, targetId?: string) {
    const key = `${postId}:${targetId ?? 'all'}`;
    setRetryingKey(key);
    try {
      await retryPostTarget(postId, targetId);
    } finally {
      setRetryingKey(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* Clean Header (No redundant full-width Create button on mobile) */}
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900">
            ปฏิทินโพสต์
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            ติดตามสถานะทุกช่องทาง ลองใหม่เฉพาะช่องทางที่ล้มเหลว หรือกดยิงแอดได้ทันที
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('composer')}
          className="hidden lg:inline-flex min-h-[42px] items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <PenSquare strokeWidth={1.75} className="h-4 w-4" />
          สร้างโพสต์ใหม่
        </button>
      </div>

      {/* Single-Line Horizontal Scrollable Filter Bar (NEVER wraps to 2nd line) */}
      <div
        role="group"
        aria-label="ตัวกรองสถานะโพสต์"
        className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1 -mx-4 px-4 sm:mx-0 sm:px-0"
      >
        {FILTER_TABS.map((tab) => {
          const active = filter === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              aria-pressed={active}
              onClick={() => setFilter(tab.key)}
              className={`shrink-0 whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-slate-900 text-white font-semibold'
                  : 'bg-white text-slate-600 border border-slate-200/80 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Editorial Single-Layer Post Cards */}
      <div className="space-y-4">
        {filteredPosts.map((post) => {
          const meta = getPostStatusMeta(post.status);
          const StatusIcon = meta.Icon;
          const thumb = post.mediaUrls[0]?.url;

          return (
            <article
              key={post.id}
              className="bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] overflow-hidden"
            >
              <div className="p-4 sm:p-5 flex flex-col sm:flex-row gap-4 items-start">
                {thumb ? (
                  <img
                    src={thumb}
                    alt="ภาพประกอบโพสต์"
                    referrerPolicy="no-referrer"
                    className="w-full aspect-[16/10] sm:aspect-auto sm:h-24 sm:w-32 rounded-xl object-cover border border-slate-200/70 shrink-0"
                  />
                ) : (
                  <div className="w-full h-24 sm:w-32 rounded-xl bg-slate-100 flex items-center justify-center text-xs text-slate-400 shrink-0">
                    โพสต์ข้อความ
                  </div>
                )}

                <div className="min-w-0 flex-1 space-y-2 w-full">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap ${meta.badgeClass}`}
                    >
                      <StatusIcon strokeWidth={1.75} className="h-3 w-3" />
                      {meta.label}
                    </span>
                    <span className="text-slate-500 font-sans tabular-nums whitespace-nowrap">
                      {post.scheduledAt
                        ? formatBangkok(post.scheduledAt)
                        : formatBangkok(post.createdAt)}
                    </span>
                  </div>

                  <p className="text-sm text-slate-900 leading-relaxed whitespace-pre-line line-clamp-3">
                    {post.baseCaption || post.targets[0]?.customCaption || '(ไม่มีแคปชัน)'}
                  </p>
                </div>
              </div>

              {/* Per-Platform Target Rows with clean hairline dividers */}
              <div className="border-t border-slate-100 divide-y divide-slate-100">
                {post.targets.map((target) => {
                  const isRetrying = retryingKey === `${post.id}:${target.id}`;
                  const canBoost = target.platform === 'facebook' && target.status === 'published';

                  return (
                    <div
                      key={target.id}
                      className="px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                          <span className="font-semibold text-slate-900 uppercase whitespace-nowrap">
                            {target.platform === 'line' ? 'LINE OA' : target.platform}
                          </span>
                          <span className="text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-slate-600 truncate">{target.accountName}</span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap ${
                              target.status === 'published'
                                ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15'
                                : target.status === 'failed'
                                  ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/15'
                                  : 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-600/15'
                            }`}
                          >
                            {target.status === 'published'
                              ? 'เผยแพร่แล้ว'
                              : target.status === 'failed'
                                ? 'ไม่สำเร็จ'
                                : 'รอดำเนินการ'}
                          </span>
                          {target.platform === 'facebook' &&
                            target.status === 'published' &&
                            target.organicLikes !== undefined && (
                              <span className="text-slate-400 font-sans tabular-nums whitespace-nowrap">
                                ถูกใจ {target.organicLikes} · คอมเมนต์ {target.organicComments ?? 0}
                              </span>
                            )}
                        </div>

                        {target.errorMessage && (
                          <p className="text-xs text-rose-600">{target.errorMessage}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {target.status === 'failed' && (
                          <button
                            type="button"
                            disabled={isRetrying}
                            onClick={() => void handleRetry(post.id, target.id)}
                            className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-700 bg-rose-50 ring-1 ring-rose-600/15 hover:bg-rose-100 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
                          >
                            {isRetrying ? (
                              <Loader2 strokeWidth={1.75} className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <RefreshCw strokeWidth={1.75} className="h-3.5 w-3.5" />
                            )}
                            ลองใหม่ (Retry)
                          </button>
                        )}

                        {canBoost && (
                          <button
                            type="button"
                            onClick={() => onNavigate('boost', { postTargetId: target.id })}
                            className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200/80 transition-colors whitespace-nowrap cursor-pointer"
                          >
                            <Rocket strokeWidth={1.75} className="h-3.5 w-3.5 text-slate-600" />
                            ยิงแอด (Boost)
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </article>
          );
        })}

        {filteredPosts.length === 0 && (
          <div className="bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)] p-10 text-center space-y-3">
            <p className="text-sm text-slate-600">ไม่พบโพสต์ในหมวดหมู่นี้</p>
            <button
              type="button"
              onClick={() => onNavigate('composer')}
              className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 cursor-pointer"
            >
              <PenSquare strokeWidth={1.75} className="h-4 w-4" />
              สร้างโพสต์ใหม่
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
