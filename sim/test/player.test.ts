import { describe, expect, it } from 'vitest';
import { applyActions, cloneData, defaultContent, stepWithAi, takeControl } from '../src';
import { makeWorld } from './helpers';

describe('taking control of a nation', () => {
  it('stops the AI deciding for it, and only for it', () => {
    const state = makeWorld(42, 6);
    const mine = (state.nations[0] as { id: string }).id;
    const s = takeControl(state, mine);
    // A democracy could vote the player out, after which the AI runs the nation again.
    (s.nations[0] as { government: string }).government = 'authoritarian';
    expect(s.nations.filter((n) => !n.aiControlled).map((n) => n.id)).toEqual([mine]);
    // The input is untouched.
    expect(state.nations.every((n) => n.aiControlled)).toBe(true);
    let t = s;
    for (let i = 0; i < 400; i++) {
      const next = stepWithAi(t, defaultContent).state;
      expect(next.nations[0]?.recentDecisions.length).toBe(0);
      t = next;
    }
    // The others kept deciding.
    expect(t.nations.some((n) => n.recentDecisions.length > 0)).toBe(true);
  });
});

describe('applying actions between ticks', () => {
  it('applies a valid action and leaves the input state alone', () => {
    const state = makeWorld(42, 6);
    const nation = state.nations[0] as (typeof state.nations)[number];
    const before = cloneData(state.nations);
    const { state: next, outcomes } = applyActions(state, [
      { type: 'setTaxRate', nationId: nation.id, taxRate: 0.3 },
    ]);
    expect(outcomes).toEqual([{ action: expect.anything(), ok: true }]);
    expect(next.nations[0]?.policy.taxRate).toBe(0.3);
    expect(state.nations).toEqual(before);
  });

  it('reports a refusal with its reason and changes nothing for it', () => {
    const state = makeWorld(42, 6);
    const nation = state.nations[0] as (typeof state.nations)[number];
    const { state: next, outcomes } = applyActions(state, [
      { type: 'setTaxRate', nationId: nation.id, taxRate: 5 },
      { type: 'setTitlePreset', nationId: nation.id, preset: 'nonsense' },
    ]);
    expect(outcomes.every((o) => !o.ok && typeof o.reason === 'string')).toBe(true);
    expect(next.nations[0]?.policy.taxRate).toBe(nation.policy.taxRate);
  });

  it('charges political capital like an action inside a tick', () => {
    const state = makeWorld(42, 6);
    const nation = state.nations[0] as (typeof state.nations)[number];
    const rich = cloneData(state.nations);
    (rich[0] as typeof nation).resources.politicalCapital = 10;
    const s = { ...state, nations: rich };
    const { state: next } = applyActions(s, [
      { type: 'setTaxRate', nationId: nation.id, taxRate: 0.3 },
    ]);
    expect(next.nations[0]?.resources.politicalCapital).toBe(
      10 - defaultContent.balance.politics.taxChangeCost,
    );
  });
});
