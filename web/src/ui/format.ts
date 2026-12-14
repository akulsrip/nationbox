export const pct = (v: number): string => `${Math.round(v * 100)}%`;
export const money = (v: number): string =>
  Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1)}k` : v.toFixed(Math.abs(v) < 10 ? 1 : 0);
export const num = (v: number, d = 1): string => v.toFixed(d);

/** Memos, pamphlets and notes are typed until the mid-1980s, then computer messages (placeholder cutoff). */
export const MEMO_CUTOFF_YEAR = 1985;
export function memoKind(date: string): 'typed' | 'digital' {
  return Number.parseInt(date.slice(0, 4), 10) < MEMO_CUTOFF_YEAR ? 'typed' : 'digital';
}
