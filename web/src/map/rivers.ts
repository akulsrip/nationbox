import type { WorldMap } from '@nationbox/sim';

export interface RiverSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** 1 to 3: how big the river is at this point. */
  size: number;
}

const STEP = 2;

/**
 * Rivers from the elevation grid: every land cell drains into its lowest neighbour, flow is
 * summed downhill, and cells with enough flow that reach the sea are drawn. Purely visual and
 * deterministic, so it needs nothing from the simulation.
 */
export function rivers(map: WorldMap): RiverSegment[] {
  const w = Math.floor(map.width / STEP);
  const h = Math.floor(map.height / STEP);
  const n = w * h;
  const elev = new Float32Array(n);
  const sea = new Uint8Array(n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const src = (y * STEP + 1) * map.width + x * STEP + 1;
      sea[y * w + x] = (map.cellProvince[src] as number) < 0 ? 1 : 0;
      elev[y * w + x] = map.elevation[src] as number;
    }
  }
  // Rank by (elevation, index): a unique order, so downhill steps never loop.
  const order = Array.from({ length: n }, (_, i) => i).sort(
    (a, b) => (elev[a] as number) - (elev[b] as number) || a - b,
  );
  const rank = new Int32Array(n);
  order.forEach((c, r) => (rank[c] = r));
  const down = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    if (sea[i]) continue;
    const x = i % w;
    const y = (i - x) / w;
    let best = -1;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if ((rank[j] as number) >= (rank[i] as number)) continue;
        if (best === -1 || (rank[j] as number) < (rank[best] as number)) best = j;
      }
    }
    down[i] = best;
  }
  const flow = new Float32Array(n).fill(1);
  // Longest chain of land cells draining into each cell, so lone stubs are not drawn.
  const up = new Int32Array(n);
  for (let r = n - 1; r >= 0; r--) {
    const i = order[r] as number;
    const d = down[i] as number;
    if (sea[i] || d < 0) continue;
    flow[d] = (flow[d] as number) + (flow[i] as number);
    up[d] = Math.max(up[d] as number, (up[i] as number) + 1);
  }
  // Only rivers that end in the sea (not in an inland pit).
  const reaches = new Uint8Array(n);
  for (let r = 0; r < n; r++) {
    const i = order[r] as number;
    if (sea[i]) continue;
    const d = down[i] as number;
    if (d >= 0 && (sea[d] || reaches[d])) reaches[i] = 1;
  }
  const min = 4;
  const out: RiverSegment[] = [];
  for (let i = 0; i < n; i++) {
    const d = down[i] as number;
    if (sea[d] === 1) continue;
    if (sea[i] || d < 0 || !reaches[i] || (flow[i] as number) < min || (up[i] as number) < 6)
      continue;
    const f = flow[i] as number;
    out.push({
      x1: (i % w) * STEP + STEP / 2,
      y1: Math.floor(i / w) * STEP + STEP / 2,
      x2: (d % w) * STEP + STEP / 2,
      y2: Math.floor(d / w) * STEP + STEP / 2,
      size: f > 60 ? 3 : f > 20 ? 2 : 1,
    });
  }
  return out;
}
