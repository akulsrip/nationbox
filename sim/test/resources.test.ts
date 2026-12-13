import { describe, expect, it } from 'vitest';
import {
  RESOURCE_IDS,
  annualDemand,
  capacityNeeded,
  cloneData,
  defaultContent,
  potentialOutput,
  stepWithAi,
  tick,
} from '../src';
import type { GameState } from '../src';
import { makeWorld, run } from './helpers';

const FINITE = ['ore', 'fuel', 'uranium', 'rareMetals'] as const;

describe('resource economy', () => {
  it('starts nations with a stockpile, extraction capacity and healthy land', () => {
    const state = makeWorld(42, 6);
    for (const n of state.nations) {
      expect(n.extraction).toBeGreaterThan(0);
      expect(n.stockpile.food).toBeGreaterThan(0);
      expect(n.lastTick.resources.civilianFactor).toBe(1);
    }
    for (const ps of state.provinceState) {
      expect(ps.health).toEqual({ food: 1, timber: 1 });
    }
    state.provinceState.forEach((ps, i) => {
      for (const r of FINITE) expect(ps.reserves[r]).toBe(state.map.provinces[i]!.resources[r]);
    });
  });

  it('finite reserves only shrink (apart from new finds), and renewable health stays within bounds', () => {
    let state = makeWorld(42, 6);
    let prev = cloneData(state.provinceState);
    for (let year = 0; year < 12; year++) {
      state = run(state, 365);
      state.provinceState.forEach((ps, i) => {
        for (const r of FINITE) {
          // Discovery adds reserves; what was there at the start (reserves - found) only shrinks.
          expect(ps.reserves[r] - ps.found[r]).toBeLessThanOrEqual(
            prev[i]!.reserves[r] - prev[i]!.found[r] + 1e-9,
          );
          expect(ps.reserves[r]).toBeGreaterThanOrEqual(0);
        }
        for (const r of ['food', 'timber'] as const) {
          expect(ps.health[r]).toBeGreaterThanOrEqual(
            defaultContent.balance.resources.minHealth - 1e-9,
          );
          expect(ps.health[r]).toBeLessThanOrEqual(1 + 1e-9);
        }
      });
      prev = cloneData(state.provinceState);
    }
    // Something was actually extracted.
    const initial = makeWorld(42, 6).provinceState;
    const left = state.provinceState.reduce((a, ps) => a + ps.reserves.ore - ps.found.ore, 0);
    const start = initial.reduce((a, ps) => a + ps.reserves.ore, 0);
    expect(left).toBeLessThan(start);
  });

  it('shortages scale with what the land provides: a nation without ore does worse', () => {
    const base = makeWorld(42, 6);
    const target = base.nations.find(
      (n) =>
        base.map.provinces[n.provinces[0]!] &&
        n.provinces.some((p) => base.map.provinces[p]!.resources.ore > 0),
    )!;
    // Without trade (embargoes everywhere, and no AI to lift them) the shortage cannot be bought away.
    const idle = (s: GameState, ticks: number): GameState => {
      let x = s;
      for (let i = 0; i < ticks; i++) x = tick(x).state;
      return x;
    };
    for (const r of base.relations) r.embargo = r.a;
    const poor = { ...cloneData({ ...base, map: undefined as never }), map: base.map };
    for (const p of target.provinces) poor.provinceState[p]!.reserves.ore = 0;
    const a = idle(base, 365 * 3).nations.find((n) => n.id === target.id)!;
    const b = idle(poor, 365 * 3).nations.find((n) => n.id === target.id)!;
    expect(b.lastTick.resources.satisfaction.ore).toBeLessThan(
      a.lastTick.resources.satisfaction.ore,
    );
    expect(b.lastTick.resources.civilianFactor).toBeLessThan(a.lastTick.resources.civilianFactor);
    expect(b.lastTick.output).toBeLessThan(a.lastTick.output);
  });

  it('overworking renewable land degrades it, working it lightly does not', () => {
    const forced = (extraction: number): GameState => {
      const s = makeWorld(42, 6);
      const n = s.nations[0]!;
      const need = capacityNeeded(potentialOutput(s, n, defaultContent), defaultContent);
      n.extraction = need * extraction;
      return s;
    };
    const healthAfter = (s: GameState): number => {
      let state = s;
      // Only the tick matters here; skip the AI so extraction capacity is not rebuilt.
      for (let i = 0; i < 365 * 3; i++) {
        state.nations[0]!.extraction = s.nations[0]!.extraction;
        state = stepWithAi(state).state;
      }
      const ids = state.nations[0]!.provinces;
      return ids.reduce((a, id) => a + state.provinceState[id]!.health.food, 0) / ids.length;
    };
    expect(healthAfter(forced(1))).toBeLessThan(0.97);
    expect(healthAfter(forced(0.3))).toBeGreaterThan(0.99);
  });

  it('hunger slows population growth and costs stability', () => {
    const base = makeWorld(42, 6);
    const hungry = cloneData(base);
    const n = hungry.nations[0]!;
    for (const p of n.provinces)
      hungry.provinceState[p]!.health.food = defaultContent.balance.resources.minHealth;
    n.stockpile.food = 0;
    const a = run(base, 365 * 2).nations[0]!;
    const b = run(hungry, 365 * 2).nations[0]!;
    expect(b.lastTick.resources.satisfaction.food).toBeLessThan(0.9);
    expect(b.population).toBeLessThan(a.population);
    expect(b.resources.stability).toBeLessThan(a.resources.stability);
  });

  it('keeps stockpiles and flows finite and non-negative over a long run', () => {
    let state = makeWorld(7, 6);
    for (let i = 0; i < 40 * 365; i++) {
      state = stepWithAi(state).state;
      if (i % 30 === 0) {
        for (const n of state.nations) {
          for (const r of RESOURCE_IDS) {
            expect(Number.isFinite(n.stockpile[r])).toBe(true);
            expect(n.stockpile[r]).toBeGreaterThanOrEqual(0);
            expect(n.lastTick.resources.production[r]).toBeGreaterThanOrEqual(0);
          }
          expect(Number.isFinite(n.extraction)).toBe(true);
          expect(n.extraction).toBeGreaterThanOrEqual(0);
          for (const v of Object.values(n.lastTick.resources.satisfaction)) {
            expect(v).toBeGreaterThanOrEqual(0);
            expect(v).toBeLessThanOrEqual(1 + 1e-9);
          }
          const d = annualDemand(n, defaultContent);
          expect(d.food).toBeGreaterThan(0);
        }
      }
    }
  });
});
