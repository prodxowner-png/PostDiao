import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import {
  subscribeGeminiApiErrors,
  type GeminiErrorPresentation,
} from '../lib/ai/api-error';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import type { AppView } from '../lib/types';

export interface APIErrorToastProps {
  onNavigate?: (view: AppView) => void;
  autoHideMs?: number;
}

export function APIErrorToast({ onNavigate, autoHideMs = 12_000 }: APIErrorToastProps) {
  const [errors, setErrors] = useState<GeminiErrorPresentation[]>([]);
  const [paused, setPaused] = useState(false);
  const timersRef = useRef<Map<string, number>>(new Map());

  const dismiss = useCallback((id: string) => {
    const existingTimer = timersRef.current.get(id);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
      timersRef.current.delete(id);
    }
    setErrors((prev) => prev.filter((item) => item.id !== id));
  }, []);

  // Subscribe to centralized Gemini API error bus
  useEffect(() => {
    return subscribeGeminiApiErrors((incoming) => {
      setErrors((prev) => {
        // Merge/upgrade an identical error emitted within 2.5s (e.g., apiFetch + caller onRetry)
        const existingIdx = prev.findIndex(
          (item) =>
            item.status === incoming.status &&
            (item.code ?? '') === (incoming.code ?? '') &&
            (item.endpoint ?? '') === (incoming.endpoint ?? '') &&
            Math.abs(incoming.timestamp - item.timestamp) < 2500
        );

        if (existingIdx !== -1) {
          const updated = [...prev];
          updated[existingIdx] = {
            ...updated[existingIdx],
            ...incoming,
            onRetry: incoming.onRetry ?? updated[existingIdx].onRetry,
          };
          return updated;
        }

        // Keep at most 2 active error toasts so the screen never gets cluttered
        return [incoming, ...prev].slice(0, 2);
      });
    });
  }, []);

  // Auto-dismiss timer (paused when user hovers or focuses the toast)
  useEffect(() => {
    if (paused || errors.length === 0) {
      for (const timerId of timersRef.current.values()) {
        window.clearTimeout(timerId);
      }
      timersRef.current.clear();
      return;
    }

    for (const item of errors) {
      if (!timersRef.current.has(item.id)) {
        const timerId = window.setTimeout(() => {
          dismiss(item.id);
        }, autoHideMs);
        timersRef.current.set(item.id, timerId);
      }
    }

    return () => {
      for (const timerId of timersRef.current.values()) {
        window.clearTimeout(timerId);
      }
      timersRef.current.clear();
    };
  }, [autoHideMs, dismiss, errors, paused]);

  // Dismiss newest toast on Escape key
  useEffect(() => {
    if (errors.length === 0) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setErrors((prev) => prev.slice(1));
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [errors.length]);

  if (errors.length === 0) return null;

  return (
    <div
      aria-label="การแจ้งเตือนข้อผิดพลาดจาก Gemini AI"
      data-testid="api-error-toast-container"
      className="fixed bottom-20 lg:bottom-6 right-4 lg:right-6 z-[60] w-[calc(100%-2rem)] max-w-md space-y-2.5 pointer-events-none"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
    >
      {errors.map((err) => {
        const isWarning = err.severity === 'warning';
        return (
          <div
            key={err.id}
            role="alert"
            aria-live="assertive"
            data-testid="api-error-toast"
            data-status={err.status}
            className={`pointer-events-auto stripe-popover p-4 space-y-3 ${
              isWarning ? 'border-[#FDE68A]' : 'border-[#FECDD3]'
            }`}
          >
            <div className="flex items-start gap-3">
              <div
                className={`h-9 w-9 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 ${
                  isWarning
                    ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                    : 'bg-[#FEF2F2] border-[#FECDD3] text-[#BE123C]'
                }`}
              >
                {isWarning ? (
                  <AlertTriangle strokeWidth={1.75} className="h-[18px] w-[18px]" />
                ) : (
                  <AlertCircle strokeWidth={1.75} className="h-[18px] w-[18px]" />
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <Badge variant="primary" className="px-2 py-0.5 text-[11px]">
                    <Sparkles strokeWidth={1.75} className="h-3 w-3" />
                    Gemini AI
                  </Badge>
                  <Badge
                    variant={isWarning ? 'warning' : 'destructive'}
                    className="px-1.5 py-0.5 text-[11px] font-mono tabular-nums"
                  >
                    HTTP {err.status}
                  </Badge>
                </div>
                <p className="text-sm font-semibold text-[#0A2540] leading-snug">{err.title}</p>
                <p className="text-xs text-[#425466] leading-relaxed">{err.message}</p>
              </div>

              <button
                type="button"
                onClick={() => dismiss(err.id)}
                aria-label="ปิดการแจ้งเตือนข้อผิดพลาด"
                className="h-10 w-10 sm:h-8 sm:w-8 -mr-1 -mt-1 rounded-lg flex items-center justify-center text-[#697386] hover:text-[#0A2540] hover:bg-[#EFF1F4] transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]/25"
              >
                <X strokeWidth={1.75} className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-lg bg-[#EFF1F4] border border-[#E3E8EE] px-3 py-2.5 text-xs text-[#425466] leading-relaxed">
              <span className="font-semibold text-[#0A2540]">คำแนะนำ: </span>
              {err.instruction}
            </div>

            <div className="flex items-center justify-end gap-2">
              {err.actionType === 'billing' && onNavigate && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    dismiss(err.id);
                    onNavigate('billing');
                  }}
                >
                  {err.actionLabel ?? 'ดูแพ็กเกจ'}
                  <ArrowRight strokeWidth={1.75} className="h-3.5 w-3.5" />
                </Button>
              )}

              {err.retryable && err.onRetry && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    const retryFn = err.onRetry;
                    dismiss(err.id);
                    retryFn?.();
                  }}
                >
                  <RefreshCw strokeWidth={1.75} className="h-3.5 w-3.5" />
                  {err.actionLabel ?? 'ลองใหม่อีกครั้ง'}
                </Button>
              )}

              <Button type="button" variant="secondary" size="sm" onClick={() => dismiss(err.id)}>
                รับทราบ
              </Button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
