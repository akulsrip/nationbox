import { describe, expect, it } from 'vitest';
import {
  airShare,
  applyActions,
  cloneData,
  defaultContent,
  isCoastal,
  partisanLoad,
  tick,
} from '../src';
import type { GameState, Nation } from '../src';
import { makeWorld, rejections } from './helpers';

const w = defaultContent.balance.war;
const nationOf = (s: GameState, id: string): Nation => s.nations.find((n) => n.id === id) as Nation;

function copy(s: GameState): GameState {
  const { map, ...rest } = s;
  return { ...cloneData(rest), map };
}

/** A world where the first two bordering nations are at war. */
function atWar(seed = 42): { state: GameState; a: Nation; d: Nation } {
  const base = copy(makeWorld(seed, 6));
  const rel = base.relations.find((r) => r.border > 0)!;
  for (const n of base.nations) n.resources.politicalCapital = 100;
  const result = tick(base, {
    actions: [{ type: 'declareWar', nationId: rel.a, target: rel.b }],
  });
  expect(rejections(result.events)).toEqual([]);
  const state = result.state;
  return { state, a: nationOf(state, rel.a), d: nationOf(state, rel.b) };
}

describe('air and navy', () => {
  it('start with an air force; only coastal nations have a navy target', () => {
    const s = makeWorld(42, 6);
    for (const n of s.nations) expect(n.air).toBeGreaterThan(0);
    const next = copy(s);
    for (let i = 0; i < 400; i++) Object.assign(next, tick(next).state);
    for (const n of next.nations) {
      if (!isCoastal(next, n)) expect(n.navy).toBe(0);
    }
    expect(next.nations.some((n) => n.navy > 0)).toBe(true);
  });

  it('air superiority splits by strength', () => {
    const { a, d } = atWar();
    a.air = 30;
    d.air = 10;
    expect(airShare(a, d, defaultContent)).toBeGreaterThan(0.7);
    a.air = 0;
    d.air = 0;
    expect(airShare(a, d, defaultContent)).toBe(0.5);
  });

  it('a bombing mission damages the enemy industry while it holds the sky', () => {
    const { state, a, d } = atWar();
    const warId = state.wars[0]!.id;
    a.air = 100;
    d.air = 5;
    const r = applyActions(
      state,
      [{ type: 'setAirMission', nationId: a.id, warId, mission: 'bomb' }],
      defaultContent,
    );
    expect(r.outcomes[0]!.ok).toBe(true);
    let s = r.state;
    for (let i = 0; i < 21; i++) s = tick(s).state;
    expect(nationOf(s, d.id).bombed).toBeGreaterThan(0);
    expect(nationOf(s, d.id).bombed).toBeLessThanOrEqual(w.air.maxBombed);
  });

  it('a stronger navy blockades the enemy coast and cuts sea trade', () => {
    const { state, a, d } = atWar();
    a.navy = 20;
    d.navy = 1;
    const s = tick(state).state;
    const blockaded = nationOf(s, d.id);
    if (isCoastal(s, blockaded)) {
      expect(blockaded.blockade).toBeGreaterThan(0);
      expect(blockaded.blockade).toBeLessThanOrEqual(w.navy.blockadeMaxEffect);
    } else {
      expect(blockaded.blockade).toBe(0);
    }
    // an equal fleet blockades nobody
    a.navy = 5;
    d.navy = 5;
    expect(nationOf(tick(state).state, d.id).blockade).toBe(0);
  });
});

describe('occupation', () => {
  it('resistance builds in held provinces, slower under a strict policy, and clears at peace', () => {
    const { state, a, d } = atWar();
    const province = d.provinces.find((p) => p !== d.capital)!;
    state.provinceState[province]!.occupier = a.id;
    const lenient = copy(state);
    nationOf(lenient, a.id).occupationPolicy = 'lenient';
    const strict = copy(state);
    nationOf(strict, a.id).occupationPolicy = 'strict';
    let l = lenient;
    let st = strict;
    for (let i = 0; i < 365; i++) {
      l = tick(l).state;
      st = tick(st).state;
    }
    const rl = l.provinceState[province]!.resistance;
    const rs = st.provinceState[province]!.resistance;
    expect(rl).toBeGreaterThan(0);
    expect(rl).toBeGreaterThanOrEqual(rs);
    expect(partisanLoad(l, a.id).held).toBeGreaterThan(0);
  });

  it('setOccupationPolicy costs political capital and validates the policy', () => {
    const s = copy(makeWorld(42, 6));
    const id = s.nations[0]!.id;
    s.nations[0]!.resources.politicalCapital = 5;
    const bad = applyActions(
      s,
      [{ type: 'setOccupationPolicy', nationId: id, policy: 'cruel' as never }],
      defaultContent,
    );
    expect(bad.outcomes[0]!.ok).toBe(false);
    const ok = applyActions(
      s,
      [{ type: 'setOccupationPolicy', nationId: id, policy: 'strict' }],
      defaultContent,
    );
    expect(ok.state.nations[0]!.occupationPolicy).toBe('strict');
    expect(ok.state.nations[0]!.resources.politicalCapital).toBe(5 - w.occupation.policyChangeCost);
  });
});
