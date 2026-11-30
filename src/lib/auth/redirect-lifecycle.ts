export interface RedirectLifecycleOptions<T> {
  timeoutMs: number;
  isCancelled: () => boolean;
  onTimeout: () => void;
  onResult: (result: T) => void;
  onError: (error: unknown) => void;
  onSettled: () => void;
}

/** Observe a non-cancellable redirect promise with a UI timeout and deterministic late-result handling. */
export function observeRedirectResult<T>(
  promise: Promise<T>,
  options: RedirectLifecycleOptions<T>
): () => void {
  let timedOut = false;
  let disposed = false;

  const timer = setTimeout(() => {
    if (disposed || options.isCancelled()) return;
    timedOut = true;
    options.onTimeout();
  }, options.timeoutMs);

  void promise
    .then(
      (result) => {
        if (disposed || timedOut || options.isCancelled()) return;
        options.onResult(result);
      },
      (error: unknown) => {
        if (disposed || timedOut || options.isCancelled()) return;
        options.onError(error);
      }
    )
    .finally(() => {
      clearTimeout(timer);
      if (disposed || timedOut || options.isCancelled()) return;
      options.onSettled();
    });

  return () => {
    disposed = true;
    clearTimeout(timer);
  };
}
