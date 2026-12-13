/** Deterministic numeric helpers. Only exact IEEE operations are used. */

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

/** Move `current` toward `target` by `rate` (0..1) of the gap. */
export function approach(current: number, target: number, rate: number): number {
  return current + (target - current) * clamp01(rate);
}

export function sum(values: readonly number[]): number {
  let total = 0;
  for (const v of values) total += v;
  return total;
}
