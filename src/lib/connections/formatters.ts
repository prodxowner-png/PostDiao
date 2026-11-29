export type ProgressTone = 'brand' | 'line' | 'warning' | 'danger';

/**
 * Truncates long platform account IDs, ad account IDs, or 33-character LINE Bot IDs
 * so they never overflow or clutter mobile rows while keeping recognizable prefix/suffix.
 */
export function truncatePlatformId(
  rawId: string,
  prefixLen = 5,
  suffixLen = 4
): string {
  const cleaned = (rawId || '').trim();
  if (!cleaned) return '—';

  if (cleaned.startsWith('act_')) {
    const digits = cleaned.slice(4);
    if (digits.length <= 7) return cleaned;
    return `act_${digits.slice(0, 4)}...${digits.slice(-3)}`;
  }

  if (cleaned.length <= prefixLen + suffixLen + 2) {
    return cleaned;
  }

  return `${cleaned.slice(0, prefixLen)}...${cleaned.slice(-suffixLen)}`;
}

/**
 * Computes the spend-vs-cap percentage and semantic color tone for an Ad Account.
 * - <= 80%: 'brand' (violet)
 * - > 80% and < 100%: 'warning' (amber)
 * - >= 100%: 'danger' (rose)
 */
export function computeSpendCapProgress(
  runningBudget: number,
  dailyCap: number
): { pct: number; rawPct: number; tone: 'brand' | 'warning' | 'danger' } {
  const safeCap = Math.max(1, dailyCap || 0);
  const safeBudget = Math.max(0, runningBudget || 0);
  const rawPct = Math.round((safeBudget / safeCap) * 100);
  const pct = Math.min(100, rawPct);

  if (rawPct >= 100) {
    return { pct, rawPct, tone: 'danger' };
  }
  if (rawPct > 80) {
    return { pct, rawPct, tone: 'warning' };
  }
  return { pct, rawPct, tone: 'brand' };
}

/**
 * Computes LINE OA monthly broadcast quota usage percentage and color tone.
 * - < 80%: 'line' (#06C755)
 * - 80..94%: 'warning' (amber)
 * - >= 95%: 'danger' (rose)
 */
export function computeLineQuotaStatus(
  quotaUsed: number,
  quotaLimit: number
): { pct: number; tone: 'line' | 'warning' | 'danger' } {
  const safeLimit = Math.max(1, quotaLimit || 1000);
  const safeUsed = Math.max(0, quotaUsed || 0);
  const pct = Math.min(100, Math.round((safeUsed / safeLimit) * 100));

  if (pct >= 95) {
    return { pct, tone: 'danger' };
  }
  if (pct >= 80) {
    return { pct, tone: 'warning' };
  }
  return { pct, tone: 'line' };
}

/**
 * Determines whether the daily budget cap draft input has been modified from the saved cap.
 */
export function isBudgetCapDirty(
  draftValue: string | undefined,
  currentCap: number
): boolean {
  if (draftValue === undefined) return false;
  const trimmed = draftValue.trim();
  if (!trimmed) return false;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return false;
  return parsed !== currentCap;
}
