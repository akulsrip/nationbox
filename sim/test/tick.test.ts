import { describe, expect, it } from 'vitest';
import { cloneData, defaultContent, decide, formatDate, stateHash, stepWithAi, tick } from '../src';
import { makeWorld, rejections, run } from './helpers';

describe('tick', () => {
  it('does not mutate the input state', () => {
    const state = run(makeWorld(4), 40);
    const before = stateHash(state);
    const frozen = cloneData(state);
    tick(state, { actions: [] });
    expect(stateHash(state)).toBe(before);
    expect(state).toEqual(frozen);
  });

  it('advances the date by one day or one week per tick', () => {
    const day = tick(makeWorld(1, 3, 'day')).state;
    expect(formatDate(day.date)).toBe('1946-01-02');
    const week = tick(makeWorld(1, 3, 'week')).state;
    expect(formatDate(week.date)).toBe('1946-01-08');
    expect(week.tick).toBe(1);
  });

  it('applies valid actions and charges political capital', () => {
    const state = makeWorld(4);
    const nation = state.nations[0]!;
    const pcBefore = nation.resources.politicalCapital;
    const { state: next, events } = tick(state, {
      actions: [{ type: 'setTaxRate', nationId: nation.id, taxRate: 0.4 }],
    });
    expect(rejections(events)).toEqual([]);
    expect(next.nations[0]!.policy.taxRate).toBe(0.4);
    expect(next.nations[0]!.resources.politicalCapital).toBeLessThan(pcBefore);
  });

  it('rejects invalid actions without changing policy', () => {
    const state = makeWorld(4);
    const nation = state.nations[0]!;
    const { state: next, events } = tick(state, {
      actions: [
        { type: 'setTaxRate', nationId: nation.id, taxRate: 5 },
        {
          type: 'setBudget',
          nationId: nation.id,
          budget: { military: 1, welfare: 1, infrastructure: 1, research: 1 },
        },
        { type: 'setTaxRate', nationId: 'nope', taxRate: 0.3 },
      ],
    });
    expect(rejections(events)).toHaveLength(3);
    expect(next.nations[0]!.policy.taxRate).toBe(nation.policy.taxRate);
  });

  it('rejects actions the nation cannot afford in political capital', () => {
    const state = makeWorld(4);
    state.nations[0]!.resources.politicalCapital = 0;
    const { events } = tick(state, {
      actions: [{ type: 'setTaxRate', nationId: state.nations[0]!.id, taxRate: 0.3 }],
    });
    expect(rejections(events)[0]).toBeDefined();
    expect(events.find((e) => e.type === 'actionRejected')).toMatchObject({
      type: 'actionRejected',
    });
  });
});

describe('AI decisions', () => {
  it('log reasons and the options considered', () => {
    const state = makeWorld(4);
    const { decisions, actions } = decide(state, state.nations[0]!.id, defaultContent);
    expect(decisions.map((d) => d.kind)).toEqual([
      'war',
      'budget',
      'tax',
      'trade',
      'cabinet',
      'research',
      'law',
      'diplomacy',
      'intel',
      'decree',
      'pact',
      'build',
      'debt',
    ]);
    for (const d of decisions) {
      expect(d.reasons.length).toBeGreaterThan(0);
      expect(d.reasons.length).toBeLessThanOrEqual(3);
      expect(d.options[0]!.choice).toBe(d.choice);
      for (const r of d.reasons) expect(Number.isFinite(r.contribution)).toBe(true);
    }
    expect(actions.length).toBeLessThanOrEqual(decisions.length);
  });

  it('are stored in nation history, bounded in size', () => {
    const state = run(makeWorld(4), 365);
    for (const n of state.nations) {
      expect(n.recentDecisions.length).toBeGreaterThan(0);
      expect(n.recentDecisions.length).toBeLessThanOrEqual(
        defaultContent.balance.ai.recentDecisionsKept,
      );
    }
  });

  it('never get actions rejected in a normal run', () => {
    let state = makeWorld(8, 8);
    let rejected = 0;
    for (let i = 0; i < 5 * 365; i++) {
      const r = stepWithAi(state);
      rejected += rejections(r.events).length;
      state = r.state;
    }
    expect(rejected).toBe(0);
  });
});
