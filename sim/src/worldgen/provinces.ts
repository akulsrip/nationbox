import { clamp01 } from '../core/math';
import type { Rng } from '../core/rng';
import type { City } from './cities';
import { labelComponents, MinHeap, neighbours4 } from './grid';
import type { BiomeDef, WorldgenParams } from './params';
import type { ResourceFields } from './resources';
import type { Terrain } from './terrain';
import { RESOURCE_IDS } from './types';
import type { Province, ResourceAmounts } from './types';

const FINITE = new Set(['ore', 'fuel', 'uranium', 'rareMetals']);
const round = (n: number, places: number): number => {
  const f = places === 2 ? 100 : 1000;
  return Math.round(n * f) / f;
};

/**
 * Grow provinces outward from the cities over land (multi-source Dijkstra). Entering high ground
 * costs extra, so borders tend to follow mountain ranges, and per-cell jitter keeps them irregular.
 * Returns the province (city index) per cell, -1 for water.
 */
function grow(terrain: Terrain, cities: readonly City[], rng: Rng, p: WorldgenParams): number[] {
  const n = terrain.land.length;
  const jitter = terrain.land.map(() => rng.next());
  const dist: number[] = new Array<number>(n).fill(Infinity);
  const owner: number[] = new Array<number>(n).fill(-1);
  const heap = new MinHeap();
  cities.forEach((c, k) => {
    dist[c.cell] = 0;
    owner[c.cell] = k;
    heap.push(0, c.cell);
  });
  const nb = [0, 0, 0, 0];
  for (let top = heap.pop(); top; top = heap.pop()) {
    const cell = top.item;
    if (top.priority > (dist[cell] as number)) continue;
    const count = neighbours4(cell, terrain.dims, nb);
    for (let k = 0; k < count; k++) {
      const next = nb[k] as number;
      if (!terrain.land[next]) continue;
      const e = terrain.elevation[next] as number;
      const cost =
        1 +
        p.provinces.mountainCostPenalty * clamp01((e - 0.5) / 0.5) +
        p.provinces.jitter * (jitter[next] as number);
      const nd = top.priority + cost;
      if (nd < (dist[next] as number)) {
        dist[next] = nd;
        owner[next] = owner[cell] as number;
        heap.push(nd, next);
      }
    }
  }
  return owner;
}

/** Border lengths (cell edges) between each pair of different land provinces. */
function borderCounts(
  owner: readonly number[],
  width: number,
  height: number,
): Map<number, number> {
  const out = new Map<number, number>();
  const bump = (a: number, b: number): void => {
    if (a < 0 || b < 0 || a === b) return;
    const key = a < b ? a * 100003 + b : b * 100003 + a;
    out.set(key, (out.get(key) ?? 0) + 1);
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (x + 1 < width) bump(owner[i] as number, owner[i + 1] as number);
      if (y + 1 < height) bump(owner[i] as number, owner[i + width] as number);
    }
  }
  return out;
}

export interface BuiltProvinces {
  cellProvince: number[];
  provinces: Province[];
  landmasses: number;
}

