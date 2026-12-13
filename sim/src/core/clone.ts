/** Deep clone of plain JSON-like data (objects, arrays, primitives). */
export function cloneData<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v: unknown) => cloneData(v)) as T;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value)) {
    out[key] = cloneData((value as Record<string, unknown>)[key]);
  }
  return out as T;
}
