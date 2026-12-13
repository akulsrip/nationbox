import { describe, expect, it } from 'vitest';
import { Rng, generateName, soundSets } from '../src';
import { makeWorld } from './helpers';

describe('cultures and names', () => {
  it.each([42, 7, 99])(
    'seed %i: every province has a culture and every culture has land',
    (seed) => {
      const { map } = makeWorld(seed, 6);
      expect(map.cultures.length).toBe(4);
      for (const p of map.provinces) {
        expect(p.culture).toBeGreaterThanOrEqual(0);
        expect(p.culture).toBeLessThan(map.cultures.length);
      }
      for (const c of map.cultures) {
        expect(map.provinces.some((p) => p.culture === c.id)).toBe(true);
      }
      // Cultures use different sound sets.
      expect(new Set(map.cultures.map((c) => c.soundSet)).size).toBe(map.cultures.length);
    },
  );

  it('names are unique, capitalised and not tiny', () => {
    const { map } = makeWorld(42, 6);
    const names = map.provinces.map((p) => p.name);
    expect(new Set(names).size).toBe(names.length);
    for (const n of [...names, ...map.cultures.map((c) => c.name)]) {
      expect(n).toMatch(/^[A-Z][a-z]{3,}$/);
    }
  });

  it('cultures cross nation borders: some nation holds more than one culture, or a culture spans nations', () => {
    const state = makeWorld(42, 6);
    const culturesOf = state.nations.map(
      (n) => new Set(n.provinces.map((p) => state.map.provinces[p]!.culture)),
    );
    const nationsOf = state.map.cultures.map(
      (c) =>
        state.nations.filter((n) =>
          n.provinces.some((p) => state.map.provinces[p]!.culture === c.id),
        ).length,
    );
    expect(culturesOf.some((s) => s.size > 1) || nationsOf.some((k) => k > 1)).toBe(true);
  });

  it('nations are named from their capital culture, uniquely', () => {
    const state = makeWorld(42, 6);
    expect(new Set(state.nations.map((n) => n.name)).size).toBe(state.nations.length);
    for (const n of state.nations) {
      expect(n.name).toMatch(/^[A-Z][a-z]{3,}$/);
      expect(n.culture).toBe(state.map.provinces[n.capital]!.culture);
    }
  });

  it('the same seed gives the same names', () => {
    const a = makeWorld(42, 6);
    const b = makeWorld(42, 6);
    expect(a.nations.map((n) => n.name)).toEqual(b.nations.map((n) => n.name));
    expect(a.map.provinces.map((p) => p.name)).toEqual(b.map.provinces.map((p) => p.name));
  });

  it('the generator always finds a fresh name, even when short names run out', () => {
    const set = soundSets[0]!;
    const used = new Set<string>();
    const rng = Rng.fromSeed('test', 1);
    for (let i = 0; i < 400; i++) generateName(set, rng, 'place', used, 5);
    expect(used.size).toBe(400);
  });
});