/** Turn grown regions into final provinces: merge slivers, renumber, and compute all stats. */
export function buildProvinces(
  terrain: Terrain,
  biome: readonly number[],
  biomeDefs: readonly BiomeDef[],
  fields: ResourceFields,
  cities: readonly City[],
  rng: Rng,
  p: WorldgenParams,
): BuiltProvinces {
  const { width, height } = terrain.dims;
  const owner = grow(terrain, cities, rng, p);
  const keptCity = new Map<number, number>(cities.map((_, k) => [k, k]));

  // Merge provinces that came out too small into the neighbour they share most border with.
  for (;;) {
    const sizes = new Map<number, number>();
    for (const o of owner) if (o >= 0) sizes.set(o, (sizes.get(o) ?? 0) + 1);
    let small = -1;
    for (const [id, size] of [...sizes.entries()].sort((a, b) => a[1] - b[1] || a[0] - b[0])) {
      if (size < p.provinces.minCells) {
        small = id;
        break;
      }
    }
    if (small < 0) break;
    let target = -1;
    let bestBorder = 0;
    for (const [key, len] of [...borderCounts(owner, width, height).entries()].sort(
      (a, b) => a[0] - b[0],
    )) {
      const a = Math.floor(key / 100003);
      const b = key % 100003;
      const other = a === small ? b : b === small ? a : -1;
      if (other >= 0 && len > bestBorder) {
        bestBorder = len;
        target = other;
      }
    }
    if (target < 0) break; // isolated sliver; validation will flag it
    for (let i = 0; i < owner.length; i++) if (owner[i] === small) owner[i] = target;
    keptCity.delete(small);
  }

  // Renumber in raster-scan order so ids are stable and compact.
  const remap = new Map<number, number>();
  const order: number[] = [];
  const cellProvince = owner.map((o) => {
    if (o < 0) return -1;
    let id = remap.get(o);
    if (id === undefined) {
      id = remap.size;
      remap.set(o, id);
      order.push(o);
    }
    return id;
  });

  const comps = labelComponents(terrain.land, terrain.dims);
  const count = order.length;
  const cellsOf: number[][] = Array.from({ length: count }, () => []);
  cellProvince.forEach((id, i) => {
    if (id >= 0) (cellsOf[id] as number[]).push(i);
  });

  const nb = [0, 0, 0, 0];
  const provinces: Province[] = [];
  for (let id = 0; id < count; id++) {
    const cells = cellsOf[id] as number[];
    const seed = order[id] as number;
    const city = cities[keptCity.get(seed) ?? seed] as City;
    let sx = 0;
    let sy = 0;
    let elev = 0;
    let coastal = false;
    const biomeCount = new Map<number, number>();
    const resources = Object.fromEntries(RESOURCE_IDS.map((r) => [r, 0])) as ResourceAmounts;
    let population = 0;
    for (const cell of cells) {
      const x = cell % width;
      const y = (cell - x) / width;
      sx += x;
      sy += y;
      elev += terrain.elevation[cell] as number;
      const b = biome[cell] as number;
      biomeCount.set(b, (biomeCount.get(b) ?? 0) + 1);
      for (const r of RESOURCE_IDS) resources[r] += fields[r][cell] as number;
      population +=
        p.population.baseDensity + p.population.densityPerFood * (fields.food[cell] as number);
      if (!coastal) {
        const n = neighbours4(cell, terrain.dims, nb);
        for (let k = 0; k < n; k++) if (!terrain.land[nb[k] as number]) coastal = true;
      }
    }
    for (const r of RESOURCE_IDS) {
      resources[r] = round(
        resources[r] * (FINITE.has(r) ? p.resources.reserveScale : p.resources.yieldScale),
        2,
      );
    }
    population +=
      p.population.cityBase + p.population.cityPerScoreSquared * city.score * city.score;
    let dominant = -1;
    let dominantCount = -1;
    for (const [b, c] of [...biomeCount.entries()].sort((a, b2) => a[0] - b2[0])) {
      if (c > dominantCount) {
        dominant = b;
        dominantCount = c;
      }
    }
    provinces.push({
      id,
      name: `Province ${id + 1}`,
      culture: 0,
      landmass: comps.labels[cells[0] as number] as number,
      cells: cells.length,
      centre: { x: round(sx / cells.length, 3), y: round(sy / cells.length, 3) },
      city: { x: city.cell % width, y: Math.floor(city.cell / width) },
      population: round(population, 3),
      coastal,
      elevation: round(elev / cells.length, 3),
      biome: (biomeDefs[dominant] as BiomeDef).id,
      resources,
      neighbours: [],
      seaLinks: [],
      seaRoutes: [],
    });
  }

  // Land borders.
  for (const [key, len] of [...borderCounts(cellProvince, width, height).entries()].sort(
    (a, b) => a[0] - b[0],
  )) {
    const a = Math.floor(key / 100003);
    const b = key % 100003;
    (provinces[a] as Province).neighbours.push({ id: b, border: len });
    (provinces[b] as Province).neighbours.push({ id: a, border: len });
  }
  for (const pr of provinces) pr.neighbours.sort((x, y) => x.id - y.id);

  // Sea links: coastal cells with land of another landmass within strait range.
  const R = p.provinces.strait;
  const links = new Set<number>();
  for (let cell = 0; cell < cellProvince.length; cell++) {
    const a = cellProvince[cell] as number;
    if (a < 0) continue;
    const x = cell % width;
    const y = (cell - x) / width;
    const pa = provinces[a] as Province;
    if (!pa.coastal) continue;
    for (let dy = -R; dy <= R; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= height) continue;
      for (let dx = -R; dx <= R; dx++) {
        const xx = x + dx;
        if (xx < 0 || xx >= width || dx * dx + dy * dy > R * R) continue;
        const b = cellProvince[yy * width + xx] as number;
        if (b < 0 || b === a) continue;
        if ((provinces[b] as Province).landmass === pa.landmass) continue;
        links.add(a < b ? a * 100003 + b : b * 100003 + a);
      }
    }
  }
  // Connect landmasses that straits do not reach: join the closest coastal pair of each
  // not-yet-connected landmass pair (minimum spanning tree over landmasses), so no province is cut off.
  const lmLinked = new Map<number, number>(); // union-find over landmasses
  const find = (a: number): number => {
    let r = a;
    while (lmLinked.has(r) && lmLinked.get(r) !== r) r = lmLinked.get(r) as number;
    return r;
  };
  for (let lm = 0; lm < comps.count; lm++) lmLinked.set(lm, lm);
  const union = (a: number, b: number): void => {
    lmLinked.set(find(a), find(b));
  };
  for (const key of links) {
    union(
      (provinces[Math.floor(key / 100003)] as Province).landmass,
      (provinces[key % 100003] as Province).landmass,
    );
  }
  if (comps.count > 1) {
    const coastCells: { cell: number; province: number }[] = [];
    cellProvince.forEach((id, cell) => {
      if (id >= 0 && (provinces[id] as Province).coastal) coastCells.push({ cell, province: id });
    });
    const candidates: { d: number; a: number; b: number }[] = [];
    const best = new Map<number, { d: number; a: number; b: number }>();
    for (let i = 0; i < coastCells.length; i++) {
      const ci = coastCells[i] as { cell: number; province: number };
      const lmI = (provinces[ci.province] as Province).landmass;
      const xi = ci.cell % width;
      const yi = (ci.cell - xi) / width;
      for (let j = i + 1; j < coastCells.length; j++) {
        const cj = coastCells[j] as { cell: number; province: number };
        const lmJ = (provinces[cj.province] as Province).landmass;
        if (lmI === lmJ) continue;
        const xj = cj.cell % width;
        const yj = (cj.cell - xj) / width;
        const d = (xi - xj) * (xi - xj) + (yi - yj) * (yi - yj);
        const key = Math.min(lmI, lmJ) * 100003 + Math.max(lmI, lmJ);
        const prev = best.get(key);
        if (!prev || d < prev.d) {
          best.set(key, {
            d,
            a: Math.min(ci.province, cj.province),
            b: Math.max(ci.province, cj.province),
          });
        }
      }
    }
    for (const [, v] of [...best.entries()].sort((x, y) => x[0] - y[0])) candidates.push(v);
    candidates.sort((x, y) => x.d - y.d || x.a - y.a || x.b - y.b);
    for (const c of candidates) {
      const la = (provinces[c.a] as Province).landmass;
      const lb = (provinces[c.b] as Province).landmass;
      if (find(la) === find(lb)) continue;
      union(la, lb);
      links.add(c.a * 100003 + c.b);
    }
  }
  for (const key of [...links].sort((a, b) => a - b)) {
    const a = Math.floor(key / 100003);
    const b = key % 100003;
    (provinces[a] as Province).seaLinks.push(b);
    (provinces[b] as Province).seaLinks.push(a);
  }
  for (const pr of provinces) pr.seaLinks.sort((x, y) => x - y);

  return { cellProvince, provinces, landmasses: comps.count };
}
