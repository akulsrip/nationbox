import { describe, expect, it } from 'vitest';
import { defaultContent, evaluateLaw, lawPhase, startingLaws, stateHash, tick } from '../src';
import type { GameState, Nation } from '../src';
import { makeWorld, rejections, run } from './helpers';

function withGovernment(state: GameState, government: Nation['government']): Nation {
  const nation = state.nations[0]!;
  nation.government = government;
  nation.laws = startingLaws(government, defaultContent);
  return nation;
}

describe('parliament', () => {
  it('seats sum to one and elections happen in democracies', () => {
    let state = makeWorld(7);
    const nation = withGovernment(state, 'democracy');
    nation.parliament.nextElection = 5;
    let elections = 0;
    for (let i = 0; i < 10; i++) {
      const r = tick(state);
      state = r.state;
      elections += r.events.filter((e) => e.type === 'election' && e.nationId === nation.id).length;
    }
    expect(elections).toBe(1);
    const p = state.nations[0]!.parliament;
    expect(Object.values(p.seats).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    expect(p.nextElection).toBeGreaterThan(state.tick + 1000);
  });

  it('authoritarian states hold no elections', () => {
    const state = makeWorld(7);
    const nation = withGovernment(state, 'authoritarian');
    const next = run(state, 30);
    expect(next.nations[0]!.parliament.nextElection).toBeNull();
    expect(nation.id).toBe(next.nations[0]!.id);
  });
});

describe('laws', () => {
  it('a passed law phases in and costs political capital', () => {
    const state = makeWorld(11);
    const nation = withGovernment(state, 'democracy');
    nation.resources.politicalCapital = 60;
    // Free economy is liked by business and regional; make sure the vote passes.
    nation.parliament.seats = {
      military: 0.1,
      business: 0.5,
      workers: 0.1,
      ideological: 0.1,
      regional: 0.2,
    };
    const before = nation.resources.politicalCapital;
    const { state: next, events } = tick(state, {
      actions: [{ type: 'proposeLaw', nationId: nation.id, category: 'economy', level: 2 }],
    });
    expect(rejections(events)).toEqual([]);
    const n = next.nations[0]!;
    expect(n.laws.economy.level).toBe(2);
    expect(n.laws.economy.from).toBe(1);
    expect(n.resources.politicalCapital).toBeLessThan(before);
    expect(lawPhase(next, n.laws.economy, defaultContent)).toBeLessThan(0.1);
    let later = next;
    for (let i = 0; i < 365 * 4; i++) later = tick(later).state;
    expect(lawPhase(later, later.nations[0]!.laws.economy, defaultContent)).toBe(1);
    expect(later.nations[0]!.lawEffects.output).toBeCloseTo(0.05, 6);
  });

  it('refuses a repeat change, an unaffordable one and an unknown level', () => {
    const state = makeWorld(11);
    const nation = withGovernment(state, 'democracy');
    nation.resources.politicalCapital = 1;
    const r1 = tick(state, {
      actions: [{ type: 'proposeLaw', nationId: nation.id, category: 'economy', level: 2 }],
    });
    expect(rejections(r1.events)[0]!.reason).toMatch(/political capital/);
    const r2 = tick(state, {
      actions: [{ type: 'proposeLaw', nationId: nation.id, category: 'economy', level: 1 }],
    });
    expect(rejections(r2.events)[0]!.reason).toMatch(/already/);
    const r3 = tick(state, {
      actions: [{ type: 'proposeLaw', nationId: nation.id, category: 'economy', level: 9 }],
    });
    expect(rejections(r3.events)).toHaveLength(1);
  });

  it('a failed vote costs part of the political capital', () => {
    const state = makeWorld(11);
    const nation = withGovernment(state, 'democracy');
    nation.resources.politicalCapital = 60;
    nation.parliament.seats = {
      military: 0.1,
      business: 0.1,
      workers: 0.6,
      ideological: 0.1,
      regional: 0.1,
    };
    expect(evaluateLaw(nation, 'economy', 2, null, defaultContent).passes).toBe(false);
    const { state: next, events } = tick(state, {
      actions: [{ type: 'proposeLaw', nationId: nation.id, category: 'economy', level: 2 }],
    });
    expect(rejections(events)).toHaveLength(1);
    const left = next.nations[0]!.resources.politicalCapital;
    expect(left).toBeLessThan(60);
    expect(left).toBeGreaterThan(50);
    expect(next.nations[0]!.laws.economy.level).toBe(1);
  });

  it('an elite faction can veto in an authoritarian state', () => {
    const state = makeWorld(11);
    const nation = withGovernment(state, 'authoritarian');
    nation.laws.economy = { level: 1, from: 1, since: -1_000_000 };
    nation.factions.find((f) => f.id === 'business')!.approval = 0.1;
    nation.factions.find((f) => f.id === 'business')!.power = 0.4;
    const vote = evaluateLaw(nation, 'economy', 0, null, defaultContent);
    expect(vote.rule).toBe('veto');
    expect(vote.passes).toBe(false);
    expect(vote.blockedBy).toContain('business');
    const bought = evaluateLaw(nation, 'economy', 0, 'business', defaultContent);
    expect(bought.passes).toBe(true);
  });

  it('is deterministic', () => {
    expect(stateHash(run(makeWorld(5), 300))).toBe(stateHash(run(makeWorld(5), 300)));
  });
});
