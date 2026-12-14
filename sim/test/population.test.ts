import { describe, expect, it } from 'vitest';
import { CLASSES, cloneData, defaultContent, provinceLiving, tick } from '../src';
import type { GameState, Nation } from '../src';
import { makeWorld } from './helpers';

function copy(s: GameState): GameState {
  const { map, ...rest } = s;
  return { ...cloneData(rest), map };
}

describe('population groups', () => {
  it('class shares sum to one and stay in range over time', () => {
    let s = copy(makeWorld(42, 6));
    for (let i = 0; i < 365 * 3; i++) s = tick(s).state;
    for (const n of s.nations) {
      const total = CLASSES.reduce((a, id) => a + n.pop.classes[id].share, 0);
      expect(total).toBeCloseTo(1, 6);
      for (const id of CLASSES) {
        const c = n.pop.classes[id];
        expect(c.share).toBeGreaterThan(0);
        for (const v of [c.living, c.opinion]) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('industrialisation moves people from farms to the middle class', () => {
    const s = copy(makeWorld(42, 6));
    const n = s.nations[0] as Nation;
    n.resources.industry.civilian = 1e-6;
    let t = s;
    for (let i = 0; i < 365 * 2; i++) t = tick(t).state;
    const farmersLow = (t.nations[0] as Nation).pop.classes.farmers.share;
    const s2 = copy(s);
    (s2.nations[0] as Nation).resources.industry.civilian = 1e6;
    let u = s2;
    for (let i = 0; i < 365 * 2; i++) u = tick(u).state;
    expect((u.nations[0] as Nation).pop.classes.farmers.share).toBeLessThan(farmersLow);
  });

  it('hunger lowers workers living standard and a worse region lives worse', () => {
    const s = copy(makeWorld(42, 6));
    const n = s.nations[0] as Nation;
    n.lastTick.resources.satisfaction.food = 0.2;
    const id = n.provinces[0] as number;
    const before = provinceLiving(s, n, id);
    s.provinceState[id]!.health.food = 0.1;
    expect(provinceLiving(s, n, id)).toBeLessThan(before);
    expect(defaultContent.balance.population.factionBlend).toBeGreaterThan(0);
  });
});
