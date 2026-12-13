import { defaultContent, knowledgeOf } from '@nationbox/sim';
import type { Nation } from '@nationbox/sim';
import type { Snapshot } from '../protocol';

/** Knowledge (0..1) the player's nation has of another nation; 1 when there is no player nation. */
export function knowledge(snap: Snapshot, yours: Nation | undefined, other: Nation): number {
  if (!yours) return 1;
  return knowledgeOf(snap, yours, other, defaultContent);
}

/** Stable pseudo-random number in -1..1 from a string, so a fogged figure does not flicker. */
function jitter(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (((h >>> 0) % 2001) - 1000) / 1000;
}

/**
 * Show a number according to how well it is known: exact at high knowledge, a range centred on a
 * (stable) wrong value at middling knowledge, and "unknown" below that. The range always contains
 * the true value.
 */
export function fogNumber(
  value: number,
  know: number,
  key: string,
  format: (v: number) => string,
): string {
  if (know >= 0.9) return format(value);
  if (know < 0.1) return 'unknown';
  const half = Math.abs(value) * (1 - know) * 0.8 + (1 - know) * 0.02;
  // Centre moves within the allowed slack, so the truth stays inside the range.
  const centre = value + jitter(key) * half * 0.8;
  return `${format(Math.max(0, centre - half))}–${format(centre + half)}`;
}

export function knowledgeLabel(k: number): string {
  if (k >= 0.9) return 'full';
  if (k >= 0.6) return 'good';
  if (k >= 0.3) return 'partial';
  if (k >= 0.1) return 'sketchy';
  return 'none';
}
