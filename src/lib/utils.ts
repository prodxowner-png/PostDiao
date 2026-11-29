export type ClassValue = string | number | boolean | null | undefined | ClassValue[];

/**
 * Lightweight zero-dependency className concatenation utility for UI primitives.
 */
export function cn(...inputs: ClassValue[]): string {
  const result: string[] = [];

  for (const input of inputs) {
    if (!input) continue;
    if (typeof input === 'string' || typeof input === 'number') {
      const trimmed = String(input).trim();
      if (trimmed) result.push(trimmed);
    } else if (Array.isArray(input)) {
      const nested = cn(...input);
      if (nested) result.push(nested);
    }
  }

  return result.join(' ');
}
