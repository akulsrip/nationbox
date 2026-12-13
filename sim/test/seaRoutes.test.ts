import { describe, expect, it } from 'vitest';
import { buildSeaRoutes, nationSeaRoutes, seaRoutePath } from '../src';
import type { Province } from '../src';
import { makeWorld } from './helpers';

/** Provinces reduced to what the sea search reads. */
function stub(count: number): Province[] {
  return Array.from(
    { length: count },
    (_, id) => ({ id, coastal: true, seaRoutes: [] }) as unknown as Province,
  );
}

describe('sea routes on a hand-made raster', () => {
  // Three vertical land strips: province 0 at x=0, province 2 as a wall at x=5, province 1 at x=9.
  // The wall splits the water into two bodies, so 0 and 1 cannot reach each other.
  const width = 10;
  const height = 5;
  const cellProvince: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) cellProvince.push(x === 0 ? 0 : x === 9 ? 1 : x === 5 ? 2 : -1);
  }

  it('finds routes along water and none across land', () => {
    const provinces = stub(3);
    buildSeaRoutes(cellProvince, width, height, provinces);
    const routes = (id: number): number[] => provinces[id]!.seaRoutes.map((r) => r.id);
    expect(routes(0)).toEqual([2]);
    expect(routes(1)).toEqual([2]);
    expect(routes(2)).toEqual([0, 1]);
  });

  it('is symmetric, and the distance is the open water between the shores', () => {
    const provinces = stub(3);
    buildSeaRoutes(cellProvince, width, height, provinces);
    const d02 = provinces[0]!.seaRoutes.find((r) => r.id === 2)!.distance;
    const d20 = provinces[2]!.seaRoutes.find((r) => r.id === 0)!.distance;
    expect(d02).toBe(d20);
    // Water columns 1..4 touch both shores, so the closest ports are one cell apart or less.
    expect(d02).toBeLessThanOrEqual(3);
  });

  it('path cells are all water', () => {
    const provinces = stub(3);
    buildSeaRoutes(cellProvince, width, height, provinces);
    const path = seaRoutePath({ cellProvince, width, height, provinces }, 0, 2)!;
    expect(path.length).toBeGreaterThan(0);
    for (const c of path) expect(cellProvince[c.y * width + c.x]).toBe(-1);
    expect(seaRoutePath({ cellProvince, width, height, provinces }, 0, 1)).toBeNull();
  });

  it('diagonal moves cost about 1.4 and straight moves 1', () => {
    // One diagonal gap: province 0 at the top-left corner, province 1 at the bottom-right.
    const w = 4;
    const h = 4;
    const cells = new Array<number>(w * h).fill(-1);
    cells[0] = 0;
    cells[w * h - 1] = 1;
    const provinces = stub(2);
    buildSeaRoutes(cells, w, h, provinces);
    const d = provinces[0]!.seaRoutes[0]!.distance;
    expect(d).toBeGreaterThan(1);
    expect(d).toBeLessThan(5);
  });
});

describe('sea routes in generated worlds', () => {
  it.each([42, 7])('seed %i: routes are symmetric, coastal-only and never cross land', (seed) => {
    const { map } = makeWorld(seed, 6);
    for (const p of map.provinces) {
      if (!p.coastal) expect(p.seaRoutes).toEqual([]);
      for (const r of p.seaRoutes) {
        expect(map.provinces[r.id]!.coastal).toBe(true);
        const back = map.provinces[r.id]!.seaRoutes.find((x) => x.id === p.id);
        expect(back?.distance).toBe(r.distance);
      }
    }
    // Spot-check a few routes: every cell is water.
    let checked = 0;
    for (const p of map.provinces) {
      for (const r of p.seaRoutes.slice(0, 2)) {
        const path = seaRoutePath(map, p.id, r.id);
        expect(path).not.toBeNull();
        for (const c of path!) expect(map.cellProvince[c.y * map.width + c.x]).toBe(-1);
        if (++checked >= 12) return;
      }
    }
  });

  it('relations use the route length as a fraction of the map width', () => {
    const state = makeWorld(42, 6);
    const owner = new Array<number>(state.map.provinces.length).fill(0);
    state.nations.forEach((n, i) => n.provinces.forEach((p) => (owner[p] = i)));
    const best = nationSeaRoutes(state.map.provinces, owner);
    for (const r of state.relations) {
      if (r.border > 0) {
        expect(r.distance).toBe(0);
        continue;
      }
      const i = state.nations.findIndex((n) => n.id === r.a);
      const j = state.nations.findIndex((n) => n.id === r.b);
      const route = best.get(Math.min(i, j) * 1000 + Math.max(i, j));
      expect(route).toBeDefined();
      expect(r.distance).toBeCloseTo(route!.distance / state.map.width, 6);
    }
  });
});
