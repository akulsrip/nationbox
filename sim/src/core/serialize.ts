import { hashString } from './hash';

/**
 * JSON with object keys sorted, so equal data always gives the same text
 * regardless of property insertion order. Non-finite numbers are rejected
 * rather than silently turned into null.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value, '$'));
}

function sortKeys(value: unknown, path: string): unknown {
  if (typeof value === 'number' && !Number.isFinite(value)) {
    throw new Error(`Non-finite number at ${path}: ${value}`);
  }
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v, i) => sortKeys(v, `${path}[${i}]`));
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) {
    out[key] = sortKeys((value as Record<string, unknown>)[key], `${path}.${key}`);
  }
  return out;
}

/** Stable hash of any plain data value. */
export function hashData(value: unknown): string {
  return hashString(canonicalJson(value));
}
