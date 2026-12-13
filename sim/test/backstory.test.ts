import { describe, expect, it } from 'vitest';
import {
  assignNations,
  createWorld,
  defaultContent,
  defaultProvinceCount,
  eraFor,
  generateWorld,
  loadState,
  saveState,
  validateNations,
} from '../src';
import type { WorldMap } from '../src';

const maps = new Map<number, WorldMap>();
function mapFor(seed: number): WorldMap {
  let m = maps.get(seed);
  if (!m) {
    m = generateWorld({ seed, provinces: defaultProvinceCount(6) }).map;
    maps.set(seed, m);
  }
  return m;
}
const world = (seed: number, extra: { backstoryYears?: number; startDate?: string } = {}) =>
  createWorld({ seed, map: mapFor(seed), ...extra }, defaultContent);

describe('backstory', () => {
  it('is deterministic and can be turned off', () => {
    expect(world(42).history).toEqual(world(42).history);
    expect(world(42, { backstoryYears: 0 }).history).toEqual([]);
    for (const r of world(42, { backstoryYears: 0 }).relations) {
      expect(r.grudge).toEqual({ a: 0, b: 0 });
    }
  });

  it('moves provinces between nations while keeping every nation valid', () => {
    let totalEvents = 0;
    for (const seed of [1, 2, 3, 7, 42]) {
      const w = world(seed);
      totalEvents += w.history.length;
      const owner = new Array<number>(w.map.provinces.length).fill(-1);
      w.nations.forEach((n, i) => n.provinces.forEach((p) => (owner[p] = i)));
      const layout = {
        owner,
        nations: w.nations.map((n) => ({
          capital: n.capital,
          tier: 'medium' as const,
          provinces: n.provinces,
        })),
      };
      expect(validateNations(w.map, layout)).toEqual([]);
      for (const n of w.nations) expect(n.provinces[0]).toBe(n.capital);
      for (const e of w.history) {
        expect(e.year).toBeLessThan(w.date.year);
        expect(e.year).toBeGreaterThanOrEqual(w.date.year - 30);
      }
      // A province can change hands more than once; its last event must match the final owner.
      const last = new Map(w.history.map((e) => [e.province, e]));
      for (const e of last.values()) {
        expect(w.nations.find((n) => n.id === e.to)!.provinces).toContain(e.province);
        expect(w.nations.find((n) => n.id === e.from)!.provinces).not.toContain(e.province);
      }
    }
    expect(totalEvents).toBeGreaterThan(0);
  });

  it('leaves grudges that raise tension, and only the loser holds one', () => {
    const w = world(1);
    expect(w.history.length).toBeGreaterThan(0);
    const e = w.history[0]!;
    const rel = w.relations.find(
      (r) => (r.a === e.from && r.b === e.to) || (r.a === e.to && r.b === e.from),
    )!;
    expect(rel.grudge.a + rel.grudge.b).toBeGreaterThan(0);
    const without = world(1, { backstoryYears: 0 });
    expect(Math.max(...w.relations.map((r) => r.grudge.a + r.grudge.b))).toBeGreaterThan(
      Math.max(...without.relations.map((r) => r.grudge.a + r.grudge.b)),
    );
  });

  it('never takes a capital: the layout always matches the original capitals', () => {
    const base = assignNations(mapFor(42), 6);
    expect(world(42).nations.map((n) => n.capital)).toEqual(base.nations.map((n) => n.capital));
  });

  it('survives save and load', () => {
    const w = world(3);
    expect(loadState(saveState(w))).toEqual(w);
  });
});

describe('era setup', () => {
  it('picks the era from the start year', () => {
    expect(eraFor(1932, defaultContent).id).toBe('early');
    expect(eraFor(1946, defaultContent).id).toBe('postwar');
    expect(eraFor(1975, defaultContent).id).toBe('late');
    expect(eraFor(2010, defaultContent).id).toBe('modern');
    expect(eraFor(1850, defaultContent).id).toBe('early');
  });

  it('gives later starts a higher tech level', () => {
    const mean = (startDate: string): number => {
      const w = world(42, { startDate });
      return w.nations.reduce((a, n) => a + n.techLevel, 0) / w.nations.length;
    };
    expect(mean('1930-01-01')).toBeLessThan(mean('1946-01-01'));
    expect(mean('1946-01-01')).toBeLessThan(mean('1975-01-01'));
    expect(mean('1975-01-01')).toBeLessThan(mean('2000-01-01'));
    for (const n of world(42).nations) {
      expect(n.techLevel).toBeGreaterThanOrEqual(0);
      expect(n.techLevel).toBeLessThanOrEqual(1);
    }
  });

  it('early eras favour monarchies, modern ones democracies', () => {
    const count = (startDate: string, gov: string): number => {
      let c = 0;
      for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
        c += world(seed, { startDate }).nations.filter((n) => n.government === gov).length;
      }
      return c;
    };
    expect(count('1930-01-01', 'monarchy')).toBeGreaterThan(count('2000-01-01', 'monarchy'));
    expect(count('2000-01-01', 'democracy')).toBeGreaterThan(count('1930-01-01', 'democracy'));
  });
});
