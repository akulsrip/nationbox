import { describe, expect, it } from 'vitest';
import {
  authoritarianism,
  defaultContent,
  evaluateLaw,
  Rng,
  startingLaws,
  tick,
  yearsPerTick,
} from '../src';
import type { GameState, Nation } from '../src';
import { carryOutCoup } from '../src/systems/leaders';
import { makeWorld } from './helpers';

function nationWith(state: GameState, government: Nation['government']): Nation {
  const nation = state.nations[0]!;
  nation.government = government;
  nation.laws = startingLaws(government, defaultContent);
  nation.regime = government === 'authoritarian' ? 'personal' : null;
  return nation;
}

describe('authoritarianism meter', () => {
  it('starts high in authoritarian states and zero in democracies', () => {
    const state = makeWorld(5);
    const dem = nationWith(state, 'democracy');
    expect(authoritarianism(dem, defaultContent)).toBeLessThan(1);
    const aut = nationWith(state, 'authoritarian');
    expect(authoritarianism(aut, defaultContent)).toBeGreaterThan(99);
    const mon = nationWith(state, 'monarchy');
    const m = authoritarianism(mon, defaultContent);
    expect(m).toBeGreaterThan(30);
    expect(m).toBeLessThan(80);
  });

  it('weights sum to one', () => {
    const w = defaultContent.balance.authoritarianism.weights;
    expect(Object.values(w).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
  });
});

describe('constitution laws', () => {
  it('a democracy needs a supermajority to change them', () => {
    const state = makeWorld(5);
    const nation = nationWith(state, 'democracy');
    const vote = evaluateLaw(nation, 'elections', 1, null, defaultContent);
    expect(vote.reason).toMatch(/constitution/i);
    // Only the military in favour: far below 60% of the votes cast.
    expect(vote.passes).toBe(false);
  });

  it('suspending elections turns a democracy authoritarian', () => {
    const state = makeWorld(5);
    const nation = nationWith(state, 'democracy');
    nation.laws.elections = { level: 0, from: 2, since: state.tick };
    const next = tick(state).state;
    const n = next.nations[0]!;
    expect(n.government).toBe('authoritarian');
    expect(n.regime).toBe('personal');
    expect(n.parliament.nextElection).toBeNull();
  });

  it('free elections turn an authoritarian state into a democracy with a shock', () => {
    const state = makeWorld(5);
    const nation = nationWith(state, 'authoritarian');
    nation.laws.elections = { level: 2, from: 0, since: state.tick };
    const next = tick(state).state;
    const n = next.nations[0]!;
    expect(n.government).toBe('democracy');
    expect(n.regime).toBeNull();
    expect(n.parliament.nextElection).not.toBeNull();
    expect(n.parliament.nextElection!).toBeLessThanOrEqual(
      next.tick + Math.ceil(2 / yearsPerTick(next)),
    );
  });

  it('a monarchy keeps its type when elections become free', () => {
    const state = makeWorld(5);
    const nation = nationWith(state, 'monarchy');
    nation.laws.elections = { level: 2, from: 1, since: state.tick };
    expect(tick(state).state.nations[0]!.government).toBe('monarchy');
  });

  it('a coup closes the constitution and sets a junta', () => {
    const state = makeWorld(5);
    const nation = nationWith(state, 'democracy');
    carryOutCoup(state, nation, Rng.fromSeed('t', 1), defaultContent);
    expect(nation.regime).toBe('junta');
    expect(nation.laws.elections.level).toBe(0);
    expect(nation.laws.security.level).toBe(0);
  });

  it('closed security services lower the coup risk and repression builds hidden unrest', () => {
    const open = makeWorld(5);
    nationWith(open, 'democracy');
    const closed = makeWorld(5);
    nationWith(closed, 'authoritarian');
    const a = tick(open).state.nations[0]!;
    const b = tick(closed).state.nations[0]!;
    expect(b.lawEffects.coupRisk).toBeLessThan(a.lawEffects.coupRisk);
    expect(b.lawEffects.politicalCapital).toBeGreaterThan(a.lawEffects.politicalCapital);
  });
});
