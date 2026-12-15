import { describe, expect, it } from 'vitest';
import {
  cloneData,
  defaultContent,
  evaluateLaw,
  Rng,
  selfCoupChance,
  startingLaws,
  tick,
} from '../src';
import type { GameState, Nation } from '../src';
import { applyAction } from '../src/actions/apply';
import { carryOutRevolution, updateRevolution } from '../src/systems/revolution';
import { selfCoup } from '../src/systems/powers';
import { makeWorld } from './helpers';

function as(state: GameState, government: Nation['government']): Nation {
  const n = state.nations[0]!;
  n.government = government;
  n.laws = startingLaws(government, defaultContent);
  n.regime = government === 'authoritarian' ? 'personal' : null;
  n.aiControlled = false;
  n.resources.politicalCapital = 60;
  return n;
}

const act = (state: GameState, _n: Nation, a: Parameters<typeof applyAction>[1]) =>
  applyAction(state, a, defaultContent);

describe('emergency powers', () => {
  it('need a crisis', () => {
    const state = makeWorld(5);
    const n = as(state, 'democracy');
    n.resources.stability = 0.8;
    state.wars = [];
    const r = act(state, n, { type: 'declareEmergency', nationId: n.id });
    expect(r.ok).toBe(false);
  });

  it('in a crisis they put the executive at decree and skip the constitution vote', () => {
    const state = makeWorld(5);
    const n = as(state, 'democracy');
    n.resources.stability = 0.1;
    const before = evaluateLaw(n, 'elections', 1, null, defaultContent);
    expect(before.passes).toBe(false);
    n.factions.find((f) => f.id === 'military')!.approval = 1; // no impeachment
    // Make impeachment impossible so the test checks the powers themselves.
    const ok = act(state, n, { type: 'declareEmergency', nationId: n.id });
    expect(ok.ok).toBe(true);
    expect(n.emergency).not.toBeNull();
    expect(n.laws.executive.level).toBe(0);
    expect(evaluateLaw(n, 'elections', 0, null, defaultContent).passes).toBe(true);
  });

  it('expire and restore the executive law', () => {
    const state = makeWorld(5);
    const n = as(state, 'democracy');
    n.resources.stability = 0.1;
    n.factions.find((f) => f.id === 'military')!.approval = 1;
    act(state, n, { type: 'declareEmergency', nationId: n.id });
    state.tick = n.emergency!.until;
    const next = tick(state).state;
    expect(next.nations[0]!.emergency).toBeNull();
    expect(next.nations[0]!.laws.executive.level).toBe(2);
  });

  it('suspending elections under emergency flips the state', () => {
    const state = makeWorld(5);
    const n = as(state, 'democracy');
    n.resources.stability = 0.1;
    n.factions.find((f) => f.id === 'military')!.approval = 1;
    act(state, n, { type: 'declareEmergency', nationId: n.id });
    const r = act(state, n, {
      type: 'proposeLaw',
      nationId: n.id,
      category: 'elections',
      level: 0,
    });
    expect(r.ok).toBe(true);
    const after = tick(state).state.nations[0]!;
    expect(after.government).toBe('authoritarian');
    expect(after.emergency).toBeNull();
  });
});

describe('self-coup', () => {
  it('needs the military on side', () => {
    const state = makeWorld(5);
    const n = as(state, 'democracy');
    n.factions.find((f) => f.id === 'military')!.approval = 0.1;
    expect(act(state, n, { type: 'selfCoup', nationId: n.id }).ok).toBe(false);
  });

  it('can succeed (authoritarian, constitution closed) or fail (impeached)', () => {
    let won = 0;
    let lost = 0;
    for (let t = 0; t < 60; t++) {
      const state = makeWorld(5);
      const n = as(state, 'democracy');
      const mil = n.factions.find((f) => f.id === 'military')!;
      mil.approval = 0.9;
      mil.power = 0.5;
      state.tick = t;
      expect(selfCoupChance(n, defaultContent)).toBeGreaterThan(0.2);
      selfCoup(state, n, 'oneParty', defaultContent);
      if (n.government === 'authoritarian') {
        won += 1;
        expect(n.regime).toBe('oneParty');
        expect(n.laws.elections.level).toBe(0);
      } else {
        lost += 1;
        expect(state.oppositions.length).toBe(1);
      }
    }
    expect(won).toBeGreaterThan(0);
    expect(lost).toBeGreaterThan(0);
  });

  it('a monarch who fails faces a revealed plot', () => {
    for (let t = 0; t < 60; t++) {
      const state = makeWorld(5);
      const n = as(state, 'monarchy');
      n.factions.find((f) => f.id === 'military')!.approval = 0.6;
      state.tick = t;
      selfCoup(state, n, 'personal', defaultContent);
      if (n.government === 'monarchy') {
        expect(n.conspiracy.stage).toBe(2);
        return;
      }
    }
    throw new Error('never failed');
  });
});

