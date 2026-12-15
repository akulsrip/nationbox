import { Rng, generateName, soundSets } from '@nationbox/sim';
import type { WorldMap } from '@nationbox/sim';

export interface SeaName {
  name: string;
  /** Centre in map cells and the radius of open water around it, in cells. */
  cx: number;
  cy: number;
  radius: number;
}

const STEP = 3;

/**
 * Names for the largest bodies of water, made from the world seed (so the same world always
 * gets the same names) and placed where the water is furthest from any coast.
 */
export function seaNames(map: WorldMap): SeaName[] {
  const w = Math.ceil(map.width / STEP);
  const h = Math.ceil(map.height / STEP);
  const water = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const cx = Math.min(map.width - 1, x * STEP + 1);
      const cy = Math.min(map.height - 1, y * STEP + 1);
      water[y * w + x] = (map.cellProvince[cy * map.width + cx] as number) < 0 ? 1 : 0;
    }
  }
  // Distance from land (4-neighbour BFS), with the map edge counting as open water.
  const dist = new Int32Array(w * h).fill(-1);
  const queue: number[] = [];
  for (let i = 0; i < w * h; i++) {
    const ex = i % w;
    const ey = (i - ex) / w;
    // The map edge counts as coast, so names sit inside the picture.
    const edge = ex === 0 || ey === 0 || ex === w - 1 || ey === h - 1;
    if (!water[i] || edge) {
      dist[i] = 0;
      queue.push(i);
    }
  }
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q] as number;
    const x = i % w;
    const y = (i - x) / w;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      if (dist[j] !== -1) continue;
      dist[j] = (dist[i] as number) + 1;
      queue.push(j);
    }
  }
  // Connected bodies of water.
  const body = new Int32Array(w * h).fill(-1);
  const bodies: { cells: number; best: number; bestD: number }[] = [];
  for (let s = 0; s < w * h; s++) {
    if (!water[s] || body[s] !== -1) continue;
    const id = bodies.length;
    const rec = { cells: 0, best: s, bestD: -1 };
    bodies.push(rec);
    const stack = [s];
    body[s] = id;
    while (stack.length) {
      const i = stack.pop() as number;
      rec.cells++;
      if ((dist[i] as number) > rec.bestD) {
        rec.bestD = dist[i] as number;
        rec.best = i;
      }
      const x = i % w;
      const y = (i - x) / w;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (!water[j] || body[j] !== -1) continue;
        body[j] = id;
        stack.push(j);
      }
    }
  }
  const rng = Rng.fromSeed(map.meta.seed, 'seas');
  const set = soundSets[rng.int(0, soundSets.length - 1)];
  if (!set) return [];
  const used = new Set<string>();
  const total = w * h;
  return bodies
    .filter((b) => b.cells > total * 0.03 && b.bestD >= 4)
    .sort((a, b) => b.cells - a.cells)
    .slice(0, 5)
    .map((b, i) => {
      const base = generateName(set, rng, 'place', used, 20);
      const name =
        i === 0 && b.cells > total * 0.25
          ? `${base} Ocean`
          : rng.chance(0.5)
            ? `${base} Sea`
            : `Sea of ${base}`;
      const x = b.best % w;
      const y = (b.best - x) / w;
      return { name, cx: x * STEP + 1, cy: y * STEP + 1, radius: b.bestD * STEP };
    });
}
