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
import { Badge, type BadgeVariant } from '../ui/badge';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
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

function getPostStatusMeta(status: PostRecord['status']): {
  label: string;
  variant: BadgeVariant;
  Icon: typeof CheckCircle2;
} {
  switch (status) {
    case 'completed':
      return {
        label: 'สำเร็จ',
        variant: 'success',
        Icon: CheckCircle2,
      };
    case 'scheduled':
      return {
        label: 'ตั้งเวลา',
        variant: 'warning',
        Icon: CalendarClock,
      };
    case 'partial_failed':
      return {
        label: 'สำเร็จบางส่วน',
        variant: 'warning',
        Icon: AlertTriangle,
      };
    case 'failed':
      return {
        label: 'มีข้อผิดพลาด',
        variant: 'destructive',
        Icon: AlertTriangle,
      };
    case 'draft':
      return {
        label: 'ฉบับร่าง',
        variant: 'info',
        Icon: FileEdit,
      };
    default:
      return {
        label: 'กำลังส่ง',
        variant: 'primary',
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
          <h1 className="text-xl sm:text-2xl font-semibold tracking-[-0.02em] text-[#0A2540]">
            ปฏิทินโพสต์
          </h1>
          <p className="text-xs sm:text-sm text-[#697386] mt-0.5">
            ติดตามสถานะทุกช่องทาง ลองใหม่เฉพาะช่องทางที่ล้มเหลว หรือกดยิงแอดได้ทันที
          </p>
        </div>

        <Button
          type="button"
          onClick={() => onNavigate('composer')}
          className="hidden lg:inline-flex shrink-0"
        >
          <PenSquare strokeWidth={1.75} className="h-4 w-4" />
          สร้างโพสต์ใหม่
        </Button>
      </div>

      {/* Single-Line Horizontal Scrollable Segmented Filter Bar (NEVER wraps to 2nd line) */}
      <div className="-mx-4 px-4 sm:mx-0 sm:px-0 overflow-x-auto no-scrollbar py-0.5">
        <div
          role="group"
          aria-label="ตัวกรองสถานะโพสต์"
          className="inline-flex items-center gap-1 rounded-lg bg-[#EFF1F4] p-1 border border-[#E3E8EE]/70"
        >
          {FILTER_TABS.map((tab) => {
            const active = filter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(tab.key)}
                className={`shrink-0 whitespace-nowrap min-h-[38px] rounded-md px-3.5 py-1.5 text-xs font-medium transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]/25 ${
                  active
                    ? 'bg-white text-[#0A2540] font-semibold shadow-[0_1px_2px_rgba(10,37,64,0.06)]'
                    : 'text-[#425466] hover:text-[#0A2540]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Editorial Single-Layer Post Cards */}
      <div className="space-y-4">
        {filteredPosts.map((post) => {
          const meta = getPostStatusMeta(post.status);
          const StatusIcon = meta.Icon;
          const thumb = post.mediaUrls[0]?.url;

          return (
            <Card key={post.id} interactive className="overflow-hidden">
              <div className="p-4 sm:p-5 flex flex-col sm:flex-row gap-4 items-start">
                {thumb ? (
                  <img
                    src={thumb}
                    alt="ภาพประกอบโพสต์"
                    referrerPolicy="no-referrer"
                    className="w-full aspect-[16/10] sm:aspect-auto sm:h-24 sm:w-32 rounded-lg object-cover border border-[#E3E8EE] shrink-0"
                  />
                ) : (
                  <div className="w-full h-24 sm:w-32 rounded-lg bg-[#EFF1F4] border border-[#E3E8EE] flex items-center justify-center text-xs text-[#697386] shrink-0">
                    โพสต์ข้อความ
                  </div>
                )}

                <div className="min-w-0 flex-1 space-y-2 w-full">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <Badge variant={meta.variant} className="text-[11px]">
                      <StatusIcon strokeWidth={1.75} className="h-3 w-3" />
                      {meta.label}
                    </Badge>
                    <span className="text-[#697386] font-sans tabular-nums whitespace-nowrap">
                      {post.scheduledAt
                        ? formatBangkok(post.scheduledAt)
                        : formatBangkok(post.createdAt)}
                    </span>
                  </div>

                  <p className="text-sm text-[#0A2540] leading-relaxed whitespace-pre-line line-clamp-3">
                    {post.baseCaption || post.targets[0]?.customCaption || '(ไม่มีแคปชัน)'}
                  </p>
                </div>
              </div>

              {/* Per-Platform Target Rows with clean hairline dividers */}
              <div className="border-t border-[#EDF2F7] divide-y divide-[#EDF2F7] bg-[#F5F5F7]/30">
                {post.targets.map((target) => {
                  const isRetrying = retryingKey === `${post.id}:${target.id}`;
                  const canBoost = target.platform === 'facebook' && target.status === 'published';

                  return (
                    <div
                      key={target.id}
                      className="px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                          <Badge variant="outline" className="uppercase text-[11px] px-2 py-0.5">
                            {target.platform === 'line' ? 'LINE OA' : target.platform}
                          </Badge>
                          <span className="text-[#425466] font-medium truncate">
                            {target.accountName}
                          </span>
                          <Badge
                            variant={
                              target.status === 'published'
                                ? 'success'
                                : target.status === 'failed'
                                  ? 'destructive'
                                  : 'warning'
                            }
                            dot
                            className="text-[11px]"
                          >
                            {target.status === 'published'
                              ? 'เผยแพร่แล้ว'
                              : target.status === 'failed'
                                ? 'ไม่สำเร็จ'
                                : 'รอดำเนินการ'}
                          </Badge>
                          {target.platform === 'facebook' &&
                            target.status === 'published' &&
                            target.organicLikes !== undefined && (
                              <span className="text-[#697386] font-sans tabular-nums whitespace-nowrap">
                                ถูกใจ {target.organicLikes} · คอมเมนต์ {target.organicComments ?? 0}
                              </span>
                            )}
                        </div>

                        {target.errorMessage && (
                          <p className="text-xs text-[#BE123C]">{target.errorMessage}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {target.status === 'failed' && (
                          <Button
                            type="button"
                            variant="destructive-soft"
                            size="sm"
                            disabled={isRetrying}
                            onClick={() => void handleRetry(post.id, target.id)}
                          >
                            {isRetrying ? (
                              <Loader2 strokeWidth={1.75} className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <RefreshCw strokeWidth={1.75} className="h-3.5 w-3.5" />
                            )}
                            ลองใหม่ (Retry)
                          </Button>
                        )}

                        {canBoost && (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => onNavigate('boost', { postTargetId: target.id })}
                          >
                            <Rocket strokeWidth={1.75} className="h-3.5 w-3.5 text-[#635BFF]" />
                            ยิงแอด (Boost)
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          );
        })}

        {filteredPosts.length === 0 && (
          <Card className="p-10 text-center space-y-3.5">
            <p className="text-sm text-[#425466]">ไม่พบโพสต์ในหมวดหมู่นี้</p>
            <Button type="button" onClick={() => onNavigate('composer')}>
              <PenSquare strokeWidth={1.75} className="h-4 w-4" />
              สร้างโพสต์ใหม่
            </Button>
          </Card>
        )}
      </div>
    </div>
  );
}
