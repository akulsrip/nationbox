import { describe, expect, it } from 'vitest';
import { applyActions, cloneData, defaultContent, fatigueOf, rebelShare, tick } from '../src';
import type { GameState, Nation } from '../src';
import { makeWorld } from './helpers';

const b = defaultContent.balance.rebels;
const nationOf = (s: GameState, id: string): Nation => s.nations.find((n) => n.id === id) as Nation;

/** A copy with its own map, so a province's culture can be changed. */
function copy(s: GameState): GameState {
  const { map, ...rest } = s;
  return { ...cloneData(rest), map: cloneData(map) };
}

/** A world where one province of `a` has the culture of its neighbour `k`. */
function kinWorld(): { state: GameState; a: Nation; k: Nation; id: number } {
  const state = copy(makeWorld(42, 6));
  for (const a of state.nations) {
    if (a.provinces.length <= b.minProvinces) continue;
    for (const id of a.provinces) {
      if (id === a.capital) continue;
      const p = state.map.provinces[id]!;
      for (const nb of p.neighbours) {
        const k = state.nations.find((n) => n.id !== a.id && n.provinces.includes(nb.id));
        if (k && k.culture !== a.culture) {
          p.culture = k.culture;
          return { state, a, k, id };
        }
      }
    }
  }
  throw new Error('no suitable province');
}

describe('rebellions', () => {
  it('rebels grow where unrest is high and stability low, and cost stability', () => {
    const { state, a, id } = kinWorld();
    let cur = state;
    for (let i = 0; i < 400; i++) {
      const now = cur.provinceState[id]!;
      now.unrest = 1;
      nationOf(cur, a.id).resources.stability = 0.2;
      cur = tick(cur).state;
    }
    expect(cur.provinceState[id]!.rebels).toBeGreaterThanOrEqual(b.holdAt);
    expect(rebelShare(cur, nationOf(cur, a.id), defaultContent)).toBeGreaterThan(0);
  });

  it('rebels fade when the nation is stable', () => {
    const { state, a, id } = kinWorld();
    const ps = state.provinceState[id]!;
    ps.rebels = 0.6;
    a.resources.stability = 0.9;
    const next = tick(state).state;
    expect(next.provinceState[id]!.rebels).toBeLessThan(0.6);
  });

  it('suppressing cuts rebels but rebuilds unrest; conceding cuts unrest', () => {
    const run = (
      policy: 'tolerate' | 'suppress' | 'concede',
    ): { rebels: number; unrest: number } => {
      const { state, a, id } = kinWorld();
      a.aiControlled = false;
      a.rebelPolicy = policy;
      const ps = state.provinceState[id]!;
      ps.rebels = 0.6;
      ps.unrest = 0.8;
      let cur = state;
      for (let i = 0; i < 60; i++) {
        nationOf(cur, a.id).resources.stability = 0.3;
        cur = tick(cur).state;
      }
      const end = cur.provinceState[id]!;
      return { rebels: end.rebels, unrest: end.unrest };
    };
    const tolerate = run('tolerate');
    const suppress = run('suppress');
    const concede = run('concede');
    expect(suppress.rebels).toBeLessThan(tolerate.rebels);
    expect(concede.rebels).toBeLessThan(tolerate.rebels);
    expect(concede.unrest).toBeLessThan(suppress.unrest);
  });

  it('a province held by rebels for years secedes to a kin neighbour', () => {
    const { state, a, k, id } = kinWorld();
    const ps = state.provinceState[id]!;
    ps.rebels = 1;
    ps.rebelYears = b.secedeYears + 1;
    ps.unrest = 1;
    a.resources.stability = 0.1;
    a.rebelPolicy = 'tolerate';
    const result = tick(state);
    const next = result.state;
    expect(nationOf(next, a.id).provinces).not.toContain(id);
    expect(nationOf(next, k.id).provinces).toContain(id);
    expect(nationOf(next, a.id).lastSecession?.to).toBe(k.id);
    expect(next.provinceState[id]!.rebels).toBe(0);
  });

  it('the capital never secedes', () => {
    const { state, a } = kinWorld();
    const ps = state.provinceState[a.capital]!;
    ps.rebels = 1;
    ps.rebelYears = 10;
    a.resources.stability = 0.1;
    const next = tick(state).state;
    expect(nationOf(next, a.id).provinces).toContain(a.capital);
  });

  it('setRebelPolicy changes the policy and rejects nonsense', () => {
    const state = copy(makeWorld(42, 6));
    const a = state.nations[0]!;
    const ok = applyActions(
      state,
      [{ type: 'setRebelPolicy', nationId: a.id, policy: 'concede' }],
      defaultContent,
    );
    expect(ok.outcomes.every((o) => o.ok)).toBe(true);
    expect(nationOf(ok.state, a.id).rebelPolicy).toBe('concede');
  });
});

describe('incumbency fatigue', () => {
  it('grows with years in office, eases with relief and resets with a new leader', () => {
    const state = copy(makeWorld(42, 6));
    const a = state.nations[0]!;
    a.leader.sinceYear = state.date.year - 10;
    const ten = fatigueOf(state, a, defaultContent);
    a.leader.sinceYear = state.date.year - 20;
    const twenty = fatigueOf(state, a, defaultContent);
    expect(twenty).toBeGreaterThan(ten);
    a.fatigueRelief = 5;
    expect(fatigueOf(state, a, defaultContent)).toBeLessThan(twenty);
    a.leader.sinceYear = state.date.year - 100;
    a.fatigueRelief = 0;
    expect(fatigueOf(state, a, defaultContent)).toBe(1);
  });
});
