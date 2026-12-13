import { MinHeap } from './grid';
import type { Province, WorldMap } from './types';

/** Integer move costs, tenths of a cell: straight 10, diagonal 14 (about sqrt 2). */
const STRAIGHT = 10;
const DIAGONAL = 14;
const STEPS: readonly [number, number, number][] = [
  [0, -1, STRAIGHT],
  [-1, 0, STRAIGHT],
  [1, 0, STRAIGHT],
  [0, 1, STRAIGHT],
  [-1, -1, DIAGONAL],
  [1, -1, DIAGONAL],
  [-1, 1, DIAGONAL],
  [1, 1, DIAGONAL],
];

interface Grid {
  width: number;
  height: number;
  /** True for water cells. */
  water: boolean[];
}

function gridOf(cellProvince: readonly number[], width: number, height: number): Grid {
  return { width, height, water: cellProvince.map((id) => id < 0) };
}

/** Water cells next to the province's land (the "port" waters), in cell order. */
function portCells(
  cellProvince: readonly number[],
  grid: Grid,
  provinces: readonly Province[],
): number[][] {
  const ports: number[][] = provinces.map(() => []);
  const { width, height } = grid;
  for (let cell = 0; cell < cellProvince.length; cell++) {
    if (!grid.water[cell]) continue;
    const x = cell % width;
    const y = (cell - x) / width;
    const seen: number[] = [];
    for (const [dx, dy] of STEPS) {
      const xx = x + dx;
      const yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
      const id = cellProvince[yy * width + xx] as number;
      if (id >= 0 && !seen.includes(id)) seen.push(id);
    }
    for (const id of seen) (ports[id] as number[]).push(cell);
  }
  return ports;
}

/** Shortest water routes (Dijkstra, 8 directions) from every port cell of one province. */
function search(grid: Grid, sources: readonly number[]): { cost: number[]; prev: number[] } {
  const n = grid.water.length;
  const cost = new Array<number>(n).fill(Infinity);
  const prev = new Array<number>(n).fill(-1);
  const heap = new MinHeap();
  for (const s of sources) {
    cost[s] = 0;
    heap.push(0, s);
  }
  const { width, height } = grid;
  while (heap.size > 0) {
    const top = heap.pop();
    if (!top) break;
    const cell = top.item;
    if (top.priority > (cost[cell] as number)) continue;
    const x = cell % width;
    const y = (cell - x) / width;
    for (const [dx, dy, step] of STEPS) {
      const xx = x + dx;
      const yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
      const next = yy * width + xx;
      if (!grid.water[next]) continue;
      const c = top.priority + step;
      if (c < (cost[next] as number)) {
        cost[next] = c;
        prev[next] = cell;
        heap.push(c, next);
      }
    }
  }
  return { cost, prev };
}

/**
 * Sea graph: for every coastal province, the length of the shortest route over open water to
 * every other coastal province it can reach (in cells). Routes never cross land, so pairs with
 * no connecting water (an enclosed lake that does not reach them) get no route. Fills
 * `seaRoutes` of the given provinces. Deterministic.
 */
export function buildSeaRoutes(
  cellProvince: readonly number[],
  width: number,
  height: number,
  provinces: Province[],
): void {
  const grid = gridOf(cellProvince, width, height);
  const ports = portCells(cellProvince, grid, provinces);
  for (const p of provinces) {
    p.seaRoutes = [];
    const from = ports[p.id] as number[];
    if (!p.coastal || from.length === 0) continue;
    const { cost } = search(grid, from);
    for (const q of provinces) {
      if (q.id === p.id || !q.coastal) continue;
      let best = Infinity;
      for (const cell of ports[q.id] as number[]) best = Math.min(best, cost[cell] as number);
      if (Number.isFinite(best)) p.seaRoutes.push({ id: q.id, distance: best / STRAIGHT });
    }
  }
}

/** The water route between two coastal provinces as cell coordinates, or null if none. */
export function seaRoutePath(
  map: Pick<WorldMap, 'cellProvince' | 'width' | 'height' | 'provinces'>,
  a: number,
  b: number,
): { x: number; y: number }[] | null {
  const grid = gridOf(map.cellProvince, map.width, map.height);
  const ports = portCells(map.cellProvince, grid, map.provinces);
  const from = ports[a] ?? [];
  const to = ports[b] ?? [];
  if (from.length === 0 || to.length === 0) return null;
  const { cost, prev } = search(grid, from);
  let end = -1;
  for (const cell of to)
    if (end === -1 || (cost[cell] as number) < (cost[end] as number)) end = cell;
  if (end === -1 || !Number.isFinite(cost[end] as number)) return null;
  const path: { x: number; y: number }[] = [];
  for (let c = end; c !== -1; c = prev[c] as number) {
    path.push({ x: c % map.width, y: Math.floor(c / map.width) });
  }
  return path.reverse();
}

export interface SeaPair {
  /** Provinces of the nation with the lower index, and the other nation. */
  from: number;
  to: number;
  /** Route length in cells. */
  distance: number;
}

/**
 * The shortest sea route between each pair of nations (keyed `a*1000+b`, a < b): the best over
 * all their coastal province pairs.
 */
export function nationSeaRoutes(
  provinces: readonly Province[],
  owner: readonly number[],
): Map<number, SeaPair> {
  const out = new Map<number, SeaPair>();
  for (const p of provinces) {
    const a = owner[p.id] as number;
    for (const r of p.seaRoutes) {
      const b = owner[r.id] as number;
      if (a >= b) continue;
      const key = a * 1000 + b;
      const have = out.get(key);
      if (!have || r.distance < have.distance) {
        out.set(key, { from: p.id, to: r.id, distance: r.distance });
      }
    }
  }
  return out;
}
