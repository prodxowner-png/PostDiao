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
            className={`pointer-events-auto rounded-2xl border bg-white p-4 shadow-[0_12px_32px_-8px_rgba(15,23,42,0.18)] space-y-3 ${
              isWarning ? 'border-amber-200/90' : 'border-rose-200/90'
            }`}
          >
            <div className="flex items-start gap-3">
              <div
                className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                  isWarning ? 'bg-amber-50 text-amber-600' : 'bg-rose-50 text-rose-600'
                }`}
              >
                {isWarning ? (
                  <AlertTriangle strokeWidth={1.75} className="h-[18px] w-[18px]" />
                ) : (
                  <AlertCircle strokeWidth={1.75} className="h-[18px] w-[18px]" />
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md">
                    <Sparkles strokeWidth={1.75} className="h-3 w-3" />
                    Gemini AI
                  </span>
                  <span
                    className={`text-[11px] font-mono font-medium px-1.5 py-0.5 rounded-md ${
                      isWarning ? 'bg-amber-50 text-amber-700' : 'bg-rose-50 text-rose-700'
                    }`}
                  >
                    HTTP {err.status}
                  </span>
                </div>
                <p className="text-sm font-semibold text-slate-900 leading-snug">{err.title}</p>
                <p className="text-xs text-slate-600 leading-relaxed">{err.message}</p>
              </div>

              <button
                type="button"
                onClick={() => dismiss(err.id)}
                aria-label="ปิดการแจ้งเตือนข้อผิดพลาด"
                className="h-7 w-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors shrink-0 cursor-pointer"
              >
                <X strokeWidth={1.75} className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-xl bg-[#F7F8FA] border border-slate-200/70 px-3 py-2.5 text-xs text-slate-700 leading-relaxed">
              <span className="font-semibold text-slate-900">คำแนะนำ: </span>
              {err.instruction}
            </div>

            <div className="flex items-center justify-end gap-2">
              {err.actionType === 'billing' && onNavigate && (
                <button
                  type="button"
                  onClick={() => {
                    dismiss(err.id);
                    onNavigate('billing');
                  }}
                  className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  {err.actionLabel ?? 'ดูแพ็กเกจ'}
                  <ArrowRight strokeWidth={1.75} className="h-3.5 w-3.5" />
                </button>
              )}

              {err.retryable && err.onRetry && (
                <button
                  type="button"
                  onClick={() => {
                    const retryFn = err.onRetry;
                    dismiss(err.id);
                    retryFn?.();
                  }}
                  className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <RefreshCw strokeWidth={1.75} className="h-3.5 w-3.5" />
                  {err.actionLabel ?? 'ลองใหม่อีกครั้ง'}
                </button>
              )}

              <button
                type="button"
                onClick={() => dismiss(err.id)}
                className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200/80 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors cursor-pointer"
              >
                รับทราบ
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
