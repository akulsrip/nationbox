import { describe, expect, it } from 'vitest';
import {
  assignNations,
  createWorld,
  defaultContent,
  generateWorld,
  tick,
  validateNations,
} from '../src';
import { makeWorld } from './helpers';

const SEEDS = [1, 7, 42, 123, 2024];

describe('nation assignment', () => {
  it.each(SEEDS)('seed %i: nations partition the province graph sensibly', (seed) => {
    const { map } = generateWorld({ seed });
    const layout = assignNations(map, 6);
    expect(layout.nations).toHaveLength(6);
    expect(validateNations(map, layout)).toEqual([]);

    const all = layout.nations.flatMap((n) => n.provinces).sort((a, b) => a - b);
    expect(all).toEqual(map.provinces.map((p) => p.id));
    layout.nations.forEach((n, i) => {
      expect(n.provinces[0]).toBe(n.capital);
      expect(n.provinces.length).toBeGreaterThanOrEqual(3);
      for (const p of n.provinces) expect(layout.owner[p]).toBe(i);
    });
    // Sorted by capital, so ids do not reveal size.
    const caps = layout.nations.map((n) => n.capital);
    expect(caps).toEqual([...caps].sort((a, b) => a - b));
  });

  it('mixes great, medium and minor powers', () => {
    for (const seed of SEEDS) {
      const layout = assignNations(generateWorld({ seed }).map, 6);
      const sizes = layout.nations.map((n) => n.provinces.length);
      expect(Math.max(...sizes) / Math.min(...sizes)).toBeGreaterThanOrEqual(1.5);
      expect(layout.nations.map((n) => n.tier)).toContain('great');
    }
  });

  it('is deterministic', () => {
    const { map } = generateWorld({ seed: 42 });
    expect(assignNations(map, 6)).toEqual(assignNations(map, 6));
  });

  it('rejects too many nations for the map', () => {
    const { map } = generateWorld({ seed: 1, provinces: 12 });
    expect(() => assignNations(map, 8)).toThrow();
    expect(() => assignNations(map, 1)).toThrow();
  });
});

describe('createWorld on the map', () => {
  it('defaults to 6 nations and about 75 provinces', () => {
    const state = createWorld({ seed: 1 }, defaultContent);
    expect(state.nations).toHaveLength(6);
    expect(Math.abs(state.map.provinces.length - 75)).toBeLessThanOrEqual(8);
  });

  it('derives nation population from its provinces and keeps ownership consistent', () => {
    const state = makeWorld(42, 6);
    const seen = new Set<number>();
    for (const n of state.nations) {
      const sum = n.provinces.reduce((a, p) => a + state.map.provinces[p]!.population, 0);
      expect(n.population).toBeCloseTo(sum, 9);
      for (const p of n.provinces) {
        expect(seen.has(p)).toBe(false);
        seen.add(p);
      }
    }
    expect(seen.size).toBe(state.map.provinces.length);
  });

  it('relates every touching pair, plus coastal pairs by sea route', () => {
    const state = makeWorld(42, 6);
    const ownerOf = new Map<number, string>();
    for (const n of state.nations) for (const p of n.provinces) ownerOf.set(p, n.id);
    const touching = new Set<string>();
    for (const p of state.map.provinces) {
      const a = ownerOf.get(p.id)!;
      for (const other of [...p.neighbours.map((x) => x.id), ...p.seaLinks]) {
        const b = ownerOf.get(other)!;
        if (a !== b) touching.add(a < b ? `${a}|${b}` : `${b}|${a}`);
      }
    }
    const related = new Set(state.relations.map((r) => `${r.a}|${r.b}`));
    for (const t of touching) expect(related.has(t)).toBe(true);
    for (const r of state.relations) {
      const touches = r.border + r.seaLinks > 0;
      if (touches) {
        if (r.border > 0) expect(r.distance).toBe(0);
      } else {
        // A sea-route pair: both nations are coastal, and the distance is positive.
        expect(r.distance).toBeGreaterThan(0);
        for (const id of [r.a, r.b]) {
          const n = state.nations.find((x) => x.id === id)!;
          expect(n.provinces.some((p) => state.map.provinces[p]!.coastal)).toBe(true);
        }
      }
    }
    // Every nation has at least one relation.
    for (const n of state.nations) {
      expect(state.relations.some((r) => r.a === n.id || r.b === n.id)).toBe(true);
    }
  });

  it('shares the static map between ticks instead of copying it', () => {
    const state = makeWorld(42, 6);
    const next = tick(state).state;
    expect(next.map).toBe(state.map);
  });
});
