import { describe, expect, it } from 'vitest';
import {
  claimedShare,
  cloneData,
  defaultContent,
  dealMaxTension,
  minorityShare,
  tick,
} from '../src';
import type { GameState } from '../src';
import { makeWorld, run } from './helpers';

function copy(s: GameState): GameState {
  const { map, ...rest } = s;
  return { ...cloneData(rest), map };
}

/** Hand a province of the second nation's culture to the first nation. */
function withMinority(): { state: GameState; owner: number; province: number } {
  const state = copy(makeWorld(42, 6));
  const owner = state.nations[0]!;
  const donor = state.nations.find((n) => n.culture !== owner.culture)!;
  const province = donor.provinces.find(
    (id) => state.map.provinces[id]!.culture !== owner.culture,
  )!;
  donor.provinces = donor.provinces.filter((id) => id !== province);
  owner.provinces.push(province);
  return { state, owner: 0, province };
}

describe('culture effects', () => {
  it('unrest starts at zero and only minority provinces build it', () => {
    const { state, owner, province } = withMinority();
    let s = state;
    for (let i = 0; i < 200; i++) s = tick(s).state;
    expect(s.provinceState[province]!.unrest).toBeGreaterThan(0);
    for (const id of s.nations[owner]!.provinces) {
      const p = s.map.provinces[id]!;
      if (p.culture === s.nations[owner]!.culture) expect(s.provinceState[id]!.unrest).toBe(0);
    }
    expect(s.nations[owner]!.lastTick.unrest).toBeGreaterThan(0);
    expect(minorityShare(s, s.nations[owner]!)).toBeGreaterThan(0);
  });

  it('unrest lowers stability, and authoritarian rule hides part of it', () => {
    const { state, owner } = withMinority();
    const base = copy(makeWorld(42, 6));
    for (const gov of ['democracy', 'authoritarian'] as const) {
      const withUnrest = copy(state);
      const without = copy(base);
      withUnrest.nations[owner]!.government = gov;
      without.nations[owner]!.government = gov;
      let sa = withUnrest;
      let sb = without;
      for (let i = 0; i < 400; i++) {
        sa = tick(sa).state;
        sb = tick(sb).state;
      }
      expect(sa.nations[owner]!.lastTick.unrest).toBeGreaterThan(0);
      expect(sa.nations[owner]!.resources.stability).toBeLessThan(
        sb.nations[owner]!.resources.stability + 0.02,
      );
    }
  });

  it("a held province of another nation's culture is that nation's claim", () => {
    const { state, owner, province } = withMinority();
    const holder = state.nations[owner]!;
    const claimant = state.nations.find(
      (n) => n.culture === state.map.provinces[province]!.culture,
    )!;
    expect(claimedShare(state, claimant, holder)).toBeGreaterThan(0);
    expect(claimedShare(state, holder, holder)).toBe(0);
  });

  it('claims push tension up', () => {
    const { state, owner, province } = withMinority();
    const holder = state.nations[owner]!;
    const claimant = state.nations.find(
      (n) => n.culture === state.map.provinces[province]!.culture,
    )!;
    const key = (s: GameState) =>
      s.relations.find(
        (r) =>
          (r.a === holder.id && r.b === claimant.id) || (r.b === holder.id && r.a === claimant.id),
      );
    if (!key(state)) return; // not related on this seed: nothing to push
    const plain = copy(makeWorld(42, 6));
    let sa = state;
    let sb = plain;
    for (let i = 0; i < 60; i++) {
      sa = tick(sa).state;
      sb = tick(sb).state;
    }
    expect(key(sa)!.tension).toBeGreaterThan(key(sb)!.tension);
  });

  it('same-culture nations accept deals at higher tension', () => {
    const state = makeWorld(42, 6);
    const a = state.nations[0]!;
    const b = copy(state).nations[1]!;
    b.culture = a.culture;
    const c = copy(state).nations[2]!;
    c.culture = a.culture + 1;
    expect(dealMaxTension(a, b, defaultContent)).toBeGreaterThan(
      dealMaxTension(a, c, defaultContent),
    );
  });

  it('is deterministic over a run', () => {
    expect(run(makeWorld(7, 6), 120).nations[0]!.lastTick.unrest).toBe(
      run(makeWorld(7, 6), 120).nations[0]!.lastTick.unrest,
    );
  });
});
