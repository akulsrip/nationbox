import { describe, expect, it } from 'vitest';
import {
  affinity,
  annualDemand,
  cloneData,
  defaultContent,
  ideologyDef,
  pickIdeology,
  tick,
} from '../src';
import type { GameState, Nation } from '../src';
import { Rng } from '../src/core/rng';
import { makeWorld } from './helpers';

function copy(s: GameState): GameState {
  const { map, ...rest } = s;
  return { ...cloneData(rest), map };
}

describe('ideologies', () => {
  it('every nation has a known ideology', () => {
    const s = makeWorld(42, 6);
    for (const n of s.nations) expect(() => ideologyDef(defaultContent, n.ideology)).not.toThrow();
  });

  it('affinity is symmetric: same, close, opposed', () => {
    expect(affinity(defaultContent, 'liberal', 'liberal')).toBe(1);
    expect(affinity(defaultContent, 'liberal', 'conservative')).toBe(0.5);
    expect(affinity(defaultContent, 'conservative', 'liberal')).toBe(0.5);
    expect(affinity(defaultContent, 'liberal', 'communist')).toBe(-1);
    expect(affinity(defaultContent, 'communist', 'liberal')).toBe(-1);
  });

  it('radical ideologies fit only their era and government', () => {
    const rng = Rng.fromSeed('ideology-test', 7);
    const counts: Record<string, number> = {};
    for (let i = 0; i < 400; i++) {
      const id = pickIdeology(2005, 'democracy', rng, defaultContent);
      counts[id] = (counts[id] ?? 0) + 1;
    }
    expect(counts.fascist ?? 0).toBe(0);
    expect(counts.liberal ?? 0).toBeGreaterThan(counts.communist ?? 0);
  });

  it('similar ideologies like each other more than opposed ones', () => {
    const s = copy(makeWorld(42, 6));
    const rel = s.relations[0]!;
    const a = s.nations.find((n) => n.id === rel.a) as Nation;
    const b = s.nations.find((n) => n.id === rel.b) as Nation;
    a.ideology = 'liberal';
    b.ideology = 'liberal';
    let same = copy(s);
    let opp = copy(s);
    (opp.nations.find((n) => n.id === rel.b) as Nation).ideology = 'communist';
    for (let i = 0; i < 365 * 2; i++) {
      same = tick(same).state;
      opp = tick(opp).state;
    }
    expect(same.relations[0]!.opinion).toBeGreaterThan(opp.relations[0]!.opinion);
  });

  it('timber demand falls and fuel demand rises with tech', () => {
    const s = copy(makeWorld(42, 6));
    const n = s.nations[0] as Nation;
    const before = annualDemand(n, defaultContent);
    n.research.techs = [...n.research.techs, ...defaultContent.techs.slice(0, 10).map((t) => t.id)];
    const after = annualDemand(n, defaultContent);
    expect(after.timber).toBeLessThanOrEqual(before.timber);
    expect(after.ore).toBeGreaterThan(before.ore);
  });
});