describe('regime sub-types', () => {
  it('can change freely in the first year, then costs capital', () => {
    const state = makeWorld(5);
    const n = as(state, 'authoritarian');
    n.regimeSince = state.tick;
    expect(act(state, n, { type: 'setRegime', nationId: n.id, regime: 'oneParty' }).ok).toBe(true);
    expect(n.resources.politicalCapital).toBe(60);
    state.tick += 800;
    expect(act(state, n, { type: 'setRegime', nationId: n.id, regime: 'personal' }).ok).toBe(true);
    expect(n.resources.politicalCapital).toBe(
      60 - defaultContent.balance.authoritarianism.setRegimeCost,
    );
  });

  it('give each sub-type its own capital and coup-risk profile', () => {
    const state = makeWorld(5);
    const n = as(state, 'authoritarian');
    const effects = (r: 'oneParty' | 'junta' | 'personal') => {
      n.regime = r;
      return tick(state).state.nations[0]!.lawEffects;
    };
    expect(effects('junta').coupRisk).toBeGreaterThan(effects('oneParty').coupRisk);
    expect(effects('junta').politicalCapital).toBeGreaterThan(effects('oneParty').politicalCapital);
  });
});

describe('revolution', () => {
  it('only threatens authoritarian states', () => {
    const state = makeWorld(5);
    const n = as(state, 'democracy');
    n.revolution.stage = 1;
    updateRevolution(state, n, Rng.fromSeed('r', 1), defaultContent);
    expect(n.revolution.stage).toBe(0);
  });

  it('conceding means free elections and a democracy', () => {
    const state = makeWorld(5);
    const n = as(state, 'authoritarian');
    n.revolution.stage = 2;
    expect(
      act(state, n, { type: 'counterRevolution', nationId: n.id, measure: 'concede' }).ok,
    ).toBe(true);
    const after = tick(state).state.nations[0]!;
    expect(after.government).toBe('democracy');
    expect(after.revolution.stage).toBe(0);
  });

  it('a successful revolution against the player is game over', () => {
    const state = makeWorld(5);
    const n = as(state, 'authoritarian');
    carryOutRevolution(state, n, Rng.fromSeed('r', 1), defaultContent);
    expect(state.gameOvers.some((g) => g.cause === 'revolution')).toBe(true);
  });

  it('an underground opposition rides it back to power', () => {
    const state = makeWorld(5);
    const n = as(state, 'democracy');
    n.factions.find((f) => f.id === 'military')!.approval = 0.1;
    // Voted out, then the state turns authoritarian.
    n.aiControlled = true;
    state.oppositions.push({
      nationId: n.id,
      leader: cloneData(n.leader),
      sinceTick: 0,
      support: 0.5,
      politicalCapital: 10,
      deals: [],
      lastExposeTick: -1e9,
      lastConfidenceTick: -1e9,
      opposed: {},
      lost: 0,
      backlashes: [],
    });
    n.government = 'authoritarian';
    n.laws = startingLaws('authoritarian', defaultContent);
    carryOutRevolution(state, n, Rng.fromSeed('r', 2), defaultContent);
    expect(n.government).toBe('democracy');
    expect(n.aiControlled).toBe(false);
    expect(state.oppositions.length).toBe(0);
    expect(state.gameOvers.length).toBe(0);
  });
});
