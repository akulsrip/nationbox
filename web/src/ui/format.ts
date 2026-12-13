export const pct = (v: number): string => `${Math.round(v * 100)}%`;
export const money = (v: number): string =>
  Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1)}k` : v.toFixed(Math.abs(v) < 10 ? 1 : 0);
export const num = (v: number, d = 1): string => v.toFixed(d);
