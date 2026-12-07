export interface FixedWindowRateLimiterOptions {
  limit: number;
  windowMs: number;
  maxKeys?: number;
}

export interface FixedWindowRateLimiter {
  consume(key: string, now?: number): boolean;
  retryAfterSeconds(key: string, now?: number): number;
}

/**
 * Per-process fixed-window limiter. Use as defense-in-depth only; distributed
 * deployments still need an edge/shared-store rate limiter.
 */
export function createFixedWindowRateLimiter(
  options: FixedWindowRateLimiterOptions
): FixedWindowRateLimiter {
  if (!Number.isInteger(options.limit) || options.limit < 1) {
    throw new Error('Rate limit must be a positive integer');
  }
  if (!Number.isFinite(options.windowMs) || options.windowMs < 1) {
    throw new Error('Rate-limit window must be positive');
  }

  const maxKeys = Math.max(100, options.maxKeys ?? 5000);
  const buckets = new Map<string, { count: number; resetAt: number }>();

  const getBucket = (key: string, now: number) => {
    const current = buckets.get(key);
    if (current && current.resetAt > now) return current;

    const next = { count: 0, resetAt: now + options.windowMs };
    buckets.set(key, next);

    if (buckets.size > maxKeys) {
      for (const [storedKey, bucket] of buckets) {
        if (bucket.resetAt <= now) buckets.delete(storedKey);
      }
      while (buckets.size > maxKeys) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey === undefined) break;
        buckets.delete(oldestKey);
      }
    }
    return next;
  };

  return {
    consume(key, now = Date.now()) {
      const bucket = getBucket(key, now);
      if (bucket.count >= options.limit) return false;
      bucket.count += 1;
      return true;
    },
    retryAfterSeconds(key, now = Date.now()) {
      const bucket = buckets.get(key);
      if (!bucket || bucket.resetAt <= now) return 0;
      return Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    },
  };
}
