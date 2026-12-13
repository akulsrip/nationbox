import { describe, expect, it } from 'vitest';
import { RESOURCE_IDS, generateWorld, hashData, validateWorld, worldgenParams } from '../src';
import type { WorldMap } from '../src';
import { fbm, valueNoise } from '../src/worldgen/noise';

const SEEDS = [1, 7, 42, 123, 2024];

function reachable(map: WorldMap): number {
  const seen = new Set<number>([0]);
  const stack = [0];
  while (stack.length > 0) {
    const p = map.provinces[stack.pop() as number]!;
    for (const n of [...p.neighbours.map((x) => x.id), ...p.seaLinks]) {
      if (!seen.has(n)) {
        seen.add(n);
        stack.push(n);
      }
    }
  }
  return seen.size;
}

describe('noise', () => {
  it('is deterministic and within [0, 1]', () => {
    for (let i = 0; i < 200; i++) {
      const x = i * 0.37;
      const y = i * 0.91;
      expect(valueNoise(x, y, 5)).toBe(valueNoise(x, y, 5));
      const f = fbm(x, y, 5, 4);
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThanOrEqual(1);
    }
  });

  it('differs by salt', () => {
    expect(valueNoise(3.3, 4.4, 1)).not.toBe(valueNoise(3.3, 4.4, 2));
  });
});

describe('world generation', () => {
  it('is deterministic: same options give an identical map', () => {
    const a = generateWorld({ seed: 42 }).map;
    const b = generateWorld({ seed: 42 }).map;
    expect(hashData(a)).toBe(hashData(b));
  });

  it('different seeds give different maps', () => {
    expect(hashData(generateWorld({ seed: 1 }).map)).not.toBe(
      hashData(generateWorld({ seed: 2 }).map),
    );
  });

  it('a pinned map hash catches accidental changes (update it when the algorithm or params change on purpose)', () => {
    expect(hashData(generateWorld({ seed: 42 }).map)).toMatchInlineSnapshot(
      `"a8905ed5b860a1f1f888c34b4dd81632"`,
    );
  });

  it.each(SEEDS)('seed %i: map invariants hold', (seed) => {
    const { map } = generateWorld({ seed });
    const n = map.provinces.length;
    expect(n).toBeGreaterThanOrEqual(60);
    expect(n).toBeLessThanOrEqual(90);
    expect(map.cellProvince).toHaveLength(map.width * map.height);
    expect(map.elevation).toHaveLength(map.width * map.height);

    // Cells reference real provinces; counts match.
    const counts = new Array<number>(n).fill(0);
    for (const id of map.cellProvince) {
      expect(id).toBeGreaterThanOrEqual(-1);
      expect(id).toBeLessThan(n);
      if (id >= 0) counts[id]!++;
    }
    map.provinces.forEach((p, i) => {
      expect(p.id).toBe(i);
      expect(p.cells).toBe(counts[i]);
      expect(p.cells).toBeGreaterThanOrEqual(worldgenParams.provinces.minCells);
      expect(p.population).toBeGreaterThan(0);
      expect(Number.isFinite(p.centre.x)).toBe(true);
      expect(map.cellProvince[p.city.y * map.width + p.city.x]).toBe(i);
      for (const r of RESOURCE_IDS) {
        expect(Number.isFinite(p.resources[r])).toBe(true);
        expect(p.resources[r]).toBeGreaterThanOrEqual(0);
      }
    });

    // Adjacency is symmetric and sorted.
    for (const p of map.provinces) {
      expect(p.neighbours.map((x) => x.id)).toEqual(
        [...p.neighbours.map((x) => x.id)].sort((a, b) => a - b),
      );
      for (const nb of p.neighbours) {
        expect(nb.id).not.toBe(p.id);
        expect(nb.border).toBeGreaterThan(0);
        const back = map.provinces[nb.id]!.neighbours.find((x) => x.id === p.id);
        expect(back?.border).toBe(nb.border);
        expect(map.provinces[nb.id]!.landmass).toBe(p.landmass);
      }
      for (const s of p.seaLinks) {
        expect(map.provinces[s]!.seaLinks).toContain(p.id);
        expect(map.provinces[s]!.landmass).not.toBe(p.landmass);
      }
    }

    // The land and sea graph is one connected world, and validation agrees.
    expect(reachable(map)).toBe(n);
    expect(validateWorld(map, worldgenParams.defaults.landRatio, worldgenParams)).toEqual([]);
  });

  it('raw resources are deliberately uneven: finite ones are missing from many provinces', () => {
    const { map } = generateWorld({ seed: 42 });
    for (const r of ['ore', 'fuel', 'uranium', 'rareMetals'] as const) {
      const holders = map.provinces.filter((p) => p.resources[r] > 0).length;
      expect(holders).toBeGreaterThan(0);
      expect(holders).toBeLessThan(map.provinces.length * 0.8);
    }
    for (const r of ['food', 'timber'] as const) {
      expect(map.provinces.some((p) => p.resources[r] > 0)).toBe(true);
    }
  });

  it('honours different province counts and land ratios', () => {
    for (const provinces of [30, 150]) {
      const { map } = generateWorld({ seed: 5, provinces });
      expect(map.provinces.length).toBeGreaterThanOrEqual(provinces * 0.8);
      expect(map.provinces.length).toBeLessThanOrEqual(provinces * 1.25);
    }
    const wet = generateWorld({ seed: 5, landRatio: 0.2 }).map;
    const dry = generateWorld({ seed: 5, landRatio: 0.5 }).map;
    const ratio = (m: WorldMap): number =>
      m.cellProvince.filter((c) => c >= 0).length / m.cellProvince.length;
    expect(ratio(wet)).toBeLessThan(ratio(dry));
  });

  it('rejects absurd requests', () => {
    expect(() => generateWorld({ seed: 1, provinces: 3 })).toThrow();
  });
});
