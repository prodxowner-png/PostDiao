/** Preserve configured initialization unless Firebase explicitly reports an existing Auth instance. */
export function initializeAuthWithFallback<T>(initialize: () => T, getExisting: () => T): T {
  try {
    return initialize();
  } catch (error) {
    const errorCode =
      typeof error === 'object' && error !== null && 'code' in error
        ? (error as { code?: unknown }).code
        : null;
    if (errorCode === 'auth/already-initialized') return getExisting();
    throw error;
  }
}
