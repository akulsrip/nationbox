import { describe, expect, it } from 'vitest';
import {
  Rng,
  applyActions,
  cloneData,
  defaultContent,
  gameOverOf,
  loadState,
  oppositionOf,
  saveState,
  takeControl,
  tick,
} from '../src';
import type { Content, GameState } from '../src';
import { updateLeaders } from '../src/systems/leaders';
import { updateOpposition, voteOut, winBack } from '../src/systems/opposition';
import { makeWorld } from './helpers';

/** Two human players: n001 and n002 (multiplayer). */
function twoHumans(seed = 5): GameState {
  return cloneData(takeControl(takeControl(makeWorld(seed), 'n001'), 'n002'));
}

const get = (s: GameState, id: string) => s.nations.find((n) => n.id === id)!;

function withLeaders(patch: Partial<Content['balance']['leaders']>): Content {
  const c = cloneData(defaultContent);
  Object.assign(c.balance.leaders, patch);
  // A conspiracy moves one stage a tick and its attempt always wins: a coup within three ticks.
  Object.assign(c.balance.coups, {
    survivesFailure: false,
    grumbleMonths: 0,
    plotMonths: 0,
    advancePerYear: 1e9,
    attemptPerYear: 1e9,
    startFactor: 1e9,
  });
  return c;
}

/** Run one nation's leader update until its human ruler falls (at most a few ticks). */
function strike(s: GameState, id: string, content: Content): void {
  for (let i = 0; i < 5 && !gameOverOf(s, id); i++) {
    s.tick += 1;
    updateLeaders(s, get(s, id), false, content);
  }
}

describe('several human players (per-nation game over and opposition)', () => {
  it('a coup on one player leaves the other player open to a coup', () => {
    const s = twoHumans();
    const coups = withLeaders({ coupBase: 1000, assassinBase: 0 });
    strike(s, 'n001', coups);
    expect(gameOverOf(s, 'n001')).toMatchObject({ cause: 'coup' });
    expect(get(s, 'n001').aiControlled).toBe(true);
    expect(gameOverOf(s, 'n002')).toBeNull();
    strike(s, 'n002', coups);
    expect(gameOverOf(s, 'n002')).toMatchObject({ cause: 'coup' });
    expect(s.gameOvers.map((g) => g.nationId)).toEqual(['n001', 'n002']);
  });

  it('both players can fall in the same tick', () => {
    const content = withLeaders({ coupBase: 1000 });
    let after = twoHumans();
    for (let i = 0; i < 5 && after.gameOvers.length === 0; i++) {
      after = tick(after, { actions: [] }, content).state;
    }
    const [first, second] = after.gameOvers;
    expect(first?.tick).toBe(second?.tick);
    expect(gameOverOf(after, 'n001')).not.toBeNull();
    expect(gameOverOf(after, 'n002')).not.toBeNull();
  });

  it('after one player falls, the other can still be voted out', () => {
    const s = twoHumans();
    strike(s, 'n001', withLeaders({ coupBase: 1000, assassinBase: 0 }));
    const b = get(s, 'n002');
    b.government = 'democracy';
    b.parliament.mandate = 0;
    const calm = withLeaders({ coupBase: 0, assassinBase: 0, coupPerLowStability: 0 });
    calm.balance.generals.coupPerRisk = 0;
    calm.balance.leaders.coupPerMilitary = 0;
    calm.balance.leaders.coupPerTenureYear = 0;
    calm.balance.rebels.coupPerFatigue = 0;
    for (let i = 0; i < 40 && !oppositionOf(s, 'n002'); i++) {
      s.tick += 1;
      updateLeaders(s, b, true, calm);
    }
    expect(oppositionOf(s, 'n002')).not.toBeNull();
    expect(b.aiControlled).toBe(true);
  });

  it('each voted-out player leads their own opposition', () => {
    const s = twoHumans();
    for (const id of ['n001', 'n002']) {
      get(s, id).government = 'democracy';
      voteOut(s, get(s, id), Rng.fromSeed('t', 1), defaultContent);
    }
    expect(s.oppositions.map((o) => o.nationId)).toEqual(['n001', 'n002']);
    const before = oppositionOf(s, 'n002')!.politicalCapital;
    const out = applyActions(s, [{ type: 'campaign', nationId: 'n001' }]);
    expect(out.outcomes[0]!.ok).toBe(true);
    expect(oppositionOf(out.state, 'n001')!.politicalCapital).toBeLessThan(before);
    expect(oppositionOf(out.state, 'n002')!.politicalCapital).toBe(before);
    expect(oppositionOf(out.state, 'n001')!.support).toBeGreaterThan(
      oppositionOf(out.state, 'n002')!.support,
    );
    // A coup in one shadowed nation ends only that opposition.
    strike(out.state, 'n001', withLeaders({ coupBase: 1000, assassinBase: 0 }));
    expect(oppositionOf(out.state, 'n001')).toBeNull();
    expect(gameOverOf(out.state, 'n001')).toMatchObject({ cause: 'coup' });
    expect(oppositionOf(out.state, 'n002')).not.toBeNull();
  });

  it('winning back one nation leaves the other opposition intact', () => {
    const s = twoHumans();
    for (const id of ['n001', 'n002']) {
      get(s, id).government = 'democracy';
      voteOut(s, get(s, id), Rng.fromSeed('t', 1), defaultContent);
    }
    winBack(s, get(s, 'n001'), Rng.fromSeed('w', 1), defaultContent);
    expect(oppositionOf(s, 'n001')).toBeNull();
    expect(get(s, 'n001').aiControlled).toBe(false);
    expect(oppositionOf(s, 'n002')).not.toBeNull();
    expect(get(s, 'n002').aiControlled).toBe(true);
  });

  it('an opposition ends when its nation is gone', () => {
    const s = twoHumans();
    for (const id of ['n001', 'n002']) {
      get(s, id).government = 'democracy';
      voteOut(s, get(s, id), Rng.fromSeed('t', 1), defaultContent);
    }
    s.nations = s.nations.filter((n) => n.id !== 'n001');
    updateOpposition(s, defaultContent);
    expect(s.oppositions.map((o) => o.nationId)).toEqual(['n002']);
  });

  it('a nation the AI only covers for an absent player still falls to a coup, and its leader does not age out', () => {
    const s = twoHumans();
    const a = get(s, 'n001');
    a.aiControlled = true;
    a.aiCover = true;
    const name = a.leader.name;
    const mortal = withLeaders({
      coupBase: 0,
      assassinBase: 0,
      deathPerYear: 1e6,
      termLimitYears: 0,
    });
    mortal.balance.leaders.coupPerLowStability = 0;
    mortal.balance.leaders.coupPerMilitary = 0;
    mortal.balance.leaders.coupPerTenureYear = 0;
    mortal.balance.generals.coupPerRisk = 0;
    mortal.balance.rebels.coupPerFatigue = 0;
    for (let i = 0; i < 30; i++) {
      s.tick += 1;
      updateLeaders(s, a, false, mortal);
    }
    expect(a.leader.name).toBe(name);
    strike(s, 'n001', withLeaders({ coupBase: 1000, assassinBase: 0 }));
    expect(gameOverOf(s, 'n001')).toMatchObject({ cause: 'coup' });
    expect(a.aiCover).toBe(false);
  });

  it('rejects saves from before per-nation game over (schema 37 and older)', () => {
    const old = JSON.parse(saveState(makeWorld(5))) as Record<string, unknown>;
    old.schemaVersion = 37;
    expect(() => loadState(JSON.stringify(old))).toThrow(/Unsupported save version 37/);
  });
});
